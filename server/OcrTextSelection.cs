using System.Globalization;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;

namespace Decont;

public record OcrTextLine(int Page, int Number, string Text, string? Anchor);
public record OcrTextChoice(long Version, string Field, int Page, int Line, int ValueIndex, Guid? AttemptId, string? Reason);

/// <summary>Choose from existing server-side OCR text, not from pixels or client-supplied values.</summary>
public static class OcrTextSelection
{
    public static readonly string[] Fields = ["supplier", "cui", "invoice", "date", "currency", "amount", "description", "taxVat:11", "taxVat:21"];
    static readonly Regex Money = new(@"(?<!\d)[-+]?\d+(?:[ .,]\d{3})*[.,]\d{2}(?!\d)");
    static readonly Regex Currency = new(@"\b(RON|LEI|EUR|USD|GBP|CHF|HUF|PLN|CZK|BGN|DKK|NOK|SEK)\b", RegexOptions.IgnoreCase);
    static readonly Regex Date = new(@"\b(\d{2}[./-]\d{2}[./-]\d{4}|\d{4}-\d{2}-\d{2})\b");
    static string Space(string text) => Regex.Replace(text.Trim(), @"\s+", " ");
    static string Shape(string text) => Regex.Replace(Space(text).ToUpperInvariant(), @"\d+", "#");
    static bool Label(string text) => text.Count(char.IsLetter) >= 2;

    public static string[] Values(string field, string text)
    {
        if (!Fields.Contains(field) || text.Length is 0 or > 1000)
            return [];
        if (field == "amount" || field.StartsWith("taxVat:", StringComparison.Ordinal))
        {
            var matches = Money.Matches(text).Cast<System.Text.RegularExpressions.Match>().ToArray();
            if (matches.Length == 0)
                matches = Regex.Matches(text, @"(?<![\p{L}\d.,])[-+]?\d+(?![\p{L}\d.,%])").Cast<System.Text.RegularExpressions.Match>().ToArray();
            return matches.Select(m => ReceiptParser.Number(m.Value))
                .Where(n => n != null).Select(n => n!.Value.ToString("0.00", CultureInfo.InvariantCulture)).ToArray();
        }
        if (field == "cui")
            return Regex.Matches(text, @"(?<!\d)\d{2,10}(?!\d)").Cast<System.Text.RegularExpressions.Match>()
                .Select(m => Rules.Cui(m.Value)).Where(Rules.ValidCui).ToArray();
        if (field == "date")
            return Date.Matches(text).Cast<System.Text.RegularExpressions.Match>().Select(m => OcrFieldSelection.Extract(field, m.Value))
                .OfType<string>().ToArray();
        if (field == "currency")
            return Currency.Matches(text).Cast<System.Text.RegularExpressions.Match>().Select(m => OcrFieldSelection.Extract(field, m.Value))
                .OfType<string>().ToArray();
        var value = OcrFieldSelection.Extract(field, text);
        return string.IsNullOrWhiteSpace(value) ? [] : [value];
    }

    // Use the same ordered tokens as the original OCR. A partial-page group
    // receives only complete lines whose tokens can be located inside that group.
    // If layout evidence is absent or mismatched, do not expose another receipt's text.
    public static List<OcrTextLine> Lines(OcrResult result, IReadOnlyList<SourceRegion> regions)
    {
        List<OcrTextLine> lines = [];
        foreach (var page in result.Pages.OrderBy(p => p.Number))
        {
            var pageRegions = regions.Where(r => r.Page == page.Number).ToList();
            if (pageRegions.Count == 0) continue;
            var whole = pageRegions.Any(r => r.X == 0 && r.Y == 0 && r.Width == 1 && r.Height == 1);
            var raw = page.Text.Split('\n');
            var offset = 0;
            string? previous = null;
            for (var i = 0; i < raw.Length; i++)
            {
                var text = Space(raw[i]);
                var count = Regex.Matches(text, @"\S+").Count;
                if (count == 0) continue;
                var words = page.Words?.Skip(offset).Take(count).ToArray();
                offset += count;
                bool inside = whole || (words?.Length == count
                    && Space(string.Join(" ", words.Select(w => w.Text))) == text
                    && pageRegions.Any(r => words.All(w =>
                        w.Box.X + w.Box.Width / 2 >= r.X && w.Box.X + w.Box.Width / 2 <= r.X + r.Width
                        && w.Box.Y + w.Box.Height / 2 >= r.Y && w.Box.Y + w.Box.Height / 2 <= r.Y + r.Height)));
                if (!inside) { previous = null; continue; }
                if (text.Length > 1000) { previous = null; continue; }
                var shape = Shape(text);
                var anchor = Label(shape) ? shape : previous != null ? previous + "\n" + shape : null;
                lines.Add(new(page.Number, i + 1, text, anchor));
                previous = Label(shape) ? shape : null;
                if (lines.Count >= 2000) return lines;
            }
        }
        return lines;
    }

    static async Task<(DocumentGroup Group, OcrResult Source, Guid? Attempt)> Load(Db db, Report report, Guid document, Guid group)
    {
        Guard.Require(report.Attachments.Any(a => a.Id == document && !a.Archived && a.Scan == "Clean"),
            "source", "Document sursă indisponibil.", "Source document unavailable.", 404);
        var review = await db.DocumentReviews.SingleOrDefaultAsync(r => r.Id == document && r.ReportId == report.Id);
        var item = await db.DocumentGroups.SingleOrDefaultAsync(g => g.Id == group && g.BundleId == document);
        Guard.Require(review != null && item != null && OcrReviews.Active(item),
            "ocr_group", "Grup OCR indisponibil.", "OCR group unavailable.", 404);
        var attempt = await db.ExtractionAttempts.Where(a => a.BundleId == document)
            .OrderByDescending(a => a.Created).ThenByDescending(a => a.Id).FirstOrDefaultAsync();
        return (item!, Serialization.Read<OcrResult>(attempt?.Json ?? review!.OriginalExtraction), attempt?.Id);
    }

    public static void Map(RouteGroupBuilder api)
    {
        const string path = "/reports/{id:guid}/documents/{document:guid}/groups/{group:guid}";
        api.MapGet(path + "/text-lines", async (Guid id, Guid document, Guid group, Db db, Reports svc, HttpContext c) =>
        {
            var report = await svc.Get(id, c.User);
            var context = await Load(db, report, document, group);
            return new
            {
                version = report.Version,
                attemptId = context.Attempt,
                lines = Lines(context.Source, OcrReviews.Regions(context.Group)).Select(l => new
                {
                    l.Page, l.Number, l.Text,
                    values = Fields.ToDictionary(f => f, f => Values(f, l.Text))
                })
            };
        });
        api.MapPost(path + "/select-text", async (Guid id, Guid document, Guid group, OcrTextChoice input, Db db, Reports svc, HttpContext c) =>
            await Api.Atomic(db, c, input, async () =>
            {
                var report = await svc.Version(id, input.Version, c.User);
                svc.Edit(report, c.User, input.Reason);
                var context = await Load(db, report, document, group);
                var item = context.Group;
                var unverified = item.State == "ReviewRequired" && item.ExpenseId == null;
                var finance = c.User.IsInRole("Finance") && States.FinanceEdit(report.State)
                    && item.State == "Verified" && item.ExpenseId != null
                    && report.Lines.Any(l => l.Id == item.ExpenseId && !l.Archived);
                Guard.Require(unverified || finance, "ocr_group_state",
                    "Doar Finance poate corecta OCR-ul unui bon verificat.", "Only Finance can correct verified OCR.", 409);
                if (finance) Guard.Reason(input.Reason);
                Guard.Require(context.Attempt == input.AttemptId, "ocr_attempt",
                    "Extragerea s-a schimbat. Reîncarcă textul.", "Extraction changed. Reload the text.", 409);
                var line = Lines(context.Source, OcrReviews.Regions(item)).SingleOrDefault(l =>
                    l.Page == input.Page && l.Number == input.Line);
                Guard.Require(line != null && Fields.Contains(input.Field), "ocr_line",
                    "Rândul sau câmpul nu este disponibil în acest bon.", "Line or field unavailable in this receipt.");
                var values = Values(input.Field, line!.Text);
                Guard.Require(input.ValueIndex >= 0 && input.ValueIndex < values.Length, "ocr_value",
                    "Alege o valoare validă din rând.", "Choose a valid value from the line.");
                var value = values[input.ValueIndex];
                var before = item.Fields;
                var fields = Serialization.Read<Dictionary<string, OcrField>>(before);
                fields[input.Field] = new OcrField(value, line.Page, line.Text,
                    finance ? "FinanceCorrected" : "ReviewRequired", RawValue: line.Text,
                    Source: "HumanTextSelected", TextAnchor: line.Anchor,
                    TextValueIndex: input.ValueIndex, TextValueCount: values.Length);
                item.Fields = Serialization.Write(fields);
                Reports.Touch(report);
                var selection = new { item.Id, input.Field, input.Page, input.Line, input.ValueIndex, extractionAttemptId = context.Attempt };
                DocumentEvents.Emit(db, id, document, "OcrSourceSelected", Reports.Actor(c.User),
                    group + "|text|" + report.Version + "|" + input.Field, selection);
                svc.Log(c.User, id, document.ToString(), "OcrSourceSelected", before, selection, input.Reason);
                return new { value, version = report.Version };
            }));
    }
}
