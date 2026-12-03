using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;

namespace Decont;

public record WorkflowDelivery(string To,string[] AdditionalTo,string? Cc,string Subject,string Text);

public static class WorkflowEmails
{
    public const int FirstDraftDays=3, SecondDraftDays=7, DigestHour=8;
    public static bool EmployeeEvent(string action)=>action is "approve" or "PaymentSubmitted";
    static DateTime Local(DateTime utc)=>TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(utc,DateTimeKind.Utc),
        TimeZoneInfo.FindSystemTimeZoneById("Europe/Bucharest"));
    static Guid Marker(string key)=>new(SHA256.HashData(Encoding.UTF8.GetBytes("workflow-email-v1:"+key)).AsSpan(0,16));
    static async Task<User?> Recipient(Db db,string id,DateOnly day)
    {
        if(string.IsNullOrWhiteSpace(id))return null;
        var user=await db.Users.FindAsync(id);
        return user!=null&&user.Active&&!string.IsNullOrWhiteSpace(user.Email)
            &&await PlatformFeatures.Active(db,user,day)?user:null;
    }
    static async Task Queue(Db db,string key,string userId,Guid reportId,string action,DateTime now,
        string to,string[] additionalTo,string? cc,string subject,string body,int? revision=null,Guid? paymentId=null)
    {
        var id=Marker(key);
        if(db.Jobs.Local.Any(j=>j.Id==id)||await db.Jobs.AnyAsync(j=>j.Id==id))return;
        if(db.Notices.Local.Any(n=>n.Id==id)||await db.Notices.AnyAsync(n=>n.Id==id))return;
        // Durable deterministic marker; no automatic resend after uncertain SMTP delivery.
        db.Notices.Add(new Notice{Id=id,UserId=userId,ReportId=reportId,Event="EmailQueued:"+action,At=now,Read=true,Hidden=true});
        db.Jobs.Add(new Job{Id=id,Kind="Email",Due=now,Json=Serialization.Write(new{
            to,additionalTo,cc,reportId,userId,action,subject,text=body,workflowPolicy=1,createdAt=now,revision,paymentId})});
    }
    public static async Task ApprovalRequest(Db db,Report r,IEnumerable<string> recipients,string action)
    {
        var now=DateTime.UtcNow;var day=DateOnly.FromDateTime(Local(now));
        var users=new List<User>();
        foreach(var id in recipients.Distinct())
        {
            if(id==r.EmployeeId)continue;
            var user=await Recipient(db,id,day);if(user!=null)users.Add(user);
        }
        var employee=await Recipient(db,r.EmployeeId,day);
        var addresses=users.Select(u=>u.Email!).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
        if(addresses.Length==0)return;
        var cc=employee?.Email;if(addresses.Contains(cc,StringComparer.OrdinalIgnoreCase))cc=null;
        await Queue(db,$"submit:{r.Id}:{r.Revision}:{action}",users[0].Id,r.Id,action,now,
            addresses[0],addresses.Skip(1).ToArray(),cc,$"Decont / Expense report {r.Number} — aprobare / approval",
            $"Decontul {r.Number} necesită aprobarea managerului. Accesează platforma pentru verificare.\n\nExpense report {r.Number} requires manager approval. Open the platform to review.",r.Revision);
    }
    public static async Task Employee(Db db,Report r,string action,Guid? paymentId=null)
    {
        if(!EmployeeEvent(action))return;
        var now=DateTime.UtcNow;var user=await Recipient(db,r.EmployeeId,DateOnly.FromDateTime(Local(now)));
        if(user==null)return;
        var approved=action=="approve";
        await Queue(db,$"employee:{r.Id}:{r.Revision}:{action}"+(paymentId.HasValue?":"+paymentId.Value.ToString("N"):""),user.Id,r.Id,action,now,user.Email!,[],null,
            $"Decont / Expense report {r.Number} — "+(approved?"aprobat / approved":"procesat spre plată / processed for payment"),
            approved?$"Decontul {r.Number} a fost aprobat de manager. Urmează verificarea Finance.\n\nExpense report {r.Number} has received manager approval. Finance review is next."
            :$"Rambursarea personală aferentă decontului {r.Number} a fost procesată spre plată. Executarea bancară nu este încă confirmată.\n\nThe personal reimbursement for expense report {r.Number} has been processed for payment. Bank execution has not yet been confirmed.",r.Revision,paymentId);
    }
    public static async Task FollowUp(Db db,DateTime now)
    {
        var local=Local(now);var day=DateOnly.FromDateTime(local);
        if(local.Hour>=DigestHour&&(await NotificationPolicies.Channels(db,"ManagerDigest")).Item2)
        {
            var pending=await db.Reports.AsNoTracking().Where(r=>r.State==States.Manager||r.State==States.Reapproval)
                .Include(r=>r.Lines).ToListAsync();
            var groups=new Dictionary<string,List<Report>>();
            foreach(var r in pending)
                foreach(var manager in await FinanceApprovalPlan.PendingRecipients(db,r,day))
                {
                    if(!groups.TryGetValue(manager,out var list))groups[manager]=list=[];
                    list.Add(r);
                }
            foreach(var (id,reports) in groups)
            {
                var manager=await Recipient(db,id,day);if(manager==null||reports.Count==0)continue;
                var body=await DigestBody(db,reports,now,day);
                await Queue(db,$"manager:{id}:{day:yyyy-MM-dd}",id,Guid.Empty,"ManagerDigest",now,
                    manager.Email!,[],null,$"Aprobări restante / Outstanding approvals — {day:yyyy-MM-dd}",body);
            }
        }
        if(!(await NotificationPolicies.Channels(db,"DraftReminder")).Item2)return;
        var cutoff=now.AddDays(-FirstDraftDays);
        var drafts=await db.Reports.AsNoTracking().Where(r=>r.State==States.Draft&&r.Updated<=cutoff).ToListAsync();
        foreach(var r in drafts)
        {
            var first=await db.Notices.AsNoTracking().SingleOrDefaultAsync(n=>n.Id==Marker($"draft:{r.Id}:1"));
            int number=first==null?1:2;
            if(number==2&&(r.Updated>now.AddDays(-SecondDraftDays)||first!.At>now.AddDays(-(SecondDraftDays-FirstDraftDays))))continue;
            var employee=await Recipient(db,r.EmployeeId,day);if(employee==null)continue;
            await Queue(db,$"draft:{r.Id}:{number}",employee.Id,r.Id,"DraftReminder:"+number,now,employee.Email!,[],null,
                $"Ciornă de finalizat / Draft to complete — {r.Number}",
                $"Decontul {r.Number} este încă în ciornă. Completează-l și trimite-l spre aprobare dacă este necesar. Reminder {number}/2.\n\nExpense report {r.Number} is still a draft. Complete it and submit it for approval if needed. Reminder {number}/2.");
        }
    }

    static async Task<string> DigestBody(Db db,IEnumerable<Report> reports,DateTime now,DateOnly day)
    {
        var rows=reports.DistinctBy(r=>r.Id).OrderBy(r=>r.Updated).ToList();
        var sb=new StringBuilder();
        sb.AppendLine($"Deconturi de aprobat / Reports awaiting approval: {rows.Count}");
        sb.AppendLine("Decont / Report | Angajat / Employee | Total RON | Zile / Days");
        foreach(var r in rows)
        {
            var employee=await db.Users.FindAsync(r.EmployeeId);
            var name=(employee?.Name??r.EmployeeName).Replace('\r',' ').Replace('\n',' ');
            var total=Rules.Money(r.Lines.Where(l=>!l.Archived).Sum(l=>l.Final()));
            sb.AppendLine($"{r.Number} | {name} | {total.ToString("0.00",CultureInfo.InvariantCulture)} | {Math.Max(0,(int)(now-r.Updated).TotalDays)}");
        }
        sb.AppendLine("Accesează platforma pentru aprobare. / Open the platform to approve.");
        return sb.ToString();
    }

    // Revalidate at send time. A queued reminder is not permission to send
    // obsolete pending reports or to an address that has since changed.
    public static async Task<WorkflowDelivery?> PrepareDelivery(Db db,JsonElement data,DateTime now)
    {
        var subject=data.GetProperty("subject").GetString()??"";
        var body=data.GetProperty("text").GetString()??"";
        if(!data.TryGetProperty("workflowPolicy",out var policy)||policy.GetInt32()!=1)
        {
            // Previous report-status jobs did not implement the new allow-list.
            // Suppress them rather than delivering unsolicited or wrongly routed emails.
            if(data.TryGetProperty("action",out _) && data.TryGetProperty("reportId",out _))return null;
            return new WorkflowDelivery(data.GetProperty("to").GetString()!,[],null,subject,body);
        }
        var action=data.GetProperty("action").GetString()??"";
        var id=data.GetProperty("userId").GetString()??"";
        var day=DateOnly.FromDateTime(Local(now));
        var eventKey=action.Split(':')[0];
        if(!(await NotificationPolicies.Channels(db,eventKey)).Item2)return null;
        if(action=="ManagerDigest")
        {
            if(data.TryGetProperty("createdAt",out var queued) && queued.TryGetDateTime(out var created)
                && DateOnly.FromDateTime(Local(created))!=day)return null;
            var manager=await Recipient(db,id,day);if(manager==null)return null;
            var pending=await db.Reports.AsNoTracking().Where(r=>r.State==States.Manager||r.State==States.Reapproval)
                .Include(r=>r.Lines).ToListAsync();
            var current=new List<Report>();
            foreach(var r in pending)
                if((await FinanceApprovalPlan.PendingRecipients(db,r,day)).Contains(id))current.Add(r);
            if(current.Count==0)return null;
            return new WorkflowDelivery(manager.Email!,[],null,subject,await DigestBody(db,current,now,day));
        }
        var report=await db.Reports.AsNoTracking().Include(r=>r.Lines)
            .SingleOrDefaultAsync(r=>r.Id==data.GetProperty("reportId").GetGuid());
        if(report==null)return null;
        if(action is "Submitted" or "ReapprovalRequired")
        {
            if(report.State is not (States.Manager or States.Reapproval))return null;
            if(data.TryGetProperty("revision",out var revision)&&revision.ValueKind==JsonValueKind.Number
                &&revision.GetInt32()!=report.Revision)return null;
            var addresses=new List<string>();
            foreach(var managerId in await FinanceApprovalPlan.PendingRecipients(db,report,day))
            {
                var manager=await Recipient(db,managerId,day);if(manager!=null)addresses.Add(manager.Email!);
            }
            var recipients=addresses.Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
            if(recipients.Length==0)return null;
            var employee=await Recipient(db,report.EmployeeId,day);
            var cc=employee?.Email;if(recipients.Contains(cc,StringComparer.OrdinalIgnoreCase))cc=null;
            return new WorkflowDelivery(recipients[0],recipients.Skip(1).ToArray(),cc,subject,body);
        }
        if(report.EmployeeId!=id)return null;
        var target=await Recipient(db,id,day);if(target==null)return null;
        if(action is "DraftReminder:1" or "DraftReminder:2")
        {
            var days=action=="DraftReminder:1"?FirstDraftDays:SecondDraftDays;
            if(report.State!=States.Draft || report.Updated>now.AddDays(-days))return null;
        }
        else if(!EmployeeEvent(action))return null;
        else
        {
            if(data.TryGetProperty("revision",out var revision)&&revision.ValueKind==JsonValueKind.Number
                &&revision.GetInt32()!=report.Revision)return null;
            if(action=="approve"&&report.State is (States.Draft or States.Manager or States.Reapproval or States.Rejected or States.Returned))
                return null;
            if(action=="PaymentSubmitted")
            {
                var items=db.PaymentItems.AsNoTracking().Where(p=>p.ReportId==report.Id&&p.Revision==report.Revision&&p.State!="Cancelled"&&p.State!="Released");
                if(data.TryGetProperty("paymentId",out var attempt)&&attempt.ValueKind==JsonValueKind.String&&attempt.TryGetGuid(out var paymentId))
                    items=items.Where(p=>p.Id==paymentId);
                else if(await db.PaymentItems.AnyAsync(p=>p.ReportId==report.Id&&p.Revision==report.Revision&&p.State=="Released"))
                    return null; // Legacy attempt-less jobs cannot be safely attributed to a retried payment.
                var state=await items.Select(p=>p.State).SingleOrDefaultAsync();
                if(state is not ("Submitted" or "Paid"))return null;
                if(state=="Paid")
                    body=$"Rambursarea personală aferentă decontului {report.Number} a fost procesată spre plată și executarea bancară a fost confirmată.\n\nThe personal reimbursement for expense report {report.Number} was processed for payment and bank execution has been confirmed.";
            }
        }
        return new WorkflowDelivery(target.Email!,[],null,subject,body);
    }
}
