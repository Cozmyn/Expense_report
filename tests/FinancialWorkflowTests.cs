using System.Net;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Json;
using Decont;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Decont.Tests;

public class FinancialWorkflowTests
{
    static async Task<HttpClient> Login(Factory f, string username)
    {
        var c = f.CreateClient(new() { HandleCookies = true, AllowAutoRedirect = false });
        var token = await c.GetFromJsonAsync<JsonElement>("/api/auth/csrf");
        c.DefaultRequestHeaders.Add("X-CSRF-TOKEN", token.GetProperty("token").GetString());
        Assert.Equal(
            HttpStatusCode.OK,
            (
                await c.PostAsJsonAsync("/api/auth/login", new { username, password = "Valid-test-Password1!" })
            ).StatusCode
        );
        token = await c.GetFromJsonAsync<JsonElement>("/api/auth/csrf");
        c.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        c.DefaultRequestHeaders.Add("X-CSRF-TOKEN", token.GetProperty("token").GetString());
        return c;
    }

    static void Key(HttpClient c)
    {
        c.DefaultRequestHeaders.Remove("Idempotency-Key");
        c.DefaultRequestHeaders.Add("Idempotency-Key", Guid.NewGuid().ToString());
    }

    static ExpenseData Data(decimal amount = 100) =>
        new(
            "Shop",
            null,
            "FX-1",
            "2026-01-01",
            "DE",
            "Receipt",
            "GENERAL",
            "Business expense",
            "Personal",
            null,
            "CC",
            null,
            amount,
            "EUR",
            [],
            false,
            false,
            "EUR"
        );

    static ClaimsPrincipal FinanceUser() =>
        new(new ClaimsIdentity([new(ClaimTypes.NameIdentifier, "finance"), new(ClaimTypes.Role, "Finance")], "test"));

    [Fact]
    public async Task FinanceOwnerCanCorrectOwnReportButCannotApproveIt()
    {
        await using var f = new Factory();
        await f.Seed();
        Guid id, lineId;
        string ownerId, managerId;
        using (var scope = f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Db>();
            var users = scope.ServiceProvider.GetRequiredService<Microsoft.AspNetCore.Identity.UserManager<User>>();
            var owner = (await users.FindByNameAsync("finance"))!;
            Assert.True((await users.AddToRoleAsync(owner, "Employee")).Succeeded);
            ownerId = owner.Id;
            managerId = (await users.FindByNameAsync("manager"))!.Id;
            db.Masters.AddRange(
                new Master { Kind="expenseTypes", Code="GENERAL", NameRo="General", From=new(2020,1,1) },
                new Master { Kind="costCenters", Code="CC", NameRo="CC", From=new(2020,1,1) },
                new Master { Kind="fx", Code="EUR", NameRo="EUR", Json=Serialization.Write(new { ronRate=5m }), From=new(2020,1,1) });
            var report = new Report { EmployeeId=ownerId, ManagerId=managerId, Purpose="Own Finance report",
                Payment="Personal", CostCenter="CC", State=States.Finance, Revision=1,
                Lines=[new Line { Position=1, EstimatedRon=50m, FxVersion="estimate", Json=Serialization.Write(Data(10m)),
                    Evidence=[new Evidence { Hash=Guid.NewGuid().ToString(), Name="receipt.pdf", Mime="application/pdf", Scan="Clean", Size=100 }] }] };
            db.Reports.Add(report); await db.SaveChangesAsync();
            id=report.Id; lineId=report.Lines[0].Id;
        }
        var ownerClient=await Login(f,"finance");
        var employee=await Login(f,"alice");
        var financePath=$"/api/finance/reports/{id}";
        var reportPath=$"/api/reports/{id}";
        var reason="Correct own receipt with independent approval";
        Key(ownerClient);
        Assert.Equal(HttpStatusCode.Forbidden,(await ownerClient.PostAsJsonAsync(reportPath+"/actions/complete",new VersionRequest(1,reason))).StatusCode);
        Key(employee);
        Assert.Equal(HttpStatusCode.Forbidden,(await employee.PostAsJsonAsync(financePath+"/start-correction",new VersionRequest(1,reason))).StatusCode);
        Key(ownerClient);
        using var start=await ownerClient.PostAsJsonAsync(financePath+"/start-correction",new VersionRequest(1,reason));
        Assert.True(start.IsSuccessStatusCode,await start.Content.ReadAsStringAsync());
        var view=await start.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(States.FinanceCorrection,view.GetProperty("state").GetString());
        long version=view.GetProperty("version").GetInt64();
        Key(ownerClient);
        using var invalid=await ownerClient.PatchAsJsonAsync(reportPath+"/lines/"+lineId,
            new LineEdit(version,Data(10m) with { Supplier="Verified shop" },null,FinanceFx:new("5.25",null)));
        Assert.False(invalid.IsSuccessStatusCode);
        Key(ownerClient);
        using var update=await ownerClient.PatchAsJsonAsync(reportPath+"/lines/"+lineId,
            new LineEdit(version,Data(10m) with { Supplier="Verified shop" },reason,FinanceFx:new("5.25",null)));
        Assert.True(update.IsSuccessStatusCode,await update.Content.ReadAsStringAsync());
        view=await update.Content.ReadFromJsonAsync<JsonElement>();
        version=view.GetProperty("version").GetInt64();
        Key(ownerClient);
        using var plan=await ownerClient.PostAsJsonAsync(financePath+"/approval-plan",
            new ApprovalPlanInput(version,ownerId,managerId,[new(lineId,null)],reason));
        Assert.True(plan.IsSuccessStatusCode,await plan.Content.ReadAsStringAsync());
        view=await plan.Content.ReadFromJsonAsync<JsonElement>();
        Key(ownerClient);
        using var submit=await ownerClient.PostAsJsonAsync(financePath+"/resubmit",new VersionRequest(view.GetProperty("version").GetInt64(),reason));
        Assert.True(submit.IsSuccessStatusCode,await submit.Content.ReadAsStringAsync());
        view=await submit.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(States.Reapproval,view.GetProperty("state").GetString());
        Key(ownerClient);
        Assert.Equal(HttpStatusCode.Forbidden,(await ownerClient.PostAsJsonAsync(reportPath+"/actions/approve",
            new VersionRequest(view.GetProperty("version").GetInt64(),reason,managerId))).StatusCode);
        Key(ownerClient);
        Assert.Equal(HttpStatusCode.Forbidden,(await ownerClient.PostAsJsonAsync(financePath+"/force-approve",
            new VersionRequest(view.GetProperty("version").GetInt64(),reason))).StatusCode);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task FinanceCorrectionRequiresEveryAssignedManagerAndSavesFxAtomically(bool exceptional)
    {
        await using var f = new Factory();
        await f.Seed();
        Guid id, first, second;
        string employeeId, managerId, otherManagerId;
        using (var scope = f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Db>();
            var users = scope.ServiceProvider.GetRequiredService<Microsoft.AspNetCore.Identity.UserManager<User>>();
            employeeId = (await users.FindByNameAsync("alice"))!.Id;
            managerId = (await users.FindByNameAsync("manager"))!.Id;
            var other = new User { UserName = "secondmanager", Email = "secondmanager@example.invalid", Name = "Second manager", Worker = "secondmanager", ChangePassword = false };
            var created = await users.CreateAsync(other, "Valid-test-Password1!");
            Assert.True(created.Succeeded, string.Join(",", created.Errors.Select(e => e.Code)));
            Assert.True((await users.AddToRoleAsync(other, "Manager")).Succeeded);
            otherManagerId = other.Id;
            db.Masters.AddRange(
                new Master { Kind="expenseTypes", Code="GENERAL", NameRo="General", From=new(2020,1,1) },
                new Master { Kind="costCenters", Code="CC", NameRo="CC", From=new(2020,1,1) },
                new Master { Kind="fx", Code="EUR", NameRo="EUR", Json=Serialization.Write(new { ronRate=5m }), From=new(2020,1,1) });
            var r = new Report { EmployeeId=employeeId, ManagerId=managerId, Purpose="Finance approval plan",
                Payment="Personal", CostCenter="CC", State=States.Manager, Revision=1,
                Lines=[
                    new Line { Position=1, EstimatedRon=50m, FxVersion="estimate", Json=Serialization.Write(Data(10m)),
                        Evidence=[new Evidence { Hash=Guid.NewGuid().ToString(), Name="receipt-1.pdf", Mime="application/pdf", Scan="Clean", Size=100 }] },
                    new Line { Position=2, EstimatedRon=20m, Json=Serialization.Write(Data(20m) with { Currency="RON", TaxCurrency="RON", Supplier="Other shop", Invoice="FX-2" }),
                        Evidence=[new Evidence { Hash=Guid.NewGuid().ToString(), Name="receipt-2.pdf", Mime="application/pdf", Scan="Clean", Size=100 }] }
                ] };
            db.Reports.Add(r);
            await db.SaveChangesAsync();
            id=r.Id; first=r.Lines[0].Id; second=r.Lines[1].Id;
        }
        var finance = await Login(f,"finance");
        var employee = await Login(f,"alice");
        var manager = await Login(f,"manager");
        var otherManager = await Login(f,"secondmanager");
        var path = $"/api/finance/reports/{id}";
        var reportPath = $"/api/reports/{id}";
        var reason = "Verified Finance correction";
        async Task<JsonElement> Post(HttpClient client,string url,object body)
        {
            Key(client);
            using var response = await client.PostAsJsonAsync(url,body);
            Assert.True(response.IsSuccessStatusCode,await response.Content.ReadAsStringAsync());
            return await response.Content.ReadFromJsonAsync<JsonElement>();
        }
        long Version(JsonElement view) => view.GetProperty("version").GetInt64();
        Key(employee);
        Assert.Equal(HttpStatusCode.Forbidden,(await employee.PostAsJsonAsync(path+"/start-correction",new VersionRequest(1,reason))).StatusCode);
        var view = exceptional
            ? await Post(finance,path+"/approval-plan",new ApprovalPlanInput(1,employeeId,managerId,
                [new(first,null),new(second,otherManagerId)],reason))
            : await Post(finance,path+"/start-correction",new VersionRequest(1,reason));
        Assert.Equal(States.FinanceCorrection,view.GetProperty("state").GetString());
        Key(manager);
        Assert.False((await manager.PostAsJsonAsync(reportPath+"/actions/approve",new VersionRequest(Version(view),null))).IsSuccessStatusCode);
        Key(finance);
        Assert.False((await finance.PostAsJsonAsync(path+"/approval-plan",
            new ApprovalPlanInput(Version(view),employeeId,employeeId,[new(first,null),new(second,otherManagerId)],reason))).IsSuccessStatusCode);
        view=await Post(finance,path+"/approval-plan",new ApprovalPlanInput(Version(view),employeeId,managerId,
            [new(first,null),new(second,otherManagerId)],reason));
        var corrected = Data(10m) with { Supplier="Verified shop" };
        Key(finance);
        using(var invalid=await finance.PatchAsJsonAsync(reportPath+"/lines/"+first,
            new LineEdit(Version(view),corrected,reason,FinanceFx:new("-5.25",null))))
            Assert.False(invalid.IsSuccessStatusCode);
        Key(finance);
        using(var saved=await finance.PatchAsJsonAsync(reportPath+"/lines/"+first,
            new LineEdit(Version(view),corrected,reason,FinanceFx:new("5.25",null))))
        {
            Assert.True(saved.IsSuccessStatusCode,await saved.Content.ReadAsStringAsync());
            view=await saved.Content.ReadFromJsonAsync<JsonElement>();
        }
        var line=view.GetProperty("lines").EnumerateArray().Single(x=>x.GetProperty("id").GetGuid()==first);
        Assert.Equal(52.50m,line.GetProperty("financeRon").ValueKind==JsonValueKind.String
            ? decimal.Parse(line.GetProperty("financeRon").GetString()!,System.Globalization.CultureInfo.InvariantCulture)
            : line.GetProperty("financeRon").GetDecimal());
        view=await Post(finance,path+"/resubmit",new VersionRequest(Version(view),reason));
        Assert.Equal(States.Reapproval,view.GetProperty("state").GetString());
        Key(manager);
        Assert.Equal(HttpStatusCode.Forbidden,(await manager.PostAsJsonAsync(reportPath+"/actions/approve",
            new VersionRequest(Version(view),null,otherManagerId))).StatusCode);
        view=await Post(manager,reportPath+"/actions/approve",new VersionRequest(Version(view),null,managerId));
        Assert.Equal(States.Reapproval,view.GetProperty("state").GetString());
        var ledger=await finance.GetFromJsonAsync<JsonElement>("/api/finance/workspace");
        var row=ledger.EnumerateArray().Single(x=>x.GetProperty("id").GetGuid()==id);
        Assert.Equal(20m,row.GetProperty("pendingPersonal").GetDecimal());
        Key(finance);
        Assert.False((await finance.PostAsJsonAsync(reportPath+"/actions/complete",new VersionRequest(Version(view),reason))).IsSuccessStatusCode);
        Key(manager);
        Assert.Equal(HttpStatusCode.Forbidden,(await manager.PostAsJsonAsync(reportPath+"/actions/approve",
            new VersionRequest(Version(view),null,managerId))).StatusCode);
        if(exceptional)
        {
            Key(employee);
            Assert.Equal(HttpStatusCode.Forbidden,(await employee.PostAsJsonAsync(path+"/force-approve",
                new VersionRequest(Version(view),reason))).StatusCode);
            Key(finance);
            Assert.Equal(HttpStatusCode.UnprocessableEntity,(await finance.PostAsJsonAsync(path+"/force-approve",
                new VersionRequest(Version(view)," "))).StatusCode);
            view=await Post(finance,path+"/force-approve",new VersionRequest(Version(view),"Manager unavailable; Finance confirmed receipts"));
            using var approvalScope=f.Services.CreateScope();
            var approvalDb=approvalScope.ServiceProvider.GetRequiredService<Db>();
            var persistedReport=await approvalDb.Reports.Include(x=>x.Lines).SingleAsync(x=>x.Id==id);
            Assert.True(await FinanceApprovalPlan.AllApproved(approvalDb,persistedReport));
            var decision=await approvalDb.Decisions.SingleAsync(x=>x.ReportId==id&&x.Action=="financeApprove");
            Assert.Equal(otherManagerId,decision.ApprovalManagerId);
            Assert.Equal((await approvalDb.Users.SingleAsync(u=>u.UserName=="finance")).Id,decision.Actor);
            Assert.Equal("Manager unavailable; Finance confirmed receipts",decision.Reason);
            Assert.False(string.IsNullOrEmpty(decision.RevisionHash));
            Assert.Empty(await approvalDb.Batches.Where(x=>x.ReportId==id).ToListAsync());
        }
        else view=await Post(otherManager,reportPath+"/actions/approve",new VersionRequest(Version(view),null,otherManagerId));
        Assert.Equal(States.Finance,view.GetProperty("state").GetString());
        view=await Post(finance,path+"/start-correction",new VersionRequest(Version(view),reason));
        using var check=f.Services.CreateScope();
        var verify=check.ServiceProvider.GetRequiredService<Db>();
        Assert.Single(await verify.FxDecisions.Where(x=>x.LineId==first).ToListAsync());
        var persisted=await verify.Reports.Include(x=>x.Lines).SingleAsync(x=>x.Id==id);
        Assert.False(await FinanceApprovalPlan.AllApproved(verify,persisted));
    }

    [Theory]
    [InlineData(InvoiceRounding.HalfAwayFromZero, 512.35)]
    [InlineData(InvoiceRounding.HalfToEven, 512.34)]
    public async Task FinanceFxAdjustmentKeepsManagerRevisionAndApprovedEstimate(
        InvoiceRounding rounding,
        decimal expected
    )
    {
        await using var f = new Factory();
        await f.Seed();
        Guid id,
            line;
        using (var scope = f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Db>();
            var employee = await db.Users.SingleAsync(u => u.UserName == "alice");
            var r = new Report
            {
                EmployeeId = employee.Id,
                State = States.Finance,
                Revision = 1,
                ApprovedPersonal = 500,
                Purpose = "FX approval",
                Lines =
                [
                    new()
                    {
                        Position = 1,
                        EstimatedRon = 500,
                        FxVersion = "estimate-1",
                        Json = Serialization.Write(Data()),
                    },
                ],
            };
            db.FinancePolicies.Add(
                new()
                {
                    Currency = "EUR",
                    From = new(2020, 1, 1),
                    Version = 1,
                    Json = Serialization.Write(new CurrencyFinancePolicy(Rounding: rounding)),
                    Actor = "finance",
                    Reason = "Rounding selection",
                }
            );
            db.Reports.Add(r);
            db.Decisions.Add(
                new()
                {
                    ReportId = r.Id,
                    Revision = 1,
                    Action = "approve",
                    Actor = "manager",
                }
            );
            await db.SaveChangesAsync();
            id = r.Id;
            line = r.Lines[0].Id;
        }
        var c = await Login(f, "finance");
        Key(c);
        var proposed = await c.PostAsJsonAsync(
            $"/api/finance/reports/{id}/lines/{line}/fx-proposals",
            new FxProposalInput(1, "MANUAL", "5.12345", null, null, "Final rate from Finance")
        );
        Assert.True(proposed.IsSuccessStatusCode, await proposed.Content.ReadAsStringAsync());
        var proposal = (await proposed.Content.ReadFromJsonAsync<JsonElement>())
            .GetProperty("proposal")
            .GetProperty("id")
            .GetGuid();
        Key(c);
        var approved = await c.PostAsJsonAsync(
            $"/api/finance/reports/{id}/lines/{line}/fx-decisions",
            new FxDecisionInput(2, proposal, "Confirm final exchange rate")
        );
        Assert.True(approved.IsSuccessStatusCode, await approved.Content.ReadAsStringAsync());
        var view = await approved.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(States.Finance, view.GetProperty("state").GetString());
        Assert.Equal(1, view.GetProperty("revision").GetInt32());
        Assert.Equal(expected, view.GetProperty("total").GetDecimal());
        Assert.Equal(500, view.GetProperty("lines")[0].GetProperty("estimatedRon").GetDecimal());
        using var verify = f.Services.CreateScope();
        var data = verify.ServiceProvider.GetRequiredService<Db>();
        Assert.Single(await data.Decisions.ToListAsync());
        Assert.Empty(await data.Snapshots.ToListAsync());
        Assert.Empty(await data.Notices.ToListAsync());
        Assert.Single(await data.FxDecisions.ToListAsync());
    }

    [Fact]
    public async Task PoliciesAreAdminOnlyAndLatestEstimateDoesNotRewriteOldLines()
    {
        await using var f = new Factory();
        await f.Seed();
        var input = new FinancePolicyInput(
            "EUR",
            new(2020, 1, 1),
            new(2, 6, InvoiceRounding.HalfToEven, 2, "5.111111"),
            "Finance currency policy"
        );
        var employee = await Login(f, "alice");
        Key(employee);
        Assert.Equal(
            HttpStatusCode.Forbidden,
            (await employee.PostAsJsonAsync("/api/finance/currency-policies", input)).StatusCode
        );
        var finance = await Login(f, "finance");
        Key(finance);
        Assert.Equal(
            HttpStatusCode.Forbidden,
            (await finance.PostAsJsonAsync("/api/finance/currency-policies", input)).StatusCode
        );
        var admin = await Login(f, "admin");
        Key(admin);
        Assert.Equal(
            HttpStatusCode.OK,
            (await admin.PostAsJsonAsync("/api/finance/currency-policies", input)).StatusCode
        );
        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        Assert.Equal(5.111111m, (await FinancialCalculations.Estimate(db, "EUR")).Rate);
        var r = new Report { Purpose = "New entries" };
        db.Reports.Add(r);
        await db.SaveChangesAsync();
        var l = new Line { ReportId = r.Id };
        await new Reports(db).Apply(l, Data());
        Assert.Equal(511.11m, l.EstimatedRon);
        var version = await db.FinancePolicies.SingleAsync();
        version.Reason = "tampered";
        await Assert.ThrowsAsync<InvalidOperationException>(() => db.SaveChangesAsync());
    }

    [Theory]
    [InlineData(2, false)]
    [InlineData(2.01, true)]
    [InlineData(-2, false)]
    [InlineData(-2.01, true)]
    public void RoundingBoundaryAndSignedDocuments(decimal difference, bool blocking)
    {
        var rate = new Master
        {
            Kind = "vat",
            From = new(2020, 1, 1),
            Json = "{\"rate\":21}",
        };
        var sign = Math.Sign(difference);
        var data = Data(sign * 121 + difference) with
        {
            Country = "RO",
            HasCompanyCui = true,
            Currency = "RON",
            TaxCurrency = "RON",
            Taxes = [new(rate.Id, sign * 100, sign * 21)],
        };
        var line = new Line { Json = Serialization.Write(data), EstimatedRon = data.Amount };
        var result = FinancialCalculations.Preview(line, [rate], new(), "test");
        Assert.Equal(blocking, result.Issues.Any(i => i.Blocking));
        Assert.Equal(difference, result.RoundingRon);
        Assert.Equal(100 * sign, result.PostingData.Taxes[0].Base);
        if (sign < 0)
            Assert.Contains(result.Issues, i => i.Code == "negative_amount" && !i.Blocking);
    }

    [Fact]
    public async Task AcceptedCalculationsAreImmutableAndStaleAfterFxChange()
    {
        await using var f = new Factory();
        await f.Seed();
        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        var r = new Report
        {
            State = States.Finance,
            Purpose = "Calculation ledger",
            Lines =
            [
                new()
                {
                    EstimatedRon = 500,
                    FxVersion = "original",
                    Json = Serialization.Write(Data()),
                    Evidence = [new() { Scan = "Clean", Hash = "original" }],
                },
            ],
        };
        db.Reports.Add(r);
        await db.SaveChangesAsync();
        var line = r.Lines[0];
        var decision = new ExpenseFxDecision
        {
            LineId = line.Id,
            InputHash = FinancialCalculations.SourceHash(line),
            FinalRon = 500,
            Source = "MANUAL",
            Actor = "finance",
            Reason = "Verified rate",
        };
        db.FxDecisions.Add(decision);
        line.FinanceRon = 500;
        line.FxDecisionId = decision.Id;
        await FinancialCalculations.Accept(db, new(db), r, line, FinanceUser(), "Verified against original document");
        await db.SaveChangesAsync();
        Assert.Empty(await FinancialCalculations.ExportProblems(db, r));
        line.FinanceRon = 501;
        Assert.Contains(await FinancialCalculations.ExportProblems(db, r), p => p.Code == "calculation_stale");
        var saved = await db.Calculations.SingleAsync();
        saved.Result = "tampered";
        await Assert.ThrowsAsync<InvalidOperationException>(() => db.SaveChangesAsync());
    }

    [Fact]
    public void NegativeBankRowsKeepSameImportAndAllocationFlow()
    {
        var rows = Finance.Parse(
            new(
                Guid.NewGuid(),
                "reference,date,merchant,amount,currency,settledRon\nNEG,2026-01-01,Shop,-100,EUR,-501.23",
                new()
            )
        );
        Assert.Equal(-501.23m, Assert.Single(rows).SettledRon);
    }

    [Fact]
    public void NegativeExpenseUsesTheSame24ColumnExportWithReversedSide()
    {
        var data = Data(-100) with { Currency = "RON" };
        var line = new Line { EstimatedRon = -100, Json = Serialization.Write(data) };
        var masters = new List<Master>
        {
            new()
            {
                Kind = "accounting",
                Code = "GENERAL",
                From = new(2020, 1, 1),
                Json = "{\"mainAccount\":\"TEST-GL\",\"localAccount\":\"TEST-LOCAL\"}",
            },
            new()
            {
                Kind = "costCenters",
                Code = "CC",
                From = new(2020, 1, 1),
                Json = "{\"erpCode\":\"CC\"}",
            },
            new()
            {
                Kind = "erpSettings",
                Code = "default",
                From = new(2020, 1, 1),
                Json = "{\"approvalReference\":\"TEST\",\"clearingAccount\":\"CLEAR\",\"clearingLocal\":\"LOCAL\"}",
            },
        };
        var rows = new Posting().Build(new() { Lines = [line] }, new() { Worker = "employee" }, masters).Rows;
        var row = Assert.Single(rows);
        Assert.Equal(24, row.Length);
        Assert.Equal("", row[13]);
        Assert.Equal("100.00", row[14]);
        Assert.Equal("employee", row[11]);
    }

    [Fact]
    public async Task EntryNeverSilentlyRoundsOriginalDocumentGross()
    {
        await using var f = new Factory();
        await f.Seed();
        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        var r = new Report { Purpose = "Exact document gross" };
        db.Reports.Add(r);
        await db.SaveChangesAsync();
        var line = new Line { ReportId = r.Id };
        var error = await Assert.ThrowsAsync<DomainException>(() =>
            new Reports(db).Apply(line, Data(1.005m) with { Currency = "RON" })
        );
        Assert.Equal("currency_precision", error.Code);
        Assert.Equal("{}", line.Json);
    }
}
