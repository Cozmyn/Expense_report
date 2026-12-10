using Decont;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Decont.Tests;

public class BankStatementReconciliationTests
{
    private static BankInput Description(string data,bool negative=true,string format="dot")=>
        new(Guid.NewGuid(),"reference,date,merchant,settledRon\n"+data,new(),"description",format,negative,true);

    [Fact]
    public void DescriptionParsesOriginalCurrencyAndKeepsActualBookedRon()
    {
        var result=Finance.Parse(Description("A,2026-11-01,Hotel EUR 100.00,-503.27\nB,02.11.2026,Fuel,-125.50\nC,03/11/2026,Refund USD 20.00,91.23"));
        Assert.Equal((100m,"EUR",503.27m),(result[0].Amount,result[0].Currency,result[0].SettledRon));
        Assert.Equal((125.50m,"RON",125.50m),(result[1].Amount,result[1].Currency,result[1].SettledRon));
        Assert.Equal((-20m,"USD",-91.23m),(result[2].Amount,result[2].Currency,result[2].SettledRon));
    }

    [Fact]
    public void RomanianDecimalAndRoundingAndAmbiguityAreExplicit()
    {
        var input=Description("A,2026-11-01,\"Hotel 100,25 EUR\",\"-503,27\"",format:"comma");
        Assert.Equal(100.25m,Assert.Single(Finance.Parse(input)).Amount);
        Assert.Throws<DomainException>(()=>Finance.Parse(Description("B,2026-11-02,\"Hotel EUR 10.00 USD 20.00\",-100.00")));
        Assert.Throws<DomainException>(()=>Finance.Parse(Description("B,2026-11-02,\"EUR 1,234\",-100.00")));
        Assert.Throws<DomainException>(()=>Finance.Parse(Description("B,2026-11-02,Hotel EUR,-100.00")));
        Assert.Equal("EUR",Assert.Single(Finance.Parse(Description("B,2026-11-02,Hotel 20.00 €,-100.00"))).Currency);
        Assert.Throws<DomainException>(()=>Finance.Parse(Description("B,2026-11-02,Shop $20.00,-100.00")));
        Assert.Throws<DomainException>(()=>Finance.Parse(Description("B,2026-11-02,Hotel,\"-12,34\"")));
        Assert.Throws<DomainException>(()=>Finance.Parse(Description("B,2026-11-02,Hotel,-100.001")));
    }

    private static Line Receipt(Guid card,decimal amount,string currency="EUR",string payment="CompanyCard",string date="2026-11-01")=>
        new(){ReportId=Guid.NewGuid(),EstimatedRon=450,Json=Serialization.Write(new ExpenseData("Shop",null,"A",date,"DE","InvoiceWithoutCui","GENERAL","Test",payment,card,"CC",null,amount,currency,[]))};
    private static CardTransaction Transaction(Guid card,decimal amount,string currency="EUR")=>
        new(){CardId=card,Reference=Guid.NewGuid().ToString("N"),Date="2026-11-03",Merchant="Shop",Amount=amount,Currency=currency,SettledRon=501.23m};

    [Fact]
    public void ExactMatchMustBeUniqueBothWaysAndMustNeverUsePersonalReceipts()
    {
        var card=Guid.NewGuid();var receipt=Receipt(card,100);var t=Transaction(card,100);
        Assert.Single(BankStatementReconciliation.ExactPairs([receipt,Receipt(card,100,payment:"Personal"),Receipt(Guid.NewGuid(),100),Receipt(card,100,date:"2026-10-01")],[t],[]));
        Assert.Empty(BankStatementReconciliation.ExactPairs([receipt,Receipt(card,100)],[t],[]));
        Assert.Empty(BankStatementReconciliation.ExactPairs([receipt],[t,Transaction(card,100)],[]));
        Assert.Empty(BankStatementReconciliation.ExactPairs([receipt],[t],[new(){LineId=receipt.Id,TransactionId=t.Id,Amount=1}]));
        Assert.Empty(BankStatementReconciliation.ExactPairs([receipt],[Transaction(card,100,"USD")],[]));
    }

    [Fact]
    public void OverlappingIdenticalStatementRowsAreSkippedButConflictsBlock()
    {
        var card=Guid.NewGuid();var t=Transaction(card,100);var same=Serialization.Read<CardTransaction>(Serialization.Write(t));
        same.Id=Guid.NewGuid();
        same.Amount=100.000000m;same.SettledRon=501.230000m;
        Assert.Equal(BankStatementImport.Fingerprint(t),BankStatementImport.Fingerprint(same));
        var plan=BankStatementImport.Compare([same],[t]);
        Assert.Empty(plan.New);Assert.Same(t,Assert.Single(plan.Unchanged));Assert.Empty(plan.Conflicts);
        same.SettledRon=505;
        Assert.Single(BankStatementImport.Compare([same],[t]).Conflicts);
        Assert.Single(BankStatementImport.Compare([t,t],[]).Conflicts);
    }

    [Fact]
    public async Task VerifiedStatementUsesBankRonAndKeepsOriginalApprovalEstimate()
    {
        await using var f=new Factory();await f.Seed();
        using var scope=f.Services.CreateScope();
        var db=scope.ServiceProvider.GetRequiredService<Db>();
        var svc=scope.ServiceProvider.GetRequiredService<Reports>();
        var finance=await db.Users.SingleAsync(u=>u.UserName=="finance");
        var employee=await db.Users.SingleAsync(u=>u.UserName=="alice");
        var actor=new System.Security.Claims.ClaimsPrincipal(new System.Security.Claims.ClaimsIdentity(
            [new(System.Security.Claims.ClaimTypes.NameIdentifier,finance.Id),new(System.Security.Claims.ClaimTypes.Role,"Finance")],"test"));
        var card=Guid.NewGuid();var l=Receipt(card,100);
        var r=new Report{EmployeeId=employee.Id,State=States.Finance,Number="BANK-AUTO-TEST",Lines=[l]};
        l.ReportId=r.Id;
        var t=Transaction(card,100);
        db.Reports.Add(r);db.Transactions.Add(t);await db.SaveChangesAsync();
        await BankStatementReconciliation.ConfirmPrincipal(db,svc,actor,[t],"synthetic-file");
        await db.SaveChangesAsync();
        var persisted=await db.Transactions.AsNoTracking().SingleAsync(x=>x.Id==t.Id);
        Assert.Equal(BankStatementImport.Fingerprint(t),BankStatementImport.Fingerprint(persisted));
        Assert.Single(await BankStatementReconciliation.Proofs(db,[persisted]));
        Assert.Single(BankStatementReconciliation.ExactPairs(await db.Lines.AsNoTracking().Where(x=>x.ReportId==r.Id).ToListAsync(),[persisted],[]));
        Assert.Equal(1,await BankStatementReconciliation.AutoMatch(db,svc,actor,card));
        await db.SaveChangesAsync();
        Assert.Equal(450m,l.EstimatedRon);
        Assert.True(l.Reconciled);Assert.Equal(501.23m,l.SettledRon);Assert.Equal(501.23m,l.Final());
        Assert.Equal("BANK_STATEMENT",(await db.FxDecisions.SingleAsync(d=>d.Id==l.FxDecisionId)).Source);
        Assert.Equal(0,await BankStatementReconciliation.AutoMatch(db,svc,actor,card));
        var match=Assert.Single(await db.Matches.Where(m=>m.TransactionId==t.Id).ToListAsync());
        // The real 24-column posting must use the settled amount, not the estimate.
        var masters=new List<Master>{
            new(){Kind="accounting",Code="GENERAL",From=new(2020,1,1),Json="{\"mainAccount\":\"TEST-GL\",\"localAccount\":\"TEST-LOCAL\"}"},
            new(){Kind="costCenters",Code="CC",From=new(2020,1,1),Json="{\"erpCode\":\"CC\"}"},
            new(){Kind="erpSettings",Code="default",From=new(2020,1,1),Json="{\"approvalReference\":\"TEST\",\"clearingAccount\":\"CLEAR\",\"clearingLocal\":\"LOCAL\"}"}
        };
        var exported=Assert.Single(new Posting().Build(r,new(){Worker="employee"},masters).Rows);
        Assert.Equal(24,exported.Length);Assert.Equal("501.23",exported[13]);
        svc.Log(actor,r.Id,l.Id.ToString(),"CardMatchUndone",before:match,reason:"Synthetic review");
        db.Matches.Remove(match);l.Reconciled=false;l.SettledRon=null;FinancialCalculations.Invalidate(l,true);
        await db.SaveChangesAsync();
        Assert.Equal(0,await BankStatementReconciliation.AutoMatch(db,svc,actor,card));
        Assert.Empty(await db.Matches.Where(m=>m.TransactionId==t.Id).ToListAsync());
    }
}
