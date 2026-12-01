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
        var ids = masters.Where(m => m.Kind == "vat" && Rules.Number(m, "rate") == rate).Select(m => m.Id).ToHashSet();
        var taxes = expense.Taxes.Where(t => ids.Contains(t.RateId)).ToList();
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

    static string? Extract(Example example, IReadOnlyList<OcrTextLine> lines, out OcrTextLine? source)
    {
        var matches = lines.Where(l => l.Anchor == example.Anchor).ToList();
        source = matches.Count == 1 ? matches[0] : null;
        if (source == null) return null;
        var values = OcrTextSelection.Values(example.Field, source.Text);
        return values.Length == example.ValueCount && example.ValueIndex >= 0 && example.ValueIndex < values.Length
            ? values[example.ValueIndex] : null;
    }

    public static OcrResult Suggest(OcrResult result, IReadOnlyList<Example> examples)
    {
        examples = examples.Where(e => OcrTextSelection.Learnable(e.Field)).ToList();
        if (examples.Count == 0) return result;
        return result with { Candidates = result.Candidates.Select(candidate =>
        {
            var lines = CandidateLines(result, candidate);
            if (lines.Count == 0) return candidate;
            var possible = lines.SelectMany(l => OcrTextSelection.Values("cui", l.Text)).ToHashSet(StringComparer.Ordinal);
            var detected = Rules.Cui(candidate.Fields.GetValueOrDefault("cui")?.Value);
            // Recover a missing supplier identity only using an explicitly taught CUI
            // line. A conflicting parsed supplier is never silently replaced.
            var vendor = examples.Where(e => possible.Contains(e.Cui)
                && (e.Cui == detected || (detected.Length == 0 && e.Field == "cui"
                    && Extract(e, lines, out _) == e.Cui))).Select(e => e.Cui).Distinct().ToList();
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
                if (group.Key == "cui" && proposal.Value != vendor[0]) continue;
                fields[group.Key] = new OcrField(proposal.Value, proposal.Line!.Page, proposal.Line.Text,
                    RawValue: proposal.Line.Text, Source: "SupplierTextTemplate");
                warnings.Add("SUPPLIER_TEXT_HINT: Propunere dintr-un rând confirmat pentru același furnizor. Verifică valoarea nouă. / Suggested from a confirmed line for the same supplier. Verify the new value.");
            }
            return candidate with { Fields = fields, Warnings = warnings.Distinct().ToList() };
        }).ToList() };
    }

    public static async Task<OcrResult> Suggest(Db db, OcrResult result)
    {
        var possible = result.Candidates.SelectMany(c => CandidateLines(result, c))
            .SelectMany(l => OcrTextSelection.Values("cui", l.Text)).ToHashSet(StringComparer.Ordinal);
        if (possible.Count == 0) return result;
        // Respect existing managed/disabled supplier layouts: implicit learning
        // does not bypass an administrator's decision to manage that supplier.
        var managed = SupplierOcrTemplates.Latest(await SupplierOcrTemplates.Versions(db)).Select(v => v.Cui);
        possible.ExceptWith(managed);
        if (possible.Count == 0) return result;
        var masters = await db.Masters.Where(m => m.Kind == "vat").ToListAsync();
        var counts = possible.ToDictionary(c => c, _ => 0, StringComparer.Ordinal);
        var examples = new List<Example>();
        var verified = db.DocumentGroups.AsNoTracking().Where(g => g.State == "Verified" && g.CorrectedExpense != null)
            .OrderByDescending(g => g.VerifiedAt).Select(g => new { g.Fields, g.CorrectedExpense }).AsAsyncEnumerable();
        await foreach (var row in verified)
        {
            try
            {
                var expense = Serialization.Read<ExpenseData>(row.CorrectedExpense!);
                var cui = Rules.Cui(expense.Cui);
                if (!counts.TryGetValue(cui, out var count) || count >= 300) continue;
                counts[cui]++;
                foreach (var (key, field) in Serialization.Read<Dictionary<string, OcrField>>(row.Fields))
                    if (field.Source == "HumanTextSelected" && field.TextAnchor != null
                        && field.TextValueIndex is int index && field.TextValueCount is int length
                        && OcrTextSelection.Learnable(key) && Matches(expense, key, field, masters))
                        examples.Add(new(cui, key, field.TextAnchor, index, length));
            }
            catch (Exception) { /* Invalid legacy evidence cannot teach new suggestions. */ }
            if (counts.Values.All(n => n >= 300)) break;
        }
        return Suggest(result, examples);
    }
}
