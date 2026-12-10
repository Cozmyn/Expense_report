using System.Security.Claims;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Decont;

public record ReceiptApprovalInput(Guid LineId, string? ManagerId);
public record ApprovalPlanInput(long Version, string EmployeeId, string? ManagerId,
    List<ReceiptApprovalInput> Lines, string Reason);

public static class FinanceApprovalPlan
{
    public static string Effective(Report report, Line line) => line.ApprovalManagerId ?? report.ManagerId;

    public static List<string> Required(Report report)
    {
        var lines = report.Lines.Where(l => !l.Archived).ToList();
        return (lines.Count == 0 ? new[] { report.ManagerId } : lines.Select(l => Effective(report, l)))
            .Where(id => !string.IsNullOrWhiteSpace(id)).Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal).ToList();
    }

    public static HashSet<string> Approved(Report report, IEnumerable<Decision> decisions)
    {
        var required = Required(report);
        var legacyPlan = report.ApprovalOverrideManagerId == null
            && !report.Lines.Any(l => !l.Archived && l.ApprovalManagerId != null);
        // Old decisions had no explicit assignment. They are valid only for
        // the legacy single-manager plan, never as approval of multiple owners.
        return decisions.Where(d => d.ReportId == report.Id && d.Revision == report.Revision && (d.Action == "approve" || d.Action == "financeApprove"))
            .Select(d => d.ApprovalManagerId ?? (legacyPlan && required.Count == 1 ? required[0] : ""))
            .Where(id => required.Contains(id)).ToHashSet(StringComparer.Ordinal);
    }

    public static async Task<HashSet<string>> Approved(Db db, Report report) =>
        Approved(report, await db.Decisions.AsNoTracking().Where(d => d.ReportId == report.Id
            && d.Revision == report.Revision && (d.Action == "approve" || d.Action == "financeApprove")).ToListAsync());

    public static async Task<bool> AllApproved(Db db, Report report, string? justApproved = null)
    {
        var required = Required(report);
        if (required.Count == 0 || report.Lines.Any(l => !l.Archived && string.IsNullOrWhiteSpace(Effective(report,l))))
            return false;
        var approved = await Approved(db, report);
        if (justApproved != null) approved.Add(justApproved);
        return required.All(approved.Contains);
    }

    public static async Task<User?> ValidManager(Db db, string? id, string employeeId)
    {
        if (string.IsNullOrWhiteSpace(id) || id == employeeId) return null;
        var manager = await db.Users.AsNoTracking().SingleOrDefaultAsync(u => u.Id == id && u.Active);
        if (manager == null || !await PlatformFeatures.Active(db,manager,DateOnly.FromDateTime(DateTime.UtcNow))
            || !await db.UserRoles.Join(db.Roles, ur=>ur.RoleId, role=>role.Id,
            (ur, role)=>new { ur.UserId, role.Name }).AnyAsync(x=>x.UserId == id && x.Name == "Manager")) return null;
        return manager;
    }

    public static async Task<List<Problem>> Problems(Db db, Report report, string? defaultManager)
    {
        var result = new List<Problem>();
        foreach (var line in report.Lines.Where(l=>!l.Archived && l.ApprovalManagerId != null))
            if (await ValidManager(db, line.ApprovalManagerId, report.EmployeeId) == null)
                result.Add(new("line_approver_invalid", "Aprobatorul bonului trebuie să fie un manager activ, diferit de angajat.",
                    "Receipt approver must be an active manager other than the employee.", line.Id));
        return result;
    }

    public static async Task<List<string>> Authorized(Db db, Report report, ClaimsPrincipal actor)
    {
        var id = Reports.Actor(actor);
        if (!actor.IsInRole("Manager") || id == report.EmployeeId) return [];
        var day = DateOnly.FromDateTime(DateTime.UtcNow);
        var delegated = await db.Delegations.Where(d=>d.DelegateId == id && d.From <= day && d.To >= day)
            .Select(d=>d.ManagerId).ToListAsync();
        var result = new List<string>();
        foreach (var required in Required(report))
            if ((required == id || delegated.Contains(required))
                && await ValidManager(db, required, report.EmployeeId) != null)
                result.Add(required);
        return result;
    }

    public static async Task<List<string>> PendingAuthorized(Db db, Report report, ClaimsPrincipal actor)
    {
        var approved = await Approved(db, report);
        return (await Authorized(db, report, actor)).Where(id => !approved.Contains(id)).ToList();
    }

    public static async Task<List<string>> PendingRecipients(Db db, Report report, DateOnly day)
    {
        var approved = await Approved(db, report);
        var pending = Required(report).Where(id => !approved.Contains(id)).ToList();
        var recipients = new HashSet<string>(StringComparer.Ordinal);
        // Match the decision authority: the assigned manager and valid current
        // delegates, excluding the employee. A delegate may cover several owners
        // but gets one message for the report.
        foreach (var managerId in pending)
        {
            if (await ValidManager(db, managerId, report.EmployeeId) == null)
                continue;
            recipients.Add(managerId);
            var delegates = await db.Delegations.AsNoTracking()
                .Where(d => d.ManagerId == managerId && d.From <= day && d.To >= day)
                .Select(d => d.DelegateId).Distinct().ToListAsync();
            foreach (var id in delegates)
                if (await ValidManager(db, id, report.EmployeeId) != null)
                    recipients.Add(id);
        }
        return recipients.Order(StringComparer.Ordinal).ToList();
    }

    public static async Task Notify(Db db, Reports svc, Report report, string action)
    {
        var recipients = await PendingRecipients(db, report, DateOnly.FromDateTime(DateTime.UtcNow));
        foreach (var id in recipients)
            await svc.Notify(report, id, action);
        if ((action is "Submitted" or "ReapprovalRequired") && (await NotificationPolicies.Channels(db, action)).Item2)
            await WorkflowEmails.ApprovalRequest(db, report, recipients, action);
    }

    public static async Task<object[]> Assignments(Db db, Report report, ClaimsPrincipal actor)
    {
        var decisions = await db.Decisions.AsNoTracking().Where(d=>d.ReportId==report.Id && d.Revision==report.Revision).ToListAsync();
        var approved = Approved(report, decisions);
        var forced = decisions.Where(d=>d.Action=="financeApprove").Select(d=>d.ApprovalManagerId).ToHashSet();
        var permitted = await Authorized(db, report, actor);
        var required = Required(report);
        var names = await db.Users.Where(u=>required.Contains(u.Id)).ToDictionaryAsync(u=>u.Id,u=>u.Name);
        return required.Select(id =>
        {
            var lines = report.Lines.Where(l=>!l.Archived && Effective(report,l)==id).OrderBy(l=>l.Position).ToList();
            return (object)new {
                managerId = id, managerName = names.GetValueOrDefault(id) ?? id,
                lineIds = lines.Select(l=>l.Id), positions = lines.Select(l=>l.Position),
                total = Rules.Money(lines.Sum(l=>l.Final())),
                approved = approved.Contains(id),
                financeApproved = forced.Contains(id),
                canApprove = (report.State is States.Manager or States.Reapproval) && permitted.Contains(id) && !approved.Contains(id)
            };
        }).ToArray();
    }

    private static void FinanceActor(Report report, ClaimsPrincipal actor)
    {
        // Corrections create an auditable revision and require fresh approval.
        // Final Finance verification of the owner's own report remains forbidden.
        Guard.Require(actor.IsInRole("Finance"),
            "forbidden", "Rolul Finance este necesar.", "Finance role required.", 403);
    }

    public static void Map(RouteGroupBuilder api)
    {
        // Lightweight list: no full validation or OCR extraction for every
        // historical report merely to display Finance's ledger.
        api.MapGet("/finance/workspace",async(Db db,Reports svc,HttpContext c)=>
        {
            var reports=await svc.Scope(c.User).AsNoTracking().Include(r=>r.Lines).ToListAsync();
            var ids=reports.Select(r=>r.Id).ToList();
            var batches=await db.Batches.AsNoTracking()
                .Where(b=>ids.Contains(b.ReportId) && (b.State=="Exported" || b.State=="Posted"))
                .Select(b=>new {b.Id,b.ReportId,b.State,b.Revision,b.Cycle,b.Reference,b.PostedAt,b.At,b.FileName,b.Key}).ToListAsync();
            var activeBatches=batches.Select(b=>b.ReportId).ToHashSet();
            var paymentStates=await db.PaymentItems.AsNoTracking().Where(p=>ids.Contains(p.ReportId)&&p.State!="Cancelled"&&p.State!="Released")
                .ToDictionaryAsync(p=>p.ReportId,p=>p.State);
            var externalPaid=(await db.Audits.AsNoTracking().Where(a=>a.ReportId!=null&&ids.Contains(a.ReportId.Value)&&a.Action=="ExternalPaymentConfirmed").Select(a=>a.ReportId!.Value).Distinct().ToListAsync()).ToHashSet();
            var postedBatches=batches.Where(b=>b.State=="Posted").ToLookup(b=>b.ReportId);
            var activeExports=batches.ToLookup(b=>b.ReportId);
            var sharedKeys=batches.Where(b=>Documents.IsCombined(b.Key)).Select(b=>b.Key).Distinct().ToList();
            var invalidKeys=(await db.Batches.AsNoTracking().Where(b=>sharedKeys.Contains(b.Key)&&(b.State=="Voided"||b.State=="Reversed")).Select(b=>b.Key).Distinct().ToListAsync()).ToHashSet();
            var users=await db.Users.AsNoTracking().ToDictionaryAsync(u=>u.Id,u=>u.Name);
            var approvals=(await db.Decisions.AsNoTracking().Where(d=>ids.Contains(d.ReportId) && (d.Action=="approve" || d.Action=="financeApprove"))
                .ToListAsync()).ToLookup(d=>d.ReportId);
            var closures=(await db.Audits.AsNoTracking().Where(a=>a.ReportId!=null && ids.Contains(a.ReportId.Value) && a.Action=="close")
                .Select(a=>new {a.ReportId,a.At}).ToListAsync()).ToLookup(a=>a.ReportId);
            return reports.OrderByDescending(r=>r.Updated).Select(r=>
            {
                var lines=r.Lines.Where(l=>!l.Archived).ToList();
                var required=Required(r);
                var approved=Approved(r,approvals[r.Id]);
                var waiting=r.State is States.Manager or States.Reapproval;
                var pending=waiting?lines.Where(l=>!approved.Contains(Effective(r,l))).ToList():new List<Line>();
                decimal Amount(IEnumerable<Line> set,string payment)=>Rules.Money(set.Where(l=>l.Data().Payment==payment).Sum(l=>l.Final()));
                DateTime? closedAt=r.State==States.Closed?closures[r.Id].Select(a=>(DateTime?)a.At).Max():null;
                var posted=postedBatches[r.Id].Where(b=>b.Revision==r.Revision)
                    .OrderByDescending(b=>b.Cycle).FirstOrDefault();
                var currentExport=activeExports[r.Id].Where(b=>b.Revision==r.Revision)
                    .OrderByDescending(b=>b.Cycle).FirstOrDefault();
                var personal=Amount(lines,"Personal");
                // ERP posting is not proof of bank payment. This flag identifies
                // only a current, posted, positive employee reimbursement for review.
                var paymentCandidate=r.State==States.Posted && personal>0
                    && posted?.PostedAt!=null && !string.IsNullOrWhiteSpace(posted.Reference);
                return new {
                    r.Id,r.Number,r.Purpose,r.EmployeeId,r.EmployeeWorker,r.CostCenter,
                    employeeName=users.GetValueOrDefault(r.EmployeeId)??r.EmployeeName,
                    r.State,r.Version,r.Created,r.Updated,closedAt,
                    postedAt=posted?.PostedAt,erpReference=posted?.Reference,
                    erpState=currentExport?.State??(r.State==States.Ready?"Ready":"NotExported"),
                    erpBatchId=currentExport?.Id,erpExportedAt=currentExport?.At,
                    erpCycle=currentExport?.Cycle,erpFileName=currentExport?.FileName,
                    erpCombined=currentExport!=null && Documents.IsCombined(currentExport.Key),
                    erpDownloadAvailable=currentExport!=null&&!invalidKeys.Contains(currentExport.Key),
                    paymentCandidate=paymentCandidate && paymentStates.GetValueOrDefault(r.Id)!="Paid",
                    paymentState=paymentStates.GetValueOrDefault(r.Id)??(r.State==States.Closed&&externalPaid.Contains(r.Id)?"ExternalPaid":null),
                    canEdit=States.FinanceCanCorrect(r.State) && !activeBatches.Contains(r.Id),
                    canExport=r.State==States.Ready && r.EmployeeId!=Reports.Actor(c.User) && !activeBatches.Contains(r.Id),
                    r.Payment,r.CardId,
                    payments=lines.Select(l=>l.Data().Payment).Append(r.Payment).Where(p=>!string.IsNullOrEmpty(p)).Distinct(),
                    cardIds=lines.Select(l=>l.Data().CardId).Append(r.CardId).Where(card=>card!=null).Distinct(),
                    approvers=required.Select(id=>new{id,name=users.GetValueOrDefault(id)??id,approved=approved.Contains(id)}),
                    receipts=lines.Count,
                    personal,card=Amount(lines,"CompanyCard"),
                    total=Rules.Money(lines.Sum(l=>l.Final())),
                    pendingPersonal=Amount(pending,"Personal"),pendingCard=Amount(pending,"CompanyCard")
                };
            });
        }).RequireAuthorization(p=>p.RequireRole("Finance"));
        var group = api.MapGroup("/finance/reports/{id:guid}").RequireAuthorization(p=>p.RequireRole("Finance"));
        group.MapPost("/start-correction", async (Guid id, VersionRequest input, Db db, Reports svc, HttpContext c) =>
            await Api.Atomic(db,c,input,async () =>
            {
                var report = await svc.Version(id,input.Version,c.User);
                FinanceActor(report,c.User);
                Guard.Reason(input.Reason);
                Guard.Require(States.FinanceCanCorrect(report.State), "state",
                    "Anulează exportul sau înregistrează reversarea ERP înainte de corecții.",
                    "Void the export or record the ERP reversal before corrections.",409);
                Guard.Require(!await db.Batches.AnyAsync(b=>b.ReportId == id && (b.State == "Exported" || b.State == "Posted")),
                    "batch", "Există un export activ.", "There is an active export.",409);
                if (report.State == States.FinanceCorrection) return Api.View(report);
                var before = report.State;
                svc.Snapshot(report,c.User);
                report.State = States.FinanceCorrection;
                Reports.Touch(report);
                svc.Log(c.User,id,"Report","FinanceCorrectionStarted",before,new {report.State,report.Revision},input.Reason);
                return Api.View(report);
            }));
        group.MapPost("/approval-plan", async (Guid id, ApprovalPlanInput input, Db db, Reports svc, UserManager<User> users, HttpContext c) =>
            await Api.Atomic(db,c,input,async () =>
            {
                var report = await svc.Version(id,input.Version,c.User);
                FinanceActor(report,c.User);
                Guard.Reason(input.Reason);
                Guard.Require(States.FinanceCanCorrect(report.State) &&
                    !await db.Batches.AnyAsync(b=>b.ReportId==id && (b.State=="Exported" || b.State=="Posted")),"state",
                    "Decontul este blocat de starea ERP.","The report is locked by ERP status.",409);
                if(report.State!=States.FinanceCorrection)
                {
                    svc.Snapshot(report,c.User);
                    report.State=States.FinanceCorrection;
                    svc.Log(c.User,id,"Report","FinanceCorrectionStarted",reason:input.Reason);
                }
                var employee = await users.FindByIdAsync(input.EmployeeId);
                Guard.Require(employee != null && (employee.Id != Reports.Actor(c.User) || employee.Id == report.EmployeeId)
                    && await PlatformFeatures.Active(db,employee,DateOnly.FromDateTime(DateTime.UtcNow))
                    && await users.IsInRoleAsync(employee,"Employee"),"employee",
                    "Alege un angajat activ; nu transfera decontul altcuiva către tine.","Choose an active employee; do not transfer someone else's report to yourself.");
                var lines = report.Lines.Where(l=>!l.Archived).ToList();
                Guard.Require(input.Lines != null && input.Lines.Count == lines.Count
                    && input.Lines.Select(x=>x.LineId).Distinct().Count()==lines.Count
                    && input.Lines.All(x=>lines.Any(l=>l.Id==x.LineId)), "lines",
                    "Planul trebuie să includă toate bonurile active din acest decont.",
                    "The plan must include all active receipts in this report.");
                var before = new {report.EmployeeId,report.ManagerId,report.ApprovalOverrideManagerId,
                    lines=lines.Select(l=>new {l.Id,l.ApprovalManagerId}).ToArray()};
                if (!string.IsNullOrWhiteSpace(input.ManagerId))
                    Guard.Require(await ValidManager(db,input.ManagerId,employee!.Id)!=null,"manager",
                        "Selectează un manager activ, diferit de angajat.","Choose an active manager other than the employee.");
                foreach (var choice in input.Lines!)
                    if (!string.IsNullOrWhiteSpace(choice.ManagerId))
                        Guard.Require(await ValidManager(db,choice.ManagerId,employee!.Id)!=null,"manager",
                            "Aprobatorul bonului trebuie să fie un manager activ, diferit de angajat.",
                            "Receipt approver must be an active manager other than the employee.");
                if (report.EmployeeId != employee!.Id)
                {
                    // Existing matches belong to the previous employee/card
                    // context. They must be undone explicitly, never moved silently.
                    var ids = lines.Select(l=>l.Id).ToList();
                    Guard.Require(!await db.Matches.AnyAsync(m=>ids.Contains(m.LineId)),"matched",
                        "Anulează alocările bancare înainte de schimbarea angajatului.",
                        "Undo bank allocations before changing the employee.");
                    report.EmployeeId=employee.Id;
                    report.EmployeeName=employee.Name;
                    report.EmployeeWorker=employee.Worker;
                    var day=DateOnly.FromDateTime(DateTime.UtcNow);
                    var assignment=await db.Assignments.SingleOrDefaultAsync(a=>a.UserId==employee.Id && a.Active
                        && a.From<=day && (a.To==null || a.To>=day));
                    report.DepartmentCode=assignment?.OrganizationCode ?? "";
                    var center=await svc.EmployeeCostCenter(report);
                    if (!string.IsNullOrWhiteSpace(center)) report.CostCenter=center;
                    foreach (var line in lines) FinancialCalculations.Invalidate(line,true);
                }
                report.ApprovalOverrideManagerId=string.IsNullOrWhiteSpace(input.ManagerId)?null:input.ManagerId;
                foreach(var choice in input.Lines!)
                    lines.Single(l=>l.Id==choice.LineId).ApprovalManagerId=string.IsNullOrWhiteSpace(choice.ManagerId)?null:choice.ManagerId;
                var route=await CostCenterRouting.Preview(db,report);
                Guard.Require(route.Ready,route.ErrorCode??"approval_route",route.MessageRo??"Alege aprobatorul.",route.MessageEn??"Choose an approver.");
                report.ManagerId=route.ManagerId!;
                Reports.Touch(report);
                svc.Log(c.User,id,"Report","FinanceApprovalPlanChanged",before,new {report.EmployeeId,report.ManagerId,
                    report.ApprovalOverrideManagerId,lines=lines.Select(l=>new{l.Id,l.ApprovalManagerId}).ToArray()},input.Reason);
                return Api.View(report);
            }));
        group.MapPost("/force-approve",async (Guid id,VersionRequest input,Db db,Reports svc,HttpContext c)=>
            await Api.Atomic(db,c,input,async()=>
            {
                var report=await svc.Version(id,input.Version,c.User);
                FinanceActor(report,c.User);
                Guard.Require(report.EmployeeId!=Reports.Actor(c.User),"self_approval",
                    "Nu îți poți aproba propriul decont.","You cannot approve your own report.",403);
                Guard.Reason(input.Reason);
                Guard.Require(report.State is States.Manager or States.Reapproval or States.FinanceCorrection,
                    "state","Aprobarea excepțională este disponibilă pentru deconturile în aprobare sau corecție.",
                    "Exceptional approval is available for reports awaiting approval or correction.",409);
                Guard.Require(!await db.Batches.AnyAsync(b=>b.ReportId==id && (b.State=="Exported" || b.State=="Posted")),
                    "batch","Există un export activ.","There is an active export.",409);
                Reports.RequireHeader(report);
                var route=await CostCenterRouting.Preview(db,report);
                Guard.Require(route.Ready,route.ErrorCode??"approval_route",route.MessageRo??"Alege aprobatorul.",route.MessageEn??"Choose an approver.");
                var before=report.State;
                if(report.State==States.FinanceCorrection)
                {
                    report.ManagerId=route.ManagerId!;
                    // Bind the exceptional decision to the current plan.
                    svc.Snapshot(report,c.User);
                }
                else Guard.Require(route.ManagerId==report.ManagerId,"approval_route_changed",
                    "Salvează planul actualizat de aprobatori înainte de aprobare.","Save the updated approval plan before approval.",409);
                var issues=await svc.Validate(report);
                Guard.Require(!issues.Any(x=>x.Blocking),"validation",Serialization.Write(issues),Serialization.Write(issues));
                var required=Required(report);
                Guard.Require(required.Count>0 && report.Lines.Any(l=>!l.Archived),"approval",
                    "Decontul trebuie să conțină bonuri și aprobatori.","The report must contain receipts and approvers.");
                var approved=await Approved(db,report);
                var snapshot=db.Snapshots.Local.SingleOrDefault(s=>s.ReportId==id && s.Revision==report.Revision)
                    ?? await db.Snapshots.SingleAsync(s=>s.ReportId==id && s.Revision==report.Revision);
                var pending=required.Where(x=>!approved.Contains(x)).ToList();
                Guard.Require(pending.Count>0,"approval","Nu există aprobări restante.","No pending approvals.");
                foreach(var manager in pending)
                    db.Decisions.Add(new Decision{ReportId=id,Revision=report.Revision,
                        Actor=Reports.Actor(c.User),ApprovalManagerId=manager,Action="financeApprove",
                        Reason=input.Reason!.Trim(),RevisionHash=snapshot.Hash});
                report.State=States.Finance;
                report.ApprovedPersonal=Rules.Personal(report);
                Reports.Touch(report);
                svc.Log(c.User,id,"Report","FinanceExceptionalApproval",before,
                    new{report.State,report.Revision,approvers=pending},input.Reason);
                await svc.EnsureVendorRequests(report);
                await svc.Notify(report,report.EmployeeId,"approve");
                return Api.View(report);
            }));
        group.MapPost("/resubmit",async (Guid id,VersionRequest input,Db db,Reports svc,HttpContext c)=>
            await Api.Atomic(db,c,input,async()=>
            {
                var report=await svc.Version(id,input.Version,c.User);
                FinanceActor(report,c.User);
                Guard.Reason(input.Reason);
                Guard.Require(report.EmployeeId != Reports.Actor(c.User) || report.State == States.FinanceCorrection,
                    "forbidden", "Deschide propriul decont pentru corecții înainte de retrimitere.", "Open your own report for correction before resubmitting.", 403);
                Guard.Require(report.State==States.FinanceCorrection || States.FinanceEdit(report.State)
                    || report.State is States.Manager or States.Reapproval,"state",
                    "Decontul nu poate fi retrimis în această stare.","Cannot resubmit this report in its current state.");
                Guard.Require(!await db.Batches.AnyAsync(b=>b.ReportId == id && (b.State == "Exported" || b.State == "Posted")),
                    "batch", "Există un export activ.", "There is an active export.",409);
                var route=await CostCenterRouting.Preview(db,report);
                Guard.Require(route.Ready,route.ErrorCode??"approval_route",route.MessageRo??"Alege aprobatorul.",route.MessageEn??"Choose an approver.");
                Reports.RequireHeader(report);
                var before=report.State;
                report.ManagerId=route.ManagerId!;
                report.State=States.Reapproval;
                var issues=await svc.Validate(report);
                Guard.Require(!issues.Any(x=>x.Blocking),"validation",Serialization.Write(issues),Serialization.Write(issues));
                svc.Snapshot(report,c.User);
                Reports.Touch(report);
                svc.Log(c.User,id,"Report","FinanceResubmitted",before,new{report.State,report.Revision,approvers=Required(report)},input.Reason);
                await svc.EnsureVendorRequests(report);
                await Notify(db,svc,report,"ReapprovalRequired");
                return Api.View(report);
            }));
    }
}
