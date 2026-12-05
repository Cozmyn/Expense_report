using System.IO.Compression;
using System.Text;
using ClosedXML.Excel;
using Microsoft.EntityFrameworkCore;

namespace Decont;

public record ErpArchiveRequest(Guid[] BatchIds);

public static class Documents
{
    private const long MaximumPackBytes = 128L * 1024 * 1024;
    private static readonly SemaphoreSlim PackSlots = new(2, 2);
    private static readonly SemaphoreSlim PdfSlots = new(2, 2);
    public const int MaximumPdfBytes = 16 * 1024 * 1024;

    // PDFsharp serializes a complete PDF to bytes. Until the renderer supports
    // streaming, bound concurrent generators and reject excessive results
    // instead of allowing unbounded PDF/ZIP request amplification.
    public static async Task<byte[]> LimitedPdf(Func<Task<byte[]>> generate, CancellationToken ct)
    {
        Guard.Require(await PdfSlots.WaitAsync(TimeSpan.FromSeconds(15), ct),
            "pdf_busy", "Sunt prea multe PDF-uri simultane. Reîncearcă.",
            "Too many PDF exports running concurrently. Retry.", 429);
        try
        {
            var data = await generate();
            Guard.Require(data.Length <= MaximumPdfBytes,
                "pdf_limit", "PDF-ul depășește limita permisă.",
                "PDF exceeds supported size.", 413);
            return data;
        }
        finally { PdfSlots.Release(); }
    }


    public static void CheckExcelAmount(decimal amount) =>
        Guard.Require(
            Math.Abs(amount) <= long.MaxValue / 100m && (decimal)(double)amount == amount,
            "excel_precision",
            "Suma depășește precizia numerică Excel. Exportul a fost oprit pentru a păstra valoarea exactă.",
            "Amount exceeds Excel numeric precision. Export was stopped to preserve the exact value."
        );

    public static void Map(RouteGroupBuilder api)
    {
        api.MapGet(
                "/reports/{id:guid}/accounting-details",
                async (Guid id, Db db, Reports svc, HttpContext c) =>
                {
                    var r = await svc.Get(id, c.User);
                    var bytes = ReceiptAccountingExport.Generate(r, await db.Masters.ToListAsync());
                    svc.Log(c.User, id, "Report", "ReceiptAccountingDownloaded", after: new { r.Revision, r.Version });
                    await db.SaveChangesAsync();
                    return Results.File(
                        bytes,
                        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                        r.Number + "-bonuri-TVA.xlsx"
                    );
                }
            )
            .RequireAuthorization(p => p.RequireRole("Finance"));
        api.MapGet(
                "/reports/{id:guid}/erp-preview",
                async (Guid id, Reports svc, Db db, Posting posting, HttpContext c) =>
                    await PostingWorkflow.Preview(id, db, svc, posting, c)
            )
            .RequireAuthorization(p => p.RequireRole("Finance", "Auditor"));
        api.MapGet("/finance/erp/example.xlsx", () => Results.File(
                ErpExampleWorkbook(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                "TEST-NEIMPORTA-ERP-exemplu.xlsx"))
            .RequireAuthorization(p => p.RequireRole("Finance"));
        api.MapGet("/reports/{id:guid}/erp-preview/xlsx",
            async (Guid id, long version, string fingerprint, Db db, Reports svc, Posting engine, HttpContext c) =>
            {
                var report = await svc.Get(id, c.User);
                Guard.Require(report.State is States.Finance or States.Ready && report.Version == version,
                    "posting_stale", "Reîncarcă previzualizarea Finance înainte de test.", "Reload the Finance preview before testing.", 409);
                Guard.Require(!await db.Batches.AnyAsync(b => b.ReportId == id && (b.State == "Exported" || b.State == "Posted")),
                    "export_conflict", "Există deja un export salvat. Descarcă originalul.", "A saved export already exists. Download the original.", 409);
                var (issues, result) = await PostingWorkflow.BuildPreview(report, db, svc, engine);
                Guard.Require(result != null && result.Rows.Count > 0 && !issues.Any(p => p.Blocking)
                    && result.Fingerprint == fingerprint, "posting_stale",
                    "Previzualizarea s-a modificat sau conține erori. Reîncarcă înainte de test.",
                    "Preview changed or has blocking issues. Reload before testing.", 409);
                var bytes = Workbook(result!.Rows);
                svc.Log(c.User, report.Id, "Report", "ERPPreviewDownloaded", after: new { report.Version, result.Fingerprint });
                await db.SaveChangesAsync(c.RequestAborted);
                var name = new string(report.Number.Where(ch => char.IsAsciiLetterOrDigit(ch) || ch is '-' or '_').Take(100).ToArray());
                return Results.File(bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    "TEST-NEIMPORTA-" + name + ".xlsx");
            }).RequireAuthorization(p => p.RequireRole("Finance"));
        api.MapPost("/finance/exports/download",
            async (ErpArchiveRequest input, Db db, Reports svc, IStore store, HttpContext c) =>
            {
                Guard.Require(input.BatchIds != null && input.BatchIds.Length is > 0 and <= 500
                    && input.BatchIds.Distinct().Count() == input.BatchIds.Length, "selection",
                    "Selectează între 1 și 500 de exporturi distincte.", "Select 1 to 500 distinct exports.");
                var batches = await db.Batches.Where(b => input.BatchIds!.Contains(b.Id)).ToListAsync(c.RequestAborted);
                Guard.Require(batches.Count == input.BatchIds!.Length && batches.All(b => b.State is "Exported" or "Posted"),
                    "export_conflict", "Selecția include exporturi indisponibile sau anulate.", "Selection contains unavailable or cancelled exports.", 409);
                Guard.Require(await PackSlots.WaitAsync(TimeSpan.FromSeconds(15), c.RequestAborted), "pack_busy",
                    "Prea multe arhive simultane. Reîncearcă.", "Too many concurrent archives. Retry.", 429);
                FileStream? output = null;
                try
                {
                    output = new FileStream(Path.Combine(Path.GetTempPath(), "decont-erp-" + Guid.NewGuid().ToString("N") + ".zip"),
                        new FileStreamOptions { Mode = FileMode.CreateNew, Access = FileAccess.ReadWrite,
                            Share = FileShare.None, Options = FileOptions.Asynchronous | FileOptions.DeleteOnClose });
                    long total = 0;
                    var masters = await db.Masters.ToListAsync(c.RequestAborted);
                    using (var zip = new ZipArchive(output, ZipArchiveMode.Create, true))
                    {
                        var index = 0;
                        foreach (var id in input.BatchIds)
                        {
                            var batch = batches.Single(b => b.Id == id);
                            var report = await svc.Get(batch.ReportId, c.User);
                            Guard.Require(batch.Hash == Serialization.Hash(batch.Rows), "integrity",
                                "Integritatea exportului este invalidă.", "Batch integrity check failed.");
                            var bytes = await store.Get(batch.Key, c.RequestAborted);
                            Guard.Require(Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(bytes)) == batch.FileHash,
                                "integrity", "Integritatea fișierului este invalidă.", "File integrity check failed.");
                            total += bytes.Length;
                            Guard.Require(total <= MaximumPackBytes, "pack_limit", "Arhiva depășește limita de 128 MB.",
                                "Archive exceeds the 128 MB limit.", 413);
                            var original = string.IsNullOrEmpty(batch.FileName) ? Filename(batch, report, masters) : batch.FileName;
                            var safe = new string(original.Where(ch => char.IsAsciiLetterOrDigit(ch) || ch is '-' or '_' or '.').Take(170).ToArray());
                            if (!safe.EndsWith(".xlsx", StringComparison.OrdinalIgnoreCase)) safe += ".xlsx";
                            var entry = zip.CreateEntry((++index).ToString("D3") + "-" + safe, CompressionLevel.NoCompression);
                            await using var target = entry.Open();
                            await target.WriteAsync(bytes, c.RequestAborted);
                            svc.Log(c.User, batch.ReportId, batch.Id.ToString(), "BatchDownloaded", after: batch.Hash);
                        }
                    }
                    output.Position = 0;
                    await db.SaveChangesAsync(c.RequestAborted);
                    var response = Results.File((Stream)output, "application/zip", "Exporturi-ERP-" + DateTime.UtcNow.ToString("yyyyMMdd") + ".zip");
                    output = null;
                    return response;
                }
                finally
                {
                    if (output != null) await output.DisposeAsync();
                    PackSlots.Release();
                }
            }).RequireAuthorization(p => p.RequireRole("Finance"));
        api.MapGet(
                "/batches/{id:guid}/xlsx",
                async (Guid id, Db db, Reports svc, IStore store, HttpContext c) =>
                {
                    var b =
                        await db.Batches.SingleOrDefaultAsync(b => b.Id == id)
                        ?? throw new DomainException("missing", "Export inexistent.", "Batch not found.", 404);
                    var report = await svc.Get(b.ReportId, c.User);
                    Guard.Require(
                        b.Hash == Serialization.Hash(b.Rows),
                        "integrity",
                        "Integritatea exportului este invalidă.",
                        "Batch integrity check failed."
                    );
                    var file = await store.Get(b.Key);
                    Guard.Require(
                        Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(file)) == b.FileHash,
                        "integrity",
                        "Integritatea fișierului este invalidă.",
                        "File integrity check failed."
                    );
                    svc.Log(c.User, b.ReportId, b.Id.ToString(), "BatchDownloaded", after: b.Hash);
                    await db.SaveChangesAsync();
                    return Results.File(
                        file,
                        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                        string.IsNullOrEmpty(b.FileName)
                            ? Filename(b, report, await db.Masters.ToListAsync())
                            : b.FileName
                    );
                }
            )
            .RequireAuthorization(p => p.RequireRole("Finance"));
        api.MapGet(
            "/reports/{id:guid}/pdf",
            async (Guid id, Db db, Reports svc, HttpContext c) =>
            {
                var r = await svc.Get(id, c.User);
                var employee = await db.Users.SingleAsync(u => u.Id == r.EmployeeId);
                var bytes = await LimitedPdf(async () => ReportPdf.Generate(
                    r,
                    employee,
                    await db.Decisions.Where(d => d.ReportId == id).ToListAsync(),
                    await db.Masters.ToListAsync(),
                    await db.Reviews.Where(review => review.ReportId == id).ToListAsync(),
                    await db.Batches.Where(batch => batch.ReportId == id).ToListAsync(),
                    await svc.Names()
                ), c.RequestAborted);
                svc.Log(c.User, id, "Report", "PDFDownloaded");
                await db.SaveChangesAsync();
                return Results.File(bytes, "application/pdf", r.Number + ".pdf");
            }
        );
        api.MapGet(
            "/reports/{id:guid}/pack",
            async (Guid id, Db db, Reports svc, IStore store, HttpContext c) =>
            {
                var r = await svc.Get(id, c.User);
                var docs = r.Lines.SelectMany(l => l.Evidence).Cast<IOriginalDocument>()
                    .Concat(r.Attachments).Where(e => e.Scan == "Clean").ToList();
                Guard.Require(docs.Count <= 200
                    && docs.Sum(e => (long)e.Size) <= MaximumPackBytes,
                    "pack_limit", "Arhiva depășește limita permisă.",
                    "Archive exceeds the supported size limit.", 413);
                Guard.Require(await PackSlots.WaitAsync(TimeSpan.FromSeconds(15), c.RequestAborted),
                    "pack_busy", "Prea multe arhive simultane. Reîncearcă.", "Too many concurrent archives. Retry.", 429);
                FileStream? output = null;
                try
                {
                // Delete-on-close keeps temporary exports private, even if the
                // client disconnects. Never clone the full ZIP into a byte[].
                output = new FileStream(Path.Combine(Path.GetTempPath(), "decont-" + Guid.NewGuid().ToString("N") + ".zip"),
                    new FileStreamOptions
                    {
                        Mode = FileMode.CreateNew, Access = FileAccess.ReadWrite,
                        Share = FileShare.None, Options = FileOptions.Asynchronous | FileOptions.DeleteOnClose
                    });
                using (var zip = new ZipArchive(output, ZipArchiveMode.Create, true))
                {
                    async Task Write(string name, byte[] bytes)
                    {
                        var entry = zip.CreateEntry(name, CompressionLevel.Fastest);
                        await using var s = entry.Open();
                        await s.WriteAsync(bytes);
                    }
                    await Write("report.json", Encoding.UTF8.GetBytes(Serialization.Write(Api.View(r))));
                    await Write("report.html", Encoding.UTF8.GetBytes(Html(r, await db.Masters.ToListAsync())));
                    await Write(
                        "report.pdf",
                        await LimitedPdf(async () => ReportPdf.Generate(
                            r,
                            await db.Users.SingleAsync(u => u.Id == r.EmployeeId),
                            await db.Decisions.Where(d => d.ReportId == id).ToListAsync(),
                            await db.Masters.ToListAsync(),
                            await db.Reviews.Where(review => review.ReportId == id).ToListAsync(),
                            await db.Batches.Where(batch => batch.ReportId == id).ToListAsync(),
                            await svc.Names()
                        ), c.RequestAborted)
                    );
                    await Write(
                        "snapshots.json",
                        Encoding.UTF8.GetBytes(
                            Serialization.Write(await db.Snapshots.Where(s => s.ReportId == id).ToListAsync())
                        )
                    );
                    await Write(
                        "audit.json",
                        Encoding.UTF8.GetBytes(
                            Serialization.Write(await db.Audits.Where(a => a.ReportId == id).ToListAsync())
                        )
                    );
                    await Write(
                        "manifest.json",
                        Encoding.UTF8.GetBytes(
                            Serialization.Write(
                                docs.Select(e => new
                                {
                                    e.Id,
                                    e.Name,
                                    e.Hash,
                                    e.Size,
                                    e.Archived,
                                })
                            )
                        )
                    );
                    foreach (var e in docs)
                    {
                        var bytes = await store.Get(e.Key);
                        Guard.Require(
                            Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(bytes)) == e.Hash,
                            "integrity",
                            "Integritatea documentului este invalidă.",
                            "Document integrity check failed."
                        );
                        await Write("originals/" + e.Id + Path.GetExtension(e.Name), bytes);
                    }
                }
                output.Position = 0;
                svc.Log(c.User, id, "Report", "PackDownloaded");
                await db.SaveChangesAsync();
                var response = Results.File((Stream)output, "application/zip", r.Number + ".zip");
                output = null; // Response owns and closes the delete-on-close stream.
                return response;
                }
                finally
                {
                    if (output != null) await output.DisposeAsync();
                    PackSlots.Release();
                }
            }
        );
        api.MapGet(
            "/reports/{id:guid}/print",
            async (Guid id, Reports svc, Db db, HttpContext c) =>
                Results.Content(
                    Html(await svc.Get(id, c.User), await db.Masters.ToListAsync()),
                    "text/html",
                    Encoding.UTF8
                )
        );
        api.MapGet(
            "/analytics",
            async (Reports svc, HttpContext c) =>
            {
                var rows = await svc.Scope(c.User).Include(r => r.Lines).ToListAsync();
                return new
                {
                    reports = rows.Count,
                    total = rows.Sum(r => r.Lines.Where(l => !l.Archived).Sum(l => l.Final())),
                    states = rows.GroupBy(r => r.State).Select(g => new { state = g.Key, count = g.Count() }),
                    categories = rows.SelectMany(r => r.Lines.Where(l => !l.Archived))
                        .GroupBy(l => l.Data().Category)
                        .Select(g => new { category = g.Key, total = g.Sum(l => l.Final()) }),
                };
            }
        );
        api.MapGet(
                "/analytics/csv",
                async (Reports svc, Db db, HttpContext c) =>
                {
                    var rows = await svc.Scope(c.User).Include(r => r.Lines).ToListAsync();
                    var csv =
                        "Report,Employee,State,Created,Category,CostCenter,Project,Payment,Currency,Amount,FinalRON\r\n"
                        + string.Join(
                            "\r\n",
                            rows.SelectMany(r =>
                                r.Lines.Where(l => !l.Archived)
                                    .Select(l =>
                                    {
                                        var d = l.Data();
                                        return string.Join(
                                            ",",
                                            new object?[]
                                            {
                                                r.Number,
                                                r.EmployeeId,
                                                r.State,
                                                r.Created.ToString("O"),
                                                d.Category,
                                                d.CostCenter,
                                                d.Project,
                                                d.Payment,
                                                d.Currency,
                                                d.Amount,
                                                l.Final(),
                                            }.Select(Csv.Cell)
                                        );
                                    })
                            )
                        );
                    svc.Log(c.User, null, "Analytics", "CSVDownloaded", after: new { reports = rows.Count });
                    await db.SaveChangesAsync();
                    return Results.File(Encoding.UTF8.GetBytes("\uFEFF" + csv), "text/csv", "decont-raport.csv");
                }
            )
            .RequireAuthorization(p => p.RequireRole("Finance", "Admin", "Auditor"));
    }

    public static string Filename(Batch batch, Report report, List<Master> masters)
    {
        var settings = masters.FirstOrDefault(m =>
            m.Kind == "erpSettings" && m.Code == "default" && Rules.Effective(m, DateOnly.FromDateTime(batch.At))
        );
        var pattern = settings == null ? "" : Rules.Text(settings, "filenamePattern");
        if (pattern == "")
            pattern = "Import-{number}-{cycle}-{date}";
        var filename = pattern
            .Replace("{number}", report.Number)
            .Replace("{cycle}", batch.Cycle.ToString())
            .Replace("{date}", batch.At.ToString("yyyyMMdd"));
        filename = new string(
            filename.Where(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_' or '.').Take(150).ToArray()
        );
        return (filename == "" ? "Import-" + batch.Id : filename.Replace(".xlsx", "")) + ".xlsx";
    }

    // Deliberately non-production values. Demonstrates the exact Import A:X
    // writer without accepting a posting, creating a batch or touching reports.
    public static byte[] ErpExampleWorkbook() => Workbook([
        ["", "Ledger", "TEST-GL", "", "TEST-CC", "", "", "TEST-LOCAL", "", "", "SUB", "TEST-EMPLOYEE", "TEST - NEIMPORTA", "100.00", "", "", "VDOM", "G21", "", "", "", "", "", ""],
        ["", "Vendor", "TEST-VENDOR", "", "", "", "", "", "", "", "", "TEST-EMPLOYEE", "TEST - NEIMPORTA", "", "100.00", "", "", "", "", "", "TEST-ERP-001", "2026-01-01", "", ""],
        ["", "Ledger", "TEST-CLEAR", "", "TEST-CC", "", "", "TEST-CLEAR-LOCAL", "", "", "", "TEST-EMPLOYEE", "TEST - NEIMPORTA", "", "121.00", "", "", "", "Vendor", "TEST-VENDOR", "", "", "", ""]
    ]);

    public static byte[] Workbook(List<string[]> rows)
    {
        using var book = new XLWorkbook();
        var sheet = book.AddWorksheet("Import");
        for (int j = 0; j < 24; j++)
            sheet.Cell(1, j + 1).Value = Posting.Headers[j];
        for (int j = 0; j < rows.Count; j++)
        for (int k = 0; k < 24; k++)
        {
            if (
                (k is 13 or 14)
                && decimal.TryParse(
                    rows[j][k],
                    System.Globalization.NumberStyles.Number,
                    System.Globalization.CultureInfo.InvariantCulture,
                    out var amount
                )
            )
            {
                CheckExcelAmount(amount);
                sheet.Cell(j + 2, k + 1).Value = amount;
            }
            else
                sheet.Cell(j + 2, k + 1).Value = rows[j][k];
        }
        sheet.Columns().AdjustToContents();
        using var output = new MemoryStream();
        book.SaveAs(output);
        return output.ToArray();
    }

    public static string Html(Report r, List<Master>? masters = null)
    {
        string E(object? s) =>
            System.Net.WebUtility.HtmlEncode(Convert.ToString(s, System.Globalization.CultureInfo.InvariantCulture))
            ?? "";
        return "<!doctype html><html lang='ro'><meta charset='utf-8'><title>"
            + E(r.Number)
            + "</title><style>body{font:14px system-ui;margin:40px;color:#132e2a}table{border-collapse:collapse;width:100%}td,th{padding:10px;border-bottom:1px solid #ddd;text-align:left}h1{color:#096655}@media print{button{display:none}tr{break-inside:avoid}}</style><button onclick='window.print()'>Tipărește / Save PDF</button><h1>Decont de cheltuieli / Expense report</h1><p>"
            + E(r.Number)
            + " · "
            + E(r.State)
            + " · Revizia / Revision "
            + r.Revision
            + "</p><h2>"
            + E(r.Purpose)
            + "</h2><table><thead><tr><th>Data / Date<th>Furnizor / Supplier<th>Document<th>Descriere / Description<th>RON</thead><tbody>"
            + string.Join(
                "",
                r.Lines.Where(l => !l.Archived)
                    .Select(l =>
                    {
                        var d = l.Data();
                        return "<tr><td>"
                            + E(d.Date)
                            + "<td>"
                            + E(d.Supplier)
                            + "<td>"
                            + E(d.Invoice)
                            + "<td>"
                            + E(d.Description)
                            + "<td>"
                            + E(l.Final());
                    })
            )
            + "</tbody></table><h2>Total: "
            + E(r.Lines.Where(l => !l.Archived).Sum(l => l.Final()))
            + " RON</h2><p>Rambursare personală / Personal reimbursement: "
            + E(Rules.Personal(r))
            + " RON</p>"
            + string.Join(
                "",
                r.Lines.Where(l => !l.Archived)
                    .OrderBy(l => l.Position)
                    .Select(l =>
                    {
                        var d = l.Data();
                        return "<section><h3>Bon / Receipt "
                            + l.Position
                            + "</h3><p>Tip / Category: "
                            + E(d.Category)
                            + " · Data / Date: "
                            + E(d.Date)
                            + " · Total: "
                            + E(d.Amount)
                            + " "
                            + E(d.Currency)
                            + "</p><p>Furnizor România / Romanian supplier: "
                            + (d.Country == "RO" ? "Da / Yes" : "Nu / No")
                            + " · CUI companie / Company VAT ID: "
                            + (Rules.DomesticCompanyCui(d) ? "Da / Yes" : "Nu / No")
                            + " · CUI furnizor / Supplier VAT ID: "
                            + E(d.Cui)
                            + "</p>"
                            + (
                                Rules.DomesticVat(d)
                                    ? "<table><thead><tr><th>Cotă / Rate<th>Bază / Base<th>TVA plătit / VAT paid<th>Monedă / Currency</thead><tbody>"
                                        + string.Join(
                                            "",
                                            d.Taxes.Select(t =>
                                            {
                                                var m = masters?.FirstOrDefault(x => x.Id == t.RateId);
                                                return "<tr><td>"
                                                    + E(
                                                        m == null
                                                            ? t.RateId.ToString()
                                                            : Rules.Number(m, "rate").ToString() + "%"
                                                    )
                                                    + "<td>"
                                                    + E(t.Base)
                                                    + "<td>"
                                                    + E(t.Vat)
                                                    + "<td>"
                                                    + E(d.TaxCurrency);
                                            })
                                        )
                                        + "</tbody></table>"
                                    : ""
                            )
                            + "<p>Documente / Files: "
                            + string.Join(", ", l.Evidence.Where(e => !e.Archived).Select(e => E(e.Name)))
                            + "</p></section>";
                    })
            )
            + "<h3>Fișiere comune / Combined files</h3><p>"
            + string.Join(", ", r.Attachments.Where(e => !e.Archived).Select(e => E(e.Name)))
            + "</p></html>";
    }
}
