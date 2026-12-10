using System.Security.Cryptography;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Decont;

public static class Api
{
    public static object View(Report r, bool includeRawOcr = false) =>
        new
        {
            r.Id,
            r.Number,
            r.Purpose,
            r.EmployeeId,
            r.EmployeeName,
            r.EmployeeWorker,
            r.DepartmentCode,
            r.CostCenter,
            r.Payment,
            r.CardId,
            r.ManagerId,
            r.ApprovalOverrideManagerId,
            r.State,
            r.Version,
            r.Revision,
            r.Created,
            r.Updated,
            r.RetainUntil,
            r.LegalHold,
            attachments = r.Attachments.Where(e => !e.Archived).Select(e => new
            {
                e.Capture, e.ReceiptMode, e.UploadedBy, e.Id, e.ReportId, e.CoveredLines,
                e.Name, e.Mime, e.Size, e.Hash, e.Scan, e.Archived,
                Ocr = includeRawOcr ? e.Ocr : OcrAccess.StatusOnly(e.Ocr), e.Created,
            }),
            total = r.Lines.Where(l => !l.Archived).Sum(l => l.Final()),
            personal = Rules.Personal(r),
            lines = r
                .Lines.Where(l => !l.Archived)
                .OrderBy(l => l.Position)
                .Select(l => new
                {
                    l.Id,
                    l.Position,
                    l.ApprovalManagerId,
                    data = l.Data(),
                    l.EstimatedRon,
                    l.SettledRon,
                    l.Reconciled,
                    l.OverrideReason,
                    l.VatOverrideReason,
                    l.DuplicateDisposition,
                    l.FxVersion,
                    l.FinanceRon,
                    l.FxDecisionId,
                    l.CalculationId,
                    l.RoundingRon,
                    evidence = l.Evidence.Where(e => !e.Archived).Select(e => new
                    {
                        e.Id, e.LineId, e.Name, e.Mime, e.Size, e.Hash, e.Scan, e.Archived,
                        Ocr = includeRawOcr ? e.Ocr : OcrAccess.StatusOnly(e.Ocr), e.Created,
                    }),
                }),
        };

    private static DomainException ConcurrentWrite() => new(
        "concurrent_write",
        "Datele au fost modificate simultan. Reîncarcă și reîncearcă operațiunea.",
        "Concurrent update. Refresh and retry the operation.", 409);

    private static bool RetryablePg(PostgresException ex) =>
        ex.SqlState is "40001" or "40P01" or "23P01" or "23505";

    // Npgsql's EF execution strategy can wrap serialization failures inside
    // an InvalidOperationException/DbUpdateException. Inspect the root cause,
    // not only the outer provider exception.
    private static bool DatabaseWriteRace(Exception ex)
    {
        var root = ex.GetBaseException();
        return root is PostgresException pg && RetryablePg(pg)
            || root is SqliteException sqlite && sqlite.SqliteErrorCode is 5 or 6 or 19;
    }

    private static async Task<IResult> ReplayCommittedOperation(
        Db db, HttpContext c, object request, int successStatus)
    {
        // A concurrent identical operation can lose the unique-key insert race
        // after the first worker commits. Re-read its committed response instead
        // of reporting a conflict and inviting the client to create a new key.
        // After PostgreSQL transaction failure the original transaction is
        // disposed before this method runs.
        db.ChangeTracker.Clear();
        var key = c.Request.Headers["Idempotency-Key"].ToString();
        if (key.Length is >= 16 and <= 100)
        {
            var id = Serialization.Hash(Reports.Actor(c.User) + c.Request.Path + key);
            var hash = Serialization.Hash(Serialization.Write(request));
            var prior = await db.Idempotencies.AsNoTracking().SingleOrDefaultAsync(i => i.Id == id);
            if (prior != null)
            {
                Guard.Require(prior.RequestHash == hash, "idempotency_conflict",
                    "Identificatorul a fost reutilizat cu alte date.",
                    "Idempotency key reused with different data.", 409);
                return Results.Text(prior.Response, "application/json", statusCode: successStatus);
            }
        }
        throw ConcurrentWrite(); // Retry exact request + same key after a race.
    }

    /// <summary>
    /// All mutations use serializable isolation. A competing interval insert
    /// must never be silently accepted; map database serialization, exclusion
    /// and unique constraint conflicts to an explicit 409.
    /// </summary>
    public static async Task<IResult> Atomic(
        Db db,
        HttpContext c,
        object request,
        Func<Task<object>> work,
        int successStatus = 200
    )
    {
        try
        {
            await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable);
            var key = c.Request.Headers["Idempotency-Key"].ToString();
            Guard.Require(
                key.Length is >= 16 and <= 100,
                "idempotency",
                "Identificatorul operațiunii lipsește.",
                "Operation identifier is missing.",
                400
            );
            var id = Serialization.Hash(Reports.Actor(c.User) + c.Request.Path + key);
            var hash = Serialization.Hash(Serialization.Write(request));
            var previous = await db.Idempotencies.FindAsync(id);
            if (previous != null)
            {
                Guard.Require(
                    previous.RequestHash == hash,
                    "idempotency_conflict",
                    "Identificatorul a fost reutilizat.",
                    "Operation identifier reused with different data.",
                    409
                );
                return Results.Text(previous.Response, "application/json", statusCode: successStatus);
            }
            var result = await work();
            var response = Serialization.Write(result);
            db.Idempotencies.Add(
                new()
                {
                    Id = id,
                    Actor = Reports.Actor(c.User),
                    RequestHash = hash,
                    Response = response,
                }
            );
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Text(response, "application/json", statusCode: successStatus);
        }
        catch (Exception ex) when (DatabaseWriteRace(ex))
        {
            return await ReplayCommittedOperation(db, c, request, successStatus);
        }
    }

    public static void Map(RouteGroupBuilder api)
    {
        api.MapGet(
            "/reports/{id:guid}/expense-defaults",
            async (Guid id, string date, Db db, Reports svc, HttpContext c) =>
            {
                var report = await svc.Get(id, c.User);
                Guard.Require(DateOnly.TryParse(date, out var day), "date", "Data este invalidă.", "Invalid date.");
                var defaults = DocumentAssistance.Defaults(await db.Masters.ToListAsync(), report, day);
                var employeeCostCenter = await svc.EmployeeCostCenter(report);
                return defaults with
                {
                    CostCenter = employeeCostCenter == "" ? defaults.CostCenter : employeeCostCenter,
                    Source = employeeCostCenter == "" ? defaults.Source : "EmployeeAssignment"
                };
            }
        );
        CostCenterRouting.Map(api);
        CostCenterOwnerImports.Map(api);
        DocumentStatus.Map(api);
        DocumentIntake.Map(api);
        DocumentEvents.Map(api);
        DocumentPages.Map(api);
        OcrReviews.Map(api);
        OcrFieldSelection.Map(api);
        OcrTextSelection.Map(api);
        ReceiptFiles.Map(api);
        FinanceRouting.Map(api);
        FinanceApprovalPlan.Map(api);
        DocumentPreviews.Map(api);
        DocumentCapture.Map(api);
        PlatformFeatures.Map(api);
        SpreadsheetImports.Map(api);
        Operations.Map(api);
        EmployeeImports.Map(api);
        SupplierValidation.Map(api);
        api.MapGet(
            "/reports",
            async (Reports svc, Db db, HttpContext c) =>
            {
                var rows = await svc
                    .Scope(c.User)
                    .AsNoTracking()
                    .Include(r => r.Attachments)
                    .Include(r => r.Lines)
                    .ToListAsync();
                // Only the employee/manager names displayed by this response are needed.
                var userIds = rows.SelectMany(r => new[] { r.EmployeeId, r.ManagerId }
                    .Concat(r.Lines.Where(l=>!l.Archived && l.ApprovalManagerId != null).Select(l=>l.ApprovalManagerId!))).Distinct().ToList();
                var users = await db.Users
                    .Where(u => userIds.Contains(u.Id))
                    .ToDictionaryAsync(u => u.Id, u => u.Name);
                var actor = Reports.Actor(c.User);
                var day = DateOnly.FromDateTime(DateTime.UtcNow);
                var delegated = await db
                    .Delegations.Where(d => d.DelegateId == actor && d.From <= day && d.To >= day)
                    .Select(d => d.ManagerId)
                    .ToListAsync();
                var reportIds = rows.Select(r=>r.Id).ToList();
                var approvals = (await db.Decisions.AsNoTracking().Where(d=>reportIds.Contains(d.ReportId) && (d.Action == "approve" || d.Action == "financeApprove")).ToListAsync()).ToLookup(d=>d.ReportId);
                return rows.OrderByDescending(r => r.Updated)
                    .Select(r =>
                    {
                        var view = Serialization.Read<Dictionary<string, object?>>(Serialization.Write(View(r)));
                        view["employeeName"] = users.GetValueOrDefault(r.EmployeeId);
                        view["managerName"] = users.GetValueOrDefault(r.ManagerId);
                        var required = FinanceApprovalPlan.Required(r);
                        var approved = FinanceApprovalPlan.Approved(r, approvals[r.Id]);
                        view["approvalManagers"] = required.Select(managerId => new {
                            id = managerId, name = users.GetValueOrDefault(managerId),
                            approved = approved.Contains(managerId)
                        });
                        view["canApprove"] =
                            c.User.IsInRole("Manager") && r.EmployeeId != actor
                            && (r.State is States.Manager or States.Reapproval)
                            && required.Any(managerId => !approved.Contains(managerId)
                                && (managerId == actor || delegated.Contains(managerId)));
                        view["ageDays"] = (int)(DateTime.UtcNow - r.Created).TotalDays;
                        return view;
                    });
            }
        );
        api.MapPost(
            "/reports",
            async (CreateReport i, Reports svc, Db db, HttpContext c) =>
                await Atomic(db, c, i, async () => View(await svc.Create(c.User, i.Purpose)))
        );
        api.MapGet(
            "/reports/{id:guid}",
            async (Guid id, Reports svc, Db db, HttpContext c) =>
            {
                var r = await svc.Get(id, c.User);
                var lineIds = r.Lines.Select(l => l.Id).ToList();
                var pendingIntake = new HashSet<Guid>();
                var issues = await svc.Validate(r, pendingIntake: pendingIntake);
                if (c.User.IsInRole("Finance") || c.User.IsInRole("Auditor"))
                    issues.AddRange(await SupplierValidation.ReviewWarnings(db,r));
                else
                    issues.RemoveAll(p => p.Code is "duplicate_exact" or "duplicate_probable");
                var payment = await db.PaymentItems.AsNoTracking().Where(p=>p.ReportId==id&&p.State!="Cancelled"&&p.State!="Released")
                    .Select(p=>new{p.State,p.UpdatedAt}).SingleOrDefaultAsync();
                if(payment==null&&r.State==States.Closed)
                {
                    var recorded=await db.Audits.AsNoTracking().Where(a=>a.ReportId==id&&a.Action=="ExternalPaymentConfirmed")
                        .OrderByDescending(a=>a.Id).Select(a=>(DateTime?)a.At).FirstOrDefaultAsync();
                    if(recorded.HasValue)payment=new{State="ExternalPaid",UpdatedAt=recorded.Value};
                }
                return Results.Ok(
                    new
                    {
                        report = View(r, OcrAccess.CanReadTools(r, c.User)),
                        payment,
                        financeCanEdit = c.User.IsInRole("Finance") && States.FinanceCanCorrect(r.State)
                            && !await db.Batches.AnyAsync(b=>b.ReportId==id && (b.State=="Exported" || b.State=="Posted")),
                        managerName = await db.Users.Where(u => u.Id == r.ManagerId)
                            .Select(u => u.Name).FirstOrDefaultAsync(),
                        employeeCostCenter = await svc.EmployeeCostCenter(r),
                        approvalRouting = await CostCenterRouting.Preview(db, r),
                        approvalAssignments = await FinanceApprovalPlan.Assignments(db, r, c.User),
                        sourceGroups = await db
                            .DocumentGroups.Where(g => g.ExpenseId != null && lineIds.Contains(g.ExpenseId.Value))
                            .Select(g => new
                            {
                                g.Id,
                                g.BundleId,
                                g.ExpenseId,
                                g.State,
                                g.VerifiedAt,
                                g.VerifiedBy,
                                g.Regions,
                                g.Fields,
                                g.Taxes,
                                g.Warnings,
                                manualCountSlot = g.SourceKey.StartsWith(ReceiptCountReview.SlotPrefix),
                            })
                            .ToListAsync(),
                        issues,
                        pendingIntake,
                        timeline = await AuditViews.Read(db, await db.Audits.Where(a => a.ReportId == id)
                            .OrderBy(a => a.At).ThenBy(a => a.Id).ToListAsync()),
                        decisions = await db.Decisions.Where(d => d.ReportId == id).ToListAsync(),
                        comments = await db.Comments.Where(x => x.ReportId == id).OrderBy(x => x.At).ToListAsync(),
                        snapshots = await db
                            .Snapshots.Where(s => s.ReportId == id)
                            .Select(s => new
                            {
                                s.Revision,
                                s.Hash,
                                s.At,
                                s.Actor,
                            })
                            .ToListAsync(),
                    }
                );
            }
        );
        api.MapPatch(
            "/reports/{id:guid}",
            async (Guid id, ReportEdit i, Reports svc, Db db, HttpContext c) =>
                await Atomic(
                    db,
                    c,
                    i,
                    async () =>
                    {
                        var r = await svc.Version(id, i.Version, c.User);
                        svc.Edit(r, c.User, i.Reason);
                        var before = new
                        {
                            r.Purpose,
                            r.Payment,
                            r.CardId,
                            r.CostCenter,
                        };
                        if (i.Payment != null)
                            await svc.ConfigureHeader(r, i.Payment, i.CardId,
                                financeCorrection: c.User.IsInRole("Finance") && r.State == States.FinanceCorrection);
                        if (i.CostCenter != null)
                            await svc.ConfigureCostCenter(r, i.CostCenter);
                        r.Purpose = i.Purpose.Trim();
                        // Drafts can exist before header confirmation. Once a payment
                        // is configured, even a purpose-only edit must retain all
                        // required general details. Atomic rolls back invalid edits.
                        if (i.Payment != null || i.CostCenter != null || r.Payment != null)
                            Reports.RequireHeader(r);
                        Reports.Touch(r);
                        await svc.Reapproval(r, c.User);
                        svc.Log(
                            c.User,
                            id,
                            "Report",
                            "HeaderChanged",
                            before,
                            new
                            {
                                r.Purpose,
                                r.Payment,
                                r.CardId,
                                r.CostCenter,
                            },
                            i.Reason
                        );
                        return View(r);
                    }
                )
        );
        api.MapPost(
            "/reports/{id:guid}/lines",
            async (Guid id, LineEdit i, Reports svc, Db db, HttpContext c) =>
                await Atomic(
                    db,
                    c,
                    i,
                    async () =>
                    {
                        var r = await svc.Version(id, i.Version, c.User);
                        svc.Edit(r, c.User, i.Reason);
                        Guard.Require(
                            i.SourceAttachmentId == null
                                || r.Attachments.Any(a => a.Id == i.SourceAttachmentId && !a.Archived),
                            "source",
                            "Document sursă indisponibil.",
                            "Source document unavailable.",
                            404
                        );
                        if (i.RequireOriginal)
                            Guard.Require(i.SourceAttachmentId != null && r.Attachments.Any(a =>
                                a.Id == i.SourceAttachmentId && !a.Archived && a.Scan == "Clean"),
                                "receipt_original_required",
                                "Încarcă fotografia sau PDF-ul și așteaptă verificarea documentului înainte să salvezi bonul.",
                                "Upload a photo or PDF and wait for document scanning before saving the receipt.");
                        if (i.SourceGroupId != null)
                        {
                            var existing = await db.DocumentGroups.SingleOrDefaultAsync(g =>
                                g.Id == i.SourceGroupId && g.BundleId == i.SourceAttachmentId
                            );
                            Guard.Require(
                                existing != null,
                                "ocr_group",
                                "Grup sursă invalid.",
                                "Invalid source group."
                            );
                            if (existing!.ExpenseId != null)
                            {
                                Guard.Require(
                                    r.Lines.Any(l => !l.Archived && l.Id == existing.ExpenseId),
                                    "ocr_consumed",
                                    "Bonul sursă nu mai este activ.",
                                    "Source receipt is no longer active.",
                                    409
                                );
                                return View(r);
                            }
                        }
                        if (i.SourceAttachmentId != null && i.SourceGroupId == null)
                            Guard.Require(
                                !await db.DocumentReviews.AnyAsync(x => x.Id == i.SourceAttachmentId),
                                "ocr_group",
                                "Selectează și verifică un grup de documente.",
                                "Select and verify a document group."
                            );
                        PlatformFeatures.AccountingPermission(c.User, i.Data, i.Reason, financeReview: States.FinanceEdit(r.State));
                        Guard.Require(
                            r.Lines.Count(l => !l.Archived) < 50,
                            "limit",
                            "Limita este de 50 de cheltuieli.",
                            "Maximum 50 expenses."
                        );
                        var l = new Line { ReportId = id, Position = r.Lines.Count + 1 };
                        await svc.Apply(l, i.Data, financeSupplierCorrection: Reports.CanFinanceEdit(r, c.User));
                        if (i.FinanceFx != null)
                            await FinancialCalculations.ApplyReceiptFx(db,svc,r,l,c.User,i.FinanceFx,i.Reason);
                        r.Lines.Add(l);
                        db.Lines.Add(l);
                        if (i.SourceGroupId != null)
                        {
                            Guard.Require(
                                i.SourceAttachmentId != null,
                                "source",
                                "Lipsește documentul sursă.",
                                "Source document is missing."
                            );
                            await OcrReviews.Verify(
                                db,
                                svc,
                                r,
                                l,
                                i.SourceAttachmentId!.Value,
                                i.SourceGroupId.Value,
                                c,
                                i.Reason
                            );
                        }
                        else
                            DocumentCapture.Link(r, l, i.SourceAttachmentId, svc, c, i.Reason);
                        Reports.Touch(r);
                        svc.Log(c.User, id, l.Id.ToString(), "LineAdded", after: i.Data, reason: i.Reason);
                        await svc.Reapproval(r, c.User);
                        return View(r);
                    }
                )
        );
        api.MapPatch(
            "/reports/{id:guid}/lines/{lineId:guid}",
            async (Guid id, Guid lineId, LineEdit i, Reports svc, Db db, HttpContext c) =>
                await Atomic(
                    db,
                    c,
                    i,
                    async () =>
                    {
                        var r = await svc.Version(id, i.Version, c.User);
                        svc.Edit(r, c.User, i.Reason);
                        var l = r.Lines.Single(l => l.Id == lineId && !l.Archived);
                        PlatformFeatures.AccountingPermission(c.User, i.Data, i.Reason, l.Data().Accounting, States.FinanceEdit(r.State));
                        var before = l.Json;
                        await svc.Apply(l, i.Data, financeSupplierCorrection: Reports.CanFinanceEdit(r, c.User));
                        if (i.FinanceFx != null)
                            await FinancialCalculations.ApplyReceiptFx(db,svc,r,l,c.User,i.FinanceFx,i.Reason);
                        if (i.SourceGroupId != null)
                        {
                            Guard.Require(
                                i.SourceAttachmentId != null
                                    && r.Attachments.Any(a => a.Id == i.SourceAttachmentId && !a.Archived),
                                "source",
                                "Document sursă indisponibil.",
                                "Source document unavailable.",
                                404
                            );
                            await OcrReviews.Verify(
                                db,
                                svc,
                                r,
                                l,
                                i.SourceAttachmentId!.Value,
                                i.SourceGroupId.Value,
                                c,
                                i.Reason
                            );
                        }
                        else
                        {
                            var group = await db.DocumentGroups.SingleOrDefaultAsync(g => g.ExpenseId == l.Id);
                            if (group != null)
                                await OcrReviews.Verify(db, svc, r, l, group.BundleId, group.Id, c, i.Reason);
                            else
                                DocumentCapture.Link(r, l, i.SourceAttachmentId, svc, c, i.Reason);
                        }
                        Reports.Touch(r);
                        svc.Log(c.User, id, lineId.ToString(), "LineChanged", before, i.Data, i.Reason);
                        await svc.Reapproval(r, c.User);
                        return View(r);
                    }
                )
        );
        api.MapPost(
            "/reports/{id:guid}/lines/{lineId:guid}/archive",
            async (Guid id, Guid lineId, VersionRequest i, Reports svc, Db db, HttpContext c) =>
                await Atomic(
                    db,
                    c,
                    i,
                    async () =>
                    {
                        var r = await svc.Version(id, i.Version, c.User);
                        svc.Edit(r, c.User, i.Reason);
                        var l = r.Lines.Single(l => l.Id == lineId && !l.Archived);
                        Guard.Require(
                            !await db.Matches.AnyAsync(m => m.LineId == lineId),
                            "matched",
                            "Anulează asocierea cardului.",
                            "Undo the card match first."
                        );
                        l.Archived = true;
                        var sourceGroup = await db.DocumentGroups.SingleOrDefaultAsync(g => g.ExpenseId == l.Id);
                        if (sourceGroup != null)
                        {
                            sourceGroup.State = "ReviewRequired";
                            sourceGroup.ExpenseId = null;
                            sourceGroup.VerifiedAt = null;
                            sourceGroup.VerifiedBy = null;
                            svc.Log(
                                c.User,
                                id,
                                sourceGroup.BundleId.ToString(),
                                "VerifiedSourceReopened",
                                after: new { sourceGroup.Id, lineId },
                                reason: i.Reason
                            );
                        }
                        Reports.Touch(r);
                        svc.Log(c.User, id, lineId.ToString(), "LineArchived", before: l.Json, reason: i.Reason);
                        await svc.Reapproval(r, c.User);
                        return View(r);
                    }
                )
        );
        api.MapPost(
            "/reports/{id:guid}/lines/{lineId:guid}/duplicate",
            async (Guid id, Guid lineId, VersionRequest i, Reports svc, Db db, HttpContext c) =>
                await Atomic(
                    db,
                    c,
                    i,
                    async () =>
                    {
                        var r = await svc.Version(id, i.Version, c.User);
                        svc.Edit(r, c.User, i.Reason);
                        Guard.Require(
                            r.Lines.Count(l => !l.Archived) < 50,
                            "limit",
                            "Limita este de 50.",
                            "Maximum 50 expenses."
                        );
                        var source = r.Lines.Single(l => l.Id == lineId && !l.Archived);
                        var copy = new Line
                        {
                            ReportId = id,
                            Position = r.Lines.Count + 1,
                            Json = c.User.IsInRole("Finance")
                                ? source.Json
                                : Serialization.Write(source.Data() with { Accounting = null }),
                            EstimatedRon = source.EstimatedRon,
                            FxVersion = source.FxVersion,
                        };
                        r.Lines.Add(copy);
                        db.Lines.Add(copy);
                        Reports.Touch(r);
                        svc.Log(
                            c.User,
                            id,
                            copy.Id.ToString(),
                            "LineDuplicated",
                            after: new { source = lineId },
                            reason: i.Reason
                        );
                        await svc.Reapproval(r, c.User);
                        return View(r);
                    }
                )
        );
        api.MapPost(
            "/reports/{id:guid}/submit",
            async (Guid id, VersionRequest i, Reports svc, Db db, HttpContext c) =>
                await Atomic(
                    db,
                    c,
                    i,
                    async () =>
                    {
                        var r = await svc.Version(id, i.Version, c.User);
                        await svc.Submit(r, c.User);
                        return View(r);
                    }
                )
        );
        api.MapPost(
            "/reports/{id:guid}/actions/{action}",
            async (Guid id, string action, VersionRequest i, Reports svc, Db db, HttpContext c) =>
                await Atomic(
                    db,
                    c,
                    i,
                    async () =>
                    {
                        var r = await svc.Version(id, i.Version, c.User);
                        await svc.Action(r, c.User, action, i.Reason, i.ApprovalManagerId, i.ExternalPaymentReference, i.CheckedExternalPayment);
                        return View(r);
                    }
                )
        );
        api.MapGet(
            "/reports/{id:guid}/snapshots/{revision:int}",
            async (Guid id, int revision, Reports svc, Db db, HttpContext c) =>
            {
                await svc.Get(id, c.User);
                var s = await db.Snapshots.SingleAsync(s => s.ReportId == id && s.Revision == revision);
                return Results.Text(s.Json, "application/json");
            }
        );
        // Read-only financial preview: reuse the exact submit/preflight arithmetic, including RON tolerance.
        api.MapPost(
            "/vat-validation",
            async (ExpenseData d, Db db, bool? entry) =>
            {
                Guard.Require(d.Amount != 0, "amount", "Suma nu poate fi zero.", "Amount cannot be zero.");
                Guard.Require(DateOnly.TryParse(d.Date, out var day), "date", "Data nu este validă.", "Invalid date.");
                var masters = await db.Masters.ToListAsync();
                if (d.CalculateVatBases)
                    d = ReceiptVatEntry.Calculate(d, masters, (await FinancialCalculations.Policy(db, d.Currency, day)).Policy);
                decimal estimated = Rules.Money(d.Amount);
                if (d.Currency != "RON")
                {
                    var fx = await FinancialCalculations.Estimate(db, d.Currency);
                    estimated = Rules.Money(d.Amount * fx.Rate);
                }
                var line = new Line { Json = Serialization.Write(d), EstimatedRon = estimated };
                var result = await FinancialCalculations.Preview(db, line);
                if (entry == true)
                    result.Issues.RemoveAll(i => i.Code == "vat_mapping");
                return new
                {
                    issues = result.Issues,
                    expected = d.Amount,
                    reconstructed = result.Vat?.ReconstructedGross,
                    taxes = d.Taxes,
                    calculation = result,
                };
            }
        );
        api.MapGet(
            "/rules",
            async (HttpContext c, Db db) =>
            {
                var q = c.Request.Query;
                var d = new ExpenseData(
                    "",
                    "",
                    "",
                    q["date"].ToString(),
                    q["country"].ToString(),
                    q["documentType"].ToString(),
                    q["category"].ToString(),
                    "",
                    q["payment"].ToString(),
                    null,
                    "",
                    null,
                    0,
                    q["currency"].ToString(),
                    [],
                    bool.TryParse(q["hasCompanyCui"], out var has) ? has : null,
                    SupplierVatRegistered: bool.TryParse(q["supplierVatRegistered"], out var registered) ? registered : null
                );
                return Rules.FieldStates(d, await db.Masters.ToListAsync());
            }
        );
        api.MapGet(
            "/masters",
            async (Db db) =>
                await db
                    .Masters.Where(m =>
                        new[]
                        {
                            "costCenters",
                            "projects",
                            "expenseTypes",
                            "cards",
                            "vat",
                            "fx",
                            "fieldRules",
                            "countries",
                            "documentTypes",
                            "policies",
                        }.Contains(m.Kind)
                    )
                    .ToListAsync()
        );
        NotificationInbox.Map(api);
        api.MapPost(
            "/reports/{id:guid}/lines/{lineId:guid}/evidence",
            async (Guid id, Guid lineId, HttpContext c, Db db, Reports svc, IStore store) =>
                await ReceiptFiles.Upload(id, lineId, c, db, svc, store)
        );
        api.MapGet(
            "/evidence/{id:guid}",
            async (Guid id, Db db, Reports svc, IStore store, HttpContext c) =>
            {
                var e = await db.Evidence.SingleAsync(e => e.Id == id);
                var l = await db.Lines.SingleAsync(l => l.Id == e.LineId);
                await svc.Get(l.ReportId, c.User);
                Guard.Require(
                    e.Scan == "Clean",
                    "quarantine",
                    "Documentul nu a trecut verificarea.",
                    "Document has not passed scanning."
                );
                var bytes = await store.Get(e.Key);
                Guard.Require(
                    Convert.ToHexString(SHA256.HashData(bytes)) == e.Hash,
                    "integrity",
                    "Integritatea documentului este invalidă.",
                    "Document integrity check failed."
                );
                return Results.File(bytes, e.Mime, enableRangeProcessing: true);
            }
        );
        api.MapPost(
            "/reports/{id:guid}/evidence/{eid:guid}/archive",
            async (Guid id, Guid eid, VersionRequest i, Db db, Reports svc, HttpContext c) =>
                await Atomic(
                    db,
                    c,
                    i,
                    async () =>
                    {
                        var r = await svc.Version(id, i.Version, c.User);
                        svc.Edit(r, c.User, i.Reason);
                        var e = r.Lines.SelectMany(l => l.Evidence).Single(e => e.Id == eid);
                        e.Archived = true;
                        Reports.Touch(r);
                        svc.Log(c.User, id, eid.ToString(), "EvidenceArchived", reason: i.Reason);
                        return View(r);
                    }
                )
        );
    }
}

public record CreateReport(string Purpose);

public record ReportEdit(long Version, string Purpose, string? Reason, string? Payment = null, Guid? CardId = null, string? CostCenter = null);

public record LineEdit(
    long Version,
    ExpenseData Data,
    string? Reason,
    Guid? SourceAttachmentId = null,
    Guid? SourceGroupId = null,
    bool RequireOriginal = false,
    ReceiptFxAdjustment? FinanceFx = null
);

public record VersionRequest(long Version, string? Reason, string? ApprovalManagerId = null,
    string? ExternalPaymentReference = null, bool CheckedExternalPayment = false);
