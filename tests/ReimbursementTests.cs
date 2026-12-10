using System.Text;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Decont;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Decont.Tests;

public class ReimbursementTests
{
    [Theory]
    [InlineData("RO49 AAAA 1B31 0075 9384 0000",true)]
    [InlineData("RO48 AAAA 1B31 0075 9384 0000",false)]
    [InlineData("DE89370400440532013000",false)]
    public void RomanianIbanChecksum(string iban,bool expected)
        => Assert.Equal(expected,Reimbursements.ValidIban(iban));

    static string Debit()
    {
        for(var check=1;check<=98;check++)
        {
            var iban="RO"+check.ToString("00")+"INGB0000000000000000";
            if(Reimbursements.ValidIban(iban))return iban;
        }
        throw new InvalidOperationException("Synthetic IBAN checksum not found");
    }

    [Fact]
    public void Mt100HeaderAndOrdersHaveExactTotalsAndCount()
    {
        var lot=Guid.Parse("00112233-4455-6677-8899-aabbccddeeff");
        var entries=new[]{
            (new PaymentRecipient("Test Ștefan","RO49AAAA1B31007593840000"),12345L,"ER-TEST-1"),
            (new PaymentRecipient("Test Ana","RO49AAAA1B31007593840000"),55L,"ER-TEST-2")
        };
        var file=Encoding.ASCII.GetString(Reimbursements.RenderMt100(lot,new(2026,12,3),Debit(),"Test company",entries));
        Assert.StartsWith(":01:0011223344556677\r\n:02:124.00\r\n:03:2\r\n:05:Test company\r\n",file);
        Assert.Contains(":32A:261203RON123.45\r\n:50:Test company\r\n:52D:/D/"+Debit()+"\r\n",file);
        Assert.Contains(":59:/RO49AAAA1B31007593840000\r\nTest Stefan\r\n",file);
        Assert.Contains(":32A:261203RON0.55\r\n",file);
        Assert.Equal(2,file.Split("\r\n").Count(x=>x.StartsWith(":20:")));
        Assert.Equal(file,Encoding.ASCII.GetString(Reimbursements.RenderMt100(lot,new(2026,12,3),Debit(),"Test company",entries)));
    }

    [Fact]
    public void BankExportRejectsMalformedAndNonpositivePayments()
    {
        Assert.Throws<DomainException>(()=>Reimbursements.RenderMt100(Guid.NewGuid(),new(2026,12,3),Debit(),"Test company",new[]{
            (new PaymentRecipient("Invalid","RO48AAAA1B31007593840000"),100L,"ER-TEST")}));
        Assert.Throws<DomainException>(()=>Reimbursements.RenderMt100(Guid.NewGuid(),new(2026,12,3),Debit(),"Test company",new[]{
            (new PaymentRecipient("Valid","RO49AAAA1B31007593840000"),0L,"ER-TEST")}));
    }

    static async Task<HttpClient> Login(Factory f,string username)
    {
        var c=f.CreateClient(new(){HandleCookies=true,AllowAutoRedirect=false});
        var csrf=await c.GetFromJsonAsync<JsonElement>("/api/auth/csrf");
        c.DefaultRequestHeaders.Add("X-CSRF-TOKEN",csrf.GetProperty("token").GetString());
        var result=await c.PostAsJsonAsync("/api/auth/login",new{username,password="Valid-test-Password1!"});
        Assert.Equal(HttpStatusCode.OK,result.StatusCode);
        csrf=await c.GetFromJsonAsync<JsonElement>("/api/auth/csrf");
        c.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        c.DefaultRequestHeaders.Add("X-CSRF-TOKEN",csrf.GetProperty("token").GetString());
        return c;
    }
    static async Task<HttpResponseMessage> Post(HttpClient c,string path,object body)
    {
        c.DefaultRequestHeaders.Remove("Idempotency-Key");
        c.DefaultRequestHeaders.Add("Idempotency-Key",Guid.NewGuid().ToString());
        return await c.PostAsJsonAsync(path,body);
    }

    [Fact]
    public async Task BankAccountAndMt100LotLifecycleIsProtectedAndDoesNotPayCompanyCard()
    {
        await using var f=new Factory();await f.Seed();
        string employeeId;Guid reportId;
        using(var scope=f.Services.CreateScope())
        {
            var users=scope.ServiceProvider.GetRequiredService<UserManager<User>>();
            var db=scope.ServiceProvider.GetRequiredService<Db>();
            employeeId=(await users.FindByNameAsync("alice"))!.Id;
            var reviewer=new User{UserName="payment-reviewer",Worker="payment-reviewer",Name="Payment reviewer",Email="payment-reviewer@example.invalid",ChangePassword=false};
            Assert.True((await users.CreateAsync(reviewer,"Valid-test-Password1!")).Succeeded);
            Assert.True((await users.AddToRoleAsync(reviewer,"Finance")).Succeeded);
            var report=new Report{EmployeeId=employeeId,EmployeeName="alice",State=States.Posted,Revision=1,Purpose="Synthetic mixed reimbursement"};
            report.Lines.Add(new Line{Position=1,EstimatedRon=12.34m,
                Json=Serialization.Write(new ExpenseData("Synthetic",null,"A","2026-01-01","RO","Receipt","TEST","","Personal",null,"CC",null,12.34m,"RON",[]))});
            report.Lines.Add(new Line{Position=2,EstimatedRon=100m,
                Json=Serialization.Write(new ExpenseData("Synthetic",null,"B","2026-01-01","RO","Receipt","TEST","","CompanyCard",Guid.NewGuid(),"CC",null,100m,"RON",[]))});
            db.Reports.Add(report);reportId=report.Id;
            db.Batches.Add(new Batch{ReportId=reportId,Revision=1,Cycle=1,State="Posted",PostedAt=DateTime.UtcNow,Reference="SYNTHETIC-ERP"});
            await db.SaveChangesAsync();
        }
        const string root="/api/finance/reimbursements";
        using var employee=await Login(f,"alice");
        Assert.Equal(HttpStatusCode.Forbidden,(await employee.GetAsync(root+"/")).StatusCode);
        using var finance=await Login(f,"finance");using var reviewerClient=await Login(f,"payment-reviewer");
        var account=new{iban="RO49AAAA1B31007593840000",beneficiary="Synthetic Alice",reason="Synthetic verification"};
        Assert.Equal(HttpStatusCode.OK,(await Post(finance,root+"/accounts/"+employeeId,account)).StatusCode);
        var list=await finance.GetFromJsonAsync<JsonElement>(root+"/");
        Assert.False(list.GetProperty("exportEnabled").GetBoolean());
        var row=list.GetProperty("accounts").EnumerateArray().Single(a=>a.GetProperty("userId").GetString()==employeeId);
        Assert.Equal("0000",row.GetProperty("lastFour").GetString());
        Assert.DoesNotContain(account.iban,list.GetRawText());
        var verify=new{version=row.GetProperty("version").GetGuid(),account.iban,account.beneficiary,account.reason};
        Assert.False((await Post(finance,root+"/accounts/"+employeeId+"/verify",verify)).IsSuccessStatusCode);
        Assert.Equal(HttpStatusCode.OK,(await Post(reviewerClient,root+"/accounts/"+employeeId+"/verify",verify)).StatusCode);
        using(var scope=f.Services.CreateScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<Db>();
            await Assert.ThrowsAsync<DomainException>(()=>Reimbursements.RequireCanClose(db,reportId));
            Assert.Equal("TEST-EXTERNAL",await Reimbursements.RequireCanClose(db,reportId,"TEST-EXTERNAL",true));
        }
        var prepare=new{reportIds=new[]{reportId},checkedPriorPayments=true,reason="Checked synthetic external history"};
        var first=await Post(finance,root+"/prepare",prepare);
        Assert.Equal(HttpStatusCode.OK,first.StatusCode);
        var lotId=(await first.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("lotId").GetGuid();
        Assert.False((await Post(finance,root+"/prepare",prepare)).IsSuccessStatusCode);
        var lot=root+"/lots/"+lotId;
        var confirmation=new{reason="Synthetic independent approval",checkedExternalStatus=true};
        Assert.False((await Post(reviewerClient,lot+"/export",confirmation)).IsSuccessStatusCode);
        using(var scope=f.Services.CreateScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<Db>();
            var item=await db.PaymentItems.SingleAsync(p=>p.ReportId==reportId);
            Assert.Equal(1234L,item.AmountMinor);
            Assert.Equal("Prepared",item.State);
            Assert.DoesNotContain(account.iban,item.BankCipher);
            await Assert.ThrowsAsync<DomainException>(()=>Reimbursements.RequireCanClose(db,reportId));
        }
        // Enable the generator in this isolated test only; no banking connection.
        var cfg=f.Services.GetRequiredService<IConfiguration>();
        cfg["Payments:BankFormat"]=Reimbursements.Mt100Format;
        cfg["Payments:BankTemplateVerified"]="true";
        cfg["Payments:DebitIban"]=Debit();
        cfg["Payments:PayerName"]="Synthetic company";
        Assert.False((await Post(finance,lot+"/export",confirmation)).IsSuccessStatusCode);
        Assert.Equal(HttpStatusCode.OK,(await Post(reviewerClient,lot+"/export",confirmation)).StatusCode);
        var bytes=await reviewerClient.GetByteArrayAsync(lot+"/file");
        Assert.Contains(":02:12.34\r\n:03:1\r\n",Encoding.ASCII.GetString(bytes));
        Assert.Contains(":59:/"+account.iban+"\r\n",Encoding.ASCII.GetString(bytes));
        cfg["Payments:PayerName"]="Different synthetic company";
        Assert.Equal(bytes,await reviewerClient.GetByteArrayAsync(lot+"/file"));
        Assert.False((await Post(reviewerClient,lot+"/export",confirmation)).IsSuccessStatusCode);
        Assert.False((await Post(finance,lot+"/cancel",new{reason="Do not cancel exported file"})).IsSuccessStatusCode);
        Assert.Equal(HttpStatusCode.OK,(await Post(finance,lot+"/submitted",
            new{reason="Synthetic import acceptance",reference="TEST-IMPORT",checkedExternalStatus=true})).StatusCode);
        Assert.False((await reviewerClient.GetAsync(lot+"/file")).IsSuccessStatusCode);
        Guid itemId;
        using(var scope=f.Services.CreateScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<Db>();
            itemId=(await db.PaymentItems.SingleAsync(p=>p.ReportId==reportId)).Id;
            await Assert.ThrowsAsync<DomainException>(()=>Reimbursements.RequireCanClose(db,reportId));
        }
        var payment=root+"/items/"+itemId;
        Assert.Equal(HttpStatusCode.OK,(await Post(finance,payment+"/rejected",
            new{reason="Synthetic bank rejection",reference="TEST-REJECTION",checkedExternalStatus=true})).StatusCode);
        Assert.False((await Post(finance,root+"/prepare",prepare)).IsSuccessStatusCode);
        var retry=new{reason="Synthetic bank confirms no debit",reference="TEST-NO-DEBIT",checkedExternalStatus=true};
        Assert.Equal(HttpStatusCode.OK,(await Post(finance,payment+"/request-retry",retry)).StatusCode);
        Assert.False((await Post(finance,payment+"/release-retry",retry)).IsSuccessStatusCode);
        Assert.False((await Post(reviewerClient,payment+"/release-retry",new{retry.reason,reference="WRONG",retry.checkedExternalStatus})).IsSuccessStatusCode);
        Assert.False((await Post(finance,root+"/prepare",prepare)).IsSuccessStatusCode);
        Assert.Equal(HttpStatusCode.OK,(await Post(reviewerClient,payment+"/release-retry",retry)).StatusCode);
        Assert.False((await reviewerClient.GetAsync(lot+"/file")).IsSuccessStatusCode);
        Assert.False((await Post(finance,payment+"/paid",retry)).IsSuccessStatusCode);
        var second=await Post(finance,root+"/prepare",prepare);
        Assert.Equal(HttpStatusCode.OK,second.StatusCode);
        var secondId=(await second.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("lotId").GetGuid();
        var secondLot=root+"/lots/"+secondId;
        Assert.Equal(HttpStatusCode.OK,(await Post(reviewerClient,secondLot+"/export",confirmation)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await Post(finance,secondLot+"/submitted",
            new{reason="Second synthetic import",reference="TEST-IMPORT-2",checkedExternalStatus=true})).StatusCode);
        using(var scope=f.Services.CreateScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<Db>();
            itemId=(await db.PaymentItems.SingleAsync(p=>p.ReportId==reportId&&p.LotId==secondId)).Id;
        }
        Assert.Equal(HttpStatusCode.OK,(await Post(finance,root+"/items/"+itemId+"/paid",
            new{reason="Synthetic bank outcome",reference="TEST-SETTLEMENT",checkedExternalStatus=true})).StatusCode);
        using(var scope=f.Services.CreateScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<Db>();
            await Reimbursements.RequireCanClose(db,reportId);
            await Assert.ThrowsAsync<DomainException>(()=>Reimbursements.RequireCanReopen(db,reportId));
            Assert.Equal("Paid",(await db.PaymentItems.SingleAsync(p=>p.ReportId==reportId&&p.Id==itemId)).State);
            Assert.Equal("Released",(await db.PaymentItems.SingleAsync(p=>p.ReportId==reportId&&p.State=="Released")).State);
            Assert.Equal(2,await db.PaymentItems.CountAsync(p=>p.ReportId==reportId));
            var jobs=await db.Jobs.Where(j=>j.Kind=="Email").ToListAsync();
            Assert.Equal(2,jobs.Count);
            var payloads=jobs.Select(job=>JsonDocument.Parse(job.Json).RootElement).ToList();
            Assert.All(payloads,payload=>Assert.Equal("PaymentSubmitted",payload.GetProperty("action").GetString()));
            var current=payloads.Single(p=>p.GetProperty("paymentId").GetGuid()==itemId);
            var obsolete=payloads.Single(p=>p.GetProperty("paymentId").GetGuid()!=itemId);
            Assert.Null(await WorkflowEmails.PrepareDelivery(db,obsolete,DateTime.UtcNow));
            Assert.NotNull(await WorkflowEmails.PrepareDelivery(db,current,DateTime.UtcNow));
        }
    }

    [Fact]
    public void BankNamesCannotIntroduceAnMt100Field()
    {
        Assert.Throws<DomainException>(()=>Reimbursements.BankName(":20:Injected"));
        Assert.Throws<DomainException>(()=>Reimbursements.BankName("/invalid"));
        Assert.Throws<DomainException>(()=>Reimbursements.BankName("Injected\r\n:20:"));
    }
}
