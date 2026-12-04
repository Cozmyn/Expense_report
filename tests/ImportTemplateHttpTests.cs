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
            "SPECIAL-001", null, true, ["Employee"],
            "Valid-test-Password1!", "Named exception", null, "Fixed", managerId);
        NewKey();
        var created = await admin.PostAsJsonAsync("/api/admin/users", named);
        Assert.Equal(HttpStatusCode.OK, created.StatusCode);
        using (var scope = f.Services.CreateScope())
        {
            var user = await scope.ServiceProvider.GetRequiredService<Db>().Users
                .SingleAsync(u => u.UserName == named.Username);
            Assert.Equal("Fixed", user.ApprovalMode);
            Assert.Equal(managerId, user.FixedApproverId);
        }

        var invalid = named with
        {
            Username = "invalid-special",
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
        var result=await Preview("username,name,email,worker,active\r\nsynthetic-inactive,Synthetic Inactive,synthetic-inactive@example.invalid,TEST-INACTIVE, FALSE \r\n");
        Assert.Equal(HttpStatusCode.OK,result.StatusCode);
        var body=await result.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(body.GetProperty("rows")[0].GetProperty("active").GetBoolean());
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
}
