using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Decont;

// IBANs are not master data published to the general workspace.
public sealed class EmployeeBankAccount
{
    public string UserId { get; set; } = "";
    public Guid Version { get; set; }
    public string Cipher { get; set; } = "";
    public string LastFour { get; set; } = "";
    public string ChangedBy { get; set; } = "";
    public DateTime ChangedAt { get; set; }
    public string? VerifiedBy { get; set; }
    public DateTime? VerifiedAt { get; set; }
}

public sealed class PaymentItem
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid ReportId { get; set; }
    public Guid PostingBatchId { get; set; }
    public int Revision { get; set; }
    public string EmployeeId { get; set; } = "";
    public Guid AccountVersion { get; set; }
    public string BankCipher { get; set; } = "";
    public string LastFour { get; set; } = "";
    public Guid LotId { get; set; }
    public int Sequence { get; set; }
    public long AmountMinor { get; set; }
    public string ReportNumber { get; set; } = "";
    public string EmployeeName { get; set; } = "";
    public string State { get; set; } = "Prepared";
    public string CreatedBy { get; set; } = "";
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
    public string? ApprovedBy { get; set; }
    public string? BankFormat { get; set; }
    public string? FileHash { get; set; }
    public string? FileCipher { get; set; }
    public string? ImportReference { get; set; }
    public string? BankReference { get; set; }
}

public record BankAccountInput(string Iban, string Beneficiary, string Reason);
public record BankVerificationInput(Guid Version, string Iban, string Beneficiary, string Reason);
public record PreparePaymentsInput(List<Guid> ReportIds, bool CheckedPriorPayments, string Reason);
public record PaymentTransitionInput(string Reason, string? Reference, bool CheckedExternalStatus = false);
public record PaymentRecipient(string Beneficiary, string Iban);
public record PaymentRetryEvidence(string Reference);

public static class Reimbursements
{
    // ING Business MT100 domestic payments (RON), official specification v1.0.
    public const string Mt100Format = "ING_MT100_DOMESTIC_V1";
    public static bool Enabled(IConfiguration cfg) =>
        cfg["Payments:BankFormat"] == Mt100Format && cfg.GetValue<bool>("Payments:BankTemplateVerified")
        && ValidIban(cfg["Payments:DebitIban"] ?? "")
        && NormalizeIban(cfg["Payments:DebitIban"] ?? "").Substring(4,4) == "INGB"
        && !string.IsNullOrWhiteSpace(cfg["Payments:PayerName"]);

    public static string NormalizeIban(string value) =>
        string.Concat((value ?? "").Where(c => !char.IsWhiteSpace(c))).ToUpperInvariant();

    public static bool ValidIban(string value)
    {
        var iban = NormalizeIban(value);
        if (!Regex.IsMatch(iban, @"^RO[0-9]{2}[A-Z]{4}[A-Z0-9]{16}$") || (iban.Substring(4,4) is "TREZ" or "NBOR")) return false;
        int remainder = 0;
        foreach (char c in iban[4..] + iban[..4])
        {
            if (c is >= '0' and <= '9') remainder = (remainder * 10 + c - '0') % 97;
            else remainder = (remainder * 100 + c - 'A' + 10) % 97;
        }
        return remainder == 1;
    }

    public static string BankName(string value)
    {
        var normalized = new string((value ?? "").Trim().Normalize(NormalizationForm.FormD)
            .Where(c => CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark).ToArray())
            .Normalize(NormalizationForm.FormC);
        Guard.Require(!normalized.StartsWith(':') && !normalized.StartsWith('/') &&
            Regex.IsMatch(normalized, @"^[A-Za-z0-9 /,.()'\-+:?]{1,35}$") && normalized.Any(char.IsLetterOrDigit), "beneficiary",
            "Completează numele titularului (maximum 35 caractere, conform șablonului bancar).",
            "Enter the account holder's name (up to 35 characters, according to the bank template).");
        return normalized;
    }

    private static IDataProtector Protector(IDataProtectionProvider provider, string userId, Guid version) =>
        provider.CreateProtector("decont.reimbursement.account.v1").CreateProtector(userId).CreateProtector(version.ToString("N"));

    private static PaymentRecipient Read(IDataProtectionProvider provider, string employeeId, Guid version, string cipher)
    {
        try { return Serialization.Read<PaymentRecipient>(Protector(provider,employeeId,version).Unprotect(cipher)); }
        catch (CryptographicException)
        {
            throw new DomainException("bank_account_unavailable",
                "Datele bancare protejate nu pot fi citite. Contactează administratorul; nu genera un alt lot.",
                "Protected bank details cannot be read. Contact your administrator; do not generate another lot.", 409);
        }
    }

    public static long PersonalMinor(Report report) => checked((long)(Rules.Personal(report) * 100m));

    // ING Business MT100 domestic: https://business.ing.ro/ing2/ingdocuments/MT100-file-formats.pdf
    public static byte[] RenderMt100(Guid lot, DateOnly valueDate, string debitIban, string payerName,
        IEnumerable<(PaymentRecipient Recipient,long Minor,string ReportNumber)> items)
    {
        var entries=items.ToList();
        Guard.Require(entries.Count is >0 and <=5000,"payment_count",
            "Lotul trebuie să conțină între 1 și 5.000 de plăți.","A lot must contain between 1 and 5,000 payments.");
        var debit=NormalizeIban(debitIban);
        Guard.Require(ValidIban(debit)&&debit.Substring(4,4)=="INGB","debit_account",
            "Configurează un IBAN debitor ING valid.","Configure a valid ING debit account.");
        var payer=BankName(payerName);
        string Amount(decimal minor)=> (minor/100m).ToString("0.00",CultureInfo.InvariantCulture);
        var total=Amount(entries.Sum(x=>(decimal)x.Minor));
        Guard.Require(total.Length<=17 && entries.Select(x=>x.ReportNumber).Distinct(StringComparer.Ordinal).Count()==entries.Count,
            "bank_format","Totalul sau referințele lotului nu respectă formatul MT100.",
            "The lot total or references do not match MT100.");
        var lines=new List<string>{
            ":01:"+lot.ToString("N")[..16].ToUpperInvariant(),
            ":02:"+total,
            ":03:"+entries.Count.ToString(CultureInfo.InvariantCulture),
            ":05:"+payer,
        };
        foreach(var (recipient,minor,number) in entries)
        {
            var iban=NormalizeIban(recipient.Iban);
            var name=BankName(recipient.Beneficiary);
            var amount=Amount(minor);
            Guard.Require(minor>0 && amount.Length<=15 && ValidIban(iban)
                && iban!=debit && Regex.IsMatch(number, @"^[A-Za-z0-9\-]{1,35}$"),"bank_format",
                "O plată nu respectă formatul MT100. Verifică titularul, IBAN-ul, suma și referința.",
                "A payment does not match MT100. Check the beneficiary, IBAN, amount and reference.");
            lines.AddRange([
                ":20:"+number,
                ":32A:"+valueDate.ToString("yyMMdd",CultureInfo.InvariantCulture)+"RON"+amount,
                ":50:"+payer,
                ":52D:/D/"+debit,
                "ING BANK",
                ":59:/"+iban,
                name,
                ":70:Rambursare decont",
                number
            ]);
        }
        return Encoding.ASCII.GetBytes(string.Join("\r\n",lines)+"\r\n");
    }

    private static IDataProtector FileProtector(IDataProtectionProvider provider,Guid lot) =>
        provider.CreateProtector("decont.reimbursement.mt100.v1").CreateProtector(lot.ToString("N"));

    private static void Separate(string actor, string employee)
    {
        Guard.Require(actor != employee,"payment_independent",
            "Un alt utilizator Finance trebuie să gestioneze plata sau contul tău bancar.",
            "Another Finance user must handle your payment or bank account.",403);
    }

    private static async Task<List<PaymentItem>> Lot(Db db,Guid id)
    {
        var items=await db.PaymentItems.Where(p=>p.LotId==id).OrderBy(p=>p.Sequence).ToListAsync();
        Guard.Require(items.Count>0,"payment_lot","Lotul nu a fost găsit.","Payment lot not found.",404);
        return items;
    }

    private static async Task<Report> Current(Db db,Guid reportId,Guid? postingId=null)
    {
        var r=await db.Reports.Include(x=>x.Lines).SingleOrDefaultAsync(x=>x.Id==reportId);
        Guard.Require(r!=null && r.State==States.Posted && PersonalMinor(r)>0,"payment_eligibility",
            "Decontul trebuie să fie postat în ERP, neînchis și să aibă o sumă personală pozitivă.",
            "The report must be ERP-posted, open and have a positive personal amount.");
        if(postingId.HasValue)
            Guard.Require(await db.Batches.AnyAsync(b=>b.Id==postingId.Value && b.ReportId==reportId && b.State=="Posted" && b.Revision==r!.Revision && b.PostedAt!=null && b.Reference!=null && b.Reference!=""),
                "payment_posting","Postarea ERP nu mai este valabilă.","The ERP posting is no longer valid.",409);
        return r!;
    }

    private static string Ref(string? reference)
    {
        var value=reference?.Trim()??"";
        Guard.Require(value.Length is >=3 and <=120 && !value.Any(char.IsControl),"bank_reference",
            "Introdu referința reală primită de la bancă (3–120 caractere).",
            "Enter the actual bank reference (3–120 characters).");
        return value;
    }

    // Returns a validated external settlement reference only when no active payment
    // item exists. An ERP posting or an ordinary close confirmation is not payment proof.
    public static async Task<string?> RequireCanClose(Db db,Guid reportId,string? externalReference=null,bool checkedExternal=false)
    {
        var report=await db.Reports.Include(r=>r.Lines).SingleAsync(r=>r.Id==reportId);
        var payment=await db.PaymentItems.AsNoTracking().SingleOrDefaultAsync(p=>
            p.ReportId==reportId && p.State!="Cancelled" && p.State!="Released");
        if(payment!=null)
        {
            Guard.Require(payment.State=="Paid"&&payment.Revision==report.Revision&&payment.AmountMinor==PersonalMinor(report),
                "payment_pending","Confirmă plata integrală a decontului înainte de închidere.",
                "Confirm the full reimbursement for this report before closing.",409);
            return null;
        }
        if(PersonalMinor(report)<=0)return null;
        Guard.Require(checkedExternal,"payment_required",
            "Rambursează decontul din lista Rambursări sau confirmă o plată deja efectuată în afara aplicației, cu referința reală.",
            "Reimburse the report from the Reimbursements worklist or confirm an actual external payment with its reference.",409);
        return Ref(externalReference);
    }

    private static string RetryEntity(Guid id)=>"PaymentItem:"+id.ToString("N");

    private static Task<Audit?> RetryRequest(Db db,PaymentItem p) =>
        db.Audits.AsNoTracking().Where(a=>a.ReportId==p.ReportId&&a.Entity==RetryEntity(p.Id)&&a.Action=="PaymentRetryRequested")
            .OrderByDescending(a=>a.Id).FirstOrDefaultAsync();

    public static async Task RequireCanReopen(Db db,Guid reportId)
    {
        Guard.Require(!await db.Audits.AnyAsync(a=>a.ReportId==reportId&&a.Action=="ExternalPaymentConfirmed") &&
            !await db.PaymentItems.AnyAsync(p=>p.ReportId==reportId && p.State!="Cancelled" && p.State!="Released"),
            "payment_locked","Decontul are o rambursare înregistrată. Rezolvă situația plății înainte de reversarea contabilă.",
            "This report has a recorded reimbursement. Resolve the payment before accounting reversal.",409);
    }

    public static void Map(RouteGroupBuilder api)
    {
        var group=api.MapGroup("/finance/reimbursements").RequireAuthorization(p=>p.RequireRole("Finance"));
        group.MapGet("/",async(Db db, HttpContext c, IConfiguration cfg, UserManager<User> users)=>
        {
            c.Response.Headers.CacheControl="no-store";
            var actor=Reports.Actor(c.User);
            var employees=new List<User>();
            foreach(var employee in (await users.GetUsersInRoleAsync("Employee")).OrderBy(u=>u.Name))
                if(await PlatformFeatures.Active(db,employee,DateOnly.FromDateTime(DateTime.UtcNow))) employees.Add(employee);
            var accounts=await db.EmployeeBankAccounts.AsNoTracking().ToDictionaryAsync(a=>a.UserId);
            var items=await db.PaymentItems.AsNoTracking().ToListAsync();
            var active=items.Where(p=>p.State!="Cancelled"&&p.State!="Released").ToDictionary(p=>p.ReportId);
            var retryKeys=items.Where(p=>p.State=="RetryRequested").Select(p=>RetryEntity(p.Id)).ToList();
            var requests=(await db.Audits.AsNoTracking().Where(a=>a.Action=="PaymentRetryRequested"&&retryKeys.Contains(a.Entity))
                .Select(a=>new{a.Id,a.Actor,a.Entity}).ToListAsync()).GroupBy(a=>a.Entity)
                .ToDictionary(g=>g.Key,g=>g.OrderByDescending(a=>a.Id).First().Actor);
            var reports=await db.Reports.AsNoTracking().Where(r=>r.State==States.Posted).Include(r=>r.Lines).ToListAsync();
            var posted=(await db.Batches.AsNoTracking().Where(b=>b.State=="Posted"&&b.PostedAt!=null&&b.Reference!=null&&b.Reference!="")
                .Select(b=>new{b.ReportId,b.Revision,b.Id,b.Cycle}).ToListAsync()).ToLookup(b=>b.ReportId);
            var names=await db.Users.AsNoTracking().ToDictionaryAsync(u=>u.Id,u=>u.Name);
            return new {
                exportEnabled=Enabled(cfg),
                accounts=employees.Select(u=>{
                    var a=accounts.GetValueOrDefault(u.Id);
                    return new {userId=u.Id,employee=u.Name,worker=u.Worker,lastFour=a?.LastFour,
                        version=a?.Version,verified=a?.VerifiedAt!=null,canVerify=a!=null&&a.VerifiedAt==null&&a.ChangedBy!=actor&&u.Id!=actor,
                        changedAt=a?.ChangedAt,verifiedAt=a?.VerifiedAt,canEdit=u.Id!=actor};
                }),
                candidates=reports.Where(r=>PersonalMinor(r)>0 && posted[r.Id].Any(b=>b.Revision==r.Revision) && !active.ContainsKey(r.Id))
                    .OrderBy(r=>r.Updated).Select(r=>{
                    var a=accounts.GetValueOrDefault(r.EmployeeId);
                    var eligible=employees.Any(u=>u.Id==r.EmployeeId);
                    return new {reportId=r.Id,r.Number,employee=names.GetValueOrDefault(r.EmployeeId)??r.EmployeeName,
                        amount=(PersonalMinor(r)/100m).ToString("0.00",CultureInfo.InvariantCulture),lastFour=a?.LastFour,
                        issue=r.EmployeeId==actor?"own":!eligible?"inactive":a==null?"missing":a.VerifiedAt==null?"unverified":null};
                }),
                lots=items.GroupBy(p=>p.LotId).OrderByDescending(l=>l.Max(p=>p.CreatedAt)).Select(l=>new{
                    id=l.Key,createdAt=l.Min(p=>p.CreatedAt),createdBy=names.GetValueOrDefault(l.First().CreatedBy)??"",
                    count=l.Count(), total=(l.Sum(p=>p.AmountMinor)/100m).ToString("0.00",CultureInfo.InvariantCulture),
                    canExport=l.All(p=>p.State=="Prepared"&&p.CreatedBy!=actor&&p.EmployeeId!=actor),
                    canCancel=l.All(p=>p.State=="Prepared"&&p.EmployeeId!=actor),
                    canDownload=l.All(p=>p.State=="Exported"&&p.EmployeeId!=actor),
                    canSubmit=l.All(p=>p.State=="Exported"&&p.EmployeeId!=actor),
                    bankFormat=l.First().BankFormat,fileHash=l.First().FileHash,
                    items=l.OrderBy(p=>p.Sequence).Select(p=>new{p.Id,p.ReportId,p.ReportNumber,p.EmployeeName,p.LastFour,p.State,p.UpdatedAt,
                        p.ImportReference,p.BankReference,amount=(p.AmountMinor/100m).ToString("0.00",CultureInfo.InvariantCulture),
                        canConfirm=(p.State is "Submitted" or "Rejected" or "RetryRequested")&&p.EmployeeId!=actor,
                        canReject=p.State=="Submitted"&&p.EmployeeId!=actor,
                        canRequestRetry=p.State=="Rejected"&&p.EmployeeId!=actor,
                        canRelease=p.State=="RetryRequested"&&p.EmployeeId!=actor&&requests.TryGetValue(RetryEntity(p.Id),out var requester)&&requester!=actor,
                        canWithdraw=p.State=="RetryRequested"&&p.EmployeeId!=actor})
                })
            };
        });

        group.MapPost("/accounts/{userId}",async(string userId,BankAccountInput input,Db db,HttpContext c,
            Reports svc,UserManager<User> users,IDataProtectionProvider provider)=>
            await Api.Atomic(db,c,input,async()=>{
                var actor=Reports.Actor(c.User);Separate(actor,userId);Guard.Reason(input.Reason);
                var user=await users.FindByIdAsync(userId);
                Guard.Require(user!=null&&await PlatformFeatures.Active(db,user,DateOnly.FromDateTime(DateTime.UtcNow))&&await users.IsInRoleAsync(user,"Employee"),"employee",
                    "Selectează un angajat activ.","Select an active employee.");
                var iban=NormalizeIban(input.Iban);Guard.Require(ValidIban(iban),"iban",
                    "IBAN românesc invalid. Verifică cele 24 de caractere și titularul contului.",
                    "Invalid Romanian IBAN. Check the 24 characters and the account holder.");
                var beneficiary=BankName(input.Beneficiary);
                // An outstanding lot must be resolved or cancelled first.
                Guard.Require(!await db.PaymentItems.AnyAsync(p=>p.EmployeeId==userId&&
                    (p.State=="Prepared"||p.State=="Exported"||p.State=="Submitted"||p.State=="RetryRequested")),
                    "account_locked","Angajatul are un lot de plată în curs. Finalizează sau anulează lotul înainte de schimbarea contului.",
                    "This employee has a payment lot in progress. Resolve or cancel it before changing the account.",409);
                var account=await db.EmployeeBankAccounts.FindAsync(userId);
                var before=account?.LastFour;
                if(account==null){account=new EmployeeBankAccount{UserId=userId};db.EmployeeBankAccounts.Add(account);}
                account.Version=Guid.NewGuid();account.LastFour=iban[^4..];
                account.Cipher=Protector(provider,userId,account.Version).Protect(Serialization.Write(new PaymentRecipient(beneficiary,iban)));
                account.ChangedBy=actor;account.ChangedAt=DateTime.UtcNow;account.VerifiedBy=null;account.VerifiedAt=null;
                svc.Log(c.User,null,"EmployeeBankAccount","BankAccountChanged",before:new{lastFour=before},
                    after:new{employee=user!.Name,lastFour=account.LastFour},reason:input.Reason);
                return new{saved=true};
            }));

        group.MapPost("/accounts/{userId}/verify",async(string userId,BankVerificationInput input,Db db,HttpContext c,
            Reports svc,IDataProtectionProvider provider)=>
            await Api.Atomic(db,c,input,async()=>{
                var actor=Reports.Actor(c.User);Separate(actor,userId);Guard.Reason(input.Reason);
                var account=await db.EmployeeBankAccounts.FindAsync(userId);
                Guard.Require(account!=null&&account.Version==input.Version&&account.VerifiedAt==null&&account.ChangedBy!=actor,
                    "account_verify","Contul trebuie verificat de un alt utilizator Finance, pe versiunea curentă.",
                    "The current account must be verified by a different Finance user.",409);
                var recipient=Read(provider,userId,account!.Version,account.Cipher);
                Guard.Require(recipient.Iban==NormalizeIban(input.Iban)&&recipient.Beneficiary==BankName(input.Beneficiary),
                    "bank_mismatch","IBAN-ul sau titularul nu corespunde contului introdus. Verifică documentul bancar.",
                    "The IBAN or beneficiary does not match the submitted account. Check the bank document.");
                account.VerifiedBy=actor;account.VerifiedAt=DateTime.UtcNow;
                svc.Log(c.User,null,"EmployeeBankAccount","BankAccountVerified",after:new{lastFour=account.LastFour},reason:input.Reason);
                return new{verified=true};
            }));

        group.MapPost("/prepare",async(PreparePaymentsInput input,Db db,HttpContext c,Reports svc,UserManager<User> users)=>
            await Api.Atomic(db,c,input,async()=>{
                Guard.Reason(input.Reason);Guard.Require(input.CheckedPriorPayments,"prior_payment",
                    "Verifică întâi că deconturile nu au fost plătite anterior, inclusiv în afara aplicației.",
                    "First verify that these reports have not already been paid, including outside the application.");
                var ids=input.ReportIds.Distinct().ToArray();
                Guard.Require(ids.Length==input.ReportIds.Count&&ids.Length is >0 and <=5000,"selection",
                    "Selectează între 1 și 5.000 de deconturi distincte.","Select between 1 and 5,000 distinct reports.");
                var actor=Reports.Actor(c.User);var lot=Guid.NewGuid();var now=DateTime.UtcNow;
                int sequence=0;
                foreach(var id in ids.Order())
                {
                    var r=await Current(db,id);Separate(actor,r.EmployeeId);
                    Guard.Require(!await db.PaymentItems.AnyAsync(p=>p.ReportId==id&&p.State!="Cancelled"&&p.State!="Released"),"payment_duplicate",
                        "Decontul "+r.Number+" are deja o rambursare înregistrată. Consultă lotul existent.",
                        "Report "+r.Number+" already has a reimbursement. Check the existing lot.",409);
                    var employee=await users.FindByIdAsync(r.EmployeeId);
                    Guard.Require(employee!=null&&await PlatformFeatures.Active(db,employee,DateOnly.FromDateTime(DateTime.UtcNow))&&await users.IsInRoleAsync(employee,"Employee"),"employee",
                        "Angajatul decontului nu mai este activ.","The report employee is no longer active.");
                    var account=await db.EmployeeBankAccounts.FindAsync(r.EmployeeId);
                    Guard.Require(account?.VerifiedAt!=null,"bank_account",
                        "Lipsește contul bancar verificat pentru decontul "+r.Number+".",
                        "A verified bank account is missing for report "+r.Number+".");
                    var batch=await db.Batches.AsNoTracking().Where(b=>b.ReportId==id&&b.State=="Posted"&&b.Revision==r.Revision&&b.PostedAt!=null&&b.Reference!=null&&b.Reference!="")
                        .OrderByDescending(b=>b.Cycle).FirstOrDefaultAsync();
                    Guard.Require(batch!=null,"posting","Lipsește postarea ERP curentă.","Current ERP posting is missing.");
                    db.PaymentItems.Add(new PaymentItem{ReportId=id,PostingBatchId=batch!.Id,Revision=r.Revision,EmployeeId=r.EmployeeId,
                        AccountVersion=account!.Version,BankCipher=account.Cipher,LastFour=account.LastFour,LotId=lot,Sequence=++sequence,
                        AmountMinor=PersonalMinor(r),ReportNumber=r.Number,EmployeeName=employee!.Name,
                        CreatedBy=actor,CreatedAt=now,UpdatedAt=now});
                    svc.Log(c.User,id,"Reimbursement","PaymentPrepared",after:new{lot,amount=Rules.Personal(r)},reason:input.Reason);
                }
                return new{lotId=lot,count=sequence};
            }));

        group.MapPost("/lots/{id:guid}/export",async(Guid id,PaymentTransitionInput input,Db db,HttpContext c,
            Reports svc,IConfiguration cfg,IDataProtectionProvider provider,UserManager<User> users)=>
            await Api.Atomic(db,c,input,async()=>{
                Guard.Reason(input.Reason);Guard.Require(Enabled(cfg),"bank_template",
                    "Exportul bancar este dezactivat până la validarea șablonului de către administrator.",
                    "Bank export is disabled until the administrator verifies the template.",409);
                Guard.Require(input.CheckedExternalStatus,"payment_check","Confirmă verificarea independentă a lotului și a plăților anterioare.",
                    "Confirm independent verification of the lot and previous payments.");
                var actor=Reports.Actor(c.User);var items=await Lot(db,id);
                foreach(var p in items)
                {
                    Separate(actor,p.EmployeeId);
                    Guard.Require(p.State=="Prepared"&&p.CreatedBy!=actor,"payment_approval",
                        "Lotul trebuie aprobat de un alt utilizator Finance și nu trebuie să fi fost exportat.",
                        "The lot must be approved by a different Finance user and must not have been exported.",409);
                    var r=await Current(db,p.ReportId,p.PostingBatchId);
                    var employee=await users.FindByIdAsync(p.EmployeeId);
                    var account=await db.EmployeeBankAccounts.FindAsync(p.EmployeeId);
                    Guard.Require(employee!=null&&await PlatformFeatures.Active(db,employee,DateOnly.FromDateTime(DateTime.UtcNow))&&await users.IsInRoleAsync(employee,"Employee")&&account?.VerifiedAt!=null&&account.Version==p.AccountVersion
                        && r.Revision==p.Revision&&r.EmployeeId==p.EmployeeId&&PersonalMinor(r)==p.AmountMinor,
                        "payment_changed","Datele decontului sau ale beneficiarului s-au schimbat. Anulează lotul neexportat și pregătește unul nou.",
                        "The report or beneficiary changed. Cancel the unexported lot and prepare a new one.",409);
                }
                var day=DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow,TimeZoneInfo.FindSystemTimeZoneById("Europe/Bucharest")));
                var bytes=RenderMt100(id,day,cfg["Payments:DebitIban"]!,cfg["Payments:PayerName"]!,
                    items.Select(p=>(Read(provider,p.EmployeeId,p.AccountVersion,p.BankCipher),p.AmountMinor,p.ReportNumber)));
                var hash=Convert.ToHexString(SHA256.HashData(bytes));
                items[0].FileCipher=FileProtector(provider,id).Protect(Convert.ToBase64String(bytes));
                foreach(var p in items)
                {
                    p.State="Exported";p.UpdatedAt=DateTime.UtcNow;p.ApprovedBy=actor;p.BankFormat=Mt100Format;p.FileHash=hash;
                    svc.Log(c.User,p.ReportId,"Reimbursement","PaymentExported",after:new{lot=id,hash,format=Mt100Format},reason:input.Reason);
                }
                return new{lotId=id,count=items.Count,hash};
            }));

        group.MapGet("/lots/{id:guid}/file",async(Guid id,Db db,HttpContext c,IDataProtectionProvider provider)=>
        {
            c.Response.Headers.CacheControl="no-store";
            var items=await Lot(db,id);var actor=Reports.Actor(c.User);
            Guard.Require(items.All(p=>p.State=="Exported"&&p.BankFormat==Mt100Format&&p.EmployeeId!=actor),"payment_download",
                "Fișierul este disponibil numai pentru un lot exportat, încă neconfirmat la import.",
                "The file is available only for an exported lot whose import is not yet confirmed.",409);
            Guard.Require(items[0].FileCipher!=null,"payment_file",
                "Fișierul bancar salvat nu este disponibil. Contactează administratorul.",
                "The saved bank file is unavailable. Contact your administrator.",409);
            byte[] bytes;
            try { bytes=Convert.FromBase64String(FileProtector(provider,id).Unprotect(items[0].FileCipher!)); }
            catch(Exception ex) when(ex is CryptographicException or FormatException)
            { throw new DomainException("payment_file","Fișierul protejat nu poate fi citit. Contactează administratorul.",
                "The protected file cannot be read. Contact your administrator.",409); }
            Guard.Require(items.All(p=>p.FileHash==Convert.ToHexString(SHA256.HashData(bytes))),"payment_hash",
                "Fișierul nu mai corespunde exportului salvat. Contactează administratorul.",
                "The file no longer matches the saved export. Contact your administrator.",409);
            return Results.File(bytes,"text/plain; charset=us-ascii","MT100-"+id.ToString("N")[..16]+".txt");
        });

        group.MapPost("/lots/{id:guid}/cancel",async(Guid id,PaymentTransitionInput input,Db db,HttpContext c,Reports svc)=>
            await Api.Atomic(db,c,input,async()=>{
                Guard.Reason(input.Reason);var actor=Reports.Actor(c.User);var items=await Lot(db,id);
                Guard.Require(items.All(p=>p.State=="Prepared"&&p.EmployeeId!=actor),"payment_cancel",
                    "Numai loturile care nu au fost exportate pot fi anulate.",
                    "Only lots that have never been exported may be cancelled.",409);
                foreach(var p in items){p.State="Cancelled";p.UpdatedAt=DateTime.UtcNow;
                    svc.Log(c.User,p.ReportId,"Reimbursement","PaymentCancelled",after:new{lot=id},reason:input.Reason);}
                return new{cancelled=true};
            }));

        group.MapPost("/lots/{id:guid}/submitted",async(Guid id,PaymentTransitionInput input,Db db,HttpContext c,Reports svc)=>
            await Api.Atomic(db,c,input,async()=>{
                Guard.Reason(input.Reason);var reference=Ref(input.Reference);var actor=Reports.Actor(c.User);var items=await Lot(db,id);
                Guard.Require(input.CheckedExternalStatus&&items.All(p=>p.State=="Exported"&&p.EmployeeId!=actor),"bank_import",
                    "Confirmă numai după acceptarea lotului în ING. Un lot importat nu poate fi exportat din nou.",
                    "Confirm only after the lot has been accepted in ING. An imported lot cannot be exported again.",409);
                foreach(var p in items)
                {
                    p.State="Submitted";p.ImportReference=reference;p.UpdatedAt=DateTime.UtcNow;
                    svc.Log(c.User,p.ReportId,"Reimbursement","PaymentSubmitted",after:new{lot=id,reference},reason:input.Reason);
                    var r=await db.Reports.SingleAsync(r=>r.Id==p.ReportId);
                    await svc.Notify(r,p.EmployeeId,"PaymentSubmitted",p.Id);
                }
                return new{submitted=true};
            }));

        group.MapPost("/items/{id:guid}/{outcome}",async(Guid id,string outcome,PaymentTransitionInput input,Db db,HttpContext c,Reports svc)=>
            await Api.Atomic(db,c,input,async()=>{
                Guard.Reason(input.Reason);var reference=Ref(input.Reference);var actor=Reports.Actor(c.User);
                var p=await db.PaymentItems.FindAsync(id);
                Guard.Require(p!=null&&input.CheckedExternalStatus&&
                    ((outcome=="paid"&&p.State is ("Submitted" or "Rejected" or "RetryRequested"))||
                     (outcome=="rejected"&&p.State=="Submitted")),
                    "payment_outcome","Confirmă rezultatul real din extrasul sau răspunsul băncii, numai pentru o plată transmisă.",
                    "Confirm the actual result from the bank statement or response, only for a submitted payment.",409);
                Separate(actor,p!.EmployeeId);
                var prior=new{p.State,p.BankReference};
                p.State=outcome=="paid"?"Paid":"Rejected";p.BankReference=reference;p.UpdatedAt=DateTime.UtcNow;
                svc.Log(c.User,p.ReportId,"Reimbursement",outcome=="paid"?"PaymentPaid":"PaymentRejected",
                    before:prior,after:new{lot=p.LotId,reference,amount=(p.AmountMinor/100m)},reason:input.Reason);
                var r=await db.Reports.SingleAsync(r=>r.Id==p.ReportId);
                await svc.Notify(r,p.EmployeeId,outcome=="paid"?"PaymentPaid":"PaymentRejected");
                return new{state=p.State};
            }));

        // Retry is a separate, two-person exception. Never regenerate the old file
        // or release a report merely because a transfer is delayed or uncertain.
        group.MapPost("/items/{id:guid}/request-retry",async(Guid id,PaymentTransitionInput input,Db db,HttpContext c,Reports svc)=>
            await Api.Atomic(db,c,input,async()=>{
                Guard.Reason(input.Reason);var reference=Ref(input.Reference);var actor=Reports.Actor(c.User);
                var p=await db.PaymentItems.FindAsync(id);
                Guard.Require(p!=null&&p.State=="Rejected"&&input.CheckedExternalStatus,"payment_retry",
                    "Solicită o nouă rambursare numai după confirmarea bancară definitivă a neexecutării sau restituirii integrale.",
                    "Request another reimbursement only after definitive bank confirmation of non-execution or a full return.",409);
                Separate(actor,p!.EmployeeId);
                var report=await Current(db,p.ReportId,p.PostingBatchId);
                Guard.Require(report.Revision==p.Revision&&PersonalMinor(report)==p.AmountMinor,"payment_changed",
                    "Decontul nu mai corespunde plății inițiale.","The report no longer matches the original payment.",409);
                p.State="RetryRequested";p.UpdatedAt=DateTime.UtcNow;
                svc.Log(c.User,p.ReportId,RetryEntity(p.Id),"PaymentRetryRequested",
                    before:new{state="Rejected",p.BankReference},after:new PaymentRetryEvidence(reference),reason:input.Reason);
                return new{state=p.State};
            }));

        group.MapPost("/items/{id:guid}/release-retry",async(Guid id,PaymentTransitionInput input,Db db,HttpContext c,Reports svc)=>
            await Api.Atomic(db,c,input,async()=>{
                Guard.Reason(input.Reason);var reference=Ref(input.Reference);var actor=Reports.Actor(c.User);
                var p=await db.PaymentItems.FindAsync(id);
                Guard.Require(p!=null&&p.State=="RetryRequested"&&input.CheckedExternalStatus,"payment_retry",
                    "Nu există o solicitare de reîncercare care poate fi aprobată.",
                    "There is no retry request available for approval.",409);
                Separate(actor,p!.EmployeeId);
                var request=await RetryRequest(db,p);
                Guard.Require(request!=null&&request.Actor!=actor&&request.After!=null,"payment_independent",
                    "Un alt utilizator Finance trebuie să verifice și să aprobe solicitarea.",
                    "Another Finance user must verify and approve the request.",403);
                Guard.Require(Serialization.Read<PaymentRetryEvidence>(request!.After!).Reference==reference,"bank_reference",
                    "Referința documentului bancar nu corespunde solicitării. Verifică documentul original.",
                    "The bank document reference does not match the request. Check the original document.",409);
                var report=await Current(db,p.ReportId,p.PostingBatchId);
                Guard.Require(report.Revision==p.Revision&&PersonalMinor(report)==p.AmountMinor,"payment_changed",
                    "Decontul nu mai corespunde plății inițiale.","The report no longer matches the original payment.",409);
                p.State="Released";p.UpdatedAt=DateTime.UtcNow;
                svc.Log(c.User,p.ReportId,RetryEntity(p.Id),"PaymentRetryReleased",
                    before:new{state="RetryRequested",p.BankReference},after:new{reference,requestId=request.Id,requester=request.Actor},reason:input.Reason);
                return new{state=p.State};
            }));

        group.MapPost("/items/{id:guid}/withdraw-retry",async(Guid id,PaymentTransitionInput input,Db db,HttpContext c,Reports svc)=>
            await Api.Atomic(db,c,input,async()=>{
                Guard.Reason(input.Reason);var actor=Reports.Actor(c.User);
                var p=await db.PaymentItems.FindAsync(id);
                Guard.Require(p!=null&&p.State=="RetryRequested","payment_retry",
                    "Solicitarea nu mai este în așteptare.","The request is no longer pending.",409);
                Separate(actor,p!.EmployeeId);
                p.State="Rejected";p.UpdatedAt=DateTime.UtcNow;
                svc.Log(c.User,p.ReportId,RetryEntity(p.Id),"PaymentRetryWithdrawn",
                    before:"RetryRequested",after:"Rejected",reason:input.Reason);
                return new{state=p.State};
            }));
    }

    // Existing reminder worker and SMTP queue; no silent automatic bank submission.
    public static async Task Remind(Db db,Reports svc,DateTime now)
    {
        var settings=await db.Masters.Where(m=>m.Kind=="notificationRules"&&m.Code=="reminders").ToListAsync();
        var rule=settings.FirstOrDefault(m=>Rules.Effective(m,DateOnly.FromDateTime(now)));
        var hours=rule==null?24m:Rules.Number(rule,"afterHours");
        var repeat=rule==null?24m:Rules.Number(rule,"repeatHours");
        if(hours<1||repeat<1)return;
        var cutoff=now.AddHours(-(double)hours);
        var items=await db.PaymentItems.Where(p=>(p.State=="Prepared"||p.State=="Exported"||p.State=="Submitted"||p.State=="Rejected"||p.State=="RetryRequested")
            &&p.UpdatedAt<=cutoff).ToListAsync();
        if(items.Count==0)return;
        var recipients=await db.UserRoles.Join(db.Roles,x=>x.RoleId,y=>y.Id,(x,y)=>new{x.UserId,y.Name})
            .Where(x=>x.Name=="Finance").Join(db.Users,x=>x.UserId,u=>u.Id,(x,u)=>u)
            .Where(u=>u.Active).Select(u=>u.Id).Distinct().ToListAsync();
        foreach(var p in items)
        {
            var r=await db.Reports.FindAsync(p.ReportId);if(r==null)continue;
            var ev="PaymentReminder:"+p.State+":"+p.LotId.ToString("N");
            var since=now.AddHours(-(double)repeat);
            foreach(var recipient in recipients.Where(x=>x!=p.EmployeeId))
                if(!await db.Notices.AnyAsync(n=>n.UserId==recipient&&n.ReportId==r.Id&&n.Event==ev&&n.At>=since))
                    await svc.Notify(r,recipient,ev);
        }
    }
}
