using Microsoft.EntityFrameworkCore;

namespace Decont;

/// <summary>
/// Privacy-preserving supplier learning from explicitly selected and then verified source regions.
/// No model training, document export, new DB tables, or automatic financial confirmation.
/// </summary>
public static class SupplierOcrLearning
{
    public record Example(string Cui, Guid Bundle, string Field, SourceBox Box, string? LayoutId = null);

    private static string Cui(string? value) => Rules.Cui(value);

    public static bool MatchesVerifiedValue(ExpenseData expense, string key, OcrField field)
    {
        if (string.IsNullOrWhiteSpace(field.Value))
            return false;
        if (key == "amount")
            return ReceiptParser.Number(field.Value) == expense.Amount;
        var final = key switch
        {
            "supplier" => expense.Supplier,
            "cui" => expense.Cui,
            "invoice" => expense.Invoice,
            "date" => expense.Date,
            "currency" => expense.Currency,
            "description" => expense.Description,
            _ => null,
        };
        return final != null &&
            (key == "cui"
                ? Cui(final) == Cui(field.Value)
                : string.Equals(final.Trim(), field.Value.Trim(), StringComparison.OrdinalIgnoreCase));
    }

    private static bool Similar(SourceBox a, SourceBox b) =>
        Math.Abs(a.X - b.X) <= .08m
        && Math.Abs(a.Y - b.Y) <= .08m
        && Math.Abs(a.Width - b.Width) <= .12m
        && Math.Abs(a.Height - b.Height) <= .12m;

    public static OcrResult Suggest(OcrResult result, IEnumerable<Example> examples)
    {
        var mode = InvoiceLearningScope.ReadMode();
        if (mode == InvoiceLearningScope.Mode.Off) return SuggestCore(result, examples, false);
        // The public pure overload has no authorized original-history evidence.
        // Do not let raw examples bypass the strict read gate.
        if (mode == InvoiceLearningScope.Mode.On) return result;
        var legacy = SuggestCore(result, examples, false);
        InvoiceLearningScope.Observe(result, legacy, result, "geometry");
        return legacy;
    }

    static OcrResult SuggestCore(OcrResult result, IEnumerable<Example> examples, bool invoiceOnly)
    {
        var history = examples
            .Where(e => OcrFieldSelection.Fields.Contains(e.Field) && e.Box.Width > 0 && e.Box.Height > 0)
            .ToList();
        if (history.Count == 0)
            return result;
        var candidates = result.Candidates.Select(candidate =>
        {
            if (invoiceOnly && !InvoiceLearningScope.Eligible(result, candidate))
                return candidate;
            var cui = Cui(candidate.Fields.GetValueOrDefault("cui")?.Value);
            if (cui.Length == 0 || !Rules.ValidCui(cui))
                return candidate;
            var matched = history.Where(e => Cui(e.Cui) == cui).ToList();
            if (matched.Count == 0)
                return candidate;
            var fields = new Dictionary<string, OcrField>(candidate.Fields);
            var warnings = new List<string>(candidate.Warnings);
            foreach (var group in matched.GroupBy(x => x.Field))
            {
                if (fields.ContainsKey(group.Key))
                    continue; // Never silently override an existing/ambiguous OCR result.
                var page = result.Pages.FirstOrDefault(p =>
                    candidate.Pages.Contains(p.Number) && p.Words != null && p.Words.Count > 0);
                if (page == null) continue;
                var regions = candidate.Regions ?? candidate.Pages.Select(n => new SourceRegion(n)).ToList();
                if (result.Candidates.Count(other => other != candidate
                        && other.Pages.Contains(page.Number)) > 0
                    && regions.Any(r => r.Page == page.Number && r.X == 0
                        && r.Y == 0 && r.Width == 1 && r.Height == 1))
                    continue;

                // Keep independently managed versions separate. Before a supplier
                // is curated, cluster verified geometry instead of rejecting all
                // templates when the supplier changes its till or branch layout.
                var layouts = new List<List<Example>>();
                foreach (var version in group.GroupBy(x => x.LayoutId ?? "implicit"))
                {
                    var samples = version.DistinctBy(x => x.Bundle).ToList();
                    if (version.Key != "implicit")
                    {
                        layouts.Add(samples);
                        continue;
                    }
                    foreach (var seed in samples)
                    {
                        var matching = samples.Where(x => Similar(x.Box, seed.Box)).ToList();
                        if (matching.Count < 2) continue;
                        var key = string.Join(",", matching.Select(x => x.Bundle).Order());
                        if (!layouts.Any(l => string.Join(",", l.Select(x => x.Bundle).Order()) == key))
                            layouts.Add(matching);
                    }
                }
                var proposals = new List<(string Value, OcrField Field, int Support)>();
                foreach (var samples in layouts)
                {
                    if (samples.Count < 2 || !samples.All(x => Similar(x.Box, samples[0].Box)))
                        continue;
                    var template = samples[0].Box;
                    var words = page.Words!
                        .Where(w =>
                        {
                            var x = w.Box.X + w.Box.Width / 2;
                            var y = w.Box.Y + w.Box.Height / 2;
                            return regions.Any(r => r.Page == page.Number
                                    && x >= r.X && x <= r.X + r.Width
                                    && y >= r.Y && y <= r.Y + r.Height)
                                && x >= Math.Max(0, template.X - .02m)
                                && x <= Math.Min(1, template.X + template.Width + .02m)
                                && y >= Math.Max(0, template.Y - .02m)
                                && y <= Math.Min(1, template.Y + template.Height + .02m);
                        }).OrderBy(w => w.Box.Y).ThenBy(w => w.Box.X).ToList();
                    if (words.Count == 0) continue;
                    var evidence = string.Join(" ", words.Select(w => w.Text));
                    var suggestion = OcrFieldSelection.Extract(group.Key, evidence);
                    if (suggestion == null) continue;
                    var left = words.Min(w => w.Box.X);
                    var top = words.Min(w => w.Box.Y);
                    var actualBox = new SourceBox(
                        left, top,
                        words.Max(w => w.Box.X + w.Box.Width) - left,
                        words.Max(w => w.Box.Y + w.Box.Height) - top);
                    proposals.Add((suggestion, new OcrField(
                        suggestion, page.Number, evidence, "ReviewRequired", null,
                        actualBox, evidence, "SupplierTemplate"), samples.Count));
                }
                if (proposals.Select(p => p.Value).Distinct(StringComparer.OrdinalIgnoreCase).Count() > 1)
                {
                    warnings.Add("SUPPLIER_LAYOUT_AMBIGUOUS: Șabloanele furnizorului sugerează valori diferite. Confirmă manual pe original. / Supplier layouts suggest different values. Review the original.");
                    continue;
                }
                if (proposals.Count == 0) continue;
                fields[group.Key] = proposals.OrderByDescending(p => p.Support).First().Field;
                warnings.Add(
                    "SUPPLIER_HINT: Propunere din bonuri confirmate ale aceluiași furnizor. Verifică originalul; nu reprezintă o confirmare. / Suggested from verified receipts of the same supplier. Check the original; this is not confirmed."
                );
            }
            return candidate with { Fields = fields, Warnings = warnings };
        }).ToList();
        return result with { Candidates = candidates };
    }

    public static async Task<OcrResult> Suggest(Db db, OcrResult result)
    {
        using var timing = OcrTiming.Measure(OcrTiming.Stage.SupplierGeometry);
        var mode = InvoiceLearningScope.ReadMode();
        if (mode == InvoiceLearningScope.Mode.Off) return await SuggestLegacy(db, result);
        var legacy = mode == InvoiceLearningScope.Mode.Shadow ? await SuggestLegacy(db, result) : result;
        OcrResult filtered;
        try { filtered = await SuggestInvoices(db, result); }
        catch (Exception) { InvoiceLearningScope.ReadFailure("geometry"); filtered = result; }
        if (mode == InvoiceLearningScope.Mode.On) return filtered;
        InvoiceLearningScope.Observe(result, legacy, filtered, "geometry");
        return legacy;
    }

    static async Task<OcrResult> SuggestLegacy(Db db, OcrResult result)
    {
        if (!result.Candidates.Any(c => !string.IsNullOrWhiteSpace(c.Fields.GetValueOrDefault("cui")?.Value)))
            return result;
        // Select verified history by vendor before bounding any result set.
        // A global Take(300) silently forgets rare suppliers. The persisted
        // corrected expense is JSON, so on legacy schemas the fiscal identifier
        // cannot be indexed here: query vendor-specific batches in bounded pages
        // instead of imposing a global 300-row cutoff. A normalized indexed
        // supplier identity is still recommended for high-volume installations.
        var detected = result.Candidates
            .Select(c => Cui(c.Fields.GetValueOrDefault("cui")?.Value))
            .Where(c => c.Length > 0 && Rules.ValidCui(c))
            .ToHashSet(StringComparer.Ordinal);
        if (detected.Count == 0)
            return result;
        var managed = SupplierOcrTemplates.Latest(await SupplierOcrTemplates.Versions(db))
            .Where(v => detected.Contains(v.Cui)).ToList();
        var curatedVendors = managed.Select(v => v.Cui).ToHashSet(StringComparer.Ordinal);
        List<Example> examples = managed.Where(v => v.Enabled)
            .SelectMany(v => v.Examples.Select(e => e with { LayoutId = v.LayoutId }))
            .ToList();
        // Once a supplier's layouts are managed, disabled versions cannot
        // reappear through implicit learning from the same historical receipts.
        var implicitVendors = detected.Except(curatedVendors).ToHashSet(StringComparer.Ordinal);
        if (implicitVendors.Count == 0)
            return SuggestCore(result, examples, false);
        var verified = OcrAccess.TrainingGroups(db)
            .OrderByDescending(g => g.VerifiedAt)
            .Select(g => new { g.BundleId, g.Regions, g.Fields, g.CorrectedExpense,
                Hash=db.ReportAttachments.Where(a=>a.Id==g.BundleId).Select(a=>a.Hash).FirstOrDefault() })
            .AsAsyncEnumerable();
        var perVendorCounts = implicitVendors.ToDictionary(c => c, _ => 0, StringComparer.Ordinal);
        var sourceHashes=new Dictionary<string,Guid>(StringComparer.Ordinal);
        var sampled=new HashSet<(Guid Source,string Regions)>();
        await foreach (var item in verified)
        {
            try
            {
                var expense = Serialization.Read<ExpenseData>(item.CorrectedExpense!);
                var cui = Cui(expense.Cui);
                if (!implicitVendors.Contains(cui) || perVendorCounts[cui] >= 300)
                    continue;
                var evidenceBundle=item.BundleId;
                if(!string.IsNullOrWhiteSpace(item.Hash))
                {
                    sourceHashes.TryAdd(item.Hash,item.BundleId);
                    evidenceBundle=sourceHashes[item.Hash];
                }
                if(!sampled.Add((evidenceBundle,item.Regions))) continue;
                perVendorCounts[cui]++;
                var fields = Serialization.Read<Dictionary<string, OcrField>>(item.Fields);
                foreach (var (key, field) in fields)
                    if (field.Source == "HumanSelected" && field.Box != null
                        && MatchesVerifiedValue(expense, key, field))
                        examples.Add(new(cui, evidenceBundle, key, field.Box));
            }
            catch (Exception)
            {
                // Invalid legacy rows are ignored, never used to train.
            }
            if (perVendorCounts.Values.All(n => n >= 300))
                break;
        }
        return SuggestCore(result, examples, false);
    }

    static async Task<OcrResult> SuggestInvoices(Db db, OcrResult result)
    {
        var detected = result.Candidates.Where(c => InvoiceLearningScope.Eligible(result, c))
            .Select(c => Cui(c.Fields.GetValueOrDefault("cui")?.Value)).ToHashSet(StringComparer.Ordinal);
        if (detected.Count == 0) return result;

        var managed = SupplierOcrTemplates.Latest(await SupplierOcrTemplates.Versions(db))
            .Where(v => detected.Contains(v.Cui)).ToList();
        var curated = managed.Select(v => v.Cui).ToHashSet(StringComparer.Ordinal);
        var implicitVendors = detected.Except(curated).ToHashSet(StringComparer.Ordinal);
        // A managed layout is not evidence that its stored samples are invoices.
        // Re-prove each exact source/field/box from authorized verified history.
        var wanted = managed.Where(v => v.Enabled)
            .SelectMany(v => v.Examples.Where(e => Cui(e.Cui) == v.Cui)
                .Select(e => e with { LayoutId = v.LayoutId }))
            .GroupBy(e => e.Bundle).ToDictionary(g => g.Key, g => g.ToList());
        if (implicitVendors.Count == 0 && wanted.Count == 0) return result;

        var training = OcrAccess.TrainingGroups(db);
        if (implicitVendors.Count == 0)
        {
            var bundleIds = wanted.Keys.ToList();
            training = training.Where(g => bundleIds.Contains(g.BundleId));
        }
        var verified = training.OrderByDescending(g => g.VerifiedAt)
            .Select(g => new { g.BundleId, g.Regions, g.Fields, g.CorrectedExpense,
                Original = db.DocumentReviews.Where(r => r.Id == g.BundleId).Select(r => r.OriginalExtraction).FirstOrDefault(),
                Hash = db.ReportAttachments.Where(a => a.Id == g.BundleId).Select(a => a.Hash).FirstOrDefault() })
            .AsAsyncEnumerable();
        var counts = implicitVendors.ToDictionary(c => c, _ => 0, StringComparer.Ordinal);
        var sourceHashes = new Dictionary<string, Guid>(StringComparer.Ordinal);
        var sampled = new HashSet<(Guid Source, string Regions)>();
        List<Example> examples = [];
        await foreach (var item in verified)
        {
            try
            {
                var expense = Serialization.Read<ExpenseData>(item.CorrectedExpense!);
                var cui = Cui(expense.Cui);
                if (!detected.Contains(cui)) continue;
                bool implicitSample = counts.TryGetValue(cui, out var count) && count < 300;
                bool managedSample = wanted.TryGetValue(item.BundleId, out var requested);
                if (!implicitSample && !managedSample) continue;
                if (!InvoiceLearningScope.HistoricalEligible(item.Original, item.Regions, expense))
                    continue;

                var fields = Serialization.Read<Dictionary<string, OcrField>>(item.Fields);
                var evidenceBundle = item.BundleId;
                if (!string.IsNullOrWhiteSpace(item.Hash))
                {
                    sourceHashes.TryAdd(item.Hash, item.BundleId);
                    evidenceBundle = sourceHashes[item.Hash];
                }
                if (!sampled.Add((evidenceBundle, item.Regions))) continue;
                if (implicitSample) counts[cui]++;
                foreach (var (key, field) in fields)
                {
                    if (!OcrFieldSelection.Fields.Contains(key) || field.Source != "HumanSelected"
                        || field.Box is not SourceBox box || !SupplierOcrTemplates.ValidBox(box)
                        || !MatchesVerifiedValue(expense, key, field)) continue;
                    if (implicitSample) examples.Add(new(cui, evidenceBundle, key, box));
                    if (managedSample)
                        foreach (var e in requested!.Where(e => Cui(e.Cui) == cui && e.Field == key && e.Box == box))
                            examples.Add(e with { Bundle = evidenceBundle });
                }
            }
            catch (Exception) { /* Unproven legacy originals cannot supply examples. */ }
            if (wanted.Count == 0 && counts.Values.All(n => n >= 300)) break;
        }
        return SuggestCore(result, examples, true);
    }

}


// Shared read-time eligibility gate. No persisted provenance flags, schema
// changes, new OCR requests, financial confirmation or training writes.
internal static class InvoiceLearningScope
{
    internal enum Mode { Off, Shadow, On }
    static int invalidReported;
    static readonly System.Text.RegularExpressions.Regex SellerHeading = new(
        @"^\s*(?:FURNIZOR|EMITENT|V[ÂA]NZ[ĂA]TOR|SUPPLIER|SELLER)\b",
        System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.CultureInvariant);
    static readonly System.Text.RegularExpressions.Regex BuyerMarker = new(
        @"\b(?:CLIENT|BENEFICIAR|CUMP[ĂA]R[ĂA]TOR|CUSTOMER|BUYER)\b",
        System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.CultureInvariant);
    const string Seller = @"(?:FURNIZOR|EMITENT|V[ÂA]NZ[ĂA]TOR|SUPPLIER|SELLER)";
    const string Label = @"(?:CUI|CIF|C\.U\.I\.?|C\.I\.F\.?|COD FISCAL|VAT ID|COD (?:DE )?IDENTIFICARE FISCAL[ĂA]|COD (?:DE )?[ÎI]NREG(?:ISTRARE|\.?)? FISCAL[ĂA]|COD (?:DE )?PL[ĂA]TITOR TVA)";
    static readonly System.Text.RegularExpressions.Regex FiscalId = new(
        @"^\s*(?:(?<seller>" + Seller + @")\s*[:=-]?\s*)?" + Label
        + @"(?:\s+(?<seller>" + Seller + @"))?\s*[:#=-]?\s*(?<id>(?:R[O0]\s*)?[0-9]+)(?![\p{L}\d.,/-])\s*$",
        System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.CultureInvariant);

    internal static Mode ReadMode()
    {
        var value = OcrRuntimeSettings.Current ?? Environment.GetEnvironmentVariable("Ocr__InvoiceOnlySupplierLearning");
        if (value == "shadow") return Mode.Shadow;
        if (value == "on") return Mode.On;
        if (value is not (null or "" or "off") && Interlocked.Exchange(ref invalidReported, 1) == 0)
            Emit(new { @event = "ocr_invoice_learning_configuration", schemaVersion = 1,
                code = "INVALID_INVOICE_LEARNING_MODE" });
        return Mode.Off;
    }

    static void Emit(object record)
    {
        try { Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(record)); }
        catch (Exception) { /* Diagnostics cannot change extraction. */ }
    }

    static List<SourceRegion> Regions(OcrCandidate candidate) =>
        candidate.Regions ?? candidate.Pages.Select(p => new SourceRegion(p)).ToList();

    static bool ValidRegion(SourceRegion r) => r.Page > 0 && r.X >= 0 && r.Y >= 0
        && r.Width > 0 && r.Height > 0 && r.X + r.Width <= 1 && r.Y + r.Height <= 1;

    // Require trustworthy retained region text, not the public documentType
    // field or the absence of a fiscal-receipt marker.
    static List<OcrTextLine> RegionLines(OcrResult result, OcrCandidate candidate)
    {
        var regions = Regions(candidate);
        if (regions.Count == 0 || regions.Any(r => !ValidRegion(r))
            || regions.GroupBy(r => r.Page).Any(g => g.Count() != 1)
            || !regions.Select(r => r.Page).Order().SequenceEqual(candidate.Pages.Distinct().Order()))
            return [];
        if (candidate.Warnings.Any(w => w.StartsWith("BOUNDARY_REVIEW:", StringComparison.Ordinal)
            || w.StartsWith("AMBIGUOUS_BOUNDARY:", StringComparison.Ordinal)
            || w.StartsWith("MULTIPLE_SECTIONS_SINGLE:", StringComparison.Ordinal)))
            return [];
        if (result.Candidates.Any(other => other.Id != candidate.Id
            && Regions(other).Any(a => regions.Any(b => OcrReviews.Overlap(a, b)))))
            return [];
        foreach (var region in regions)
        {
            var pages = result.Pages.Where(p => p.Number == region.Page).ToList();
            if (pages.Count != 1) return [];
            var page = pages[0];
            if (page.Error != null || page.FailureReason != null || page.BoundaryReview)
                return [];
            bool whole = region.X == 0 && region.Y == 0 && region.Width == 1 && region.Height == 1;
            if (whole && page.DetectedRegions is { Count: > 1 }) return [];
        }
        var lines = OcrTextSelection.Lines(result, regions);
        if (lines.Count >= 2000 || regions.Any(r => !lines.Any(l => l.Page == r.Page)))
            return [];
        return lines;
    }

    static ReceiptParser.DocumentClass Classify(IReadOnlyList<OcrTextLine> lines) =>
        lines.Count == 0 ? ReceiptParser.DocumentClass.Unknown :
            ReceiptParser.ClassifyDocument(string.Join("\n", lines.Select(l => l.Text))).Kind;

    internal static ReceiptParser.DocumentClass Kind(OcrResult result, OcrCandidate candidate)
    {
        try { return Classify(RegionLines(result, candidate)); }
        catch (Exception) { return ReceiptParser.DocumentClass.Unknown; }
    }

    // Only positive, printed seller evidence is sufficient to activate learning.
    // A heading may govern a short local block on the SAME page; a mixed buyer
    // and seller heading, missing coordinates or competing IDs is not guessed.
    static bool PrintedSellerId(IReadOnlyList<OcrTextLine> lines, string cui)
    {
        var sellerIds = new HashSet<string>(StringComparer.Ordinal);
        int page = -1, sellerUntil = -1;
        for (int i = 0; i < lines.Count; i++)
        {
            var line = lines[i];
            if (line.Page != page) { sellerUntil = -1; page = line.Page; }
            if (BuyerMarker.IsMatch(line.Text))
            {
                sellerUntil = -1;
                continue;
            }
            if (SellerHeading.IsMatch(line.Text)) sellerUntil = i + 8;
            var match = FiscalId.Match(line.Text);
            if (!match.Success || (!match.Groups["seller"].Success && i > sellerUntil))
                continue;
            var printed = Rules.OcrReceiptCui(match.Groups["id"].Value);
            if (printed == null) return false;
            sellerIds.Add(Rules.Cui(printed));
        }
        return sellerIds.Count == 1 && sellerIds.Contains(cui);
    }

    internal static bool Eligible(OcrResult result, OcrCandidate candidate)
    {
        try
        {
            var field = candidate.Fields.GetValueOrDefault("cui");
            var cui = Rules.Cui(field?.Value);
            if (field == null || field.State != "ReviewRequired" || !Rules.ValidCui(cui)
                || candidate.Fields.GetValueOrDefault("country")?.Value is string country && country != "RO")
                return false;
            if (candidate.Warnings.Any(w => w.StartsWith("CUI_OCR_CONFLICT:", StringComparison.Ordinal)
                || w.StartsWith("CUI_OCR_NEAR_COMPANY:", StringComparison.Ordinal)
                || w.StartsWith("CUI_OCR_CHECKSUM:", StringComparison.Ordinal)))
                return false;
            var lines = RegionLines(result, candidate);
            return Classify(lines) == ReceiptParser.DocumentClass.Invoice && PrintedSellerId(lines, cui);
        }
        catch (Exception) { return false; }
    }

    internal static bool FinalInvoice(ExpenseData expense) =>
        expense.Country == "RO" && (expense.DocumentType is "Invoice" or "InvoiceWithCui" or "InvoiceWithoutCui")
        && Rules.ValidCui(expense.Cui);

    internal static bool HistoricalEligible(OcrResult original, IReadOnlyList<SourceRegion> regions, ExpenseData expense)
    {
        if (!FinalInvoice(expense) || regions.Count == 0) return false;
        try
        {
            var matched = original.Candidates.Where(c =>
            {
                var saved = Regions(c);
                return saved.Count == regions.Count && saved.All(regions.Contains)
                    && regions.All(saved.Contains);
            }).ToList();
            return matched.Count == 1
                && Rules.Cui(matched[0].Fields.GetValueOrDefault("cui")?.Value) == Rules.Cui(expense.Cui)
                && Eligible(original, matched[0]);
        }
        catch (Exception) { return false; }
    }

    internal static bool HistoricalEligible(string? original, string regions, ExpenseData expense)
    {
        if (string.IsNullOrWhiteSpace(original) || !FinalInvoice(expense)) return false;
        try
        {
            return HistoricalEligible(Serialization.Read<OcrResult>(original),
                Serialization.Read<List<SourceRegion>>(regions), expense);
        }
        catch (Exception) { return false; }
    }

    // Count only actual supplier-specific legacy proposals which the filtered
    // result would suppress/change. Return legacy unchanged in shadow.
    internal static void Observe(OcrResult input, OcrResult legacy, OcrResult filtered, string mechanism)
    {
        try
        {
            string source = mechanism == "geometry" ? "SupplierTemplate" : "SupplierTextTemplate";
            foreach (var group in input.Candidates.GroupBy(c => Kind(input, c)))
            {
                int proposals = 0, suppressed = 0;
                foreach (var candidate in group)
                {
                    var before = legacy.Candidates.FirstOrDefault(c => c.Id == candidate.Id);
                    var after = filtered.Candidates.FirstOrDefault(c => c.Id == candidate.Id);
                    if (before == null) continue;
                    foreach (var (key, field) in before.Fields)
                    {
                        if (field.Source != source || Equals(candidate.Fields.GetValueOrDefault(key), field))
                            continue;
                        proposals++;
                        if (!Equals(after?.Fields.GetValueOrDefault(key), field)) suppressed++;
                    }
                }
                Emit(new { @event = "ocr_invoice_learning", schemaVersion = 1, mode = "shadow",
                    mechanism, kind = group.Key.ToString(), candidates = group.Count(),
                    legacyProposals = proposals, suppressed });
            }
        }
        catch (Exception) { /* Shadow never changes the legacy result. */ }
    }

    internal static void ReadFailure(string mechanism) => Emit(new {
        @event = "ocr_invoice_learning_diagnostic", schemaVersion = 1, mechanism,
        code = "INVOICE_EVIDENCE_UNAVAILABLE" });
}
