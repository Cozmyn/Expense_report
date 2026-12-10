using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Decont;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Decont.Tests;

public class LegalCenterTests
{
    const string Public = "/api/legal/public";
    const string Ack = "/api/legal/acknowledgment";

    static Dictionary<string, string?> CompleteProfile()
    {
        var values = new Dictionary<string, string?>
        {
            ["ProviderEmail"] = "support@example.com",
            ["ProviderPhone"] = "+40 000 000 000",
            ["ProviderPrivacyContact"] = "privacy@example.com",
            ["ClientName"] = "Synthetic client",
            ["ClientAddress"] = "Synthetic address",
            ["ClientPrivacyContact"] = "controller@example.com",
            ["ClientDpoContact"] = "Not applicable (test fixture)",
            ["HostingMode"] = "client-managed",
            ["HostingLocation"] = "Romania (test fixture)",
            ["TavroRole"] = "licensor-only",
            ["ApprovalReference"] = "INTERNAL-TEST-REFERENCE"
        };
        foreach (var key in new[] { "ProviderRetention", "ClientPurposesAndBases", "ClientRecipients", "ClientRetention", "ClientTransfers" })
        {
            values[key + "Ro"] = "Text de test, nu informare reală.";
            values[key + "En"] = "Test text, not an actual legal notice.";
        }
        return values.ToDictionary(x => "Legal:" + x.Key, x => x.Value);
    }

    static LegalCenter.Publication Approve(IConfiguration config)
    {
        var draft = LegalCenter.Build(config);
        config["Legal:Approved"] = "true";
        config["Legal:ApprovedVersion"] = draft.Version;
        config["Legal:ApprovedDigest"] = draft.Digest;
        return LegalCenter.Build(config);
    }

    [Fact]
    public void PublicationRequiresCompleteProfileAndExactApproval()
    {
        var empty = new ConfigurationBuilder().AddInMemoryCollection().Build();
        Assert.False(LegalCenter.Build(empty).Published);
        empty["Legal:RequireApprovedProfile"] = "true";
        Assert.Throws<InvalidOperationException>(() => LegalCenter.CheckPublication(empty));
        var config = new ConfigurationBuilder().AddInMemoryCollection(CompleteProfile()).Build();
        Assert.False(LegalCenter.Build(config).Published);
        var approved = Approve(config);
        Assert.True(approved.Published);
        config["Legal:RequireApprovedProfile"] = "true";
        LegalCenter.CheckPublication(config);
        config["Legal:ClientRetentionRo"] = "Different retention policy";
        var changed = LegalCenter.Build(config);
        Assert.False(changed.Published);
        Assert.NotEqual(approved.Digest, changed.Digest);
        Assert.Throws<InvalidOperationException>(() => LegalCenter.CheckPublication(config));
        Assert.True(Approve(config).Published);
        config["Legal:ProviderEmail"] = "";
        Assert.False(Approve(config).Published);
    }

    [Fact]
    public async Task PublicDocumentsCanBeReadAndDownloadedWithoutExposingReportsOrApprovalReference()
    {
        await using var f = new Factory();
        await f.Seed();
        using var c = f.CreateClient();
        var config = f.Services.GetRequiredService<IConfiguration>();
        config["Legal:ApprovalReference"] = "PRIVATE-APPROVAL-REFERENCE";
        using var response = await c.GetAsync(Public);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var raw = await response.Content.ReadAsStringAsync();
        Assert.DoesNotContain("PRIVATE-APPROVAL-REFERENCE", raw);
        var bundle = JsonSerializer.Deserialize<JsonElement>(raw);
        Assert.Equal("55448819", bundle.GetProperty("provider").GetProperty("cui").GetString());
        Assert.False(bundle.GetProperty("published").GetBoolean());
        Assert.Matches("^[0-9a-f]{64}$", bundle.GetProperty("digest").GetString()!);
        var docs = bundle.GetProperty("documents").EnumerateArray().ToArray();
        Assert.Equal(8, docs.Length);
        Assert.All(docs, d =>
        {
            Assert.False(string.IsNullOrWhiteSpace(d.GetProperty("title").GetProperty("ro").GetString()));
            Assert.False(string.IsNullOrWhiteSpace(d.GetProperty("title").GetProperty("en").GetString()));
            Assert.NotEmpty(d.GetProperty("sections").EnumerateArray());
        });
        using var download = await c.GetAsync(Public + "/download");
        Assert.Equal(HttpStatusCode.OK, download.StatusCode);
        Assert.Contains("attachment", download.Content.Headers.ContentDisposition!.DispositionType);
        var downloaded = await download.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(bundle.GetProperty("digest").GetString(), downloaded.GetProperty("digest").GetString());
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync("/api/reports")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync(Ack)).StatusCode);
    }

    static async Task<HttpClient> Login(Factory f, string name)
    {
        var c = f.CreateClient(new() { HandleCookies = true, AllowAutoRedirect = false });
        var csrf = await c.GetFromJsonAsync<JsonElement>("/api/auth/csrf");
        c.DefaultRequestHeaders.Add("X-CSRF-TOKEN", csrf.GetProperty("token").GetString());
        var login = await c.PostAsJsonAsync("/api/auth/login", new { username = name, password = "Valid-test-Password1!" });
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        csrf = await c.GetFromJsonAsync<JsonElement>("/api/auth/csrf");
        c.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        c.DefaultRequestHeaders.Add("X-CSRF-TOKEN", csrf.GetProperty("token").GetString());
        return c;
    }

    static Task<HttpResponseMessage> Confirm(HttpClient c, LegalCenter.Publication p, bool confirmed = true)
    {
        c.DefaultRequestHeaders.Remove("Idempotency-Key");
        c.DefaultRequestHeaders.Add("Idempotency-Key", Guid.NewGuid().ToString());
        return c.PostAsJsonAsync(Ack, new { version = p.Version, digest = p.Digest, confirmed });
    }

    [Fact]
    public async Task AcknowledgmentIsPrivateVersionBoundOptionalAndAuditedOnce()
    {
        await using var f = new Factory();
        await f.Seed();
        using var alice = await Login(f, "alice");
        using var bob = await Login(f, "bob");
        var config = f.Services.GetRequiredService<IConfiguration>();
        foreach (var (key, value) in CompleteProfile()) config[key] = value;
        var draft = LegalCenter.Build(config);
        Assert.Equal(HttpStatusCode.Conflict, (await Confirm(alice, draft)).StatusCode);
        var approved = Approve(config);
        Assert.True(approved.Published);
        Assert.Equal(HttpStatusCode.Conflict, (await Confirm(alice, approved, false)).StatusCode);
        var csrf = alice.DefaultRequestHeaders.GetValues("X-CSRF-TOKEN").Single();
        alice.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        Assert.Equal(HttpStatusCode.BadRequest, (await Confirm(alice, approved)).StatusCode);
        alice.DefaultRequestHeaders.Add("X-CSRF-TOKEN", csrf);
        using var accepted = await Confirm(alice, approved);
        Assert.True(accepted.IsSuccessStatusCode, await accepted.Content.ReadAsStringAsync());
        var record = await accepted.Content.ReadFromJsonAsync<JsonElement>();
        var at = record.GetProperty("acknowledgedAt").GetDateTime();
        Assert.Equal(approved.Digest, record.GetProperty("digest").GetString());
        using var duplicate = await Confirm(alice, approved);
        Assert.Equal(HttpStatusCode.OK, duplicate.StatusCode);
        Assert.Equal(at, (await duplicate.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("acknowledgedAt").GetDateTime());
        Assert.Equal(at, (await alice.GetFromJsonAsync<JsonElement>(Ack)).GetProperty("acknowledgedAt").GetDateTime());
        Assert.Equal(JsonValueKind.Null, (await bob.GetFromJsonAsync<JsonElement>(Ack)).GetProperty("acknowledgedAt").ValueKind);
        Assert.Equal(HttpStatusCode.OK, (await bob.GetAsync("/api/reports")).StatusCode);
        config["Legal:ClientRetentionRo"] = "Changed test policy";
        Assert.False(LegalCenter.Build(config).Published);
        Assert.Equal(HttpStatusCode.Conflict, (await Confirm(alice, approved)).StatusCode);
        var revised = Approve(config);
        Assert.True(revised.Published);
        Assert.Equal(JsonValueKind.Null, (await alice.GetFromJsonAsync<JsonElement>(Ack)).GetProperty("acknowledgedAt").ValueKind);
        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        var audit = await db.Audits.SingleAsync(x => x.Action == LegalCenter.AcknowledgedAction);
        Assert.Equal(await db.Users.Where(x => x.UserName == "alice").Select(x => x.Id).SingleAsync(), audit.Actor);
        Assert.Equal("Legal:" + approved.Digest, audit.Entity);
        Assert.Contains("notice-only", audit.After!);
    }

    [Fact]
    public void CalendarYearAccountingMinimumIsNotPostingDatePlusFiveYearsAndPreservesLongerDeadlines()
    {
        var end = new DateTime(2026, 12, 31, 0, 0, 0, DateTimeKind.Utc);
        var minimum = new DateTime(2032, 7, 1, 0, 0, 0, DateTimeKind.Utc);
        Assert.Equal(minimum, AccountingRetention.Minimum(end));
        Assert.Equal(minimum, AccountingRetention.PreserveMinimum(null, end));
        Assert.Equal(minimum, AccountingRetention.PreserveMinimum(end.AddYears(5), end));
        Assert.Equal(minimum.AddYears(2), AccountingRetention.PreserveMinimum(minimum.AddYears(2), end));
    }
}
