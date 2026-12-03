using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;

namespace Decont;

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
        string to,string[] additionalTo,string? cc,string subject,string body)
    {
        var id=Marker(key);
        if(db.Jobs.Local.Any(j=>j.Id==id)||await db.Jobs.AnyAsync(j=>j.Id==id))return;
        if(db.Notices.Local.Any(n=>n.Id==id)||await db.Notices.AnyAsync(n=>n.Id==id))return;
        // Durable deterministic marker; no automatic resend after uncertain SMTP delivery.
        db.Notices.Add(new Notice{Id=id,UserId=userId,ReportId=reportId,Event="EmailQueued:"+action,At=now,Read=true,Hidden=true});
        db.Jobs.Add(new Job{Id=id,Kind="Email",Due=now,Json=Serialization.Write(new{
            to,additionalTo,cc,reportId,userId,action,subject,text=body,workflowPolicy=1})});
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
            $"Decontul {r.Number} necesită aprobarea managerului. Accesează platforma pentru verificare.\n\nExpense report {r.Number} requires manager approval. Open the platform to review.");
    }
    public static async Task Employee(Db db,Report r,string action)
    {
        if(!EmployeeEvent(action))return;
        var now=DateTime.UtcNow;var user=await Recipient(db,r.EmployeeId,DateOnly.FromDateTime(Local(now)));
        if(user==null)return;
        var approved=action=="approve";
        await Queue(db,$"employee:{r.Id}:{r.Revision}:{action}",user.Id,r.Id,action,now,user.Email!,[],null,
            $"Decont / Expense report {r.Number} — "+(approved?"aprobat / approved":"procesat spre plată / processed for payment"),
            approved?$"Decontul {r.Number} a fost aprobat de manager. Urmează verificarea Finance.\n\nExpense report {r.Number} has received manager approval. Finance review is next."
            :$"Rambursarea personală aferentă decontului {r.Number} a fost procesată spre plată. Executarea bancară nu este încă confirmată.\n\nThe personal reimbursement for expense report {r.Number} has been processed for payment. Bank execution has not yet been confirmed.");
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
                var rows=reports.DistinctBy(r=>r.Id).OrderBy(r=>r.Updated).ToList();
                var sb=new StringBuilder();
                sb.AppendLine($"Deconturi de aprobat / Reports awaiting approval: {rows.Count}");
                sb.AppendLine("Decont / Report | Angajat / Employee | Total RON | Zile / Days");
                foreach(var r in rows)
                {
                    var employee=await Recipient(db,r.EmployeeId,day);
                    var name=(employee?.Name??r.EmployeeName).Replace('\r',' ').Replace('\n',' ');
                    var total=Rules.Money(r.Lines.Where(l=>!l.Archived).Sum(l=>l.Final()));
                    sb.AppendLine($"{r.Number} | {name} | {total.ToString("0.00",CultureInfo.InvariantCulture)} | {Math.Max(0,(int)(now-r.Updated).TotalDays)}");
                }
                sb.AppendLine("Accesează platforma pentru aprobare. / Open the platform to approve.");
                await Queue(db,$"manager:{id}:{day:yyyy-MM-dd}",id,Guid.Empty,"ManagerDigest",now,
                    manager.Email!,[],null,$"Aprobări restante / Outstanding approvals — {day:yyyy-MM-dd}",sb.ToString());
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
}
