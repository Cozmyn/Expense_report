using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Decont.Tests;

public class WorkflowEmailTests
{
    [Theory]
    [InlineData("approve",true)]
    [InlineData("PaymentSubmitted",true)]
    [InlineData("reject",false)]
    [InlineData("Returned",false)]
    [InlineData("Posted",false)]
    [InlineData("ERPReady",false)]
    [InlineData("PaymentPaid",false)]
    [InlineData("PaymentRejected",false)]
    [InlineData("PartialApproval",false)]
    public void StrictEmployeeEmailAllowList(string action,bool expected)=>Assert.Equal(expected,WorkflowEmails.EmployeeEvent(action));

    [Fact]
    public async Task ApprovalCcDailyDigestAndDraftLimit()
    {
        await using var f=new Factory();await f.Seed();
        using var scope=f.Services.CreateScope();
        var db=scope.ServiceProvider.GetRequiredService<Db>();
        var employee=await db.Users.SingleAsync(u=>u.UserName=="alice");
        var manager=await db.Users.SingleAsync(u=>u.UserName=="manager");
        employee.Email="alice@example.invalid";manager.Email="manager@example.invalid";
        var now=DateTime.UtcNow.Date.AddHours(12);
        var pending=new Report{EmployeeId=employee.Id,ManagerId=manager.Id,State=States.Manager,Updated=now.AddDays(-2),Number="TEST-PENDING"};
        var draft=new Report{EmployeeId=employee.Id,ManagerId=manager.Id,State=States.Draft,Updated=now.AddDays(-10),Number="TEST-DRAFT"};
        db.Reports.AddRange(pending,draft);await db.SaveChangesAsync();
        await WorkflowEmails.ApprovalRequest(db,pending,[manager.Id],"Submitted");
        await WorkflowEmails.ApprovalRequest(db,pending,[manager.Id],"Submitted");
        await db.SaveChangesAsync();
        var initial=await db.Jobs.SingleAsync(j=>j.Kind=="Email");
        var json=JsonDocument.Parse(initial.Json).RootElement;
        Assert.Equal(manager.Email,json.GetProperty("to").GetString());
        Assert.Equal(employee.Email,json.GetProperty("cc").GetString());
        await WorkflowEmails.FollowUp(db,now);await db.SaveChangesAsync();
        await WorkflowEmails.FollowUp(db,now);await db.SaveChangesAsync();
        Assert.Equal(3,await db.Jobs.CountAsync(j=>j.Kind=="Email"));
        var digest=await db.Jobs.SingleAsync(j=>j.Kind=="Email"&&j.Json.Contains("ManagerDigest"));
        var digestPayload=JsonDocument.Parse(digest.Json).RootElement;
        Assert.NotNull(await WorkflowEmails.PrepareDelivery(db,digestPayload,now));
        pending.State=States.Finance;await db.SaveChangesAsync();
        Assert.Null(await WorkflowEmails.PrepareDelivery(db,digestPayload,now));
        await WorkflowEmails.FollowUp(db,now.AddDays(4));await db.SaveChangesAsync();
        await WorkflowEmails.FollowUp(db,now.AddDays(20));await db.SaveChangesAsync();
        var payloads=(await db.Jobs.Where(j=>j.Kind=="Email").ToListAsync()).Select(j=>JsonDocument.Parse(j.Json).RootElement).ToList();
        Assert.Single(payloads.Where(x=>x.GetProperty("action").GetString()=="ManagerDigest"));
        Assert.Equal(2,payloads.Count(x=>x.GetProperty("action").GetString()!.StartsWith("DraftReminder:")));
        Assert.Equal(4,payloads.Count);
        var draftPayload=payloads.First(x=>x.GetProperty("action").GetString()=="DraftReminder:1");
        Assert.NotNull(await WorkflowEmails.PrepareDelivery(db,draftPayload,now));
        draft.State=States.Manager;await db.SaveChangesAsync();
        Assert.Null(await WorkflowEmails.PrepareDelivery(db,draftPayload,now));
    }

    [Fact]
    public async Task ObsoleteEmployeeMessagesAreNotSent()
    {
        await using var f=new Factory();await f.Seed();
        using var scope=f.Services.CreateScope();
        var db=scope.ServiceProvider.GetRequiredService<Db>();
        var user=await db.Users.SingleAsync(u=>u.UserName=="alice");
        var now=DateTime.UtcNow;
        var report=new Report{EmployeeId=user.Id,Number="TEST-CURRENT",State=States.Finance,Revision=1};
        db.Reports.Add(report);await db.SaveChangesAsync();
        await WorkflowEmails.Employee(db,report,"approve");await db.SaveChangesAsync();
        var approval=JsonDocument.Parse((await db.Jobs.SingleAsync(j=>j.Kind=="Email")).Json).RootElement;
        Assert.NotNull(await WorkflowEmails.PrepareDelivery(db,approval,now));
        report.Revision=2;report.State=States.Manager;await db.SaveChangesAsync();
        Assert.Null(await WorkflowEmails.PrepareDelivery(db,approval,now));
        report.State=States.Posted;
        var payment=new PaymentItem{ReportId=report.Id,Revision=2,EmployeeId=user.Id,AmountMinor=100,
            LotId=Guid.NewGuid(),Sequence=1,State="Submitted"};
        db.PaymentItems.Add(payment);await db.SaveChangesAsync();
        await WorkflowEmails.Employee(db,report,"PaymentSubmitted",payment.Id);await db.SaveChangesAsync();
        var payload=JsonDocument.Parse((await db.Jobs.SingleAsync(j=>j.Kind=="Email"&&j.Json.Contains("PaymentSubmitted"))).Json).RootElement;
        Assert.NotNull(await WorkflowEmails.PrepareDelivery(db,payload,now));
        payment.State="Rejected";await db.SaveChangesAsync();
        Assert.Null(await WorkflowEmails.PrepareDelivery(db,payload,now));
        payment.State="Paid";await db.SaveChangesAsync();
        var delivered=await WorkflowEmails.PrepareDelivery(db,payload,now);
        Assert.NotNull(delivered);
        Assert.Contains("bank execution has been confirmed",delivered!.Text);
    }
}
