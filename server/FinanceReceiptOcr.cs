using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;

namespace Decont;

public record FinanceOcrPrepare(long Version, Guid DocumentId, string? Reason);

/// <summary>Finance may extract a manually uploaded original without creating a second expense.
/// Do not infer the association when a document covers multiple receipts or extraction is ambiguous.</summary>
public static class FinanceReceiptOcr
{
    public static void Map(RouteGroupBuilder api)
    {
        api.MapPost("/reports/{id:guid}/lines/{line:guid}/ocr-prepare",
            async (Guid id, Guid line, FinanceOcrPrepare input, Db db, Reports svc,
                IStore store, IDocumentExtractor extractor, HttpContext c) =>
            await Api.Atomic(db, c, input, async () =>
            {
                var report = await svc.Version(id, input.Version, c.User);
                Guard.Require(Reports.CanFinanceEdit(report, c.User)
                    && !await db.Batches.AnyAsync(b => b.ReportId == id && (b.State == "Exported" || b.State == "Posted")),
                    "forbidden", "OCR poate fi activat aici numai în editarea Finance autorizată.",
                    "OCR can only be enabled here during authorized Finance editing.", 403);
                Guard.Reason(input.Reason);
                var expense = report.Lines.SingleOrDefault(l => l.Id == line && !l.Archived);
                var source = report.Attachments.SingleOrDefault(a => a.Id == input.DocumentId
                    && !a.Archived && a.Scan == "Clean" && a.ReceiptMode == "Manual");
                Guard.Require(expense != null && source != null, "source",
                    "Alege originalul manual, scanat, al cheltuielii.", "Choose the scanned manual original of this expense.", 404);
                var covered = Serialization.Read<List<Guid>>(source!.CoveredLines);
                Guard.Require(covered.Contains(line)
                    && report.Lines.Count(l => !l.Archived && covered.Contains(l.Id)) == 1,
                    "ocr_shared_source", "Originalul este comun mai multor bonuri. Continuă verificarea manuală.",
                    "The original covers multiple receipts. Continue manual review.", 409);
                Guard.Require(!await db.DocumentGroups.AnyAsync(g => g.ExpenseId == line && (g.State == "ReviewRequired" || g.State == "Verified"))
                    && !await db.DocumentReviews.AnyAsync(r => r.Id == source.Id),
                    "ocr_exists", "Există deja o verificare OCR. Deschide bonul existent.",
                    "OCR review already exists. Open the existing receipt.", 409);
                svc.Edit(report, c.User, input.Reason);
                var bytes = await store.Get(source.Key, c.RequestAborted);
                Guard.Require(Convert.ToHexString(SHA256.HashData(bytes)) == source.Hash,
                    "integrity", "Originalul a fost modificat.", "Original integrity failed.");
                var policies = await db.Masters.Where(m => m.Kind == "policies" && m.Code == "company").ToListAsync();
                var policy = policies.FirstOrDefault(m => Rules.Effective(m, DateOnly.FromDateTime(DateTime.UtcNow)));
                // Use the multiple-receipt detector, even for one linked expense,
                // to avoid silently joining separate receipts into a single group.
                using var ocrMode = OcrRuntimeSettings.Enter(await OcrRuntimeSettings.ForOperation(db, c.RequestAborted));
                var result = await extractor.ExtractIntake(bytes, source.Name, source.Mime,
                    policy == null ? null : Rules.Text(policy, "cui"), "Multiple", _ => Task.CompletedTask, c.RequestAborted);
                Guard.Require(result.Pages.Count > 0 && result.Candidates.Count == 1
                    && !result.Pages.Any(p => p.Error != null || p.BoundaryReview)
                    && (result.UnassignedPages?.Length ?? 0) == 0,
                    "ocr_ambiguous_source", "Citirea nu identifică sigur un singur bon. Datele rămân neschimbate; verifică manual.",
                    "Extraction does not identify a single receipt reliably. Values remain unchanged; review manually.", 409);
                var candidate = result.Candidates.Single();
                Guard.Require(candidate.Pages.ToHashSet().SetEquals(result.Pages.Select(p => p.Number))
                    && !candidate.Warnings.Any(w => w.StartsWith("BOUNDARY_REVIEW:") || w.StartsWith("MULTIPLE_SECTIONS_SINGLE:")),
                    "ocr_ambiguous_source", "Delimitarea bonului este incertă. Verifică manual.",
                    "Receipt boundaries are uncertain. Review manually.", 409);
                var regions = candidate.Regions ?? candidate.Pages.Select(p => new SourceRegion(p)).ToList();
                var pages = result.Pages.Max(p => p.Number);
                OcrReviews.ValidateRegions(regions, pages);
                var extraction = Serialization.Write(result);
                db.DocumentReviews.Add(new DocumentReview { Id = source.Id, ReportId = report.Id,
                    OriginalExtraction = extraction, PageCount = pages });
                db.ExtractionAttempts.Add(new ExtractionAttempt { BundleId = source.Id,
                    Fingerprint = Serialization.Hash(extraction), Json = extraction });
                var group = new DocumentGroup
                {
                    BundleId = source.Id,
                    SourceKey = candidate.Id.ToString(),
                    State = "ReviewRequired",
                    ExpenseId = line,
                    Regions = Serialization.Write(regions),
                    Fields = Serialization.Write(candidate.Fields),
                    Taxes = Serialization.Write(candidate.Taxes),
                    Warnings = Serialization.Write(candidate.Warnings),
                    CorrectedExpense = expense!.Json,
                };
                db.DocumentGroups.Add(group);
                // Preserve both the original manual intake mode and the existing line.
                // Only an explicit subsequent save verifies the OCR and teaches the engine.
                Reports.Touch(report);
                svc.Log(c.User, report.Id, source.Id.ToString(), "FinanceOcrPrepared",
                    after: new { line, group = group.Id }, reason: input.Reason);
                return Api.View(report);
            }));
    }
}
