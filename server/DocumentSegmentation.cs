using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace Decont;

public static class DocumentSegmentation
{
    // XY-cut: find whitespace gutters in original normalized coordinates,
    // recurse through both axes, and accept a split only if each resulting
    // panel has independent fiscal/document evidence.
    static readonly Regex TotalMarker = new(
        @"(?im)^\s*(?:TOTAL(?:\s+(?:DE\s+PLAT[ĂA]|GENERAL))?|GRAND\s+TOTAL|AMOUNT\s+DUE|SUMA\s+(?:ACHITAT[ĂA]|DE\s+PLAT[ĂA]))\s*[:=]?\s*(?:RON\s+|LEI\s+|EUR\s+)?[-+]?\d");
    static readonly Regex FiscalMarker = new(
        @"(?im)\b(?:BON\s+FISCAL|FACTUR[ĂA]|INVOICE)\b");
    static readonly Regex IdentityMarker = new(
        @"(?im)\b(?:C\s*\.?\s*U\s*\.?\s*I\s*\.?|C\s*\.?\s*I\s*\.?\s*F\s*\.?|COD\s+FISCAL|VAT\s+ID|RO\s*\d{2,})\b");
    static readonly Regex DateMarker = new(
        @"\b(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}-\d{1,2}-\d{1,2})\b");

    static bool IndependentDocument(string text) => TotalMarker.IsMatch(text) &&
        (FiscalMarker.IsMatch(text) || IdentityMarker.IsMatch(text) && DateMarker.IsMatch(text));

    // The full-page pilot never changes the legacy panel parser or discards
    // auxiliary evidence. Incomplete/mixed pages use recursive recognition.
    static readonly Regex FastMultipleAuxiliary = new(
        @"(?i)\b(?:BON\s+NEFISCAL|SOLICITA[TȚ]I\s+BONUL\s+FISCAL|PRE[\s-]?BON|[IÎ]N[SȘ]TIIN[TȚ]ARE\s+DE\s+PLAT[ĂA]|PAYMENT\s+NOTICE|POS\s+SLIP|SLIP\s+POS|TRANZAC[TȚ]IE\s+APROBAT[ĂA]|CARDHOLDER\s+COPY|COPIE\s+CLIENT|ANEX[ĂA]\s+(?:LA\s+)?FACTUR)\b",
        RegexOptions.CultureInvariant);

    public static bool CanUseFastMultiple(OcrPage page, OcrResult parsed)
    {
        if (page.Error != null || page.FailureReason != null || page.BoundaryReview
            || page.RecognitionRotation != 0 || page.Region != null || page.Method != "ImageOcr"
            || page.Words == null || page.Words.Count < 20 || FastMultipleAuxiliary.IsMatch(page.Text))
            return false;
        if (page.Words.Any(w => w.Box.Width <= 0 || w.Box.Height <= 0 || w.Box.X < 0 || w.Box.Y < 0
            || w.Box.X + w.Box.Width > 1 || w.Box.Y + w.Box.Height > 1))
            return false;
        var meaningful = page.Words.Where(w => w.Text.Any(char.IsLetterOrDigit)).ToList();
        if (meaningful.Count < 20 || meaningful.Count(w => w.Confidence is >= .85m and <= 1m) * 5 < meaningful.Count * 4)
            return false;

        var panels = Panels(page);
        var candidates = parsed.Candidates;
        if (panels.Count < 2 || panels.Count != candidates.Count
            || TextSections(page.Text).Count > candidates.Count
            || (page.DetectedRegions is { Count: > 1 } detected && detected.Count != candidates.Count)
            || parsed.UnassignedPages is { Length: > 0 } || panels.Any(p => p.Region == null || FastMultipleAuxiliary.IsMatch(p.Text)))
            return false;
        var regions = panels.Select(p => p.Region!).ToList();
        for (int i = 0; i < regions.Count; i++)
            for (int j = i + 1; j < regions.Count; j++)
                if (OcrReviews.Overlap(regions[i], regions[j])) return false;
        // Every word must belong to exactly one candidate panel. Do not lose
        // a prebill, slip, column or ambiguous gutter while seeking speed.
        if (page.Words.Any(w => regions.Count(r =>
            w.Box.X + w.Box.Width / 2 >= r.X && w.Box.X + w.Box.Width / 2 < r.X + r.Width
            && w.Box.Y + w.Box.Height / 2 >= r.Y && w.Box.Y + w.Box.Height / 2 < r.Y + r.Height) != 1))
            return false;

        static bool Usable(OcrField? f) => f is { State: "ReviewRequired", Confidence: >= .85m and <= 1m, Box: not null }
            && !string.IsNullOrWhiteSpace(f.Value);
        foreach (var panel in panels)
        {
            if (!IndependentDocument(panel.Text)) return false;
            var matching = candidates.Where(c => c.Pages.SequenceEqual(new[] { page.Number })
                && c.Regions is { Count: 1 } && c.Regions[0] == panel.Region).ToList();
            if (matching.Count != 1) return false;
            var candidate = matching[0];
            if (candidate.Fields.GetValueOrDefault("documentType")?.Value != "Receipt"
                || candidate.Fields.Values.Any(f => f.State == "Ambiguous")
                || candidate.Warnings.Any(w => w.StartsWith("BOUNDARY_REVIEW:", StringComparison.Ordinal)
                    || w.StartsWith("AMBIGUOUS_BOUNDARY:", StringComparison.Ordinal)
                    || w.StartsWith("ORIENTATION_REVIEW:", StringComparison.Ordinal)
                    || w.StartsWith("VAT_UNCERTAIN:", StringComparison.Ordinal)
                    || w.StartsWith("CUI_OCR_", StringComparison.Ordinal)
                    || w.StartsWith("OCR_XCHECK_", StringComparison.Ordinal)))
                return false;
            // Do not accept the faster route on the basis of count alone.
            foreach (var key in new[] { "documentType", "invoice", "supplier", "cui", "date", "amount", "currency" })
                if (!Usable(candidate.Fields.GetValueOrDefault(key))) return false;
            if (!Rules.ValidCui(candidate.Fields["cui"].Value!)
                || !DateOnly.TryParseExact(candidate.Fields["date"].Value, "yyyy-MM-dd",
                    CultureInfo.InvariantCulture, DateTimeStyles.None, out _)
                || ReceiptParser.Number(candidate.Fields["amount"].Value!) is not decimal gross || gross < 0)
                return false;
            if (Regex.IsMatch(panel.Text, @"(?i)\b(?:TVA|VAT|TAX)\b") && candidate.Taxes.Count == 0)
                return false;
            if (candidate.Taxes.Count > 0 &&
                (candidate.Taxes.Any(t => t.Box == null || t.Confidence is not (>= .85m and <= 1m))
                    || candidate.Taxes.Select(t => t.Rate).Distinct().Count() != candidate.Taxes.Count
                    || Math.Abs(candidate.Taxes.Sum(t => t.Base + t.Vat) - gross) > .03m))
                return false;
        }
        return true;
    }

    public static List<OcrPage> Panels(OcrPage page)
    {
        if (page.Region != null || page.Words == null || page.Words.Count < 8)
            return [page];
        if (page.DetectedRegions is { Count: > 1 } detected)
        {
            var proposed = detected.Select(region => (Region: region, Words: page.Words.Where(w =>
                w.Box.X + w.Box.Width / 2 >= region.X && w.Box.X + w.Box.Width / 2 < region.X + region.Width
                && w.Box.Y + w.Box.Height / 2 >= region.Y && w.Box.Y + w.Box.Height / 2 < region.Y + region.Height).ToList())).ToList();
            if (proposed.Sum(p => p.Words.Count) == page.Words.Count
                && proposed.All(p => IndependentDocument(Layout(p.Words).Text)))
                return proposed.Select(p => {
                    var ordered = Layout(p.Words);
                    return page with { Text = ordered.Text, Words = ordered.Words, Region = p.Region };
                }).ToList();
        }
        var budget = 100;
        var panels = Split(page.Words, new SourceRegion(page.Number), 0);
        return panels.Count > 1 ? panels.Select(p =>
        {
            var ordered = Layout(p.Words);
            return page with { Text = ordered.Text, Words = ordered.Words, Region = p.Region };
        }).ToList() : [page];

        List<(SourceRegion Region, List<OcrWord> Words)> Split(List<OcrWord> words, SourceRegion region, int depth)
        {
            if (depth >= 6 || budget-- <= 0 || words.Count < 8)
                return [(region, words)];
            var options = new List<(bool Vertical, decimal Cut, decimal Score)>();
            foreach (var vertical in new[] { true, false })
            {
                decimal Start(OcrWord w) => vertical ? w.Box.X : w.Box.Y;
                decimal End(OcrWord w) => Start(w) + (vertical ? w.Box.Width : w.Box.Height);
                var sorted = words.OrderBy(Start).ToList();
                var right = End(sorted[0]);
                var extent = vertical ? region.Width : region.Height;
                var origin = vertical ? region.X : region.Y;
                foreach (var word in sorted.Skip(1))
                {
                    var gap = Start(word) - right;
                    var cut = (Start(word) + right) / 2;
                    if (gap >= extent * (vertical ? .008m : .018m)
                        && cut - origin >= extent * .065m && origin + extent - cut >= extent * .065m)
                        options.Add((vertical, cut, gap / extent + (vertical ? .015m : 0)));
                    right = Math.Max(right, End(word));
                }
            }
            foreach (var option in options.OrderByDescending(x => x.Score).Take(20))
            {
                var cut = option.Cut;
                var left = words.Where(w => option.Vertical ? w.Box.X + w.Box.Width <= cut : w.Box.Y + w.Box.Height <= cut).ToList();
                var right = words.Where(w => option.Vertical ? w.Box.X >= cut : w.Box.Y >= cut).ToList();
                if (left.Count < 4 || right.Count < 4 || left.Count + right.Count != words.Count) continue;
                if (!IndependentDocument(Layout(left).Text) || !IndependentDocument(Layout(right).Text)) continue;
                var first = option.Vertical ? region with { Width = cut - region.X } : region with { Height = cut - region.Y };
                var second = option.Vertical
                    ? region with { X = cut, Width = region.X + region.Width - cut }
                    : region with { Y = cut, Height = region.Y + region.Height - cut };
                return Split(left, first, depth + 1).Concat(Split(right, second, depth + 1)).ToList();
            }
            return [(region, words)];
        }
    }

    // Keep word order identical to reconstructed text, including edge tokens.
    internal static (string Text, List<OcrWord> Words) Layout(List<OcrWord> words)
    {
        List<List<OcrWord>> lines = [];
        foreach (var word in words.OrderBy(w => w.Box.Y).ThenBy(w => w.Box.X))
        {
            if (lines.Count == 0 || Math.Abs(lines[^1][0].Box.Y - word.Box.Y) > Math.Max(.004m, word.Box.Height / 2))
                lines.Add([]);
            lines[^1].Add(word);
        }
        var ordered = lines.Select(line => line.OrderBy(w => w.Box.X).ToList()).ToList();
        return (string.Join("\n", ordered.Select(line => string.Join(" ", line.Select(w => w.Text)))),
            ordered.SelectMany(line => line).ToList());
    }

    // BON FISCAL is often printed as a footer, not a header.
    public static List<string> TextSections(string text)
    {
        var lines = text.Split('\n');
        var markers = Enumerable.Range(0, lines.Length).Where(i =>
            Regex.IsMatch(lines[i], @"(?i)^\s*(?:BON\s+FISCAL|FACTUR[ĂA]\s+(?:FISCAL[ĂA]|NR)|INVOICE\s+(?:NO|NUMBER))\b")).ToList();
        if (markers.Count == 0) return [text];
        var first = markers[0];
        var firstIsFooter = Regex.IsMatch(lines[first], @"(?i)^\s*BON\s+FISCAL\s*$")
            && TotalMarker.IsMatch(string.Join("\n", lines.Take(first)));
        var cuts = new List<int> { 0 };
        if (firstIsFooter)
        {
            foreach (var marker in markers)
                if (marker + 1 < lines.Length && TotalMarker.IsMatch(string.Join("\n", lines.Skip(marker + 1))))
                    cuts.Add(marker + 1);
        }
        else
            cuts.AddRange(markers.Skip(1));
        cuts.Add(lines.Length);
        return cuts.Distinct().Order().Zip(cuts.Distinct().Order().Skip(1),
            (start, end) => string.Join("\n", lines.Skip(start).Take(end - start)))
            .Where(s => !string.IsNullOrWhiteSpace(s)).ToList();
    }

    static (int Current, int Total)? Numbering(OcrPage page)
    {
        var m = Regex.Match(page.Text, @"(?i)\b(?:PAGE|PAGIN[ĂA]|PAG\.?)\s*(\d+)\s*(?:OF|DIN|/)\s*(\d+)\b");
        return
            m.Success
            && int.TryParse(m.Groups[1].Value, out var current)
            && int.TryParse(m.Groups[2].Value, out var total)
            ? (current, total)
            : null;
    }

    public static List<SourceRegion> RegionsFor(OcrPage page, int offset, int count, bool multiple)
    {
        if (page.Region != null)
            return [page.Region];
        if (!multiple || page.Words == null)
            return [new(page.Number)];
        var words = page.Words.Skip(offset).Take(count).ToList();
        if (words.Count == 0)
            return [new(page.Number)];
        var x = Math.Max(0, words.Min(w => w.Box.X) - .01m);
        var y = Math.Max(0, words.Min(w => w.Box.Y) - .01m);
        var right = Math.Min(1, words.Max(w => w.Box.X + w.Box.Width) + .01m);
        var bottom = Math.Min(1, words.Max(w => w.Box.Y + w.Box.Height) + .01m);
        return right > x && bottom > y ? [new(page.Number, x, y, right - x, bottom - y)] : [new(page.Number)];
    }

    public static List<OcrCandidate> Group(List<OcrPage> pages, List<OcrCandidate> candidates)
    {
        var result = candidates.ToList();
        foreach (var page in pages.OrderBy(p => p.Number))
        {
            var first = Numbering(page);
            if (first == null || first.Value.Current != 1 || first.Value.Total < 2 || first.Value.Total > 50)
                continue;
            var range = Enumerable.Range(page.Number, first.Value.Total).ToArray();
            var sequence = range.Select(n => pages.SingleOrDefault(p => p.Number == n)).ToList();
            if (sequence.Any(p => p == null))
                continue;
            bool continuous = true;
            for (int i = 0; i < sequence.Count; i++)
            {
                var marker = Numbering(sequence[i]!);
                if (marker == null || marker.Value.Current != i + 1 || marker.Value.Total != first.Value.Total)
                    continuous = false;
            }
            if (!continuous)
                continue;
            var members = result.Where(c => c.Pages.Any(p => range.Contains(p))).OrderBy(c => c.Pages.Min()).ToList();
            if (members.Count == 0 || !members.Any(c => c.Fields.GetValueOrDefault("documentType")?.Value == "Invoice"))
                continue;
            if (range.Any(n => members.Count(c => c.Pages.Contains(n)) > 1))
            {
                foreach (var member in members)
                    member.Warnings.Add(
                        "AMBIGUOUS_BOUNDARY: Pagina conține mai multe documente; unește manual doar paginile aceleiași facturi. / A page contains multiple documents; manually merge only the same invoice pages."
                    );
                continue;
            }
            bool conflict = new[] { "invoice", "cui", "date" }.Any(key =>
                members
                    .Select(c => c.Fields.GetValueOrDefault(key)?.Value)
                    .Where(v => !string.IsNullOrWhiteSpace(v))
                    .Distinct(StringComparer.OrdinalIgnoreCase)
                    .Count() > 1
            );
            if (conflict)
            {
                foreach (var c in members)
                    c.Warnings.Add(
                        "AMBIGUOUS_BOUNDARY: Numerele de pagină coincid, dar datele documentelor diferă. Verifică gruparea. / Page numbering matches but document identifiers differ. Review grouping."
                    );
                continue;
            }
            var fields = new Dictionary<string, OcrField>();
            Dictionary<string, List<OcrField>> alternatives = [];
            foreach (var c in members)
            foreach (var pair in c.Fields)
            {
                if (!alternatives.TryGetValue(pair.Key, out var list))
                    alternatives[pair.Key] = list = [];
                list.Add(pair.Value);
                if (!fields.ContainsKey(pair.Key) || pair.Key == "amount")
                    fields[pair.Key] = pair.Value;
            }
            var taxAlternatives = members.SelectMany(c => c.Taxes).ToList();
            var taxes = taxAlternatives;
            var taxPages = taxes.Select(t => t.Page).Distinct().ToList();
            var warnings = members.SelectMany(c => c.Warnings).Distinct().ToList();
            if (taxPages.Count > 1)
            {
                var last = taxes.Where(t => t.Page == taxPages.Max()).ToList();
                var gross = fields.GetValueOrDefault("amount")?.Value;
                var matchesGross =
                    decimal.TryParse(gross, NumberStyles.Number, CultureInfo.InvariantCulture, out var total)
                    && Math.Abs(last.Sum(t => t.Base + t.Vat) - total) <= .01m;
                var coversRates = taxes.Select(t => t.Rate).Distinct().All(rate => last.Any(t => t.Rate == rate));
                if (matchesGross && coversRates)
                    taxes = last;
                else
                {
                    taxes = [];
                    warnings.Add(
                        "VAT_SUMMARY_REVIEW: Există mai multe defalcări TVA. Copiază sumarul final; valorile originale se păstrează. / Multiple VAT breakdowns require manual review of the final invoice summary; originals are retained."
                    );
                }
            }
            warnings.Add(
                "MULTIPAGE_REVIEW: Grupare propusă pe baza numerotării consecutive a paginilor. Confirmă originalele. / Proposed grouping uses consecutive page numbering. Confirm the originals."
            );
            List<SourceRegion> regions = [];
            foreach (var number in range)
            {
                var found = members
                    .Where(c => c.Pages.Contains(number))
                    .SelectMany(c => c.Regions ?? c.Pages.Select(p => new SourceRegion(p)).ToList())
                    .Where(r => r.Page == number)
                    .Distinct()
                    .ToList();
                regions.AddRange(found.Count > 0 ? found : [new(number)]);
            }
            var hash = SHA256.HashData(
                Encoding.UTF8.GetBytes(
                    "numbered-v1|" + string.Join(",", range) + "|" + string.Join(",", members.Select(c => c.Id))
                )
            );
            var combined = new OcrCandidate(
                new Guid(hash.AsSpan(0, 16)),
                range,
                fields,
                taxes,
                warnings,
                regions,
                "Consecutive printed page numbering; human verification required",
                null,
                alternatives,
                taxAlternatives
            );
            result.RemoveAll(c => members.Contains(c));
            result.Add(combined);
        }
        return result.OrderBy(c => c.Pages.Min()).ThenBy(c => c.Regions?.FirstOrDefault()?.Y ?? 0)
            .ThenBy(c => c.Regions?.FirstOrDefault()?.X ?? 0).ToList();
    }
}
