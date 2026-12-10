using System.Security.Claims;
using Microsoft.EntityFrameworkCore;

namespace Decont;

/// <summary>OCR tools are an additional capability, never a report-access role.</summary>
public static class OcrAccess
{
    public const string TrainerRole = "OcrTrainer";
    public const string TrainingAction = "OcrTrainingAuthorized";

    public static bool TrainerOwns(Report report, ClaimsPrincipal user) =>
        user.IsInRole(TrainerRole) && user.IsInRole("Employee") && report.EmployeeId == Reports.Actor(user);

    public static bool CanEditTools(Report report, ClaimsPrincipal user) =>
        (TrainerOwns(report, user) && States.EmployeeEdit(report.State)) || Reports.CanFinanceEdit(report, user);

    // Ordinary employees may run OCR on their own editable counted intake.
    // This capability deliberately does not grant text selection, region tools,
    // extraction history, or any training authorization.
    public static bool CanUseCountedIntake(Report report, ClaimsPrincipal user) =>
        user.IsInRole("Employee") && report.EmployeeId == Reports.Actor(user) && States.EmployeeEdit(report.State);

    public static void RequireIntake(Report report, ClaimsPrincipal user, string? mode)
    {
        if (mode == ReceiptCountReview.Mode && CanUseCountedIntake(report, user)) return;
        RequireTools(report, user);
    }

    public static bool CanReadTools(Report report, ClaimsPrincipal user) =>
        TrainerOwns(report, user) || Reports.CanFinanceEdit(report, user);

    public static bool CanReadAudit(Report report, ClaimsPrincipal user) =>
        TrainerOwns(report, user) || user.IsInRole("Finance") || user.IsInRole("Auditor");

    public static void RequireTools(Report report, ClaimsPrincipal user) =>
        Guard.Require(CanEditTools(report, user), "ocr_access",
            "Instrumentele OCR sunt rezervate utilizatorilor autorizați și editării Finance.",
            "OCR tools are restricted to authorized users and Finance editing.", 403);

    public static void RequireReadTools(Report report, ClaimsPrincipal user) =>
        Guard.Require(CanReadTools(report, user), "ocr_access",
            "Nu ai acces la textul OCR.", "You do not have access to OCR text.", 403);

    public static void RequireAudit(Report report, ClaimsPrincipal user) =>
        Guard.Require(CanReadAudit(report, user), "ocr_access",
            "Nu ai acces la istoricul tehnic OCR.", "You do not have access to OCR technical history.", 403);

    // Keep an immutable authorization decision at verification time. A later
    // role grant must not silently turn old ordinary-user edits into training.
    // The marker is bound to the exact verification timestamp and actor.
    public static void RecordTrainingVerification(Db db, Report report, DocumentGroup group, ClaimsPrincipal user, bool authorized)
    {
        // A whole-document slot has no trustworthy per-receipt OCR alignment.
        // Counted fiscal receipts are never a source of supplier-layout learning,
        // including OCR-segmented groups retained after a count correction.
        if (!authorized || ReceiptCountReview.WholeDocument(group)
            || db.ReportAttachments.Any(a => a.Id == group.BundleId && a.ReceiptMode == ReceiptCountReview.Mode)
            || group.VerifiedAt == null || group.VerifiedBy != Reports.Actor(user)) return;
        db.Audits.Add(new Audit
        {
            Actor = group.VerifiedBy!,
            ReportId = report.Id,
            Entity = group.Id.ToString("D"),
            Action = TrainingAction,
            At = group.VerifiedAt.Value,
            After = Serialization.Write(new { group.Id, group.BundleId, group.ExpenseId }),
        });
    }

    // Normal report responses need progress, not the original extraction.
    // Keep originals and full extraction evidence intact in storage.
    public static string? StatusOnly(string? raw)
    {
        if (raw == null) return null;
        try
        {
            using var doc = System.Text.Json.JsonDocument.Parse(raw);
            if (doc.RootElement.ValueKind != System.Text.Json.JsonValueKind.Object) return null;
            var result = new Dictionary<string, System.Text.Json.JsonElement>();
            foreach (var key in new[] { "state", "stage", "completedPages", "totalPages", "failedPages" })
                if (doc.RootElement.TryGetProperty(key, out var value)) result[key] = value.Clone();
            return Serialization.Write(result);
        }
        catch (System.Text.Json.JsonException) { return null; }
    }

    public static Dictionary<string, OcrField> ProposalFields(string json, bool full)
    {
        var fields = Serialization.Read<Dictionary<string, OcrField>>(json);
        return full ? fields : fields.ToDictionary(kv => kv.Key, kv => kv.Value with
        {
            Evidence = "", RawValue = null, TextAnchor = null, TextValueIndex = null, TextValueCount = null
        });
    }

    public static List<OcrTax> ProposalTaxes(string json, bool full)
    {
        var taxes = Serialization.Read<List<OcrTax>>(json);
        return full ? taxes : taxes.Select(t => t with { Evidence = "" }).ToList();
    }

    public static IQueryable<DocumentGroup> TrainingGroups(Db db) =>
        db.DocumentGroups.AsNoTracking().Where(g =>
            g.State == "Verified" && g.CorrectedExpense != null && g.VerifiedAt != null && g.VerifiedBy != null
            && db.Audits.Any(a => a.Action == TrainingAction && a.Actor == g.VerifiedBy
                && a.At == g.VerifiedAt && a.Entity.ToLower() == g.Id.ToString().ToLower()));
}
