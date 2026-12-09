using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Decont;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Decont.Tests;

[Collection("OCR timing process state")]
public class OcrRuntimeSettingsTests
{
    const string Route = "/api/admin/ocr-runtime-mode";

    static async Task<HttpClient> Login(Factory factory, string username)
    {
        var client = factory.CreateClient(new() { HandleCookies = true, AllowAutoRedirect = false });
        var csrf = await client.GetFromJsonAsync<JsonElement>("/api/auth/csrf");
        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", csrf.GetProperty("token").GetString());
        var response = await client.PostAsJsonAsync("/api/auth/login",
            new { username, password = "Valid-test-Password1!" });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        csrf = await client.GetFromJsonAsync<JsonElement>("/api/auth/csrf");
        client.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", csrf.GetProperty("token").GetString());
        return client;
    }

    static async Task<HttpResponseMessage> Set(HttpClient client, string mode, string expected)
    {
        client.DefaultRequestHeaders.Remove("Idempotency-Key");
        client.DefaultRequestHeaders.Add("Idempotency-Key", Guid.NewGuid().ToString("N"));
        return await client.PutAsJsonAsync(Route, new { mode, expectedMode = expected, reason = "Synthetic OCR settings test" });
    }

    [Fact]
    public async Task AdminModeDefaultsOnPersistsAllStatesAndRejectsStaleOrInvalidWrites()
    {
        await using var factory = new Factory();
        await factory.Seed();
        using var admin = await Login(factory, "admin");
        using var otherAdmin = await Login(factory, "admin");
        var initial = await admin.GetFromJsonAsync<JsonElement>(Route);
        Assert.Equal("on", initial.GetProperty("mode").GetString());
        Assert.Equal("default", initial.GetProperty("source").GetString());
        var previous = "on";
        foreach (var next in new[] { "off", "shadow", "on" })
        {
            Assert.Equal(HttpStatusCode.OK, (await Set(admin, next, previous)).StatusCode);
            var persisted = await otherAdmin.GetFromJsonAsync<JsonElement>(Route);
            Assert.Equal(next, persisted.GetProperty("mode").GetString());
            Assert.Equal("saved", persisted.GetProperty("source").GetString());
            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<Db>();
            Assert.Equal(next, await OcrRuntimeSettings.ForOperation(db));
            previous = next;
        }
        Assert.Equal(HttpStatusCode.Conflict, (await Set(admin, "off", "shadow")).StatusCode);
        using var invalid = await Set(admin, "invalid", "on");
        Assert.Equal(HttpStatusCode.UnprocessableEntity, invalid.StatusCode);
        var rejected = await invalid.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("ocr_mode", rejected.GetProperty("code").GetString());
        using var final = factory.Services.CreateScope();
        var context = final.ServiceProvider.GetRequiredService<Db>();
        Assert.Equal("on", await OcrRuntimeSettings.ForOperation(context));
        Assert.Equal(3, await context.Audits.CountAsync(a => a.Action == "OcrRuntimeModeChanged"));
    }

    [Fact]
    public async Task OnlyAdminCanReadOrChangeGlobalMode()
    {
        await using var factory = new Factory();
        await factory.Seed();
        using var anonymous = factory.CreateClient(new() { AllowAutoRedirect = false });
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync(Route)).StatusCode);
        foreach (var username in new[] { "alice", "finance" })
        {
            using var user = await Login(factory, username);
            Assert.Equal(HttpStatusCode.Forbidden, (await user.GetAsync(Route)).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await Set(user, "off", "on")).StatusCode);
        }
        using var admin = await Login(factory, "admin");
        admin.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        Assert.Equal(HttpStatusCode.BadRequest, (await Set(admin, "off", "on")).StatusCode);
    }

    [Fact]
    public async Task SnapshotsAreIsolatedAcrossAwaitAndConcurrentOperations()
    {
        Assert.Null(OcrRuntimeSettings.Current);
        using (OcrRuntimeSettings.Enter("on"))
        {
            var release = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
            var entered = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
            var child = Task.Run(async () =>
            {
                using var scope = OcrRuntimeSettings.Enter("off");
                entered.SetResult(true);
                await release.Task;
                Assert.Equal("off", OcrRuntimeSettings.Current);
            });
            await entered.Task;
            Assert.Equal("on", OcrRuntimeSettings.Current);
            using (OcrRuntimeSettings.Enter("shadow")) Assert.Equal("shadow", OcrRuntimeSettings.Current);
            Assert.Equal("on", OcrRuntimeSettings.Current);
            release.SetResult(true);
            await child;
            using (OcrRuntimeSettings.Enter("invalid")) Assert.Equal("off", OcrRuntimeSettings.Current);
            Assert.Equal("on", OcrRuntimeSettings.Current);
        }
        Assert.Null(OcrRuntimeSettings.Current);
    }

    static OcrResult Parse(string mode, string text)
    {
        using var scope = OcrRuntimeSettings.Enter(mode);
        return ReceiptParser.Parse([new OcrPage(1, text)], null);
    }

    [Fact]
    public void RuntimeModeControlsParserAndShadowPreservesLegacyOutput()
    {
        const string text = "NUMAR BON: 0071\nTOTAL 52.13 RON\nTOTAL EXCEPTAT 1.20 RON\nBON FISCAL";
        var off = Parse("off", text);
        var shadow = Parse("shadow", text);
        Assert.Equal(JsonSerializer.Serialize(off), JsonSerializer.Serialize(shadow));
        var previous = Assert.Single(off.Candidates);
        Assert.False(previous.Fields.ContainsKey("invoice"));
        Assert.Null(previous.Fields["amount"].Value);
        var active = Assert.Single(Parse("on", text).Candidates);
        Assert.Equal("0071", active.Fields["invoice"].Value);
        Assert.Equal("52.13", active.Fields["amount"].Value);
        Assert.Equal("ReviewRequired", active.Fields["invoice"].State);
    }

    [Fact]
    public void GlobalModeControlsNewDomesticCuiEvidence()
    {
        const string text = "BON FISCAL NR 1\nCOD IDENTIFICARE FISCALA RO0000000027\nTOTAL 52.13 RON";
        var off = Parse("off", text);
        Assert.Equal(JsonSerializer.Serialize(off), JsonSerializer.Serialize(Parse("shadow", text)));
        Assert.False(Assert.Single(off.Candidates).Fields.ContainsKey("cui"));
        var active = Assert.Single(Parse("on", text).Candidates);
        Assert.Equal("RO0000000027", active.Fields["cui"].Value);
    }
}
