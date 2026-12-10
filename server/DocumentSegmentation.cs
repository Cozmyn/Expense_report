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

    static bool PreBill(string text) => Regex.IsMatch(text,
        @"(?i)\bINSTIINTARE\s+DE\s+PLATA\b|\bSOLICITATI\s+BONUL\s+FISCAL\b|\bPRE[\s-]?BON\b");

    static bool PaymentSlip(string text) => !FiscalMarker.IsMatch(text) && Regex.IsMatch(text,
        @"(?i)\b(?:TERMINAL|VANZARE|TRANZACTIE\s+APROBATA|AID|TID|MID|RRN|VISA|MASTERCARD)\b");

    static bool FiscalPanel(string text) => IndependentDocument(text) && !PreBill(text) && !PaymentSlip(text);

    // A one-pass full-page OCR read is safe for multiple-receipt intake only
    // when the existing parser can account for every text section. Ambiguous
    // pages are retried through the established recursive OCR path.
    public static bool NeedsRecursiveOcr(OcrPage page, int parsedCandidates)
    {
        if (page.BoundaryReview || parsedCandidates == 0)
            return true;
        var sections = TextSections(page.Text).Count;
        var panels = Panels(page).Count;
        return sections > Math.Max(parsedCandidates, panels);
    }

    public static List<OcrPage> Panels(OcrPage page)
    {
        if (page.Region != null || page.Words == null || page.Words.Count < 8)
            return [page];
        var budget = 100;
        if (page.DetectedRegions is { Count: > 1 } detected)
        {
            var proposed = detected.Select(region => (Region: region, Words: page.Words.Where(w =>
                w.Box.X + w.Box.Width / 2 >= region.X && w.Box.X + w.Box.Width / 2 < region.X + region.Width
                && w.Box.Y + w.Box.Height / 2 >= region.Y && w.Box.Y + w.Box.Height / 2 < region.Y + region.Height).ToList())).ToList();
            if (proposed.Sum(p => p.Words.Count) == page.Words.Count
                && proposed.All(p => IndependentDocument(Layout(p.Words).Text)
                    || PaymentSlip(Layout(p.Words).Text) || PreBill(Layout(p.Words).Text)))
            {
                var refined = proposed.SelectMany(p => Split(p.Words, p.Region, 0)).ToList();
                var fiscal = refined.Where(p => FiscalPanel(Layout(p.Words).Text)).ToList();
                if (fiscal.Count > 0)
                    return fiscal.Select(p => {
                        var ordered = Layout(p.Words);
                        return page with { Text = ordered.Text, Words = ordered.Words, Region = p.Region };
                    }).ToList();
            }
        }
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
                decimal Center(OcrWord w) => option.Vertical ? w.Box.X + w.Box.Width / 2 : w.Box.Y + w.Box.Height / 2;
                // Assign a word crossed by a narrow gutter to the panel that
                // contains its center. Dropping every straddling OCR box made
                // real multi-column receipt pages impossible to refine.
                var left = words.Where(w => Center(w) < cut).ToList();
                var right = words.Where(w => Center(w) >= cut).ToList();
                if (left.Count < 4 || right.Count < 4 || left.Count + right.Count != words.Count) continue;
                var leftText = Layout(left).Text;
                var rightText = Layout(right).Text;
                var keepLeft = FiscalPanel(leftText);
                var keepRight = FiscalPanel(rightText);
                var discardLeft = PreBill(leftText) || PaymentSlip(leftText);
                var discardRight = PreBill(rightText) || PaymentSlip(rightText);
                var evidencedOnBothSides = IndependentDocument(leftText) && IndependentDocument(rightText);
                if (!evidencedOnBothSides && !(keepLeft && keepRight)
                    && !(keepLeft && discardRight) && !(keepRight && discardLeft)) continue;
                var first = option.Vertical ? region with { Width = cut - region.X } : region with { Height = cut - region.Y };
                var second = option.Vertical
                    ? region with { X = cut, Width = region.X + region.Width - cut }
                    : region with { Y = cut, Height = region.Y + region.Height - cut };
                if (evidencedOnBothSides || keepLeft && keepRight)
                    return Split(left, first, depth + 1).Concat(Split(right, second, depth + 1)).ToList();
                return keepLeft ? Split(left, first, depth + 1) : Split(right, second, depth + 1);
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
        var preBillEnds = Enumerable.Range(0, lines.Length).Where(i =>
            Regex.IsMatch(lines[i], @"(?i)^\s*SOLICITATI\s+BONUL\s+FISCAL\b")).Select(i => i + 1).ToList();
        if (markers.Count == 0 && preBillEnds.Count == 0) return [text];
        var first = markers.Count > 0 ? markers[0] : 0;
        var firstIsFooter = markers.Count > 0 && Regex.IsMatch(lines[first], @"(?i)^\s*BON\s+FISCAL\s*$")
            && TotalMarker.IsMatch(string.Join("\n", lines.Take(first)));
        var cuts = new List<int> { 0 };
        if (markers.Count > 0 && firstIsFooter)
        {
            foreach (var marker in markers)
                if (marker + 1 < lines.Length && TotalMarker.IsMatch(string.Join("\n", lines.Skip(marker + 1))))
                    cuts.Add(marker + 1);
        }
        else if (markers.Count > 0)
            cuts.AddRange(markers.Skip(1));
        // A prebill can share a page with the fiscal receipt requested below it.
        // Keep those lines in a separate section so the parser can discard only
        // the prebill while retaining the actual receipt text and geometry.
        cuts.AddRange(preBillEnds);
        cuts.Add(lines.Length);
        return cuts.Distinct().Order().Zip(cuts.Distinct().Order().Skip(1),
            (start, end) => string.Join("\n", lines.Skip(start).Take(end - start)))
            .Where(s => !string.IsNullOrWhiteSpace(s))
            .Where(s => !PreBill(s))
            .ToList();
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
