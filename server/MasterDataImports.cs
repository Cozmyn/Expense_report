using System.Globalization;
using System.Text.Json;
using ClosedXML.Excel;
using Microsoft.EntityFrameworkCore;

namespace Decont;

// Bulk additions retain effective-dated versions. Reimporting an identical
// version is a no-op; conflicting versions require an explicit period change.
public static class MasterDataImports
{
    private static readonly string[] Common = ["code", "nameRo", "nameEn", "from", "to", "active"];
    private static readonly Dictionary<string, string[]> Fields = new()
    {
        ["costCenters"] = ["erpCode"],
        ["projects"] = ["erpCode"],
        ["expenseTypes"] = ["ocrKeywords"],
        ["cards"] = ["lastFour", "issuer", "currency", "ownerWorker"],
        ["vat"] = ["rate", "salesTaxGroup", "itemTaxGroup", "deductible50Code", "nonDeductible50Code"],
        ["fx"] = ["ronRate"],
        ["accounting"] = ["mainAccount", "localAccount", "subAccount", "vehicle", "repair"],
        ["suppliers"] = ["vendorAccount"],
        ["fieldRules"] = ["field", "state", "priority", "country", "documentType", "category", "payment", "currency"],
        ["erpSettings"] = ["roundingAccount", "roundingLocal", "filenamePattern", "approvalReference",
            "clearingAccount", "clearingLocal", "vatAccount", "vatLocal", "otherCarNonDedAccount",
            "repairNonDedAccount", "repairNonDedLocal", "exportDate", "exportDateFormat", "businessUnit",
            "objective", "site", "productionLine", "exportCurrency", "documentNumber", "dueDate"],
        ["countries"] = [],
        ["documentTypes"] = [],
        ["organizationUnits"] = ["parentCode"],
        ["policies"] = ["cui", "vatZeroTolerance", "maxFileMb", "maxReportMb", "requireCardMatchBeforeApproval",
            "requireReapprovalOnPersonalIncrease", "percentage"],
        ["notificationRules"] = ["inApp", "email", "afterHours", "repeatHours", "escalateHours", "escalationRole"],
    };
    private static readonly HashSet<string> Numbers = new(["rate", "ronRate", "priority", "vatZeroTolerance",
        "maxFileMb", "maxReportMb", "afterHours", "repeatHours", "escalateHours", "percentage"]);
    private static readonly HashSet<string> Booleans = new(["vehicle", "repair", "inApp", "email",
        "requireCardMatchBeforeApproval", "requireReapprovalOnPersonalIncrease"]);
    private static readonly string[] Conditions = ["country", "documentType", "category", "payment", "currency"];
    private static readonly string[] DateFormats = ["yyyy-MM-dd", "d.M.yyyy", "dd.MM.yyyy", "d/M/yyyy", "dd/MM/yyyy"];

    public static string[] Headers(string kind) => [.. Common, .. Fields[kind]];

    public static IResult ExcelTemplate(string kind)
    {
        using var workbook = new XLWorkbook();
        var sheet = workbook.AddWorksheet("Import");
        var headers = Headers(kind);
        for (var n = 0; n < headers.Length; n++)
        {
            var column = sheet.Column(n + 1);
            // Identifiers and four-digit card suffixes must retain leading zeros.
            column.Style.NumberFormat.Format = "@";
            column.Width = Math.Clamp(headers[n].Length + 5, 16, 36);
            sheet.Cell(1, n + 1).Value = headers[n];
        }
        sheet.Row(1).Style.Font.Bold = true;
        sheet.Row(1).Style.Fill.BackgroundColor = XLColor.LightSteelBlue;
        sheet.SheetView.FreezeRows(1);
        using var stream = new MemoryStream();
        workbook.SaveAs(stream);
        return Results.File(stream.ToArray(),
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", kind + "-import-template.xlsx");
    }

    private static bool Boolean(string value, string field, bool fallback = false)
    {
        if (value.Trim() == "") return fallback;
        return value.Trim().ToLowerInvariant() switch
        {
            "true" or "yes" or "da" or "1" => true,
            "false" or "no" or "nu" or "0" => false,
            _ => throw new DomainException("boolean",
                $"La {field}, folosește Da/Nu, true/false sau 1/0.",
                $"For {field}, use Yes/No, true/false or 1/0.")
        };
    }

    private static DateOnly Date(string value, bool end)
    {
        Guard.Require(DateOnly.TryParseExact(value.Trim(), DateFormats, CultureInfo.InvariantCulture,
                DateTimeStyles.None, out var result), "date",
            end ? "Data de sfârșit este invalidă. Folosește AAAA-LL-ZZ sau ZZ.LL.AAAA."
                : "Completează data de început (AAAA-LL-ZZ sau ZZ.LL.AAAA).",
            end ? "Invalid end date. Use YYYY-MM-DD or DD/MM/YYYY."
                : "Enter a valid start date (YYYY-MM-DD or DD/MM/YYYY).");
        return result;
    }

    private static Dictionary<string, JsonElement> Object(string json)
    {
        try
        {
            using var doc = JsonDocument.Parse(json);
            Guard.Require(doc.RootElement.ValueKind == JsonValueKind.Object, "json",
                "Coloana de configurare avansată trebuie să conțină un obiect valid.",
                "The advanced configuration column must contain a valid object.");
            return doc.RootElement.EnumerateObject().ToDictionary(p => p.Name, p => p.Value.Clone());
        }
        catch (Exception ex) when (ex is JsonException or ArgumentException)
        {
            throw new DomainException("json",
                "Configurația avansată este invalidă. Folosește șablonul Excel cu coloane separate.",
                "Advanced configuration is invalid. Use the Excel template with separate columns.");
        }
    }

    private static void Put(Dictionary<string, JsonElement> data, string key, object value)
    {
        var item = JsonSerializer.SerializeToElement(value, Serialization.Options);
        Guard.Require(!data.TryGetValue(key, out var old) || JsonElement.DeepEquals(old, item),
            "conflicting_fields",
            $"Câmpul {key} este completat diferit în două locuri. Păstrează o singură valoare.",
            $"The {key} field has two different values. Keep only one value.");
        data[key] = item;
    }

    private static async Task<MasterInput> Parse(string kind, Func<string, string> get, Db db)
    {
        var code = get("code").Trim();
        var ro = get("nameRo").Trim();
        var en = get("nameEn").Trim();
        Guard.Require(code != "", "code", "Completează codul înregistrării.", "Enter the record code.");
        Guard.Require(ro != "" && en != "", "name",
            "Completează denumirea în română și în engleză.",
            "Enter both the Romanian and English names.");
        var start = Date(get("from"), false);
        DateOnly? end = get("to").Trim() == "" ? null : Date(get("to"), true);
        Guard.Require(end == null || start <= end.Value, "dates",
            "Data de sfârșit trebuie să fie la sau după data de început.",
            "The end date must be on or after the start date.");
        var active = Boolean(get("active"), "Active / Activ", true);
        var raw = get("json");
        var data = Object(string.IsNullOrWhiteSpace(raw) ? "{}" : raw);
        var conditions = new Dictionary<string, string>();
        foreach (var key in Fields[kind])
        {
            var value = get(key).Trim();
            if (value == "") continue;
            if (kind == "cards" && key == "ownerWorker")
            {
                var normalized = value.ToUpperInvariant();
                var owner = await db.Users.SingleOrDefaultAsync(u => u.NormalizedUserName == normalized);
                Guard.Require(owner != null, "owner",
                    "Titularul cardului nu există. Importă mai întâi utilizatorul.",
                    "The card owner does not exist. Import the user first.");
                Put(data, "ownerId", owner!.Id);
            }
            else if (Numbers.Contains(key))
            {
                Guard.Require(decimal.TryParse(value.Replace(',', '.'), NumberStyles.AllowLeadingSign |
                    NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var number), "number",
                    $"Valoarea din coloana {key} trebuie să fie un număr, fără separator de mii.",
                    $"The {key} column requires a number without a thousands separator.");
                Put(data, key, number);
            }
            else if (Booleans.Contains(key))
                Put(data, key, Boolean(value, key));
            else if (kind == "fieldRules" && Conditions.Contains(key))
                conditions[key] = value;
            else if (key == "ocrKeywords")
                Put(data, key, value.Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries));
            else
                Put(data, key, value);
        }
        if (conditions.Count > 0) Put(data, "conditions", conditions);
        return new MasterInput(kind, code, ro, en, Serialization.Write(data), start, end, active, "Import preview");
    }

    private static string Code(MasterInput row) =>
        row.Kind == "suppliers" ? Rules.Cui(row.Code) : row.Code.Trim();

    private static bool Same(Master existing, MasterInput row)
    {
        if (existing.NameRo != row.NameRo || existing.NameEn != row.NameEn ||
            existing.To != row.To || existing.Active != row.Active) return false;
        using var left = JsonDocument.Parse(existing.Json);
        using var right = JsonDocument.Parse(row.Json);
        return JsonElement.DeepEquals(left.RootElement, right.RootElement);
    }

    private static void Permission(MasterInput row, HttpContext c)
    {
        Guard.Require(c.User.IsInRole("Admin") &&
            (!(row.Kind == "policies" && VehicleDeductibility.IsCode(row.Code)) || c.User.IsInRole("Finance")), "forbidden",
            "Importul este rezervat Admin. Importul politicilor auto necesită și drepturi Finance.",
            "Import requires Admin. Importing vehicle policies also requires Finance.", 403);
    }

    // True means a new record can be added; false means an exact existing version.
    private static async Task<bool> IsNew(MasterInput row, Db db, HttpContext c, List<MasterInput> prior)
    {
        Permission(row, c);
        Guard.Require(Admin.Kinds.Contains(row.Kind) && !string.IsNullOrWhiteSpace(row.Code),
            "master", "Alege un nomenclator și un cod valid.", "Choose a valid master type and record code.");
        var code = Code(row);
        Guard.Require(!prior.Any(p => p.Kind == row.Kind && Code(p) == code && p.From == row.From),
            "duplicate_file", "Același cod și aceeași dată de început apar de mai multe ori în fișier. Păstrează un singur rând.",
            "The same code and start date appear more than once in the file. Keep one row.");
        var existing = await db.Masters.AsNoTracking().SingleOrDefaultAsync(m =>
            m.Kind == row.Kind && m.Code == code && m.From == row.From);
        if (existing != null)
        {
            bool same;
            try { same = Same(existing, row); }
            catch (JsonException) { same = false; }
            Guard.Require(same, "existing_conflict",
                "Există deja o versiune pentru acest cod și această dată, cu alte valori. Nu va fi suprascrisă. Verifică versiunea existentă sau creează una nouă cu o perioadă distinctă.",
                "A version with this code and start date already has different values. It will not be overwritten. Review the existing version or create a new version with a separate effective period.");
            return false;
        }
        await SpreadsheetImports.Validate(row, db, prior);
        return true;
    }

    public static void Map(RouteGroupBuilder config)
    {
        config.MapGet("/template", () => ImportExamples.Download("generic"));
        config.MapGet("/template/{kind}", (string kind) => Admin.Kinds.Contains(kind)
            ? ImportExamples.Download(kind) : Results.NotFound());
        config.MapGet("/template/{kind}/xlsx", (string kind) => Admin.Kinds.Contains(kind)
            ? ExcelTemplate(kind) : Results.NotFound());

        config.MapPost("/preview", async (HttpContext c, Db db) =>
        {
            var (rows, hash) = await SpreadsheetImports.Upload(c, preserveEmptyRows: true);
            var kind = c.Request.Form["kind"].ToString();
            Guard.Require(Admin.Kinds.Contains(kind), "kind", "Alege nomenclatorul înainte de import.",
                "Choose the master type before importing.");
            Guard.Require(rows.Count > 1, "rows", "Fișierul nu conține rânduri de import.",
                "The file has no records to import.");
            Guard.Require(rows.Count <= 10001 && rows.All(r => r.Length <= 40), "rows",
                "Fișierul poate avea maximum 10.000 rânduri și 40 coloane.",
                "The file may contain up to 10,000 rows and 40 columns.");
            var headers = rows[0].Select(h => kind == "cards" && h.Trim().Equals("ownerUsername", StringComparison.OrdinalIgnoreCase)
                ? "ownerWorker" : h.Trim()).ToArray();
            Guard.Require(headers.Where(h => h != "").Distinct(StringComparer.OrdinalIgnoreCase).Count() ==
                headers.Count(h => h != ""), "headers",
                "Există anteturi duplicate. Folosește șablonul descărcat.",
                "There are duplicate headers. Use the downloaded template.");
            var allowed = Headers(kind).Append("json").ToHashSet(StringComparer.OrdinalIgnoreCase);
            var unknown = headers.Where(h => h != "" && !allowed.Contains(h)).ToArray();
            Guard.Require(unknown.Length == 0, "headers",
                "Coloane neacceptate: " + string.Join(", ", unknown) + ". Verifică șablonul ales.",
                "Unsupported columns: " + string.Join(", ", unknown) + ". Check the selected template.");
            foreach (var required in new[] { "code", "nameRo", "nameEn", "from" })
                Guard.Require(headers.Contains(required, StringComparer.OrdinalIgnoreCase), "headers",
                    "Lipsește coloana " + required + ". Descarcă șablonul pentru acest nomenclator.",
                    "Missing column " + required + ". Download this master type's template.");
            List<MasterInput> valid = [];
            List<object> errors = [];
            List<object> lines = [];
            var created = 0;
            var unchanged = 0;
            for (var n = 1; n < rows.Count; n++)
            {
                if (rows[n].All(string.IsNullOrWhiteSpace)) continue;
                string Get(string field)
                {
                    var index = Array.FindIndex(headers, h => h.Equals(field, StringComparison.OrdinalIgnoreCase));
                    return index >= 0 && index < rows[n].Length ? rows[n][index] : "";
                }
                try
                {
                    Guard.Require(!rows[n].Where((v, j) => j >= headers.Length || headers[j] == "")
                        .Any(v => !string.IsNullOrWhiteSpace(v)), "headers",
                        "Există valori într-o coloană fără antet. Mută-le în coloana corectă.",
                        "There are values in a column without a header. Move them to the correct column.");
                    var input = await Parse(kind, Get, db);
                    var add = await IsNew(input, db, c, valid);
                    valid.Add(input);
                    if (add) created++; else unchanged++;
                    lines.Add(new { row = n + 1, input.Code, input.NameRo, input.NameEn, input.From, input.To,
                        input.Active, status = add ? "new" : "unchanged" });
                }
                catch (DomainException ex)
                {
                    errors.Add(new { row = n + 1, recordCode = Get("code").Trim(),
                        message = ex.Message, ro = ex.Message, en = ex.En, code = ex.Code });
                }
                catch (Exception ex) when (ex is FormatException or JsonException or InvalidOperationException)
                {
                    errors.Add(new { row = n + 1, recordCode = Get("code").Trim(), code = "invalid_import_row",
                        ro = "Verifică formatul datelor și valorile din acest rând.",
                        en = "Check the data formats and values in this row." });
                }
            }
            Guard.Require(valid.Count + errors.Count > 0, "rows", "Fișierul nu conține date.",
                "The file contains no data.");
            return new { hash, rows = valid, lines, errors, count = valid.Count, created, unchanged };
        });

        config.MapPost("/confirm", async (MasterBatch input, HttpContext c, Db db, Reports svc) =>
            await Api.Atomic(db, c, input, async () =>
            {
                Guard.Reason(input.Reason);
                Guard.Require(input.Rows.Count is > 0 and <= 10000, "rows",
                    "Import gol sau prea mare.", "Empty or oversized import.");
                List<MasterInput> prior = [];
                List<MasterInput> added = [];
                List<ImportRecord> records = [];
                foreach (var row in input.Rows)
                {
                    bool add;
                    try { add = await IsNew(row, db, c, prior); }
                    catch (DomainException ex)
                    {
                        throw new DomainException(ex.Code,
                            $"Înregistrarea {row.Code}: {ex.Message} Nicio modificare nu a fost aplicată.",
                            $"Record {row.Code}: {ex.En} No changes were applied.", ex.Status);
                    }
                    prior.Add(row);
                    if (add) added.Add(row);
                    records.Add(new(row.Kind, Code(row), row.NameRo, row.NameEn, row.From, row.To, row.Active,
                        add ? "new" : "unchanged"));
                }
                foreach (var row in added)
                    await SpreadsheetImports.Create(row with { Reason = input.Reason }, db, svc, c);
                var filename = Path.GetFileName((input.FileName ?? "").Replace('\\', '/'));
                if (filename.Length > 180) filename = filename[..180];
                var log = new ImportLog(prior.Count, added.Count, prior.Count - added.Count,
                    prior.Select(r => r.Kind).Distinct().ToArray(), filename, records);
                svc.Log(c.User, null, "Masters", "MasterBatchImported", after: log, reason: input.Reason);
                return new { log.Count, log.Created, log.Unchanged };
            }));

        config.MapGet("/history", async (Db db, long? before) =>
        {
            var q = db.Audits.AsNoTracking().Where(a => a.Action == "MasterBatchImported");
            if (before.HasValue) q = q.Where(a => a.Id < before.Value);
            var audits = await q.OrderByDescending(a => a.Id).Take(51).ToListAsync();
            var visible = audits.Take(50).ToList();
            var ids = visible.Select(a => a.Actor).Distinct().ToList();
            var names = await db.Users.Where(u => ids.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.Name);
            return new
            {
                rows = visible.Select(a =>
                {
                    var log = ReadLog(a.After);
                    return new { a.Id, a.At, actor = names.GetValueOrDefault(a.Actor), a.Reason,
                        log.Count, log.Created, log.Unchanged, log.Kinds, log.FileName,
                        hasDetails = log.Records != null };
                }),
                next = audits.Count > 50 ? (long?)visible[^1].Id : null
            };
        });
        config.MapGet("/history/{id:long}", async (long id, Db db) =>
        {
            var audit = await db.Audits.AsNoTracking().SingleOrDefaultAsync(a =>
                a.Id == id && a.Action == "MasterBatchImported");
            if (audit == null) return Results.NotFound();
            var log = ReadLog(audit.After);
            return Results.Ok(new { records = log.Records ?? [] });
        });
    }

    private static ImportLog ReadLog(string? value)
    {
        try
        {
            if (value != null)
            {
                var log = Serialization.Read<ImportLog>(value);
                return log.Records == null ? log with { Created = log.Count } : log;
            }
        }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException) { }
        return new(0, 0, 0, [], "", null);
    }

    private sealed record ImportLog(int Count, int Created = 0, int Unchanged = 0,
        string[]? Kinds = null, string? FileName = null, List<ImportRecord>? Records = null);
    private sealed record ImportRecord(string Kind, string Code, string NameRo, string NameEn,
        DateOnly From, DateOnly? To, bool Active, string Status);
}
