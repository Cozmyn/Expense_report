using Microsoft.EntityFrameworkCore;

namespace Decont;

public class DocumentReview
{
    public Guid Id { get; set; }
    public Guid ReportId { get; set; }
    public string OriginalExtraction { get; set; } = "";
    public int PageCount { get; set; }
    public string Dispositions { get; set; } = "[]";
    public DateTime Created { get; set; } = DateTime.UtcNow;
}

public class DocumentGroup
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid BundleId { get; set; }
    public string SourceKey { get; set; } = "";
    public string State { get; set; } = "ReviewRequired";
    public string Regions { get; set; } = "[]";
    public string Fields { get; set; } = "{}";
    public string Taxes { get; set; } = "[]";
    public string Warnings { get; set; } = "[]";
    public string Parents { get; set; } = "[]";
    public Guid? ExpenseId { get; set; }
    public string? VerifiedBy { get; set; }
    public DateTime? VerifiedAt { get; set; }
    public string? CorrectedExpense { get; set; }
}

public class ExtractionAttempt
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid BundleId { get; set; }
    public string Fingerprint { get; set; } = "";
    public string Json { get; set; } = "";
    public DateTime Created { get; set; } = DateTime.UtcNow;
}

public record SourceRegion(int Page, decimal X = 0, decimal Y = 0, decimal Width = 1, decimal Height = 1);

public record PageDisposition(int Page, string Reason);

public record GroupCommand(
    long Version,
    string Action,
    Guid[]? Groups = null,
    SourceRegion[]? Regions = null,
    int[]? Pages = null,
    string? Reason = null
);

public record OcrDraftCommand(long Version, ExpenseData Data, string? Reason = null);

public record PageCommand(long Version, int Page, bool Supporting, string Reason);

public record PageCoverageCommand(long Version, int Page, int VisibleReceipts);

public static class OcrReviews
{
    public static bool Active(DocumentGroup g) => g.State is "ReviewRequired" or "Verified";

    public static List<SourceRegion> Regions(DocumentGroup g) => Serialization.Read<List<SourceRegion>>(g.Regions);

    public static bool Overlap(SourceRegion a, SourceRegion b) =>
        a.Page == b.Page && a.X < b.X + b.Width && b.X < a.X + a.Width && a.Y < b.Y + b.Height && b.Y < a.Y + a.Height;

    public static void ValidateRegions(IEnumerable<SourceRegion> regions, int pages)
    {
        var all = regions.ToList();
        Guard.Require(
            all.Count > 0
                && all.Count <= 100
                && all.All(r =>
                    r.Page >= 1
                    && r.Page <= pages
                    && r.X >= 0
                    && r.Y >= 0
                    && r.Width > 0
                    && r.Height > 0
                    && r.X + r.Width <= 1
                    && r.Y + r.Height <= 1
                ),
            "region",
            "Selectează pagini și regiuni valide.",
            "Select valid pages and regions."
        );
    }

    public static async Task Import(Db db, Guid report, Guid document, OcrResult result)
    {
        if (result.Pages.Count == 0)
            return;
        var reportEntity = await db.Reports.FindAsync(report);
        var editable =
            reportEntity != null && (States.EmployeeEdit(reportEntity.State) || States.FinanceEdit(reportEntity.State));
        // Keep the original extraction immutable for audit. Supplier hints affect only
        // new, unverified group suggestions and never overwrite prior verified data.
        var suggested = editable ? await SupplierOcrLearning.Suggest(db, result) : result;
        if (editable) suggested = await OcrTextLearning.Suggest(db, suggested);
        var json = Serialization.Write(result);
        var fingerprint = Serialization.Hash(json);
        var review = await db.DocumentReviews.FindAsync(document);
        bool created = false;
        if (review == null)
        {
            created = true;
            if (!editable)
                return;
            review = new()
            {
                Id = document,
                ReportId = report,
                OriginalExtraction = json,
                PageCount = result.Pages.Max(p => p.Number),
            };
            db.DocumentReviews.Add(review);
            // A single-receipt upload is represented by one review group even if
            // its PDF has several pages or parsing did not identify a total.
            // Keep the unmodified extraction and review evidence for audit.
            var receiptMode = await db.ReportAttachments.Where(a => a.Id == document)
                .Select(a => a.ReceiptMode).SingleAsync();
            // Explicit single receipt intent controls grouping; conflicting totals stay unresolved.
            if (receiptMode == "Single")
            {
                var parsed = suggested.Candidates
                    .OrderByDescending(c => c.Fields.Count(f => !string.IsNullOrWhiteSpace(f.Value.Value)))
                    .ThenBy(c => c.Pages.Min())
                    .ToList();
                var fields = new Dictionary<string, OcrField>();
                foreach (var candidate in parsed)
                foreach (var field in candidate.Fields)
                    if (!fields.TryGetValue(field.Key, out var existing)
                        || (string.IsNullOrWhiteSpace(existing.Value) && !string.IsNullOrWhiteSpace(field.Value.Value)))
                        fields[field.Key] = field.Value;
                // A single-upload containing multiple detected receipts is unresolved.
                // Never combine unrelated receipts or VAT breakdowns into one draft.
                var taxes = parsed.Count == 1 ? parsed[0].Taxes.ToList() : [];
                var warnings = parsed.SelectMany(c => c.Warnings).Distinct().ToList();
                if (parsed.Count > 1)
                {
                    // Keep only values on which all sections agree.
                    // Never carry competing totals, invoice numbers or tax
                    // rows into the single-receipt editor.
                    fields=fields.Where(f=>f.Key!="amount" && f.Key!="invoice" && f.Key!="supplier"
                        && !f.Key.StartsWith("tax",StringComparison.Ordinal)
                        && parsed.All(c=>c.Fields.TryGetValue(f.Key,out var value)
                            && !string.IsNullOrWhiteSpace(value.Value) && value.Value==f.Value.Value))
                        .ToDictionary(f=>f.Key,f=>f.Value);
                    warnings.Add("MULTIPLE_SECTIONS_SINGLE: OCR nu a identificat câmpuri sigure pentru bonul unic. Verifică originalul. / OCR could not identify reliable single-receipt fields. Check the original.");
                }
                if (result.Pages.Any(p => p.BoundaryReview) && !warnings.Any(w => w.StartsWith("BOUNDARY_REVIEW:")))
                    warnings.Add("BOUNDARY_REVIEW: Verifică delimitarea pe original. / Check the boundaries on the original.");
                if (parsed.Count == 0)
                    warnings.Add("Nu au fost identificate câmpuri. Selectează valorile din document sau completează manual. / No fields identified. Select values from the document or enter them manually.");
                db.DocumentGroups.Add(new()
                {
                    BundleId = document,
                    SourceKey = "single:" + document.ToString("N"),
                    Regions = Serialization.Write(result.Pages.Select(p => new SourceRegion(p.Number)).Distinct().ToList()),
                    Fields = Serialization.Write(fields),
                    Taxes = Serialization.Write(taxes),
                    Warnings = Serialization.Write(warnings),
                });
            }
            else
            {
                foreach (var c in suggested.Candidates)
                {
                    db.DocumentGroups.Add(
                        new()
                        {
                            BundleId = document,
                            SourceKey = c.Id.ToString(),
                            Regions = Serialization.Write(c.Regions ?? c.Pages.Select(p => new SourceRegion(p)).ToList()),
                            Fields = Serialization.Write(c.Fields),
                            Taxes = Serialization.Write(c.Taxes),
                            Warnings = Serialization.Write(c.Warnings),
                        }
                    );
                }
            }
        }
        else if (editable)
        {
            // A successful retry must be able to populate a previously empty
            // single-page review slot, including an explicitly confirmed single
            // counted slot. Never overwrite any entered value, draft, verified
            // receipt, multi-receipt grouping, or human source selection.
            var existing = await db.DocumentGroups.Where(g => g.BundleId == document).ToListAsync();
            var active = existing.Where(Active).ToList();
            var receiptMode = await db.ReportAttachments.Where(a => a.Id == document).Select(a => a.ReceiptMode).SingleAsync();
            var confirmation = await ReceiptCountReview.Latest(db, document);
            var allowed = receiptMode == "Single" && confirmation == null
                || receiptMode == ReceiptCountReview.Mode && ReceiptCountReview.ValidCount(confirmation, existing) == 1;
            var candidate = suggested.Candidates.Count == 1 ? suggested.Candidates[0] : null;
            if (allowed && review.PageCount == 1 && result.Pages.Count == 1 && result.Pages[0].Error == null
                && !result.Pages[0].BoundaryReview && result.Pages[0].DetectedRegions is not { Count: > 1 }
                && candidate != null && !candidate.Warnings.Any(w => w.StartsWith("BOUNDARY_REVIEW:") || w.StartsWith("MULTIPLE_SECTIONS_SINGLE:"))
                && active.Count == 1 && active[0].State == "ReviewRequired" && active[0].ExpenseId == null
                && active[0].CorrectedExpense == null && active[0].VerifiedAt == null
                && Serialization.Read<Dictionary<string, OcrField>>(active[0].Fields).Count == 0
                && Serialization.Read<List<OcrTax>>(active[0].Taxes).Count == 0
                && Regions(active[0]).SequenceEqual(new[] { new SourceRegion(1) })
                && (candidate.Regions ?? candidate.Pages.Select(p => new SourceRegion(p)).ToList()).SequenceEqual(new[] { new SourceRegion(1) })
                && candidate.Fields.Values.Any(field => !string.IsNullOrWhiteSpace(field.Value)))
            {
                var group = active[0];
                group.Fields = Serialization.Write(candidate.Fields);
                group.Taxes = Serialization.Write(candidate.Taxes);
                group.Warnings = Serialization.Write(candidate.Warnings.Append(
                    "Propuneri din recitirea OCR: verifică toate valorile pe original. / Suggestions from OCR retry: check every value against the original.").Distinct().ToList());
                if (reportEntity != null) Reports.Touch(reportEntity);
            }
        }
        if (!created && editable && !await db.DocumentEvents.AnyAsync(e => e.DocumentId == document && e.Type == ReceiptCountReview.EventType))
        {
            // Preserve later OCR attempts for audit, without adding slots after count confirmation.
            var existing = (await db.DocumentGroups.Where(g => g.BundleId == document).ToListAsync())
                .Concat(db.DocumentGroups.Local.Where(g => g.BundleId == document))
                .DistinctBy(g => g.Id)
                .ToList();
            var supporting = Serialization
                .Read<List<PageDisposition>>(review.Dispositions)
                .Select(p => p.Page)
                .ToHashSet();
            bool added = false;
            foreach (var c in suggested.Candidates)
            {
                var regions = c.Regions ?? c.Pages.Select(p => new SourceRegion(p)).ToList();
                if (
                    existing.Any(g => g.SourceKey == c.Id.ToString())
                    || regions.Any(r => supporting.Contains(r.Page))
                    || existing.Where(g => Active(g) || g.State == "Deleted").Any(g => Regions(g).Any(a => regions.Any(b => Overlap(a, b))))
                )
                    continue;
                var group = new DocumentGroup
                {
                    BundleId = document,
                    SourceKey = c.Id.ToString(),
                    Regions = Serialization.Write(regions),
                    Fields = Serialization.Write(c.Fields),
                    Taxes = Serialization.Write(c.Taxes),
                    Warnings = Serialization.Write(c.Warnings),
                };
                db.DocumentGroups.Add(group);
                existing.Add(group);
                added = true;
            }
            if (added && reportEntity != null)
                Reports.Touch(reportEntity);
        }
        // Raw attempts are append-only; retry never overwrites corrected/verified groups.
        if (created && reportEntity != null)
            Reports.Touch(reportEntity);
        if (
            !db.ExtractionAttempts.Local.Any(a => a.BundleId == document && a.Fingerprint == fingerprint)
            && !await db.ExtractionAttempts.AnyAsync(a => a.BundleId == document && a.Fingerprint == fingerprint)
        )
        {
            db.ExtractionAttempts.Add(
                new()
                {
                    BundleId = document,
                    Fingerprint = fingerprint,
                    Json = json,
                }
            );
            DocumentEvents.Emit(
                db,
                report,
                document,
                "ExtractionCompleted",
                "system",
                fingerprint,
                new
                {
                    pages = result.Pages.Count,
                    groups = result.Candidates.Count,
                    failedPages = result.Pages.Count(p => p.Error != null),
                    reviewRequired = editable,
                }
            );
            if (created)
                DocumentEvents.Emit(
                    db,
                    report,
                    document,
                    "DocumentSegmented",
                    "system",
                    fingerprint,
                    new { groups = result.Candidates.Count, unassigned = result.UnassignedPages?.Length ?? 0 }
                );
        }
    }

    // OCR cannot prove that every physically visible receipt was detected.
    // The employee's per-page count is an explicit attestation tied to the
    // current group geometry/state. Regrouping automatically invalidates it.
    public static bool RequiresReceiptCoverage(ReportAttachment attachment, IEnumerable<DocumentGroup> groups) =>
        attachment.Capture && attachment.ReceiptMode != ReceiptCountReview.Mode &&
        (attachment.ReceiptMode != "Single" || groups.Any(g => g.State == "Split") || groups.Count(Active) > 1
            || groups.Any(g => Serialization.Read<List<string>>(g.Warnings).Any(w => w.StartsWith("BOUNDARY_REVIEW:") || w.StartsWith("BOUNDARY_CONFIRMED:")))
            || groups.Any(g => g.State == "Deleted" && Regions(g).Any(r => r.Width < 1 || r.Height < 1)));

    public static int VisibleGroupsOnPage(IEnumerable<DocumentGroup> groups, int page) =>
        groups.Count(g => Active(g) && Regions(g).Any(r => r.Page == page));

    public static string CoverageSignature(DocumentReview review, IEnumerable<DocumentGroup> groups, int page)
    {
        var active = groups.Where(g => Active(g) && Regions(g).Any(r => r.Page == page))
            .OrderBy(g => g.Id).Select(g => new { g.Id, g.State, g.Regions, g.ExpenseId });
        var supporting = Serialization.Read<List<PageDisposition>>(review.Dispositions)
            .Where(p => p.Page == page).OrderBy(p => p.Reason).ToArray();
        return Serialization.Hash(Serialization.Write(new { page, active, supporting }));
    }

    public static int[] MissingReceiptCoverage(
        DocumentReview review, IEnumerable<DocumentGroup> groups, IEnumerable<DocumentEvent> confirmations)
    {
        var all = groups.ToList();
        var valid = confirmations.Where(e => e.Type == "ReceiptCoverageConfirmed")
            .Select(e =>
            {
                try { return Serialization.Read<PageCoverageEvidence>(e.Payload); }
                catch (Exception) { return null; }
            })
            .Where(e => e != null)
            .Select(e => e!)
            .Where(e => e.Page >= 1 && e.Page <= review.PageCount)
            .Where(e => e.VisibleReceipts == VisibleGroupsOnPage(all, e.Page))
            .Where(e => e.Signature == CoverageSignature(review, all, e.Page))
            .Select(e => e.Page).ToHashSet();
        return Enumerable.Range(1, review.PageCount).Where(page => !valid.Contains(page)).ToArray();
    }

    public record PageCoverageEvidence(int Page, int VisibleReceipts, string Signature);

    public static int[] Unassigned(DocumentReview review, IEnumerable<DocumentGroup> groups)
    {
        var assigned = groups
            .Where(Active)
            .SelectMany(Regions)
            .Select(r => r.Page)
            .Concat(Serialization.Read<List<PageDisposition>>(review.Dispositions).Select(p => p.Page))
            .ToHashSet();
        return Enumerable.Range(1, review.PageCount).Where(p => !assigned.Contains(p)).ToArray();
    }

    // Use the same overlap test for early review feedback and the final write.
    // No duplicate report, owner or receipt data is exposed across reports.
    static Task<List<DocumentGroup>> DuplicateVerifiedGroups(Db db, ReportAttachment source) =>
        db.DocumentGroups.Where(g => g.State == "Verified" &&
            db.ReportAttachments.Any(a => a.Id == g.BundleId && a.Id != source.Id &&
                a.Hash == source.Hash && !a.Archived)).ToListAsync();

    public static async Task<object> View(Db db, DocumentReview review, bool includeTools = true)
    {
        var groups = await db.DocumentGroups.Where(g => g.BundleId == review.Id).ToListAsync();
        var latest = await db
            .ExtractionAttempts.Where(a => a.BundleId == review.Id)
            .OrderByDescending(a => a.Created)
            .FirstOrDefaultAsync();
        var source = Serialization.Read<OcrResult>(latest?.Json ?? review.OriginalExtraction);
        var original = Serialization.Read<OcrResult>(review.OriginalExtraction);
        var report = await db.Reports.SingleAsync(r => r.Id == review.ReportId);
        var masters = await db.Masters.ToListAsync();
        var attachment = await db.ReportAttachments.SingleAsync(a => a.Id == review.Id);
        var confirmations = await db.DocumentEvents.AsNoTracking()
            .Where(e => e.DocumentId == review.Id && e.Type == "ReceiptCoverageConfirmed").ToListAsync();
        var counted = attachment.ReceiptMode == ReceiptCountReview.Mode;
        var confirmedCount = counted ? ReceiptCountReview.ValidCount(await ReceiptCountReview.Latest(db, review.Id), groups) : null;
        var coverageRequired = RequiresReceiptCoverage(attachment, groups);
        var missingCoverage = coverageRequired ? MissingReceiptCoverage(review, groups, confirmations) : [];
        var hash = attachment.Hash;
        var duplicate = await db.ReportAttachments.AnyAsync(a => a.Id != review.Id && a.Hash == hash && !a.Archived);
        var duplicateGroups = duplicate ? await DuplicateVerifiedGroups(db, attachment) : new List<DocumentGroup>();
        var overlaps = groups.ToDictionary(g => g.Id, g => g.State == "ReviewRequired"
            ? duplicateGroups.Where(other => Regions(other).Any(a => Regions(g).Any(b => Overlap(a, b)))).ToList()
            : new List<DocumentGroup>());
        var localLineIds = duplicateGroups.Count == 0 ? new List<Guid>() : await db.Lines
            .Where(l => l.ReportId == review.ReportId && !l.Archived).Select(l => l.Id).ToListAsync();
        Guid? ExistingReceipt(DocumentGroup g)
        {
            // Offer an edit shortcut only when exactly one active receipt in
            // this report matches. Do not disclose IDs in other reports.
            var matches = overlaps[g.Id].Select(x => x.ExpenseId).Distinct().ToList();
            return matches.Count == 1 && matches[0] is Guid id && localLineIds.Contains(id) ? id : null;
        }
        return new
        {
            review.Id,
            review.PageCount,
            version = report.Version,
            duplicateUpload = duplicate,
            receiptCount = counted ? new { detected = source.Candidates.Count, confirmed = confirmedCount,
                saved = groups.Count(g => Active(g) && g.ExpenseId != null),
                readablePages = source.Pages.Count(p => !string.IsNullOrWhiteSpace(p.Text)),
                failedPages = source.Pages.Count(p => p.Error != null) } : null,
            coverageRequired,
            missingCoveragePages = missingCoverage,
            pageVisibleGroupCounts = Enumerable.Range(1, review.PageCount)
                .ToDictionary(p => p, p => VisibleGroupsOnPage(groups, p)),
            pageStates = source.Pages.Select(p => new { p.Number, p.Error, p.BoundaryReview, p.FailureReason }),
            tombstones = groups.Where(g => !Active(g)).Select(g => new { g.Id, g.State }),
            unassignedPages = Unassigned(review, groups),
            dispositions = Serialization.Read<List<PageDisposition>>(review.Dispositions),
            candidates = groups
                .Where(Active)
                .OrderBy(g => ReceiptCountReview.WholeDocument(g) ? 1 : 0)
                .ThenBy(g => Regions(g).Min(r => r.Page))
                .ThenBy(g => Regions(g).First().Y)
                .ThenBy(g => Regions(g).First().X)
                .ThenBy(g => ReceiptCountReview.WholeDocument(g) ? g.SourceKey : "")
                .ThenBy(g => g.Id)
                .Select(g => new
                {
                    g.Id,
                    g.State,
                    manualCountSlot = ReceiptCountReview.WholeDocument(g),
                    g.ExpenseId,
                    duplicateSource = overlaps[g.Id].Count > 0,
                    existingReceiptId = ExistingReceipt(g),
                    correctedExpense = g.CorrectedExpense == null
                        ? null
                        : Serialization.Read<ExpenseData>(g.CorrectedExpense),
                    pages = Regions(g).Select(r => r.Page).Distinct().Order().ToArray(),
                    regions = Regions(g),
                    parents = Serialization.Read<List<Guid>>(g.Parents),
                    groupingReason = original
                        .Candidates.FirstOrDefault(c => c.Id.ToString() == g.SourceKey)
                        ?.GroupingReason
                        ?? (g.SourceKey.StartsWith("single:")
                            ? "Single receipt chosen by employee"
                            : "Human regrouping; review source history"),
                    boundaryConfidence = original
                        .Candidates.FirstOrDefault(c => c.Id.ToString() == g.SourceKey)
                        ?.BoundaryConfidence,
                    alternatives = original
                        .Candidates.Where(c => includeTools && !ReceiptCountReview.WholeDocument(g) &&
                            (c.Regions ?? c.Pages.Select(p => new SourceRegion(p)).ToList()).Any(a =>
                                Regions(g).Any(b => Overlap(a, b))
                            )
                        )
                        .Select(c => new
                        {
                            c.Pages,
                            c.Fields,
                            c.Taxes,
                            c.Alternatives,
                            c.TaxAlternatives,
                        }),
                    categorySuggestions = ReceiptCountReview.WholeDocument(g) ? new List<CategorySuggestion>() : DocumentAssistance.Categories(
                        DocumentAssistance.Evidence(original, Regions(g)),
                        masters,
                        DateOnly.TryParse(
                            Serialization.Read<Dictionary<string, OcrField>>(g.Fields).GetValueOrDefault("date")?.Value,
                            out var date
                        )
                            ? date
                            : DateOnly.FromDateTime(DateTime.UtcNow)
                    ),
                    defaults = DocumentAssistance.Defaults(
                        masters,
                        report,
                        DateOnly.TryParse(
                            Serialization.Read<Dictionary<string, OcrField>>(g.Fields).GetValueOrDefault("date")?.Value,
                            out var allocationDate
                        )
                            ? allocationDate
                            : DateOnly.FromDateTime(DateTime.UtcNow)
                    ),
                    fields = OcrAccess.ProposalFields(g.Fields, includeTools),
                    taxes = OcrAccess.ProposalTaxes(g.Taxes, includeTools),
                    warnings = Serialization.Read<List<string>>(g.Warnings),
                }),
            historyCount = await db.Audits.CountAsync(a => a.Entity == review.Id.ToString()),
            attempts = await db.ExtractionAttempts.CountAsync(a => a.BundleId == review.Id),
            activeAttemptId = latest?.Id,
        };
    }

    public static async Task<List<Problem>> Problems(Db db, Report report, ISet<Guid>? pendingIntake = null)
    {
        var ids = report.Attachments.Where(a => !a.Archived).Select(a => a.Id).ToList();
        var reviews = await db.DocumentReviews.Where(r => ids.Contains(r.Id)).ToListAsync();
        List<Problem> issues = [];
        foreach (
            var source in report.Attachments.Where(a => !a.Archived && a.Capture && !reviews.Any(v => v.Id == a.Id))
        )
        {
            pendingIntake?.Add(source.Id);
            issues.Add(
                new(
                    "ocr_review_required",
                    "Documentul încărcat necesită verificarea paginilor înainte de trimitere.",
                    "Uploaded document requires page review before submission."
                )
            );
        }
        foreach (var review in reviews)
        {
            var groups = await db.DocumentGroups.Where(g => g.BundleId == review.Id).ToListAsync();
            var attachment = report.Attachments.Single(a => a.Id == review.Id);
            var counted = attachment.ReceiptMode == ReceiptCountReview.Mode;
            if (counted && ReceiptCountReview.ValidCount(await ReceiptCountReview.Latest(db, review.Id), groups) == null)
            {
                pendingIntake?.Add(review.Id);
                issues.Add(new("ocr_receipt_count",
                    "Confirmă numărul total de bonuri din document.",
                    "Confirm the total receipt count in the document."));
            }
            if (RequiresReceiptCoverage(attachment, groups))
            {
                var events = await db.DocumentEvents.AsNoTracking()
                    .Where(e => e.DocumentId == review.Id && e.Type == "ReceiptCoverageConfirmed").ToListAsync();
                if (MissingReceiptCoverage(review, groups, events).Length > 0)
                {
                    pendingIntake?.Add(review.Id);
                    issues.Add(new(
                        "ocr_receipt_coverage",
                        "Confirmă explicit câte bonuri sunt vizibile pe fiecare pagină, după verificarea delimitării.",
                        "Confirm the number of visible receipts on every page after checking boundaries."));
                }
            }
            if (!counted && Unassigned(review, groups).Length > 0)
            {
                pendingIntake?.Add(review.Id);
                issues.Add(
                    new(
                        "ocr_unassigned_pages",
                        "Verifică paginile neatribuite din documentele încărcate.",
                        "Review unassigned pages in uploaded documents."
                    )
                );
            }
            if (
                groups
                    .Where(Active)
                    .Any(g =>
                        g.State != "Verified"
                        || g.ExpenseId == null
                        || !report.Lines.Any(l => !l.Archived && l.Id == g.ExpenseId)
                    )
            )
            {
                pendingIntake?.Add(review.Id);
                issues.Add(
                    new(
                        "ocr_unverified_groups",
                        "Verifică fiecare document OCR sau marchează-l justificativ cu motiv.",
                        "Verify each OCR document or mark it as supporting evidence with a reason."
                    )
                );
            }
        }
        return issues;
    }

    public static async Task Verify(
        Db db,
        Reports svc,
        Report report,
        Line line,
        Guid document,
        Guid groupId,
        HttpContext context,
        string? reason
    )
    {
        Guard.Require(
            report.Attachments.Any(a => a.Id == document && !a.Archived),
            "source",
            "Document sursă indisponibil.",
            "Source document unavailable.",
            404
        );
        var group = await db.DocumentGroups.SingleOrDefaultAsync(g => g.Id == groupId && g.BundleId == document);
        Guard.Require(
            group != null && Active(group),
            "ocr_group",
            "Grupul sursă nu este disponibil.",
            "Source group is unavailable."
        );
        Guard.Require(
            group!.ExpenseId == null || group.ExpenseId == line.Id,
            "ocr_consumed",
            "Documentul a creat deja un bon. Deschide bonul existent.",
            "This document already created a receipt. Open the existing receipt.",
            409
        );
        var review = await db.DocumentReviews.SingleAsync(r => r.Id == document && r.ReportId == report.Id);
        var source = report.Attachments.Single(a => a.Id == document && !a.Archived);
        Guard.Require(source.Scan == "Clean", "scan", "Așteaptă scanarea documentului.", "Wait for document scanning.");
        var counted = source.ReceiptMode == ReceiptCountReview.Mode;
        if (counted)
        {
            var slots = await db.DocumentGroups.Where(g => g.BundleId == document).ToListAsync();
            Guard.Require(ReceiptCountReview.ValidCount(await ReceiptCountReview.Latest(db, document), slots) != null,
                "ocr_receipt_count", "Confirmă mai întâi numărul de bonuri din document.",
                "Confirm the receipt count before saving.", 409);
        }
        Guard.Require(
            source.ReceiptMode != "Single"
            || !Serialization.Read<List<string>>(group.Warnings).Any(w => w.StartsWith("MULTIPLE_SECTIONS_SINGLE:")),
            "ocr_multiple_receipts",
            "Au fost detectate mai multe bonuri. Separă-le înainte de confirmare.",
            "Several receipts were detected. Separate them before verifying.",
            409
        );
        Guard.Require(!Serialization.Read<List<string>>(group.Warnings).Any(w => w.StartsWith("BOUNDARY_REVIEW:")),
            "ocr_boundary_review", "Confirmă sau corectează delimitarea înainte de salvare.", "Confirm or correct the boundaries before saving.", 409);
        var regions = Regions(group);
        ValidateRegions(regions, review.PageCount);
        var others = await db
            .DocumentGroups.Where(g => g.BundleId == document && g.Id != group.Id && g.State == "Verified")
            .ToListAsync();
        Guard.Require(
            !others.Any(g => !(counted && (ReceiptCountReview.WholeDocument(group) || ReceiptCountReview.WholeDocument(g)))
                && Regions(g).Any(a => regions.Any(b => Overlap(a, b)))),
            "region_overlap",
            "Regiunile se suprapun cu un bon verificat. Corectează delimitarea.",
            "Regions overlap a verified receipt. Correct the boundaries."
        );
        // The same uploaded bytes may legitimately be reused in a draft or another report.
        // Cross-upload duplicate findings are Finance warnings; same-group and same-document
        // overlap checks above still prevent accidental repeated writes.
        DocumentCapture.Link(report, line, document, svc, context, reason);
        var check = new Report
        {
            Id = report.Id,
            Purpose = report.Purpose,
            EmployeeId = report.EmployeeId,
            ManagerId = report.ManagerId,
            Payment = report.Payment,
            CardId = report.CardId,
            Lines = [line],
            Attachments = [source],
        };
        var masterList = await db.Masters.ToListAsync();
        var issues = Rules.Validate(check, masterList);
        // OCR confirmation is a RECEIPT check. The manager is selected from the
        // final cost-centre totals only when the report is submitted. Do not
        // prevent recording valid evidence while the owner route is pending.
        var receiptIssues = issues.Where(p => p.Blocking && p.Code != "manager").ToList();
        Guard.Require(
            receiptIssues.Count == 0,
            "ocr_validation",
            Serialization.Write(receiptIssues),
            Serialization.Write(receiptIssues)
        );
        var before = new
        {
            group.State,
            group.CorrectedExpense,
            group.ExpenseId,
        };
        group.State = "Verified";
        group.ExpenseId = line.Id;
        group.VerifiedBy = Reports.Actor(context.User);
        group.VerifiedAt = DateTime.UtcNow;
        group.CorrectedExpense = line.Json;
        OcrAccess.RecordTrainingVerification(db, report, group, context.User,
            OcrAccess.CanEditTools(report, context.User));
        DocumentEvents.Emit(
            db,
            report.Id,
            document,
            "DocumentVerified",
            Reports.Actor(context.User),
            group.Id + "|" + report.Version,
            new
            {
                group.Id,
                group.ExpenseId,
                pages = regions.Select(r => r.Page).Distinct().ToArray(),
                wholeDocumentReference = ReceiptCountReview.WholeDocument(group),
            }
        );
        var finalFields = System.Text.Json.JsonSerializer.SerializeToElement(line.Data(), Serialization.Options);
        var rawFields = Serialization.Read<Dictionary<string, OcrField>>(group.Fields);
        var rawTaxes = Serialization.Read<List<OcrTax>>(group.Taxes);
        var finalTaxes = line.Data()
            .Taxes.Select(t => new
            {
                rate = Rules.PrintedVatRate(t, masterList)!.Value,
                t.Base,
                t.Vat,
            })
            .ToList();
        var changed =
            before.CorrectedExpense != null
                ? before.CorrectedExpense != group.CorrectedExpense
                : rawFields.Any(f => !Same(f.Value.Value, Value(finalFields, f.Key), f.Key))
                    || rawTaxes
                        .Select(t => t.Rate)
                        .Concat(finalTaxes.Select(t => t.rate))
                        .Distinct()
                        .Any(rate =>
                            rawTaxes.Where(t => t.Rate == rate).Sum(t => t.Base)
                                != finalTaxes.Where(t => t.rate == rate).Sum(t => t.Base)
                            || rawTaxes.Where(t => t.Rate == rate).Sum(t => t.Vat)
                                != finalTaxes.Where(t => t.rate == rate).Sum(t => t.Vat)
                        );
        if (changed)
            DocumentEvents.Emit(
                db,
                report.Id,
                document,
                "HumanCorrectionApplied",
                Reports.Actor(context.User),
                group.Id + "|" + report.Version,
                new { group.Id, group.ExpenseId }
            );
        svc.Log(
            context.User,
            report.Id,
            document.ToString(),
            "DocumentVerified",
            before,
            new
            {
                group.Id,
                group.ExpenseId,
                group.VerifiedAt,
                group.CorrectedExpense,
                regions,
                wholeDocumentReference = ReceiptCountReview.WholeDocument(group),
                verifiedTaxes = line.Data()
                    .Taxes.Select(t => new
                    {
                        rate = Rules.PrintedVatRate(t, masterList)!.Value,
                        t.Base,
                        t.Vat,
                    }),
            },
            reason
        );
    }

    static string? Value(System.Text.Json.JsonElement data, string key)
    {
        if (!data.TryGetProperty(key, out var value) || value.ValueKind == System.Text.Json.JsonValueKind.Null)
            return null;
        return value.ValueKind == System.Text.Json.JsonValueKind.String ? value.GetString() : value.ToString();
    }

    static bool Same(string? a, string? b, string key)
    {
        if (a == b)
            return true;
        if (
            (key == "amount" || key.StartsWith("vat.", StringComparison.Ordinal))
            && decimal.TryParse(
                a,
                System.Globalization.NumberStyles.Number,
                System.Globalization.CultureInfo.InvariantCulture,
                out var x
            )
            && decimal.TryParse(
                b,
                System.Globalization.NumberStyles.Number,
                System.Globalization.CultureInfo.InvariantCulture,
                out var y
            )
        )
            return x == y;
        if (key == "hasCompanyCui" && bool.TryParse(a, out var first) && bool.TryParse(b, out var second))
            return first == second;
        return false;
    }

    public static async Task<object> Feedback(Db db, Guid report, Guid document)
    {
        var groups = await db.DocumentGroups.Where(g => g.BundleId == document).ToDictionaryAsync(g => g.Id);
        var events = await db
            .Audits.Where(a =>
                a.ReportId == report && a.Entity == document.ToString() && a.Action == "DocumentVerified"
            )
            .OrderBy(a => a.At)
            .ToListAsync();
        List<object> rows = [];
        var masters = await db.Masters.Where(m => m.Kind == "vat").ToListAsync();
        Dictionary<Guid, List<OcrTax>> previousTaxes = [];
        foreach (var entry in events)
        {
            if (entry.After == null)
                continue;
            using var after = System.Text.Json.JsonDocument.Parse(entry.After);
            var data = after.RootElement;
            var groupId = data.GetProperty("id").GetGuid();
            if (!groups.TryGetValue(groupId, out var group))
                continue;
            var corrected = data.GetProperty("correctedExpense").GetString();
            if (corrected == null)
                continue;
            using var verified = System.Text.Json.JsonDocument.Parse(corrected);
            System.Text.Json.JsonDocument? beforeDocument = null;
            try
            {
                if (entry.Before != null)
                {
                    using var before = System.Text.Json.JsonDocument.Parse(entry.Before);
                    var text = Value(before.RootElement, "correctedExpense");
                    if (text != null)
                        beforeDocument = System.Text.Json.JsonDocument.Parse(text);
                }
                var raw = Serialization.Read<Dictionary<string, OcrField>>(group.Fields);
                List<object> fields = [];
                foreach (
                    var key in new[]
                    {
                        "supplier",
                        "cui",
                        "invoice",
                        "date",
                        "currency",
                        "amount",
                        "country",
                        "documentType",
                        "hasCompanyCui",
                    }
                )
                {
                    var source = raw.GetValueOrDefault(key);
                    var original = source?.Value;
                    var previous = beforeDocument != null ? Value(beforeDocument.RootElement, key) : original;
                    var final = Value(verified.RootElement, key);
                    if (!Same(previous, final, key))
                        fields.Add(
                            new
                            {
                                field = key,
                                raw = original,
                                previous,
                                verified = final,
                                evidence = source?.Evidence,
                                page = source?.Page,
                                box = source?.Box,
                                recognitionConfidence = source?.Confidence,
                            }
                        );
                }
                var originalTaxes = Serialization.Read<List<OcrTax>>(group.Taxes);
                var finalExpense = Serialization.Read<ExpenseData>(corrected);
                List<OcrTax> finalTaxes = data.TryGetProperty("verifiedTaxes", out var storedTaxes)
                    ? storedTaxes
                        .EnumerateArray()
                        .Select(t => new OcrTax(
                            t.GetProperty("rate").GetDecimal(),
                            t.GetProperty("base").GetDecimal(),
                            t.GetProperty("vat").GetDecimal(),
                            0,
                            "HumanVerified"
                        ))
                        .ToList()
                    : finalExpense
                        .Taxes.Select(t => new OcrTax(
                            Rules.PrintedVatRate(t, masters) ?? 0m,
                            t.Base,
                            t.Vat,
                            0,
                            "HumanVerified"
                        ))
                        .ToList();
                var priorTaxes = previousTaxes.GetValueOrDefault(groupId) ?? originalTaxes;
                foreach (
                    var rate in originalTaxes
                        .Select(t => t.Rate)
                        .Concat(priorTaxes.Select(t => t.Rate))
                        .Concat(finalTaxes.Select(t => t.Rate))
                        .Distinct()
                        .Order()
                )
                {
                    var sourceRows = originalTaxes.Where(t => t.Rate == rate).ToList();
                    var oldRows = priorTaxes.Where(t => t.Rate == rate).ToList();
                    var finalRows = finalTaxes.Where(t => t.Rate == rate).ToList();
                    foreach (var part in new[] { "base", "vat" })
                    {
                        string? Total(List<OcrTax> rows) =>
                            rows.Count == 0
                                ? null
                                : rows.Sum(t => part == "base" ? t.Base : t.Vat)
                                    .ToString(System.Globalization.CultureInfo.InvariantCulture);
                        var rawValue = Total(sourceRows);
                        var oldValue = Total(oldRows);
                        var finalValue = Total(finalRows);
                        var key =
                            "vat." + rate.ToString(System.Globalization.CultureInfo.InvariantCulture) + "." + part;
                        if (!Same(oldValue, finalValue, key))
                            fields.Add(
                                new
                                {
                                    field = key,
                                    raw = rawValue,
                                    previous = oldValue,
                                    verified = finalValue,
                                    evidence = string.Join("\n", sourceRows.Select(t => t.Evidence)),
                                    pages = sourceRows.Select(t => t.Page).Distinct().ToArray(),
                                    boxes = sourceRows.Where(t => t.Box != null).Select(t => new { t.Page, t.Box }),
                                    recognitionConfidence = sourceRows.Count > 0
                                    && sourceRows.All(t => t.Confidence != null)
                                        ? sourceRows.Min(t => t.Confidence)
                                        : null,
                                }
                            );
                    }
                }
                previousTaxes[groupId] = finalTaxes;
                rows.Add(
                    new
                    {
                        groupId,
                        expenseId = data.GetProperty("expenseId").GetGuid(),
                        entry.Actor,
                        entry.At,
                        fields,
                    }
                );
            }
            finally
            {
                beforeDocument?.Dispose();
            }
        }
        return rows;
    }

    public static void Map(RouteGroupBuilder api)
    {
        FinanceReceiptOcr.Map(api);
        ReceiptCountReview.Map(api);
        api.MapPatch(
            "/reports/{id:guid}/documents/{document:guid}/groups/{group:guid}/fields",
            async (Guid id, Guid document, Guid group, OcrDraftCommand input, Db db, Reports svc, HttpContext c) =>
                await Api.Atomic(
                    db,
                    c,
                    input,
                    async () =>
                    {
                        var report = await svc.Version(id, input.Version, c.User);
                        svc.Edit(report, c.User, input.Reason);
                        Guard.Require(
                            report.Attachments.Any(a => a.Id == document && !a.Archived && a.Scan == "Clean"),
                            "source",
                            "Document sursă indisponibil.",
                            "Source unavailable.",
                            404
                        );
                        var item = await db.DocumentGroups.SingleOrDefaultAsync(g =>
                            g.Id == group && g.BundleId == document
                        );
                        Guard.Require(
                            item != null && item.State == "ReviewRequired" && item.ExpenseId == null,
                            "group_state",
                            "Ciorna poate fi modificată doar înainte de verificare.",
                            "Draft can be edited only before verification.",
                            409
                        );
                        PlatformFeatures.AccountingPermission(user: c.User, data: input.Data, reason: input.Reason,
                            financeReview: States.FinanceEdit(report.State));
                        var json = Serialization.Write(input.Data);
                        Guard.Require(
                            json.Length <= 24000,
                            "size",
                            "Ciorna depășește limita.",
                            "Draft exceeds limits."
                        );
                        var before = item!.CorrectedExpense;
                        item.CorrectedExpense = json;
                        Reports.Touch(report);
                        if (before != json)
                            DocumentEvents.Emit(
                                db,
                                id,
                                document,
                                "HumanCorrectionApplied",
                                Reports.Actor(c.User),
                                item.Id + "|" + report.Version + "|draft",
                                new { item.Id, state = "ReviewRequired" }
                            );
                        svc.Log(
                            c.User,
                            id,
                            document.ToString(),
                            "OcrDraftCorrected",
                            before,
                            new { item.Id, item.CorrectedExpense },
                            input.Reason
                        );
                        return Api.View(report);
                    }
                )
        );
        api.MapGet(
            "/reports/{id:guid}/documents/{document:guid}/review",
            async (Guid id, Guid document, Db db, Reports svc, HttpContext c) =>
            {
                var report = await svc.Get(id, c.User);
                Guard.Require(
                    report.Attachments.Any(a => a.Id == document),
                    "missing",
                    "Document inexistent.",
                    "Document not found.",
                    404
                );
                var review = await db.DocumentReviews.SingleOrDefaultAsync(r => r.Id == document && r.ReportId == id);
                return review == null
                    ? Results.Ok(new { available = false })
                    : Results.Ok(new { available = true, review = await View(db, review, OcrAccess.CanReadTools(report, c.User)) });
            }
        );
        api.MapPost(
            "/reports/{id:guid}/documents/{document:guid}/review/start",
            async (
                Guid id,
                Guid document,
                VersionRequest i,
                Db db,
                Reports svc,
                IStore store,
                IConfiguration config,
                HttpContext c
            ) =>
                await Api.Atomic(
                    db,
                    c,
                    i,
                    async () =>
                    {
                        var report = await svc.Version(id, i.Version, c.User);
                        svc.Edit(report, c.User, i.Reason);
                        var source = report.Attachments.SingleOrDefault(a => a.Id == document && !a.Archived);
                        Guard.Require(source != null, "source", "Document sursă indisponibil.", "Source unavailable.", 404);
                        OcrAccess.RequireIntake(report, c.User, source!.ReceiptMode);
                        Guard.Require(
                            source.Scan == "Clean",
                            "ocr_pending",
                            "Așteaptă scanarea.",
                            "Wait for scanning."
                        );
                        Guard.Require(source.ReceiptMode != "Manual", "ocr_disabled",
                            "Documentul a fost încărcat fără OCR.", "This document was uploaded without OCR.", 409);
                        if (await db.DocumentReviews.AnyAsync(r => r.Id == document))
                            return Api.View(report);
                        OcrResult? result = null;
                        if (source.Ocr != null)
                        {
                            using var json = System.Text.Json.JsonDocument.Parse(source.Ocr);
                            if (
                                json.RootElement.TryGetProperty("pages", out var pages)
                                && pages.ValueKind == System.Text.Json.JsonValueKind.Array
                                && pages.GetArrayLength() > 0
                            )
                                result = Serialization.Read<OcrResult>(source.Ocr);
                        }
                        if (result == null)
                        {
                            Guard.Reason(i.Reason);
                            var bytes = await store.Get(source.Key, c.RequestAborted);
                            Guard.Require(
                                Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(bytes)) == source.Hash,
                                "integrity",
                                "Originalul a fost modificat.",
                                "Original integrity failed."
                            );
                            var count = await DocumentPages.Count(source.Mime, bytes, config, c.RequestAborted);
                            result = new(
                                "Manual",
                                "ManualEntryRequired",
                                "",
                                Enumerable
                                    .Range(1, count)
                                    .Select(p => new OcrPage(p, "", "ManualReviewRequired"))
                                    .ToList(),
                                []
                            );
                        }
                        await Import(db, id, document, result);
                        svc.Log(c.User, id, document.ToString(), "DocumentReviewStarted", reason: i.Reason);
                        return Api.View(report);
                    }
                )
        );
        api.MapPost(
            "/reports/{id:guid}/documents/{document:guid}/groups",
            async (Guid id, Guid document, GroupCommand i, Db db, Reports svc, IStore store, IConfiguration config, HttpContext c) =>
                await Api.Atomic(
                    db,
                    c,
                    i,
                    async () =>
                    {
                        var report = await svc.Version(id, i.Version, c.User);
                        if (i.Action != "discard") OcrAccess.RequireTools(report, c.User);
                        svc.Edit(report, c.User, i.Reason);
                        Guard.Require(!report.Attachments.Any(a => a.Id == document && a.ReceiptMode == ReceiptCountReview.Mode),
                            "ocr_counted_mode", "Modifică numărul de bonuri, fără delimitare.",
                            "Change the receipt count without drawing boundaries.", 409);
                        Guard.Reason(i.Reason);
                        Guard.Require(
                            report.Attachments.Any(a => a.Id == document && !a.Archived && a.Scan == "Clean"),
                            "source",
                            "Documentul sursă nu este disponibil.",
                            "Source document is unavailable."
                        );
                        var review = await db.DocumentReviews.SingleAsync(r => r.Id == document && r.ReportId == id);
                        var all = await db.DocumentGroups.Where(g => g.BundleId == document).ToListAsync();
                        var ids = i.Groups ?? [];
                        Guard.Require(
                            ids.Distinct().Count() == ids.Length,
                            "group",
                            "Selecție duplicată.",
                            "Duplicate selection."
                        );
                        var selected = all.Where(g => ids.Contains(g.Id)).ToList();
                        Guard.Require(
                            selected.Count == ids.Length
                                && selected.All(g =>
                                    (g.State == "ReviewRequired" && g.ExpenseId == null)
                                    || i.Action == "restore" && (g.State is "Deleted" or "Supporting")
                                ),
                            "group_state",
                            "Poți modifica doar grupuri neverificate. Bonurile verificate se corectează din decont.",
                            "Only unverified groups can be regrouped. Edit verified receipts from the report."
                        );
                        object before = new
                        {
                            groups = selected
                                .Select(g => new
                                {
                                    g.Id,
                                    g.State,
                                    g.Regions,
                                    g.Fields,
                                    g.Taxes,
                                })
                                .ToList(),
                            review.Dispositions,
                        };
                        List<DocumentGroup> added = [];
                        var extraction = Serialization.Read<OcrResult>(review.OriginalExtraction);
                        void Populate(DocumentGroup group, List<SourceRegion> regions)
                        {
                            bool Contains(int page, SourceBox? box) =>
                                regions.Any(r =>
                                    r.Page == page
                                    && (
                                        box != null
                                            ? box.X >= r.X
                                                && box.Y >= r.Y
                                                && box.X + box.Width <= r.X + r.Width
                                                && box.Y + box.Height <= r.Y + r.Height
                                            : r.X == 0 && r.Y == 0 && r.Width == 1 && r.Height == 1
                                    )
                                );
                            Dictionary<string, OcrField> fields = [];
                            List<OcrTax> taxes = [];
                            foreach (
                                var candidate in extraction.Candidates.Where(c =>
                                    c.Pages.Any(p => regions.Any(r => r.Page == p))
                                )
                            )
                            {
                                foreach (var pair in candidate.Fields.Where(f => Contains(f.Value.Page, f.Value.Box)))
                                    fields[pair.Key] = pair.Value;
                                taxes.AddRange(candidate.Taxes.Where(t => Contains(t.Page, t.Box)));
                            }
                            group.Fields = Serialization.Write(fields);
                            group.Taxes = Serialization.Write(taxes.Distinct().ToList());
                            group.CorrectedExpense = null;
                        }
                        DocumentGroup New(List<SourceRegion> regions, DocumentGroup? source = null)
                        {
                            ValidateRegions(regions, review.PageCount);
                            var g = new DocumentGroup
                            {
                                BundleId = document,
                                SourceKey = Guid.NewGuid().ToString(),
                                Regions = Serialization.Write(regions),
                                Fields = source?.Fields ?? "{}",
                                Taxes = source?.Taxes ?? "[]",
                                Warnings = Serialization.Write(
                                    new[]
                                    {
                                        "Verifică toate valorile după delimitare. / Verify all fields after regrouping.",
                                    }
                                ),
                                Parents = Serialization.Write(ids),
                            };
                            Populate(g, regions);
                            added.Add(g);
                            db.DocumentGroups.Add(g);
                            return g;
                        }
                        if (i.Action == "expand")
                        {
                            Guard.Require(
                                selected.Count == 1 && all.Count(Active) == 1
                                && selected[0].SourceKey.StartsWith("single:")
                                && report.Attachments.Single(a => a.Id == document).ReceiptMode == "Single"
                                && selected[0].CorrectedExpense == null,
                                "group_state",
                                "Separarea este permisă numai înainte de verificarea bonului unic.",
                                "A single receipt can be separated only before verification."
                            );
                            var latest = await db.ExtractionAttempts.Where(a => a.BundleId == document)
                                .OrderByDescending(a => a.Created).FirstOrDefaultAsync();
                            var candidates = Serialization.Read<OcrResult>(latest?.Json ?? review.OriginalExtraction).Candidates;
                            Guard.Require(
                                candidates.Count > 0,
                                "ocr_missing_candidates",
                                "Nu există propuneri de separat. Adaugă bonurile prin delimitare manuală.",
                                "No detected receipts to separate. Add receipt regions manually."
                            );
                            selected[0].State = "Split";
                            foreach (var candidate in candidates)
                            {
                                var regions = candidate.Regions ?? candidate.Pages.Select(p => new SourceRegion(p)).ToList();
                                ValidateRegions(regions, review.PageCount);
                                var created = new DocumentGroup
                                {
                                    BundleId = document,
                                    SourceKey = candidate.Id.ToString(),
                                    Regions = Serialization.Write(regions),
                                    Fields = Serialization.Write(candidate.Fields),
                                    Taxes = Serialization.Write(candidate.Taxes),
                                    Warnings = Serialization.Write(candidate.Warnings),
                                    Parents = Serialization.Write(ids),
                                };
                                db.DocumentGroups.Add(created);
                                added.Add(created);
                            }
                            // Preserve the immutable original upload intent ("Single").
                            // The Split tombstone and child groups record the reviewed correction.
                        }
                        else if (i.Action == "restore")
                        {
                            Guard.Require(selected.Count > 0, "group", "Selectează un grup.", "Select a group.");
                            var dispositions = Serialization.Read<List<PageDisposition>>(review.Dispositions);
                            foreach (var g in selected)
                            {
                                g.State = "ReviewRequired";
                                var pages = Regions(g).Select(r => r.Page).ToHashSet();
                                dispositions.RemoveAll(d => pages.Contains(d.Page));
                            }
                            review.Dispositions = Serialization.Write(dispositions);
                        }
                        else if (i.Action == "add")
                        {
                            Guard.Require(
                                ids.Length == 0,
                                "group",
                                "Nu selecta grupuri pentru un document nou.",
                                "Do not select groups for a new document."
                            );
                            New((i.Regions ?? []).ToList());
                        }
                        else if (i.Action is "split-regions" or "reselect-regions")
                        {
                            var reselect = i.Action == "reselect-regions";
                            Guard.Require(selected.All(g => g.ExpenseId == null)
                                && (reselect
                                    ? ids.ToHashSet().SetEquals(all.Where(g => g.State == "ReviewRequired").Select(g => g.Id))
                                    : selected.Count == 1),
                                "group", "Selectează toate bonurile nesalvate pentru o nouă delimitare.",
                                "Select all unsaved receipts for a new selection.");
                            var regions = (i.Regions ?? []).ToList();
                            ValidateRegions(regions, review.PageCount);
                            Guard.Require(regions.Count >= (reselect ? 1 : 2) && all.Count(Active) - selected.Count + regions.Count <= 50, "region_count",
                                "Selectează bonuri valide (maximum 50 per document).",
                                "Select valid receipts (maximum 50 per document).");
                            Guard.Require(!regions.SelectMany((r, n) => regions.Skip(n + 1).Select(q => Overlap(r,q))).Any(x => x)
                                && !all.Where(g => Active(g) && !ids.Contains(g.Id)).Any(g => Regions(g).Any(a => regions.Any(b => Overlap(a,b)))),
                                "region_overlap", "Regiunile se suprapun. Redesenază bonurile.", "Regions overlap. Redraw the receipts.", 409);
                            var supporting = Serialization.Read<List<PageDisposition>>(review.Dispositions);
                            Guard.Require(!regions.Any(r => supporting.Any(d => d.Page == r.Page)), "region_supporting",
                                "Pagina este marcată justificativă. Reverifică pagina înainte de selecție.",
                                "Page is marked supporting. Review the page again before selection.", 409);
                            // Atomic replacement: keep the original and parent evidence.
                            // The children start with no inherited total or tax values;
                            // each can then be independently re-read or completed manually.
                            foreach (var parent in selected) parent.State = "Split";
                            foreach (var region in regions)
                            {
                                var child = new DocumentGroup
                                {
                                    BundleId = document,
                                    SourceKey = Guid.NewGuid().ToString(),
                                    Regions = Serialization.Write(new[] { region }),
                                    Parents = Serialization.Write(ids),
                                    Warnings = Serialization.Write(new[]
                                    {
                                        "BOUNDARY_CONFIRMED: Bon delimitat manual. Recitește OCR sau completează manual din regiunea selectată. / Receipt manually delimited. Re-read OCR or enter values manually from the selected region."
                                    }),
                                };
                                db.DocumentGroups.Add(child);
                                added.Add(child);
                            }
                        }
                        else if (i.Action == "reread" || i.Action == "add-reread")
                        {
                            DocumentGroup item;
                            if (i.Action == "add-reread")
                            {
                                Guard.Require(ids.Length == 0, "group", "Nu selecta un grup existent.", "Do not select an existing group.");
                                item = New((i.Regions ?? []).ToList());
                            }
                            else
                            {
                                Guard.Require(selected.Count == 1, "group", "Selectează un bon.", "Select one receipt.");
                                item = selected[0];
                                if (i.Regions != null)
                                {
                                    ValidateRegions(i.Regions, review.PageCount);
                                    item.Regions = Serialization.Write(i.Regions);
                                }
                            }
                            var scopedRegions = Regions(item);
                            ValidateRegions(scopedRegions, review.PageCount);
                            Guard.Require(!all.Where(g => Active(g) && g.Id != item.Id).Any(g => Regions(g).Any(a => scopedRegions.Any(b => Overlap(a,b)))),
                                "region_overlap", "Ajustează zonele suprapuse înainte de recitire.", "Adjust overlapping regions before re-reading.", 409);
                            var original = report.Attachments.Single(a => a.Id == document && !a.Archived);
                            var scoped = await ScopedReceiptRecognition.Reread(db, report, original, item, store, config, c);
                            var candidates = scoped.Candidates;
                            // Do not mix values from multiple recognized receipts in a user-selected crop.
                            item.Fields = Serialization.Write(candidates.Count == 1 ? candidates[0].Fields : new Dictionary<string,OcrField>());
                            item.Taxes = Serialization.Write(candidates.Count == 1 ? candidates[0].Taxes : new List<OcrTax>());
                            item.CorrectedExpense = null;
                            var warnings = candidates.Count == 1 ? candidates[0].Warnings.ToList() : new List<string>();
                            if (candidates.Count > 1)
                                warnings.Add("BOUNDARY_REVIEW: Zona selectată pare să conțină mai multe bonuri. Separă-le. / The selected area appears to contain multiple receipts. Separate them.");
                            else
                                warnings.Add("BOUNDARY_CONFIRMED: Zona selectată a fost recitită separat. Verifică toate valorile. / Selected area was independently re-read. Check all values.");
                            if (candidates.Count == 0)
                                warnings.Add("OCR nu a identificat valori sigure. Completează manual din regiunea selectată. / OCR found no reliable values. Enter them manually from the selected region.");
                            item.Warnings = Serialization.Write(warnings.Distinct().ToList());
                        }
                        else if (i.Action == "confirm-single")
                        {
                            var source = report.Attachments.Single(a => a.Id == document);
                            Guard.Require(source.ReceiptMode == "Single" && selected.Count == 1
                                && all.Count(Active) == 1 && selected[0].SourceKey.StartsWith("single:")
                                && selected[0].ExpenseId == null, "group_state",
                                "Confirmarea este permisă doar pentru un bon unic neverificat.",
                                "Confirmation is allowed only for a single unverified receipt.", 409);
                            var item = selected[0];
                            var warnings = Serialization.Read<List<string>>(item.Warnings);
                            Guard.Require(warnings.Any(w => w.StartsWith("MULTIPLE_SECTIONS_SINGLE:") || w.StartsWith("BOUNDARY_REVIEW:")),
                                "group_state", "Bonul nu necesită confirmare suplimentară.",
                                "This receipt does not require additional confirmation.", 409);
                            // Import already removed conflicting values. Confirming
                            // the original must not erase the remaining reliable
                            // suggestions or subsequent user corrections.
                            warnings.RemoveAll(w => w.StartsWith("MULTIPLE_SECTIONS_SINGLE:") || w.StartsWith("BOUNDARY_REVIEW:"));
                            warnings.Add("Bon unic confirmat vizual. Verifică și completează valorile din original. / Single receipt visually confirmed. Review and complete values from the original.");
                            item.Warnings = Serialization.Write(warnings.Distinct().ToList());
                        }
                        else if (i.Action == "confirm-boundaries")
                        {
                            Guard.Require(selected.Count == 1, "group", "Selectează un bon.", "Select one receipt.");
                            var item = selected[0];
                            Guard.Require(!all.Where(g => Active(g) && g.Id != item.Id).Any(g => Regions(g).Any(a => Regions(item).Any(b => Overlap(a,b)))),
                                "region_overlap", "Corectează regiunile suprapuse înainte de confirmare.", "Correct overlapping regions before confirmation.", 409);
                            var warnings = Serialization.Read<List<string>>(item.Warnings).Where(w => !w.StartsWith("BOUNDARY_REVIEW:")).ToList();
                            warnings.Add("BOUNDARY_CONFIRMED: Delimitare confirmată manual. / Boundaries confirmed manually.");
                            item.Warnings = Serialization.Write(warnings.Distinct().ToList());
                        }
                        else if (i.Action == "regions")
                        {
                            Guard.Require(selected.Count == 1, "group", "Selectează un grup.", "Select one group.");
                            ValidateRegions(i.Regions ?? [], review.PageCount);
                            selected[0].Regions = Serialization.Write(i.Regions);
                            Populate(selected[0], (i.Regions ?? []).ToList());
                            var warnings = Serialization.Read<List<string>>(selected[0].Warnings)
                                .Where(w => !w.StartsWith("BOUNDARY_REVIEW:") && !w.StartsWith("MULTIPLE_SECTIONS_SINGLE:")).ToList();
                            warnings.Add("BOUNDARY_CONFIRMED: Delimitare modificată manual; verifică toate valorile. / Boundaries edited manually; verify all values.");
                            selected[0].Warnings = Serialization.Write(warnings.Distinct().ToList());
                        }
                        else if (i.Action == "merge")
                        {
                            Guard.Require(
                                selected.Count >= 2,
                                "group",
                                "Selectează cel puțin două grupuri.",
                                "Select at least two groups."
                            );
                            New(selected.SelectMany(Regions).Distinct().OrderBy(r => r.Page).ToList(), selected[0]);
                            foreach (var g in selected)
                                g.State = "Merged";
                        }
                        else if (i.Action == "split")
                        {
                            Guard.Require(selected.Count == 1, "group", "Selectează un grup.", "Select one group.");
                            var split = (i.Pages ?? []).ToHashSet();
                            var regions = Regions(selected[0]);
                            var a = regions.Where(r => split.Contains(r.Page)).ToList();
                            var b = regions.Where(r => !split.Contains(r.Page)).ToList();
                            Guard.Require(
                                a.Count > 0 && b.Count > 0,
                                "split",
                                "Alege o parte din paginile grupului.",
                                "Choose some of the group's pages."
                            );
                            New(a, selected[0]);
                            New(b, selected[0]);
                            selected[0].State = "Split";
                        }
                        else if (i.Action == "discard")
                        {
                            Guard.Require(selected.Count == 1, "group", "Selectează un bon.", "Select one receipt.");
                            // A genuine abandonment must not leave a phantom pending
                            // receipt or archive a source used by another expense.
                            var source = report.Attachments.Single(a => a.Id == document && !a.Archived);
                            var group = selected[0];
                            group.State = "Deleted";
                            var remaining = all.Where(Active).ToList();
                            if (remaining.Count == 0 && !report.Lines.Any(l => !l.Archived && source.Covers(l.Id)))
                            {
                                source.Archived = true;
                            }
                            else
                            {
                                var dispositions = Serialization.Read<List<PageDisposition>>(review.Dispositions);
                                foreach (var page in Regions(group).Select(r => r.Page).Distinct())
                                    if (!remaining.Any(g => Regions(g).Any(r => r.Page == page))
                                        && !dispositions.Any(p => p.Page == page))
                                        dispositions.Add(new(page, i.Reason!));
                                review.Dispositions = Serialization.Write(dispositions);
                            }
                        }
                        else if (i.Action == "supporting" || i.Action == "delete")
                        {
                            Guard.Require(selected.Count > 0, "group", "Selectează un grup.", "Select a group.");
                            var dispositions = Serialization.Read<List<PageDisposition>>(review.Dispositions);
                            foreach (var g in selected)
                            {
                                g.State = i.Action == "supporting" ? "Supporting" : "Deleted";
                                if (i.Action == "supporting")
                                    foreach (var page in Regions(g).Select(r => r.Page).Distinct())
                                        if (!dispositions.Any(p => p.Page == page))
                                            dispositions.Add(new(page, i.Reason!));
                            }
                            review.Dispositions = Serialization.Write(dispositions);
                        }
                        else
                            throw new DomainException("action", "Acțiune invalidă.", "Invalid action.");
                        Reports.Touch(report);
                        svc.Log(
                            c.User,
                            id,
                            document.ToString(),
                            "DocumentGroupsChanged",
                            before,
                            new
                            {
                                i.Action,
                                review.Dispositions,
                                groups = selected.Select(g => new
                                {
                                    g.Id,
                                    g.State,
                                    g.Regions,
                                }),
                                created = added.Select(g => new
                                {
                                    g.Id,
                                    g.Regions,
                                    g.Parents,
                                }),
                            },
                            i.Reason
                        );
                        return Api.View(report);
                    }
                )
        );
        api.MapPost(
            "/reports/{id:guid}/documents/{document:guid}/pages/{page:int}/coverage",
            async (Guid id, Guid document, int page, PageCoverageCommand input, Db db, Reports svc, HttpContext c) =>
                await Api.Atomic(db, c, input, async () =>
                {
                    var report = await svc.Version(id, input.Version, c.User);
                    svc.Edit(report, c.User, "Receipt coverage attestation");
                    var source = report.Attachments.SingleOrDefault(a => a.Id == document && !a.Archived);
                    Guard.Require(source != null && source.Scan == "Clean", "source",
                        "Document sursă indisponibil.", "Source is unavailable.", 404);
                    var review = await db.DocumentReviews.SingleAsync(r => r.Id == document && r.ReportId == id);
                    var groups = await db.DocumentGroups.Where(g => g.BundleId == document).ToListAsync();
                    Guard.Require(RequiresReceiptCoverage(source!, groups), "coverage",
                        "Confirmarea numărului de bonuri nu este necesară pentru acest document.",
                        "Coverage attestation is not required for this document.", 409);
                    Guard.Require(page >= 1 && page <= review.PageCount && page == input.Page, "page",
                        "Pagină invalidă.", "Invalid page.");
                    var expected = VisibleGroupsOnPage(groups, page);
                    var supporting = Serialization.Read<List<PageDisposition>>(review.Dispositions)
                        .Any(d => d.Page == page);
                    Guard.Require(expected > 0 || supporting, "coverage_unassigned",
                        "Atribuie pagina sau marcheaz-o justificativă înainte de confirmare.",
                        "Assign or mark the page as supporting before confirmation.", 409);
                    Guard.Require(groups.Where(g => Active(g) && Regions(g).Any(r => r.Page == page))
                        .All(g => g.State == "Verified"), "coverage_unverified",
                        "Verifică întâi toate bonurile identificate pe pagină.",
                        "Verify the identified receipts on the page first.", 409);
                    Guard.Require(input.VisibleReceipts == expected, "coverage_count",
                        "Numărul bonurilor vizibile diferă de grupurile verificate. Delimitează bonurile lipsă.",
                        "The visible receipt count differs from verified groups; add the missing receipt regions.", 409);
                    var signature = CoverageSignature(review, groups, page);
                    DocumentEvents.Emit(db, id, document, "ReceiptCoverageConfirmed",
                        Reports.Actor(c.User), page + "|" + signature,
                        new PageCoverageEvidence(page, input.VisibleReceipts, signature));
                    Reports.Touch(report);
                    svc.Log(c.User, id, document.ToString(), "ReceiptCoverageConfirmed",
                        after: new { page, input.VisibleReceipts, signature },
                        reason: "Manual visual inspection of every receipt on the page");
                    return Api.View(report);
                })
        );
        api.MapPost(
            "/reports/{id:guid}/documents/{document:guid}/pages",
            async (Guid id, Guid document, PageCommand i, Db db, Reports svc, HttpContext c) =>
                await Api.Atomic(
                    db,
                    c,
                    i,
                    async () =>
                    {
                        var report = await svc.Version(id, i.Version, c.User);
                        OcrAccess.RequireTools(report, c.User);
                        svc.Edit(report, c.User, i.Reason);
                        Guard.Reason(i.Reason);
                        Guard.Require(
                            report.Attachments.Any(a => a.Id == document && !a.Archived),
                            "source",
                            "Document sursă indisponibil.",
                            "Source unavailable."
                        );
                        var review = await db.DocumentReviews.SingleAsync(r => r.Id == document && r.ReportId == id);
                        Guard.Require(
                            i.Page >= 1 && i.Page <= review.PageCount,
                            "page",
                            "Pagină invalidă.",
                            "Invalid page."
                        );
                        var before = review.Dispositions;
                        var pages = Serialization.Read<List<PageDisposition>>(before);
                        pages.RemoveAll(p => p.Page == i.Page);
                        if (i.Supporting)
                            pages.Add(new(i.Page, i.Reason));
                        review.Dispositions = Serialization.Write(pages);
                        Reports.Touch(report);
                        svc.Log(
                            c.User,
                            id,
                            document.ToString(),
                            "PageDispositionChanged",
                            before,
                            review.Dispositions,
                            i.Reason
                        );
                        return Api.View(report);
                    }
                )
        );
        api.MapGet(
            "/reports/{id:guid}/documents/{document:guid}/feedback",
            async (Guid id, Guid document, Db db, Reports svc, HttpContext c) =>
            {
                var report = await svc.Get(id, c.User);
                OcrAccess.RequireAudit(report, c.User);
                Guard.Require(
                    report.Attachments.Any(a => a.Id == document),
                    "missing",
                    "Document inexistent.",
                    "Document not found.",
                    404
                );
                return await Feedback(db, id, document);
            }
        );
        api.MapGet(
            "/reports/{id:guid}/documents/{document:guid}/extractions",
            async (Guid id, Guid document, Db db, Reports svc, HttpContext c) =>
            {
                var report = await svc.Get(id, c.User);
                OcrAccess.RequireReadTools(report, c.User);
                Guard.Require(
                    report.Attachments.Any(a => a.Id == document),
                    "missing",
                    "Document inexistent.",
                    "Document not found.",
                    404
                );
                return await db
                    .ExtractionAttempts.Where(a => a.BundleId == document)
                    .OrderBy(a => a.Created)
                    .Select(a => new
                    {
                        a.Id,
                        a.Created,
                        a.Fingerprint,
                        a.Json,
                    })
                    .ToListAsync();
            }
        );
    }
}
