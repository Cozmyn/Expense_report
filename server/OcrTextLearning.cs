using Microsoft.EntityFrameworkCore;

namespace Decont;

/// <summary>Learn text anchors and value positions from confirmed receipts of the same supplier.
/// Re-extract the value from each NEW document. Never copy a past amount or mark it verified.</summary>
public static class OcrTextLearning
{
    public record Example(string Cui, string Field, string Anchor, int ValueIndex, int ValueCount);

    static bool Matches(ExpenseData expense, string key, OcrField field, IReadOnlyList<Master> masters)
    {
        if (!key.StartsWith("taxVat:", StringComparison.Ordinal))
            return SupplierOcrLearning.MatchesVerifiedValue(expense, key, field);
        if (!int.TryParse(key["taxVat:".Length..], out var rate)) return false;
        var taxes = expense.Taxes.Where(t => Rules.PrintedVatRate(t, masters) == rate).ToList();
        return taxes.Count == 1 && ReceiptParser.Number(field.Value ?? "") == taxes[0].Vat;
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
        if (!field.StartsWith("taxVat:", StringComparison.Ordinal) ||
            !int.TryParse(field["taxVat:".Length..], out var expected)) return [];
        var rate = OcrTextSelection.VatLabel(text);
        if (!rate.Success || ReceiptParser.Number(rate.Groups["rate"].Value) != expected) return [];
        var suffix = text[(rate.Index + rate.Length)..].TrimStart(' ', ':', '=');
        if (!System.Text.RegularExpressions.Regex.IsMatch(suffix, @"^[-+]?\d")) return [];
        anchor = "money:vat:" + expected + ":" + rate.Groups["letter"].Value.ToUpperInvariant();
        return OcrTextSelection.Values(field, suffix);
    }

    static string? Extract(Example example, IReadOnlyList<OcrTextLine> lines, out OcrTextLine? source)
    {
        var relative = example.Anchor.StartsWith("money:", StringComparison.Ordinal);
        var matches = lines.Select(l =>
        {
            var values = RelativeValues(example.Field, l.Text, out var anchor);
            if (relative) return (Line: l, Match: anchor == example.Anchor, Values: values);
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

    static IEnumerable<string> SupplierIds(IEnumerable<OcrTextLine> lines) =>
        lines.Where(l => System.Text.RegularExpressions.Regex.IsMatch(l.Text, @"(?i)\b(?:CUI|CIF|VAT\s+ID|COD\s+FISCAL|R[O0]\s*\d)"))
            .SelectMany(l => OcrTextSelection.Values("cui", l.Text)).Select(Rules.Cui);

    /// <summary>Learn safe relative anchors from an already verified document,
    /// even if the person entered the final amount using the keyboard. The
    /// value must occur at exactly one position under an unambiguous label.
    /// No historical amount is stored in the learned rule.</summary>
    public static List<Example> ConfirmedExamples(OcrResult original, IReadOnlyList<SourceRegion> regions,
        ExpenseData expense, IReadOnlyList<Master> masters)
    {
        var cui = Rules.Cui(expense.Cui);
        var lines = OcrTextSelection.Lines(original, regions);
        if (cui.Length == 0 || !SupplierIds(lines).Contains(cui)) return [];
        var fields = new Dictionary<string, decimal> { ["amount"] = expense.Amount };
        foreach (var group in expense.Taxes.GroupBy(t => Rules.PrintedVatRate(t, masters)))
            if (group.Key is 11 or 21 && group.Count() == 1 && group.Single().Vat != 0)
                fields["taxVat:" + (int)group.Key.Value] = group.Single().Vat;
        var result = new List<Example>();
        foreach (var (field, verified) in fields)
        {
            var rows = lines.Select(l =>
            {
                var values = RelativeValues(field, l.Text, out var anchor);
                return (Anchor: anchor, Values: values);
            }).Where(x => x.Anchor != null && x.Values.Length > 0).ToList();
            var matches = rows.SelectMany(row => row.Values.Select((v, i) => (row.Anchor, row.Values.Length, Index: i, Value: v)))
                .Where(x => ReceiptParser.Number(x.Value) == verified).ToList();
            if (matches.Count != 1) continue;
            var match = matches[0];
            if (rows.Count(x => x.Anchor == match.Anchor) != 1) continue;
            result.Add(new(cui, field, match.Anchor!, match.Index, match.Length));
        }
        return result;
    }

    public static OcrResult Suggest(OcrResult result, IReadOnlyList<Example> examples)
    {
        examples = examples.Where(e => OcrTextSelection.Learnable(e.Field))
            .Select(e => e with { Cui = Rules.Cui(e.Cui) }).Where(e => e.Cui.Length > 0).Distinct().ToList();
        if (examples.Count == 0) return result;
        return result with { Candidates = result.Candidates.Select(candidate =>
        {
            var lines = CandidateLines(result, candidate);
            if (lines.Count == 0) return candidate;
            var possible = SupplierIds(lines).ToHashSet(StringComparer.Ordinal);
            var detected = Rules.Cui(candidate.Fields.GetValueOrDefault("cui")?.Value);
            // Recover a missing supplier identity only using an explicitly taught CUI
            // line. A conflicting parsed supplier is never silently replaced.
            var vendor = examples.Where(e => possible.Contains(e.Cui)
                && (e.Cui == detected || (detected.Length == 0 && e.Field == "cui"
                    && Rules.Cui(Extract(e, lines, out _)) == e.Cui))).Select(e => e.Cui).Distinct().ToList();
            if (vendor.Count != 1) return candidate;
            var fields = new Dictionary<string, OcrField>(candidate.Fields);
            var warnings = new List<string>(candidate.Warnings);
            foreach (var group in examples.Where(e => e.Cui == vendor[0]).GroupBy(e => e.Field))
            {
                var proposals = group.Distinct().Select(e =>
                {
                    var value = Extract(e, lines, out var line);
                    return (Value: value, Line: line);
                }).Where(x => x.Value != null && x.Line != null).ToList();
                if (proposals.Count == 0 || proposals.Select(x => x.Value).Distinct(StringComparer.OrdinalIgnoreCase).Count() != 1)
                    continue;
                var proposal = proposals[0];
                if (group.Key == "cui" && Rules.Cui(proposal.Value) != vendor[0]) continue;
                fields[group.Key] = new OcrField(proposal.Value, proposal.Line!.Page, proposal.Line.Text,
                    RawValue: proposal.Line.Text, Source: "SupplierTextTemplate");
                warnings.Add("SUPPLIER_TEXT_HINT: Propunere dintr-un rând confirmat pentru același furnizor. Verifică valoarea nouă. / Suggested from a confirmed line for the same supplier. Verify the new value.");
            }
            return candidate with { Fields = fields, Warnings = warnings.Distinct().ToList() };
        }).ToList() };
    }

    public static async Task<OcrResult> Suggest(Db db, OcrResult result)
    {
        var possible = SupplierIds(result.Candidates.SelectMany(c => CandidateLines(result, c)))
            .ToHashSet(StringComparer.Ordinal);
        if (possible.Count == 0) return result;
        // Respect existing managed/disabled supplier layouts: implicit learning
        // does not bypass an administrator's decision to manage that supplier.
        var managed = SupplierOcrTemplates.Latest(await SupplierOcrTemplates.Versions(db)).Select(v => v.Cui);
        possible.ExceptWith(managed);
        if (possible.Count == 0) return result;
        var masters = await db.Masters.Where(m => m.Kind == "vat").ToListAsync();
        var counts = possible.ToDictionary(c => c, _ => 0, StringComparer.Ordinal);
        var examples = new List<Example>();
        // A bounded sample of existing confirmed receipts is enough to
        // recover label/column rules without rewriting historical evidence.
        var historical = new List<(Guid Bundle, string Regions, ExpenseData Expense)>();
        var verified = db.DocumentGroups.AsNoTracking().Where(g => g.State == "Verified" && g.CorrectedExpense != null)
            .OrderByDescending(g => g.VerifiedAt).Select(g => new { g.BundleId, g.Regions, g.Fields, g.CorrectedExpense }).AsAsyncEnumerable();
        await foreach (var row in verified)
        {
            try
            {
                var expense = Serialization.Read<ExpenseData>(row.CorrectedExpense!);
                var cui = Rules.Cui(expense.Cui);
                if (!counts.TryGetValue(cui, out var count) || count >= 300) continue;
                counts[cui]++;
                if (count < 12 && historical.Count < 60)
                    historical.Add((row.BundleId, row.Regions, expense));
                foreach (var (key, field) in Serialization.Read<Dictionary<string, OcrField>>(row.Fields))
                    if (field.Source == "HumanTextSelected" && field.TextAnchor != null
                        && field.TextValueIndex is int index && field.TextValueCount is int length
                        && OcrTextSelection.Learnable(key) && Matches(expense, key, field, masters))
                        examples.Add(new(cui, key, field.TextAnchor, index, length));
            }
            catch (Exception) { /* Invalid legacy evidence cannot teach new suggestions. */ }
            if (counts.Values.All(n => n >= 300)) break;
        }
        // Read immutable originals only after closing the streaming query.
        foreach (var sample in historical.GroupBy(s => s.Bundle))
        {
            var original = await db.DocumentReviews.AsNoTracking()
                .Where(r => r.Id == sample.Key).Select(r => r.OriginalExtraction).FirstOrDefaultAsync();
            if (original == null) continue;
            try
            {
                var extraction = Serialization.Read<OcrResult>(original);
                foreach (var receipt in sample)
                    examples.AddRange(ConfirmedExamples(extraction,
                        Serialization.Read<List<SourceRegion>>(receipt.Regions), receipt.Expense, masters));
            }
            catch (Exception) { /* Unreadable legacy evidence cannot teach. */ }
        }
        return Suggest(result, examples);
    }
}
