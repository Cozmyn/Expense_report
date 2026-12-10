using Microsoft.EntityFrameworkCore;

namespace Decont;

/// <summary>Learn portable fiscal-receipt anchors and supplier-specific invoice anchors from verified documents.
/// Re-extract the value from each NEW document. Never copy a past amount or mark it verified.</summary>
public static class OcrTextLearning
{
    public record Example(string Cui, string Field, string Anchor, int ValueIndex, int ValueCount, bool SharedReceipt = false, Guid? Bundle = null);

    static bool Matches(ExpenseData expense, string key, OcrField field, IReadOnlyList<Master> masters)
    {
        if (key == "hasCompanyCui")
            return expense.HasCompanyCui == true && masters.Any(m => m.Kind == "policies" && m.Code == "company"
                && m.Active && Rules.Cui(Rules.Text(m, "cui")) is var id && id.Length > 0 && id == Rules.Cui(field.Value));
        var isBase = key.StartsWith("taxBase:", StringComparison.Ordinal);
        if (!isBase && !key.StartsWith("taxVat:", StringComparison.Ordinal))
            return SupplierOcrLearning.MatchesVerifiedValue(expense, key, field);
        if (!decimal.TryParse(key.Split(':')[1], System.Globalization.NumberStyles.AllowDecimalPoint,
            System.Globalization.CultureInfo.InvariantCulture, out var rate)) return false;
        var taxes = expense.Taxes.Where(t => Rules.PrintedVatRate(t, masters) == rate).ToList();
        return taxes.Count == 1 && ReceiptParser.Number(field.Value ?? "") == (isBase ? taxes[0].Base : taxes[0].Vat);
    }

    static List<OcrTextLine> CandidateLines(OcrResult result, OcrCandidate candidate)
    {
        var regions = candidate.Regions ?? candidate.Pages.Select(p => new SourceRegion(p)).ToList();
        if (result.Candidates.Any(other => other.Id != candidate.Id
            && (other.Regions ?? other.Pages.Select(p => new SourceRegion(p)).ToList())
                .Any(a => regions.Any(b => OcrReviews.Overlap(a, b)))))
            return []; // Unresolved overlapping receipts: no cross-receipt learning.
        return OcrTextSelection.Lines(result, regions);
    }

    // A fiscal receipt is recognized from its own original text, not its supplier ID.
    // Unknown document types and invoice headings must not receive shared receipt rules.
    internal static bool IsFiscalReceipt(IEnumerable<string> lines)
    {
        var rows = lines.ToList();
        return rows.Any(l => System.Text.RegularExpressions.Regex.IsMatch(l, @"(?i)^\s*BON\s+FISCAL\b"))
            && !rows.Any(l => System.Text.RegularExpressions.Regex.IsMatch(l, @"(?i)^\s*(?:FACTUR[ĂA](?:\s+FISCAL[ĂA])?|INVOICE)\b"));
    }

    static readonly System.Text.RegularExpressions.Regex DateLabel = new(
        @"^\s*(?<label>DATA(?:\s+(?:EMITERII|EMISIEI|BONULUI|FACTURII))?|ISSUE\s+DATE|INVOICE\s+DATE|DATE\s+OF\s+ISSUE|DATE)\s*[:=]?\s*(?<value>\d.*)$",
        System.Text.RegularExpressions.RegexOptions.IgnoreCase);
    static readonly System.Text.RegularExpressions.Regex NumberLabel = new(
        @"^\s*(?<label>(?:BON(?:\s+FISCAL)?|FACTUR[ĂA](?:\s+FISCAL[ĂA])?|INVOICE|DOCUMENT)\s*(?:NR\.?|NO\.?|NUMBER|#)|(?:NR\.?|NUM[ĂA]R)\s+(?:BON(?:\s+FISCAL)?|DOCUMENT|FACTUR[ĂA]))\s*[:#=]?\s*(?<value>[A-Z0-9][A-Z0-9/-]{0,59})\s*$",
        System.Text.RegularExpressions.RegexOptions.IgnoreCase);
    static readonly System.Text.RegularExpressions.Regex CurrencyLabel = new(
        @"^\s*(?<label>MONED[ĂA]|VALUT[ĂA]|CURRENCY)\s*[:=]?\s*(?<value>[A-Z]{3})\s*$",
        System.Text.RegularExpressions.RegexOptions.IgnoreCase);
    static string LabelKey(string value) =>
        System.Text.RegularExpressions.Regex.Replace(value.ToUpperInvariant().Trim(), @"\s+", " ");
    static readonly System.Text.RegularExpressions.Regex SupplierLabel = new(
        @"^\s*(?<label>FURNIZOR|V[ÂA]NZ[ĂA]TOR|EMITENT|SUPPLIER|SELLER|MERCHANT)\s*[:=]\s*(?<value>.+)$",
        System.Text.RegularExpressions.RegexOptions.IgnoreCase);
    static readonly System.Text.RegularExpressions.Regex DescriptionLabel = new(
        @"^\s*(?<label>DESCRIERE|DENUMIRE|DESCRIPTION|SERVICII|ITEM)\s*[:=]\s*(?<value>.+)$",
        System.Text.RegularExpressions.RegexOptions.IgnoreCase);
    static readonly System.Text.RegularExpressions.Regex SupplierCuiLabel = new(
        @"^\s*(?<label>(?:FURNIZOR|EMITENT|SUPPLIER|SELLER)\s+(?:CUI|CIF|COD\s+FISCAL|VAT\s+ID)|(?:CUI|CIF|COD\s+FISCAL)\s+(?:FURNIZOR|EMITENT)|CUI|CIF|COD\s+FISCAL)\s*[:=]?\s*(?<value>(?:R[O0]\s*)?\d+)\s*$",
        System.Text.RegularExpressions.RegexOptions.IgnoreCase);
    static readonly System.Text.RegularExpressions.Regex CompanyCuiLabel = new(
        @"^\s*(?<label>(?:CLIENT|CUMP[ĂA]R[ĂA]TOR|BENEFICIAR|CUSTOMER|BUYER|COMPANIE)\s+(?:CUI|CIF|COD\s+FISCAL|VAT\s+ID)|(?:CUI|CIF|COD\s+FISCAL)\s+(?:CLIENT|CUMP[ĂA]R[ĂA]TOR|BENEFICIAR|COMPANIE))\s*[:=]?\s*(?<value>(?:R[O0]\s*)?\d+)\s*$",
        System.Text.RegularExpressions.RegexOptions.IgnoreCase);
    static bool SharedField(string field) =>
        field is "amount" or "date" or "invoice" or "currency" or "supplier" or "cui" or "description" or "hasCompanyCui"
        || field.StartsWith("taxVat:", StringComparison.Ordinal) || field.StartsWith("taxBase:", StringComparison.Ordinal);

    // Semantic label-only lines may anchor the value directly beneath them.
    static string? NextLineLabel(string field, string text)
    {
        var label = LabelKey(text.Trim().TrimEnd(':', '=','-'));
        return field switch
        {
            "amount" when label is "TOTAL" or "TOTAL DE PLATĂ" or "TOTAL DE PLATA" or "GRAND TOTAL" => label,
            "date" when label is "DATA" or "DATA EMITERII" or "DATA BONULUI" => label,
            "invoice" when label is "NR. BON" or "NR BON" or "BON FISCAL NR." or "NUMĂR DOCUMENT" => label,
            "supplier" when label is "FURNIZOR" or "EMITENT" or "SUPPLIER" or "MERCHANT" => label,
            "cui" when label is "CUI" or "CIF" or "C.U.I." or "C.I.F." or "COD FISCAL" or "CUI FURNIZOR" or "CIF FURNIZOR" or "COD FISCAL FURNIZOR" => label,
            "currency" when label is "MONEDA" or "MONEDĂ" or "VALUTA" or "VALUTĂ" or "CURRENCY" => label,
            "description" when label is "DESCRIERE" or "DESCRIPTION" => label,
            _ => null
        };
    }

    static string[] FollowingValues(string field, string text)
    {
        if (field == "invoice")
            return System.Text.RegularExpressions.Regex.IsMatch(text, @"^[A-Z0-9][A-Z0-9/-]{0,59}$",
                System.Text.RegularExpressions.RegexOptions.IgnoreCase) && text.Any(char.IsDigit)
                && OcrTextSelection.DateTokens(text).Count == 0 ? [text] : [];
        if (field is "supplier" or "description")
            return text.Length <= 240 && text.Any(char.IsLetter) ? [text] : [];
        if (field is "amount" or "date" or "currency" or "cui")
        {
            var value = OcrTextSelection.NormalizeCorrection(field, text);
            return value == null ? [] : [value];
        }
        return [];
    }

    // New labels are discovered from explicit human selections rather than a
    // fixed vocabulary. Store only an alphabetic label, never the selected value.
    // Unknown labels need two distinct verified originals before reuse.
    static readonly System.Text.RegularExpressions.Regex DiscoveredLabel = new(
        @"^\s*(?<label>[\p{L}][\p{L} ._()/-]{1,39})\s*[:=]\s*(?<value>\S.*)$");
    static string[] DiscoveredValues(string field, string text, out string? anchor)
    {
        anchor = null;
        if (field.StartsWith("tax", StringComparison.Ordinal)) return []; // preserve explicit printed rate
        var match = DiscoveredLabel.Match(text);
        if (!match.Success) return [];
        var label = LabelKey(match.Groups["label"].Value);
        if (field == "date" && System.Text.RegularExpressions.Regex.IsMatch(label, @"(?i)SCADEN|DUE|PAY\s+BY|EXPIR"))
            return [];
        var value = match.Groups["value"].Value.Trim();
        var values = field == "hasCompanyCui" ? OcrTextSelection.Values(field, value)
            : field == "amount" ? OcrTextSelection.Values(field, value) : FollowingValues(field, value);
        if (values.Length != 1) return [];
        anchor = "learned:" + field + ":" + label;
        return values;
    }

    static IEnumerable<(OcrTextLine Line, string? Anchor, string[] Values)> AnchoredRows(
        string field, IReadOnlyList<OcrTextLine> lines)
    {
        for (var i = 0; i < lines.Count; i++)
        {
            var line = lines[i];
            var values = RelativeValues(field, line.Text, out var anchor);
            if (anchor != null) yield return (line, anchor, values);
            else
            {
                var learned = DiscoveredValues(field, line.Text, out var discovered);
                if (discovered != null) yield return (line, discovered, learned);
            }
            if (i == 0 || lines[i-1].Page != line.Page || line.Number - lines[i-1].Number != 1) continue;
            var label = NextLineLabel(field, lines[i-1].Text);
            if (label != null) yield return (line, "next:" + field + ":" + label, FollowingValues(field, line.Text));
        }
    }

    // The label is stable even if the amount, decimal separator, indentation
    // or the row's position on the page changes. The selected numeric column
    // is relative to the label, not a value remembered from a previous bill.
    static readonly System.Text.RegularExpressions.Regex TotalLabel = new(
        @"^\s*(?<label>TOTAL(?:\s+(?:DE\s+PLAT[ĂA]|GENERAL|A\s+PL[ĂA]TI))?|GRAND\s+TOTAL|AMOUNT\s+DUE)\s*[:=]?\s*(?:RON\s+|LEI\s+|EUR\s+|USD\s+|GBP\s+)?(?<amount>[-+]?\d.*)$",
        System.Text.RegularExpressions.RegexOptions.IgnoreCase);
    static string[] RelativeValues(string field, string text, out string? anchor)
    {
        anchor = null;
        if (field == "amount")
        {
            var match = TotalLabel.Match(text);
            if (!match.Success) return [];
            anchor = "money:total:" + System.Text.RegularExpressions.Regex.Replace(match.Groups["label"].Value.ToUpperInvariant(), @"\s+", " ");
            return OcrTextSelection.Values(field, match.Groups["amount"].Value);
        }
        if (field == "date")
        {
            // Never teach a payment deadline or a line with competing dates.
            if (System.Text.RegularExpressions.Regex.IsMatch(text, @"(?i)\b(?:SCADEN[TȚ][AĂ]|DUE\s+DATE|PAY\s+BY)\b"))
                return [];
            var match = DateLabel.Match(text);
            if (match.Success)
            {
                anchor = "date:label:" + LabelKey(match.Groups["label"].Value);
                return OcrTextSelection.Values(field, match.Groups["value"].Value);
            }
            var tokens = OcrTextSelection.DateTokens(text);
            if (tokens.Count == 1 && string.IsNullOrWhiteSpace(text[..tokens[0].Index])
                && System.Text.RegularExpressions.Regex.IsMatch(text[(tokens[0].Index + tokens[0].Length)..],
                    @"(?i)^\s*(?:(?:ORA|TIME)?\s*[:=]?\s*\d{1,2}:\d{2}(?::\d{2})?)?\s*$"))
            {
                anchor = "date:bare";
                return OcrTextSelection.Values(field, text);
            }
            return [];
        }
        if (field is "invoice" or "currency")
        {
            var match = (field == "invoice" ? NumberLabel : CurrencyLabel).Match(text);
            if (!match.Success) return [];
            var value = match.Groups["value"].Value;
            if (field == "invoice" && (!value.Any(char.IsDigit) || OcrTextSelection.DateTokens(value).Count > 0))
                return [];
            anchor = field + ":label:" + LabelKey(match.Groups["label"].Value);
            return field == "invoice" ? [value] : OcrTextSelection.Values(field, value);
        }
        if (field is "supplier" or "description" or "cui" or "hasCompanyCui")
        {
            var match = (field == "supplier" ? SupplierLabel : field == "description" ? DescriptionLabel : field == "hasCompanyCui" ? CompanyCuiLabel : SupplierCuiLabel).Match(text);
            if (!match.Success) return [];
            var value = match.Groups["value"].Value.Trim();
            anchor = field + ":label:" + LabelKey(match.Groups["label"].Value);
            return field is "cui" or "hasCompanyCui" ? OcrTextSelection.Values(field, value)
                : value.Length <= 240 && value.Any(char.IsLetter) ? [value] : [];
        }
        var isBase = field.StartsWith("taxBase:", StringComparison.Ordinal);
        if ((!isBase && !field.StartsWith("taxVat:", StringComparison.Ordinal)) ||
            !decimal.TryParse(field.Split(':')[1], System.Globalization.NumberStyles.AllowDecimalPoint,
                System.Globalization.CultureInfo.InvariantCulture, out var expected)) return [];
        var rate = OcrTextSelection.VatLabel(text);
        if (!rate.Success || ReceiptParser.Number(rate.Groups["rate"].Value) != expected) return [];
        var suffix = text[(rate.Index + rate.Length)..].TrimStart(' ', ':', '=');
        if (!System.Text.RegularExpressions.Regex.IsMatch(suffix, @"^[-+]?\d")) return [];
        var values = OcrTextSelection.Values(field, suffix);
        // A base cannot be learned from a one-column VAT-only line.
        if (isBase && values.Length < 2) return [];
        anchor = "money:" + (isBase ? "base:" : "vat:") + expected.ToString(System.Globalization.CultureInfo.InvariantCulture)
            + ":" + rate.Groups["letter"].Value.ToUpperInvariant();
        return values;
    }

    static string? Extract(Example example, IReadOnlyList<OcrTextLine> lines, out OcrTextLine? source)
    {
        var relative = example.SharedReceipt || new[] { "money:", "date:", "invoice:", "currency:", "supplier:", "cui:", "description:", "hasCompanyCui:", "next:", "learned:" }.Any(prefix => example.Anchor.StartsWith(prefix, StringComparison.Ordinal));
        if (relative)
        {
            var anchored = AnchoredRows(example.Field, lines).Where(x => x.Anchor == example.Anchor).ToList();
            source = anchored.Count == 1 ? anchored[0].Line : null;
            if (source == null) return null;
            var candidates = anchored[0].Values;
            return candidates.Length == example.ValueCount && example.ValueIndex >= 0 && example.ValueIndex < candidates.Length
                ? candidates[example.ValueIndex] : null;
        }
        var matches = lines.Select(l =>
        {
            var values = RelativeValues(example.Field, l.Text, out var anchor);
            // Old anchors masked ALL numbers, including the VAT percentage.
            // Never teach the VAT of another printed rate from such a rule.
            var rate = OcrTextSelection.VatLabel(l.Text);
            var wrongRate = example.Field.StartsWith("taxVat:", StringComparison.Ordinal) && rate.Success && anchor == null;
            return (Line: l, Match: !wrongRate && l.Anchor == example.Anchor,
                Values: OcrTextSelection.Values(example.Field, l.Text));
        }).Where(x => x.Match).ToList();
        source = matches.Count == 1 ? matches[0].Line : null;
        if (source == null) return null;
        var values = matches[0].Values;
        return values.Length == example.ValueCount && example.ValueIndex >= 0 && example.ValueIndex < values.Length
            ? values[example.ValueIndex] : null;
    }

    static IEnumerable<string> SupplierIds(IEnumerable<OcrTextLine> lines)
    {
        var rows=lines.ToList();
        return rows.Where(l=>System.Text.RegularExpressions.Regex.IsMatch(l.Text,@"(?i)\b(?:CUI|CIF|VAT\s+ID|COD\s+FISCAL|R[O0]\s*\d)"))
            .SelectMany(l=>OcrTextSelection.Values("cui",l.Text))
            .Concat(AnchoredRows("cui",rows).Where(x=>x.Anchor?.StartsWith("next:cui:")==true).SelectMany(x=>x.Values))
            .Select(Rules.Cui).Distinct();
    }

    /// <summary>Learn safe relative anchors from an already verified document,
    /// even if the person entered the final amount using the keyboard. The
    /// value must occur at exactly one position under an unambiguous label.
    /// No historical amount is stored in the learned rule.</summary>
    public static List<Example> ConfirmedExamples(OcrResult original, IReadOnlyList<SourceRegion> regions,
        ExpenseData expense, IReadOnlyList<Master> masters,
        IReadOnlyDictionary<string, OcrField>? selected = null, Guid? bundle = null)
    {
        var cui = Rules.Cui(expense.Cui);
        var lines = OcrTextSelection.Lines(original, regions);
        var shared = expense.Country == "RO" && expense.DocumentType == "Receipt"
            && IsFiscalReceipt(lines.Select(l => l.Text));
        if (!shared && (cui.Length == 0 || !SupplierIds(lines).Contains(cui))) return [];
        var fields = new List<string> { "amount", "date", "invoice", "currency", "supplier", "cui", "description", "hasCompanyCui" };
        foreach (var group in expense.Taxes.GroupBy(t => Rules.PrintedVatRate(t, masters)))
            if (group.Key is decimal rate && group.Count() == 1)
            {
                var suffix = rate.ToString("0.##", System.Globalization.CultureInfo.InvariantCulture);
                if (group.Single().Vat != 0 || (rate == 0 && group.Single().State == VatEvidenceState.ExplicitZero)) fields.Add("taxVat:" + suffix);
                if (group.Single().Base != 0) fields.Add("taxBase:" + suffix);
            }
        var result = new List<Example>();
        foreach (var field in fields)
        {
            var rows = AnchoredRows(field, lines).Where(x => x.Anchor != null && x.Values.Length > 0)
                .Where(x => !x.Anchor!.StartsWith("learned:", StringComparison.Ordinal)
                    || (bundle != null && selected != null && selected.TryGetValue(field, out var evidence)
                        && evidence.Source is "HumanTextSelected" or "HumanSelected"
                        && evidence.Page == x.Line.Page && !string.IsNullOrWhiteSpace(evidence.Evidence)
                        && x.Line.Text.Contains(evidence.Evidence.Trim(), StringComparison.OrdinalIgnoreCase)
                        && (field == "hasCompanyCui" || Matches(expense, field, evidence, masters)))).ToList();
            var matches = rows.SelectMany(row => row.Values.Select((v, i) =>
                    (row.Line, row.Anchor, row.Values.Length, Index: i, Value: v)))
                .Where(x => Matches(expense, field, new OcrField(x.Value, x.Line.Page, x.Line.Text), masters)).ToList();
            if (matches.Count != 1) continue;
            var match = matches[0];
            if (rows.Count(x => x.Anchor == match.Anchor) != 1) continue;
            // Do not infer a column on a row with multiple dates.
            if (field == "date" && match.Length != 1) continue;
            result.Add(new(shared ? "" : cui, field, match.Anchor!, match.Index, match.Length, shared,
                match.Anchor!.StartsWith("learned:", StringComparison.Ordinal) ? bundle : null));
        }
        return result;
    }

    public static OcrResult Suggest(OcrResult result, IReadOnlyList<Example> examples,
        IReadOnlySet<string>? managedVendors = null, IReadOnlySet<string>? companyIds = null)
    {
        var mode = InvoiceLearningScope.ReadMode();
        if (mode == InvoiceLearningScope.Mode.Off)
            return SuggestCore(result, examples, managedVendors, companyIds, false);
        // Unproven raw per-CUI examples cannot enter the strict path. Keep the
        // existing common-receipt branch independent of the invoice gate.
        var filtered = SuggestCore(result, examples.Where(e => e.SharedReceipt).ToList(), managedVendors, companyIds, true);
        if (mode == InvoiceLearningScope.Mode.On) return filtered;
        var legacy = SuggestCore(result, examples, managedVendors, companyIds, false);
        InvoiceLearningScope.Observe(result, legacy, filtered, "text");
        return legacy;
    }

    static OcrResult SuggestCore(OcrResult result, IReadOnlyList<Example> examples,
        IReadOnlySet<string>? managedVendors, IReadOnlySet<string>? companyIds, bool invoiceOnly)
    {
        examples = examples.Where(e => OcrTextSelection.Learnable(e.Field) || e.Field is "hasCompanyCui" or "description")
            .Select(e => e with { Cui = e.SharedReceipt ? "" : Rules.Cui(e.Cui) })
            .Where(e => e.SharedReceipt ? SharedField(e.Field) : e.Cui.Length > 0)
            .GroupBy(e => (e.Cui, e.Field, e.Anchor, e.ValueIndex, e.ValueCount, e.SharedReceipt))
            .Where(g => !g.Key.Anchor.StartsWith("learned:", StringComparison.Ordinal)
                || g.Where(e => e.Bundle.HasValue).Select(e => e.Bundle).Distinct().Count() >= 2)
            .Select(g => g.First()).ToList();
        if (examples.Count == 0) return result;
        return result with { Candidates = result.Candidates.Select(candidate =>
        {
            var lines = CandidateLines(result, candidate);
            if (lines.Count == 0) return candidate;
            var possible = SupplierIds(lines).ToHashSet(StringComparer.Ordinal);
            var detected = Rules.Cui(candidate.Fields.GetValueOrDefault("cui")?.Value);
            // Explicitly managed/disabled supplier templates remain an administrative
            // override, never silently replaced by implicit text learning.
            if (managedVendors != null && (managedVendors.Contains(detected) || possible.Any(managedVendors.Contains)))
                return candidate;
            var receipt = IsFiscalReceipt(lines.Select(l => l.Text));
            var supplierEligible = !invoiceOnly || InvoiceLearningScope.Eligible(result, candidate);
            var vendor = examples.Where(e => supplierEligible && !e.SharedReceipt && possible.Contains(e.Cui)
                && (e.Cui == detected || (detected.Length == 0 && e.Field == "cui"
                    && Rules.Cui(Extract(e, lines, out _)) == e.Cui))).Select(e => e.Cui).Distinct().ToList();
            var applicable = examples.Where(e => e.SharedReceipt
                ? receipt
                : vendor.Count == 1 && e.Cui == vendor[0] && (!receipt || !SharedField(e.Field)));
            var fields = new Dictionary<string, OcrField>(candidate.Fields);
            var warnings = new List<string>(candidate.Warnings);
            foreach (var group in applicable.GroupBy(e => e.Field))
            {
                // A shared date rule must not resolve competing issue dates by guessing.
                if (group.Key == "date" && warnings.Any(w => w.StartsWith("DATE_MULTIPLE", StringComparison.Ordinal)
                    || (!receipt && w.StartsWith("DATE_AMBIGUOUS", StringComparison.Ordinal))))
                    continue;
                var proposals = group.Distinct().Select(e =>
                {
                    var value = Extract(e, lines, out var line);
                    return (Value: value, Line: line, e.SharedReceipt);
                }).Where(x => x.Value != null && x.Line != null).ToList();
                if (proposals.Count == 0 || proposals.Select(x => x.Value).Distinct(StringComparer.OrdinalIgnoreCase).Count() != 1)
                    continue;
                var proposal = proposals[0];
                if (group.Key == "cui")
                {
                    var proposedCui = Rules.Cui(proposal.Value);
                    if (proposedCui.Length == 0 || companyIds?.Contains(proposedCui) == true) continue;
                    if (proposal.SharedReceipt)
                    {
                        // A portable identity rule cannot override another detected ID.
                        // A bare CUI label is safe only when the configured company ID
                        // and other possible parties have been excluded.
                        if (detected.Length != 0 && detected != proposedCui) continue;
                        if (!possible.Contains(proposedCui) || possible.Any(id => id != proposedCui && companyIds?.Contains(id) != true))
                            continue;
                    }
                    else if (vendor.Count != 1 || proposedCui != vendor[0]) continue;
                }
                if (group.Key == "hasCompanyCui" && companyIds?.Contains(Rules.Cui(proposal.Value)) != true)
                    continue; // Only positive evidence for the CURRENT configured company.
                // Do not infer identity or description from a conflicting existing value.
                if (group.Key is "supplier" or "description" && fields.TryGetValue(group.Key, out var existing)
                    && !string.IsNullOrWhiteSpace(existing.Value) && !string.Equals(existing.Value, proposal.Value, StringComparison.OrdinalIgnoreCase))
                    continue;
                var page = result.Pages.FirstOrDefault(p => p.Number == proposal.Line!.Page);
                var geometry = page == null ? (Box: (SourceBox?)null, Confidence: (decimal?)null)
                    : DocumentGeometry.Find(page, proposal.Line!.Text);
                fields[group.Key] = new OcrField(group.Key == "hasCompanyCui" ? "true" : proposal.Value, proposal.Line!.Page, proposal.Line.Text,
                    Confidence: geometry.Confidence, Box: geometry.Box,
                    RawValue: proposal.Line.Text, Source: proposal.SharedReceipt ? "ReceiptTextTemplate" : "SupplierTextTemplate");
                warnings.Add(proposal.SharedReceipt
                    ? "RECEIPT_TEXT_HINT: Propunere dintr-un șablon de bon fiscal confirmat, independent de furnizor. Verifică valoarea nouă. / Suggested from a verified fiscal receipt layout, independent of supplier. Verify the new value."
                    : "SUPPLIER_TEXT_HINT: Propunere dintr-un rând confirmat pentru același furnizor. Verifică valoarea nouă. / Suggested from a confirmed line for the same supplier. Verify the new value.");
            }
            return candidate with { Fields = fields, Warnings = warnings.Distinct().ToList() };
        }).ToList() };
    }

    public static async Task<OcrResult> Suggest(Db db, OcrResult result)
    {
        var mode = InvoiceLearningScope.ReadMode();
        if (mode == InvoiceLearningScope.Mode.Off) return await SuggestDatabase(db, result, false);
        var legacy = mode == InvoiceLearningScope.Mode.Shadow ? await SuggestDatabase(db, result, false) : result;
        OcrResult filtered;
        try { filtered = await SuggestDatabase(db, result, true); }
        catch (Exception)
        {
            InvoiceLearningScope.ReadFailure("text");
            if (mode == InvoiceLearningScope.Mode.Shadow) return legacy;
            // Do not enable per-CUI suggestions on evidence failure. Retry only
            // the existing common receipt read path; no OCR or database writes.
            return await SuggestDatabase(db, result, true, sharedOnly: true);
        }
        if (mode == InvoiceLearningScope.Mode.On) return filtered;
        InvoiceLearningScope.Observe(result, legacy, filtered, "text");
        return legacy;
    }

    static async Task<OcrResult> SuggestDatabase(Db db, OcrResult result, bool invoiceOnly, bool sharedOnly = false)
    {
        var candidateLines = result.Candidates.Select(c => CandidateLines(result, c)).ToList();
        var hasReceipt = candidateLines.Any(lines => IsFiscalReceipt(lines.Select(l => l.Text)));
        var possible = invoiceOnly
            ? result.Candidates.Where(c => !sharedOnly && InvoiceLearningScope.Eligible(result, c))
                .Select(c => Rules.Cui(c.Fields.GetValueOrDefault("cui")?.Value)).ToHashSet(StringComparer.Ordinal)
            : SupplierIds(candidateLines.SelectMany(c => c)).ToHashSet(StringComparer.Ordinal);
        var managed = SupplierOcrTemplates.Latest(await SupplierOcrTemplates.Versions(db))
            .Select(v => v.Cui).ToHashSet(StringComparer.Ordinal);
        possible.ExceptWith(managed);
        if (!hasReceipt && possible.Count == 0) return result;
        var masters = await db.Masters.Where(m => m.Kind == "vat" || (m.Kind == "policies" && m.Code == "company" && m.Active)).ToListAsync();
        var companyIds = masters.Where(m => m.Kind == "policies").Select(m => Rules.Cui(Rules.Text(m, "cui"))).Where(id => id.Length > 0).ToHashSet(StringComparer.Ordinal);
        var counts = possible.ToDictionary(c => c, _ => 0, StringComparer.Ordinal);
        var examples = new List<Example>();
        // Shared fiscal layouts are sampled across verified documents, not per
        // supplier. Keep legacy supplier examples for invoices and identity fields.
        var historical = new List<(Guid Bundle, Guid EvidenceBundle, string Regions, ExpenseData Expense, string Fields)>();
        var sourceHashes = new Dictionary<string, Guid>(StringComparer.Ordinal);
        var sampledRegions = new HashSet<(Guid Source,string Regions)>();
        var sharedCount = 0;
        var verified = OcrAccess.TrainingGroups(db)
            .OrderByDescending(g => g.VerifiedAt)
            .Select(g => new { g.BundleId, g.Regions, g.Fields, g.CorrectedExpense,
                Original = invoiceOnly && !sharedOnly
                    ? db.DocumentReviews.Where(r => r.Id == g.BundleId).Select(r => r.OriginalExtraction).FirstOrDefault()
                    : null,
                Hash=db.ReportAttachments.Where(a=>a.Id==g.BundleId).Select(a=>a.Hash).FirstOrDefault() }).AsAsyncEnumerable();
        await foreach (var row in verified)
        {
            try
            {
                var expense = Serialization.Read<ExpenseData>(row.CorrectedExpense!);
                var cui = Rules.Cui(expense.Cui);
                if (managed.Contains(cui)) continue;
                // Repeated uploads are valid receipts, but the same source
                // bytes are not independent corroboration for new anchors.
                var evidenceBundle=row.BundleId;
                if(!string.IsNullOrWhiteSpace(row.Hash))
                {
                    sourceHashes.TryAdd(row.Hash,row.BundleId);
                    evidenceBundle=sourceHashes[row.Hash];
                }
                if(!sampledRegions.Add((evidenceBundle,row.Regions))) continue;
                var sharedSample = hasReceipt && sharedCount < 120 && expense.Country == "RO" && expense.DocumentType == "Receipt";
                if (sharedSample)
                {
                    historical.Add((row.BundleId, evidenceBundle, row.Regions, expense, row.Fields));
                    sharedCount++;
                }
                if (counts.TryGetValue(cui, out var count) && count < 300
                    && (!invoiceOnly || InvoiceLearningScope.HistoricalEligible(row.Original, row.Regions, expense)))
                {
                    counts[cui]++;
                    if (!sharedSample && count < 12 && historical.Count < 180)
                        historical.Add((row.BundleId, evidenceBundle, row.Regions, expense, row.Fields));
                    foreach (var (key, field) in Serialization.Read<Dictionary<string, OcrField>>(row.Fields))
                        if (field.Source == "HumanTextSelected" && field.TextAnchor != null
                            && field.TextValueIndex is int index && field.TextValueCount is int length
                            && OcrTextSelection.Learnable(key) && Matches(expense, key, field, masters))
                            examples.Add(new(cui, key, field.TextAnchor, index, length));
                }
            }
            catch (Exception) { /* Invalid legacy evidence cannot teach new suggestions. */ }
            if ((!hasReceipt || sharedCount >= 120) && counts.Values.All(n => n >= 300)) break;
        }
        // Read immutable originals only after closing the streaming query.
        var bundleIds = historical.Select(s => s.Bundle).Distinct().ToList();
        var originals = await db.DocumentReviews.AsNoTracking().Where(r => bundleIds.Contains(r.Id))
            .Select(r => new { r.Id, r.OriginalExtraction }).ToDictionaryAsync(r => r.Id, r => r.OriginalExtraction);
        foreach (var sample in historical.GroupBy(s => s.Bundle))
        {
            if (!originals.TryGetValue(sample.Key, out var original)) continue;
            try
            {
                var extraction = Serialization.Read<OcrResult>(original);
                foreach (var receipt in sample)
                {
                    var regions = Serialization.Read<List<SourceRegion>>(receipt.Regions);
                    var confirmed = ConfirmedExamples(extraction, regions, receipt.Expense, masters,
                        Serialization.Read<Dictionary<string, OcrField>>(receipt.Fields), receipt.EvidenceBundle);
                    bool proven = !invoiceOnly || (!sharedOnly && possible.Contains(Rules.Cui(receipt.Expense.Cui))
                        && InvoiceLearningScope.HistoricalEligible(extraction, regions, receipt.Expense));
                    examples.AddRange(confirmed.Where(e => e.SharedReceipt || proven));
                }
            }
            catch (Exception) { /* Unreadable legacy evidence cannot teach. */ }
        }
        return SuggestCore(result, examples, managed, companyIds, invoiceOnly);
    }
}
