using System.Globalization;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;

namespace Decont;

public record OcrTextLine(int Page, int Number, string Text, string? Anchor);
public record OcrTextChoice(long Version, string Field, int Page, int Line, int ValueIndex, Guid? AttemptId, string? Reason, string? CorrectedValue = null);

/// <summary>Associate an existing server-side OCR row with a field. Explicit manual
/// corrections keep source evidence but cannot teach an unsafe extraction rule.</summary>
public static class OcrTextSelection
{
    public static readonly string[] Fields = ["supplier", "cui", "invoice", "date", "currency", "amount", "hasCompanyCui", "taxVat:0", "taxVat:11", "taxVat:21"];
    public static bool Learnable(string field) => field != "hasCompanyCui" && (Fields.Contains(field) || (field.StartsWith("tax", StringComparison.Ordinal) && OcrFieldSelection.Supported(field)));
    static readonly Regex Money = new(@"(?<!\d)[-+]?\d+(?:[ .,]\d{3})*[.,]\d{2}(?!\d)");
    // Explicit percentages or a till VAT class followed by a printed
    // rate such as TVA A 21.00. A plain "TVA 21,00" is an amount, not a rate.
    static readonly Regex VatPrefix = new(
        @"^\s*(?:TVA|VAT|TAX)\s*(?:(?<letter>[A-Z])\s*)?(?<rate>\d{1,2}(?:[.,]\d+)?)(?:\s*(?<percent>%))?(?=\s|[:=]|$)",
        RegexOptions.IgnoreCase);
    public static System.Text.RegularExpressions.Match VatLabel(string text)
    {
        var match = VatPrefix.Match(text);
        if (!match.Success) return match;
        if (match.Groups["percent"].Success ||
            (match.Groups["letter"].Success && Regex.IsMatch(match.Groups["rate"].Value, @"^\d{1,2}[.,]00$")))
            return match;
        return System.Text.RegularExpressions.Match.Empty;
    }
    static readonly Regex Currency = new(@"\b(RON|LEI|EUR|USD|GBP|CHF|HUF|PLN|CZK|BGN|DKK|NOK|SEK)\b", RegexOptions.IgnoreCase);
    // Receipt dates are commonly printed without leading zeroes, with a
    // short year or with spaces inserted by OCR. Never interpret a timestamp
    // as a date, or silently repair an impossible calendar day.
    static readonly Regex Date = new(@"(?<![\d./-])(?:\d{4}\s*[./-]\s*\d{1,2}\s*[./-]\s*\d{1,2}|\d{1,2}\s*[./-]\s*\d{1,2}\s*[./-]\s*(?:\d{4}|\d{2}))(?![\d./-])");
    internal static MatchCollection DateTokens(string text) => Date.Matches(text);
    internal static string? NormalizeDate(string input)
    {
        var dateText = Regex.Replace(input.Trim(), @"\s*([./-])\s*", "$1");
        // Fiscal receipt short years refer to 2000–2099. Explicitly choose
        // this century, rather than inheriting the machine's two-digit pivot.
        dateText = Regex.Replace(dateText, @"\A(\d{1,2}[./-]\d{1,2}[./-])(\d{2})\z", "${1}20${2}");
        return DateOnly.TryParseExact(dateText,
            ["d.M.yyyy", "d/M/yyyy", "d-M-yyyy", "yyyy-M-d", "yyyy/M/d", "yyyy.M.d"],
            CultureInfo.InvariantCulture, DateTimeStyles.None, out var date)
            ? date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) : null;
    }
    static string Space(string text) => Regex.Replace(text.Trim(), @"\s+", " ");
    static string Shape(string text) => Regex.Replace(Space(text).ToUpperInvariant(), @"\d+", "#");
    static bool Label(string text) => text.Count(char.IsLetter) >= 2;

    public static string[] Values(string field, string text)
    {
        if ((!Fields.Contains(field) && !Learnable(field)) || text.Length is 0 or > 1000)
            return [];
        if (field == "amount" || field.StartsWith("taxVat:", StringComparison.Ordinal) || field.StartsWith("taxBase:", StringComparison.Ordinal))
        {
            // Never offer a printed VAT rate as a monetary value, or use
            // the amount from a row belonging to a different printed rate.
            if (field.StartsWith("tax", StringComparison.Ordinal))
            {
                var rate=VatLabel(text);
                if(rate.Success)
                {
                    if(!decimal.TryParse(field.Split(':')[1],NumberStyles.AllowDecimalPoint,CultureInfo.InvariantCulture,out var expected)
                        || ReceiptParser.Number(rate.Groups["rate"].Value)!=expected) return [];
                    text=text[(rate.Index+rate.Length)..].TrimStart(' ',':','=');
                }
            }
            var matches = Money.Matches(text).Cast<System.Text.RegularExpressions.Match>().ToArray();
            if (matches.Length == 0)
                matches = Regex.Matches(text, @"(?<![\p{L}\d.,])[-+]?\d+(?![\p{L}\d.,%])").Cast<System.Text.RegularExpressions.Match>().ToArray();
            return matches.Select(m => ReceiptParser.Number(m.Value))
                .Where(n => n != null).Select(n => n!.Value.ToString("0.00", CultureInfo.InvariantCulture)).ToArray();
        }
        if (field is "cui" or "hasCompanyCui")
            return Regex.Matches(text, @"(?i)(?<![\p{L}\d.,/-])(?<![0-9]:)(?:R[O0][ \u00a0\u202f]*)?[0-9]+(?![\p{L}\d.,/-]|:[0-9])")
                .Cast<System.Text.RegularExpressions.Match>()
                .Select(m => Rules.OcrReceiptCui(m.Value)).OfType<string>()
                .Select(v => field == "hasCompanyCui" ? Rules.Cui(v) : v).Distinct().ToArray();
        if (field == "date")
            return Date.Matches(text).Cast<System.Text.RegularExpressions.Match>().Select(m => NormalizeDate(m.Value))
                .OfType<string>().ToArray();
        if (field == "currency")
            return Currency.Matches(text).Cast<System.Text.RegularExpressions.Match>().Select(m => OcrFieldSelection.Extract(field, m.Value))
                .OfType<string>().ToArray();
        if (field is "supplier" or "description" or "invoice")
        {
            var labeled = Regex.Match(text, @"^\s*[\p{L}][\p{L} ._()/-]{1,39}\s*[:=]\s*(?<value>\S.*)$");
            if (labeled.Success && labeled.Groups["value"].Value.Trim().Length <= 240)
                return [labeled.Groups["value"].Value.Trim()];
        }
        var value = OcrFieldSelection.Extract(field, text);
        return string.IsNullOrWhiteSpace(value) ? [] : [value];
    }

    // Explicit corrections are deliberately distinct from automatically parsed
    // values. Validate the entire input, never silently extract a partial number.
    public static string? NormalizeCorrection(string field, string input)
    {
        if (!Learnable(field) || input.Length is 0 or > 1000) return null;
        var text = input.Trim();
        if (text.Length == 0 || text.Any(char.IsControl)) return null;
        if (field == "amount" || field.StartsWith("taxVat:", StringComparison.Ordinal) || field.StartsWith("taxBase:", StringComparison.Ordinal))
        {
            // Accept whole numbers and either decimal separator; spaces can group
            // thousands. Reject ambiguous punctuation and excess decimal digits.
            if (!Regex.IsMatch(text, @"\A[+-]?(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[.,]\d{1,2})?\z"))
                return null;
            return ReceiptParser.Number(text)?.ToString("0.00", CultureInfo.InvariantCulture);
        }
        if (field == "date") return NormalizeDate(text);
        if (field == "currency")
        {
            var code = text.ToUpperInvariant();
            return code == "LEI" ? "RON" : Regex.IsMatch(code, @"\A[A-Z]{3}\z") ? code : null;
        }
        if (field == "cui")
            return Rules.OcrReceiptCui(text);
        return text.Length <= 240 ? text : null;
    }

    // Use the same ordered tokens as the original OCR. A partial-page group
    // receives only complete lines whose tokens can be located inside that group.
    // If layout evidence is absent or mismatched, do not expose another receipt's text.
    public static List<OcrTextLine> Lines(OcrResult result, IReadOnlyList<SourceRegion> regions)
    {
        List<OcrTextLine> lines = [];
        foreach (var original in result.Pages.OrderBy(p => p.Number))
        {
            var requested = regions.Where(r => r.Page == original.Number).ToList();
            if (requested.Count == 0) continue;
            var allPage = requested.Any(r => r.X == 0 && r.Y == 0 && r.Width == 1 && r.Height == 1);
            var panels = allPage ? new List<OcrPage> { original } : DocumentSegmentation.Panels(original);
            int lineBase = 0;
            foreach (var page in panels)
            {
            var firstLine = lineBase;
            lineBase += page.Text.Split('\n').Length;
            if (page.Region != null && !requested.Any(r => OcrReviews.Overlap(r, page.Region))) continue;
            var pageRegions = regions.Where(r => r.Page == page.Number).ToList();
            if (pageRegions.Count == 0) continue;
            var whole = pageRegions.Any(r => (r.X == 0 && r.Y == 0 && r.Width == 1 && r.Height == 1)
                || (page.Region != null && r.X <= page.Region.X && r.Y <= page.Region.Y
                    && r.X + r.Width >= page.Region.X + page.Region.Width && r.Y + r.Height >= page.Region.Y + page.Region.Height));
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
                lines.Add(new(page.Number, firstLine + i + 1, text, anchor));
                previous = Label(shape) ? shape : null;
                if (lines.Count >= 2000) return lines;
            }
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
        // A count-corrected slot has no per-receipt geometry. It can still use
        // the complete OCR text of its own original, with explicit user selection.
        // Never substitute a scoped re-recognition for that shared original.
        if (!ReceiptCountReview.WholeDocument(item!))
        {
            var scoped = await ScopedReceiptRecognition.Load(db, report.Id, document, item!);
            if (scoped is { } recognised) return (item!, recognised.Result, recognised.Id);
        }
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
            OcrAccess.RequireReadTools(report, c.User);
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
                OcrAccess.RequireTools(report, c.User);
                svc.Edit(report, c.User, input.Reason);
                var context = await Load(db, report, document, group);
                var item = context.Group;
                var unverified = item.State == "ReviewRequired" && item.ExpenseId == null;
                var linked = (item.State == "Verified" || (item.State == "ReviewRequired" && Reports.CanFinanceEdit(report, c.User))) && item.ExpenseId != null
                    && report.Lines.Any(l => l.Id == item.ExpenseId && !l.Archived);
                var employee = linked && c.User.IsInRole("Employee")
                    && report.EmployeeId == Reports.Actor(c.User) && States.EmployeeEdit(report.State);
                var finance = linked && c.User.IsInRole("Finance") && States.FinanceEdit(report.State);
                Guard.Require(unverified || employee || finance, "ocr_group_state",
                    "OCR-ul poate fi corectat doar într-un decont editabil.",
                    "OCR can only be corrected in an editable report.", 409);
                if (finance) Guard.Reason(input.Reason);
                Guard.Require(context.Attempt == input.AttemptId, "ocr_attempt",
                    "Extragerea s-a schimbat. Reîncarcă textul.", "Extraction changed. Reload the text.", 409);
                var line = Lines(context.Source, OcrReviews.Regions(item)).SingleOrDefault(l =>
                    l.Page == input.Page && l.Number == input.Line);
                Guard.Require(line != null && Fields.Contains(input.Field), "ocr_line",
                    "Rândul sau câmpul nu este disponibil în acest bon.", "Line or field unavailable in this receipt.");
                var values = Values(input.Field, line!.Text);
                var index = input.ValueIndex;
                string? value;
                if (input.CorrectedValue != null)
                {
                    value = NormalizeCorrection(input.Field, input.CorrectedValue);
                    Guard.Require(value != null, "ocr_corrected_value",
                        input.Field == "cui" ? Rules.ReceiptCuiFormatRo : "Introdu o valoare validă pentru câmpul ales (de exemplu 121,50 sau 15.10.2026).",
                        input.Field == "cui" ? Rules.ReceiptCuiFormatEn : "Enter a valid value for the selected field (for example 121.50 or 15.10.2026).");
                    // Learn only if a manual correction exactly matches one
                    // unambiguous parsed value in the selected original row.
                    var matching = Enumerable.Range(0, values.Length).Where(i => values[i] == value).ToArray();
                    index = matching.Length == 1 ? matching[0] : -1;
                }
                else
                {
                    Guard.Require(index >= 0 && index < values.Length, "ocr_value",
                        "Alege o valoare validă din rând.", "Choose a valid value from the line.");
                    value = values[index];
                }
                // Preserve the original row and corrected value in the audit.
                // Report this deterministic normalization to the user.
                var prefixCorrected = input.Field == "cui" && value != null &&
                    Regex.Matches(input.CorrectedValue ?? line.Text, @"(?i)(?<![\p{L}\d.,/-])R0[ \u00a0\u202f]*[0-9]+(?![\p{L}\d.,/-]|:[0-9])")
                        .Any(m => Rules.OcrReceiptCui(m.Value) == value);
                if (input.Field is "cui" or "hasCompanyCui")
                {
                    var companyPolicies = await db.Masters.Where(m => m.Kind == "policies" && m.Code == "company" && m.Active).ToListAsync();
                    var companyMatch = companyPolicies.Any(m => Rules.Cui(Rules.Text(m, "cui")) == Rules.Cui(value));
                    if (input.Field == "hasCompanyCui")
                    {
                        Guard.Require(input.CorrectedValue == null && companyMatch,
                            "ocr_company_cui", "Rândul nu conține CUI-ul companiei configurate.",
                            "The line does not contain the configured company VAT ID.");
                        value = "true";
                    }
                    else Guard.Require(!companyMatch,
                        "ocr_company_cui", "CUI-ul companiei nu poate fi CUI-ul furnizorului.",
                        "The company's VAT ID cannot be the supplier's VAT ID.");
                }
                var exact = index >= 0;
                // The selected row is valid evidence for this field, not evidence
                // of a reliable per-receipt boundary or a reusable OCR template.
                var learnable = exact && !ReceiptCountReview.WholeDocument(item) && Learnable(input.Field);
                var before = item.Fields;
                var fields = Serialization.Read<Dictionary<string, OcrField>>(before);
                fields[input.Field] = new OcrField(value, line.Page, line.Text,
                    finance ? "FinanceCorrected" : "ReviewRequired", RawValue: line.Text,
                    Source: exact ? "HumanTextSelected" : "HumanTextCorrected",
                    TextAnchor: learnable ? line.Anchor : null,
                    TextValueIndex: learnable ? index : null, TextValueCount: learnable ? values.Length : null);
                item.Fields = Serialization.Write(fields);
                Reports.Touch(report);
                var selection = new { item.Id, input.Field, input.Page, input.Line, ValueIndex = index,
                    correctedManually = input.CorrectedValue != null, prefixCorrected, value, extractionAttemptId = context.Attempt };
                DocumentEvents.Emit(db, id, document, "OcrSourceSelected", Reports.Actor(c.User),
                    group + "|text|" + report.Version + "|" + input.Field, selection);
                svc.Log(c.User, id, document.ToString(), "OcrSourceSelected", before, selection, input.Reason);
                return new { value, version = report.Version, prefixCorrected };
            }));
    }
}
