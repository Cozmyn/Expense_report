using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Decont;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Decont.Tests;

public class ImportTemplateHttpTests
{
    private static async Task<HttpClient> Login(Factory factory, string username)
    {
        var client = factory.CreateClient(new() { HandleCookies = true, AllowAutoRedirect = false });
        var csrf = await client.GetFromJsonAsync<JsonElement>("/api/auth/csrf");
        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", csrf.GetProperty("token").GetString());
        var login = await client.PostAsJsonAsync("/api/auth/login",
            new { username, password = "Valid-test-Password1!" });
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        csrf = await client.GetFromJsonAsync<JsonElement>("/api/auth/csrf");
        client.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", csrf.GetProperty("token").GetString());
        return client;
    }

    [Fact]
    public async Task SamplesAreDownloadableOnlyThroughPermittedRoleMenus()
    {
        await using var f = new Factory();
        await f.Seed();
        using var admin = await Login(f, "admin");
        using var finance = await Login(f, "finance");
        using var employee = await Login(f, "alice");

        foreach (var (url, expected) in new[]
        {
            ("/api/admin/employee-import/template/managers", "approvalMode"),
            ("/api/admin/cost-center-owners/template", "managerUsername"),
            ("/api/configuration/import/template/costCenters", "erpCode"),
            ("/api/configuration/import/template/cards", "lastFour"),
        })
        {
            var response = await admin.GetAsync(url);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            var contents = await response.Content.ReadAsStringAsync();
            Assert.Contains(expected, contents);
            Assert.Contains("text/csv", response.Content.Headers.ContentType?.ToString());
            Assert.NotEqual(HttpStatusCode.OK, (await employee.GetAsync(url)).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await finance.GetAsync(url)).StatusCode);
        }
        Assert.Equal(HttpStatusCode.Forbidden,
            (await finance.GetAsync("/api/admin/employee-import/template/managers")).StatusCode);
        var bank = await finance.GetAsync("/api/finance/transactions/template");
        Assert.Equal(HttpStatusCode.OK, bank.StatusCode);
        Assert.Contains("settledRon", await bank.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task AdminCanSetFixedApprovalButNotAnInvalidNamedManager()
    {
        await using var f = new Factory();
        await f.Seed();
        string managerId;
        using (var scope = f.Services.CreateScope())
        {
            managerId = (await scope.ServiceProvider.GetRequiredService<Db>().Users
                .SingleAsync(u => u.UserName == "manager")).Id;
        }
        using var admin = await Login(f, "admin");
        void NewKey()
        {
            admin.DefaultRequestHeaders.Remove("Idempotency-Key");
            admin.DefaultRequestHeaders.Add("Idempotency-Key", Guid.NewGuid().ToString());
        }
        var named = new UserInput(
            "special-person", "Special Person", "special@example.invalid",
            "special-person", null, true, ["Employee"],
            "Aa1!abcd", "Named exception", null, "Fixed", managerId);
        NewKey();
        var wrongCode = await admin.PostAsJsonAsync("/api/admin/users", named with { Worker = "different" });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, wrongCode.StatusCode);
        Assert.Equal("user_identifier", (await wrongCode.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
        NewKey();
        var shortPassword = await admin.PostAsJsonAsync("/api/admin/users", named with { Password = "Aa1!abc" });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, shortPassword.StatusCode);
        var passwordError = await shortPassword.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("password", passwordError.GetProperty("code").GetString());
        Assert.Contains("8", passwordError.GetProperty("ro").GetString());
        Assert.Contains("8", passwordError.GetProperty("en").GetString());
        NewKey();
        var created = await admin.PostAsJsonAsync("/api/admin/users", named with { Username = null });
        Assert.Equal(HttpStatusCode.OK, created.StatusCode);
        using (var scope = f.Services.CreateScope())
        {
            var user = await scope.ServiceProvider.GetRequiredService<Db>().Users
                .SingleAsync(u => u.UserName == named.Username);
            Assert.Equal(named.Worker, user.Worker);
            Assert.Equal(user.Worker, user.UserName);
            Assert.Equal("Fixed", user.ApprovalMode);
            Assert.Equal(managerId, user.FixedApproverId);
        }

        var invalid = named with
        {
            Username = "invalid-special",
            Worker = "invalid-special",
            Email = "invalid-special@example.invalid",
            FixedApproverId = "not-a-manager"
        };
        NewKey();
        var response = await admin.PostAsJsonAsync("/api/admin/users", invalid);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
    }

    [Fact]
    public async Task EmployeePreviewParsesInactiveValuesAndRejectsUnknownHeaders()
    {
        await using var f=new Factory{TestScanner=new CleanSyntheticCsv()};await f.Seed();
        using var admin=await Login(f,"admin");
        async Task<HttpResponseMessage> Preview(string csv)
        {
            admin.DefaultRequestHeaders.Remove("Idempotency-Key");
            admin.DefaultRequestHeaders.Add("Idempotency-Key",Guid.NewGuid().ToString());
            using var form=new MultipartFormDataContent();
            form.Add(new ByteArrayContent(System.Text.Encoding.UTF8.GetBytes(csv)),"file","employees.csv");
            return await admin.PostAsync("/api/admin/employee-import/preview",form);
        }
        var result=await Preview("username,name,email,active\r\nsynthetic-inactive,Synthetic Inactive,synthetic-inactive@example.invalid, FALSE \r\n");
        Assert.Equal(HttpStatusCode.OK,result.StatusCode);
        var body=await result.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(body.GetProperty("rows")[0].GetProperty("active").GetBoolean());
        Assert.Equal("synthetic-inactive",body.GetProperty("rows")[0].GetProperty("worker").GetString());
        var mismatch=await Preview("username,name,email,worker,active\r\nsynthetic-mismatch,Synthetic Mismatch,synthetic-mismatch@example.invalid,DIFFERENT,true\r\n");
        Assert.Equal("user_identifier",(await mismatch.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("errors")[0].GetProperty("code").GetString());
        var invalid=await Preview("username,name,email,worker,active\r\nsynthetic-bad,Synthetic Bad,synthetic-bad@example.invalid,TEST-BAD,maybe\r\n");
        Assert.Equal(HttpStatusCode.OK,invalid.StatusCode);
        var errors=(await invalid.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("errors");
        Assert.Equal("active",errors[0].GetProperty("code").GetString());
        var header=await Preview("username,name,email,worker,activ\r\nsynthetic-bad,Synthetic Bad,synthetic-bad@example.invalid,TEST-BAD,false\r\n");
        Assert.False(header.IsSuccessStatusCode);
        using var scope=f.Services.CreateScope();
        Assert.False(await scope.ServiceProvider.GetRequiredService<Db>().Users.AnyAsync(u=>u.UserName=="synthetic-inactive"));
    }
    private sealed class CleanSyntheticCsv : IDocumentScanner
    {
        public Task<bool> Clean(byte[] bytes,CancellationToken ct)=>Task.FromResult(bytes.Length>0);
    }

    [Fact]
    public async Task AdminConfigurationEndpointsAreNotAccessibleToOperationalRoles()
    {
        await using var f = new Factory();
        await f.Seed();
        string[] paths = ["/api/configuration/masters", "/api/configuration/import/history",
            "/api/configuration/import/template/costCenters/xlsx", "/api/finance/currency-policies",
            "/api/finance/vehicle-deductibility", "/api/finance/tax-policies", "/api/finance/acceptance",
            "/api/finance/supplier-ocr-templates", "/api/admin/email", "/api/admin/health", "/api/admin/jobs"];
        foreach (var name in new[] { "alice", "manager", "finance" })
        {
            using var client = await Login(f, name);
            foreach (var path in paths)
                Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync(path)).StatusCode);
            client.DefaultRequestHeaders.Add("Idempotency-Key", Guid.NewGuid().ToString());
            foreach (var path in new[] { "/api/configuration/masters", "/api/configuration/import/confirm",
                "/api/finance/currency-policies", "/api/finance/vehicle-deductibility",
                "/api/finance/tax-policies", "/api/finance/acceptance", "/api/finance/supplier-ocr-templates",
                "/api/admin/email/test-connection", "/api/admin/email/test-message" })
                Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsJsonAsync(path, new { reason = "Denied configuration operation" })).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/masters")).StatusCode);
        }
        using var admin = await Login(f, "admin");
        foreach (var path in paths.Where(p => !p.EndsWith("/health")))
            Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync(path)).StatusCode);
    }

    [Fact]
    public async Task EmailAdministrationMasksCredentialsAndQueuesOnlyAnIdempotentSelfTest()
    {
        await using var f = new Factory();
        await f.Seed();
        var config = f.Services.GetRequiredService<Microsoft.Extensions.Configuration.IConfiguration>();
        config["Smtp:Host"] = "";
        config["Smtp:From"] = "";
        using var admin = await Login(f, "admin");
        admin.DefaultRequestHeaders.Add("Idempotency-Key", Guid.NewGuid().ToString());
        var missing = await admin.PostAsJsonAsync("/api/admin/email/test-connection", new { reason = "Check missing configuration" });
        Assert.Equal(HttpStatusCode.Conflict, missing.StatusCode);
        config["Smtp:Host"] = "smtp.example.invalid";
        config["Smtp:Port"] = "587";
        config["Smtp:From"] = "notify@example.invalid";
        config["Smtp:Username"] = "secret-login";
        config["Smtp:Password"] = "secret-password-never-returned";
        var view = await admin.GetStringAsync("/api/admin/email");
        Assert.DoesNotContain("secret-login", view);
        Assert.DoesNotContain("secret-password-never-returned", view);
        using var document = JsonDocument.Parse(view);
        Assert.True(document.RootElement.GetProperty("configured").GetBoolean());
        Assert.True(document.RootElement.GetProperty("passwordConfigured").GetBoolean());
        Assert.Equal("admin@example.invalid", document.RootElement.GetProperty("testRecipient").GetString());
        var request = new { reason = "Synthetic self test", to = "unexpected@example.invalid" };
        var first = await admin.PostAsJsonAsync("/api/admin/email/test-message", request);
        var second = await admin.PostAsJsonAsync("/api/admin/email/test-message", request);
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        Assert.Equal(HttpStatusCode.OK, second.StatusCode);
        Assert.Equal(await first.Content.ReadAsStringAsync(), await second.Content.ReadAsStringAsync());
        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        var email = Assert.Single(await db.Jobs.Where(j => j.Kind == "Email").ToListAsync());
        using var payload = JsonDocument.Parse(email.Json);
        Assert.Equal("admin@example.invalid", payload.RootElement.GetProperty("to").GetString());
        Assert.DoesNotContain("secret-password-never-returned", email.Json);
        Assert.Single(await db.Audits.Where(a => a.Action == "SmtpTestQueued").ToListAsync());
        Assert.Equal("Pending", email.State);
        var history = await admin.GetStringAsync("/api/admin/email");
        Assert.DoesNotContain("Test message requested", history);
        Assert.DoesNotContain("secret-password-never-returned", history);
    }
}
