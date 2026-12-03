using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Decont;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Decont.Tests;

public class NotificationInboxTests
{
    static async Task<HttpClient> Login(Factory f, string name)
    {
        var client = f.CreateClient(new() { HandleCookies = true, AllowAutoRedirect = false });
        var csrf = await client.GetFromJsonAsync<JsonElement>("/api/auth/csrf");
        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", csrf.GetProperty("token").GetString());
        var response = await client.PostAsJsonAsync("/api/auth/login",
            new { username = name, password = "Valid-test-Password1!" });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        csrf = await client.GetFromJsonAsync<JsonElement>("/api/auth/csrf");
        client.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", csrf.GetProperty("token").GetString());
        return client;
    }

    [Fact]
    public async Task InboxReadAllIncludesEveryUnreadAndCannotChangeAnotherUsersNotifications()
    {
        await using var f = new Factory();
        await f.Seed();
        Guid ownId, foreignId, hiddenId;
        using (var scope = f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Db>();
            var alice = await db.Users.SingleAsync(u => u.UserName == "alice");
            var bob = await db.Users.SingleAsync(u => u.UserName == "bob");
            var own = new Report { EmployeeId = alice.Id, Purpose = "My expense", Number = "INBOX-OWN" };
            var other = new Report { EmployeeId = bob.Id, Purpose = "Other employee private report", Number = "INBOX-OTHER" };
            db.Reports.AddRange(own, other);
            ownId = own.Id;
            var foreign = new Notice { UserId = bob.Id, ReportId = other.Id, Event = "approve" };
            var hidden = new Notice { UserId = alice.Id, ReportId = own.Id, Hidden = true, Event = "Reminder" };
            foreignId = foreign.Id; hiddenId = hidden.Id;
            db.Notices.AddRange(foreign, hidden,
                new Notice { UserId = alice.Id, ReportId = other.Id, Event = "Submitted" });
            for (var i = 0; i < 105; i++)
                db.Notices.Add(new Notice { UserId = alice.Id, ReportId = own.Id, Event = "approve" });
            await db.SaveChangesAsync();
        }
        using var aliceClient = await Login(f, "alice");
        var list = await aliceClient.GetFromJsonAsync<JsonElement[]>("/api/notices");
        Assert.NotNull(list);
        Assert.Equal(105, list!.Length);
        Assert.All(list, n =>
        {
            Assert.Equal(ownId, n.GetProperty("reportId").GetGuid());
            Assert.Equal("INBOX-OWN", n.GetProperty("reportNumber").GetString());
            Assert.False(n.GetProperty("read").GetBoolean());
        });
        Assert.Equal(HttpStatusCode.NoContent,
            (await aliceClient.PostAsync($"/api/notices/{foreignId}/read", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent,
            (await aliceClient.PostAsync("/api/notices/read-all", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent,
            (await aliceClient.PostAsync("/api/notices/read-all", null)).StatusCode);
        var history = await aliceClient.GetFromJsonAsync<JsonElement[]>("/api/notices");
        Assert.Equal(100, history!.Length);
        Assert.All(history, n => Assert.True(n.GetProperty("read").GetBoolean()));
        using var check = f.Services.CreateScope();
        var verify = check.ServiceProvider.GetRequiredService<Db>();
        Assert.Equal(105, await verify.Notices.CountAsync(n => n.ReportId == ownId && n.Read));
        Assert.False((await verify.Notices.SingleAsync(n => n.Id == foreignId)).Read);
        Assert.False((await verify.Notices.SingleAsync(n => n.Id == hiddenId)).Read);
    }

    [Fact]
    public async Task ApprovalNotificationsIncludeActiveDelegatesOnceButNotEmployeeOrExpiredDelegates()
    {
        await using var f = new Factory();
        await f.Seed();
        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<User>>();
        var employee = (await users.FindByNameAsync("alice"))!;
        var manager = (await users.FindByNameAsync("manager"))!;
        var active = (await users.FindByNameAsync("bob"))!;
        var expired = (await users.FindByNameAsync("finance"))!;
        foreach (var user in new[] { employee, active, expired })
            Assert.True((await users.AddToRoleAsync(user, "Manager")).Succeeded);
        var day = DateOnly.FromDateTime(DateTime.UtcNow);
        db.Delegations.AddRange(
            new Delegation { ManagerId = manager.Id, DelegateId = active.Id, From = day.AddDays(-1), To = day.AddDays(1) },
            new Delegation { ManagerId = manager.Id, DelegateId = employee.Id, From = day, To = day },
            new Delegation { ManagerId = manager.Id, DelegateId = expired.Id, From = day.AddDays(-5), To = day.AddDays(-1) });
        var report = new Report { EmployeeId = employee.Id, ManagerId = manager.Id,
            State = States.Manager, Number = "DELEGATED-INBOX" };
        report.Lines.Add(new Line { Position = 1, ReportId = report.Id });
        report.Lines.Add(new Line { Position = 2, ReportId = report.Id, ApprovalManagerId = active.Id });
        db.Reports.Add(report);
        await db.SaveChangesAsync();
        await FinanceApprovalPlan.Notify(db, new Reports(db), report, "Submitted");
        await db.SaveChangesAsync();
        var recipients = await db.Notices.Where(n => n.ReportId == report.Id && n.Event == "Submitted")
            .Select(n => n.UserId).ToListAsync();
        Assert.Equal(new[] { manager.Id, active.Id }.Order(), recipients.Order());
    }
}
