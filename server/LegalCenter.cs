using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;

namespace Decont;

/// <summary>Versioned, public legal information; configuration is explicitly allow-listed.
/// An acknowledgment records notice, not GDPR consent or acceptance of a company contract.</summary>
public static class LegalCenter
{
    static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    static readonly JsonElement Content = ReadContent();
    public const string AcknowledgedAction = "LegalNoticeAcknowledged";
    public record Bilingual(string Ro, string En);
    public record PublicProfile(
        string ProviderEmail,
        string ProviderPhone,
        string ProviderPrivacyContact,
        Bilingual ProviderRetention,
        string ClientName,
        string ClientAddress,
        string ClientPrivacyContact,
        string ClientDpoContact,
        string HostingMode,
        string HostingLocation,
        string TavroRole,
        Bilingual ClientPurposesAndBases,
        Bilingual ClientRecipients,
        Bilingual ClientRetention,
        Bilingual ClientTransfers
    );
    public record LegalIdentity(string Name, string Cui, string TradeRegister, string Address, string Country, string Copyright);
    public record Publication(string Version, string RevisionDate, LegalIdentity Provider, PublicProfile Profile,
        bool Published, string Digest, JsonElement Documents, JsonElement Sources);
    public record AcknowledgeInput(string Version, string Digest, bool Confirmed);

    static JsonElement ReadContent()
    {
        using var stream = typeof(LegalCenter).Assembly.GetManifestResourceStream("decont.legal.content.json")
            ?? throw new InvalidOperationException("Legal document bundle is missing.");
        using var doc = JsonDocument.Parse(stream);
        return doc.RootElement.Clone();
    }

    public static Publication Build(IConfiguration config)
    {
        string Read(string key) => config["Legal:" + key]?.Trim() ?? "";
        Bilingual Pair(string key) => new(Read(key + "Ro"), Read(key + "En"));
        var profile = new PublicProfile(Read("ProviderEmail"), Read("ProviderPhone"), Read("ProviderPrivacyContact"),
            Pair("ProviderRetention"), Read("ClientName"), Read("ClientAddress"), Read("ClientPrivacyContact"),
            Read("ClientDpoContact"), Read("HostingMode"), Read("HostingLocation"), Read("TavroRole"),
            Pair("ClientPurposesAndBases"), Pair("ClientRecipients"), Pair("ClientRetention"), Pair("ClientTransfers"));
        var provider = new LegalIdentity("TAVRO LABS S.R.L.", "55448819", "J2026050398009",
            "Str. Deleni nr. 274, sat Trestieni, comuna Ulmi, județul Giurgiu", "România",
            "© 2026 TAVRO LABS S.R.L.");
        var version = Content.GetProperty("version").GetString()!;
        var revisionDate = Content.GetProperty("revisionDate").GetString()!;
        var documents = Content.GetProperty("documents");
        var sources = Content.GetProperty("sources");
        // Bind approval and acknowledgment to the exact content AND installation profile.
        // A change to a contact, legal notice or deployment detail requires fresh approval.
        var canonical = JsonSerializer.Serialize(new { version, revisionDate, provider, profile, documents, sources }, Json);
        var digest = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(canonical))).ToLowerInvariant();
        var published = config.GetValue<bool>("Legal:Approved")
            && Read("ApprovedVersion") == version && Read("ApprovedDigest") == digest
            && !string.IsNullOrWhiteSpace(Read("ApprovalReference"))
            && Complete(profile);
        return new(version, revisionDate, provider, profile, published, digest, documents, sources);
    }

    static bool Complete(PublicProfile p)
    {
        bool Text(string value) => !string.IsNullOrWhiteSpace(value)
            && !value.Contains("example.invalid", StringComparison.OrdinalIgnoreCase)
            && !value.Contains("TODO", StringComparison.OrdinalIgnoreCase);
        bool Pair(Bilingual value) => Text(value.Ro) && Text(value.En);
        bool Email(string value) => Text(value) && System.Net.Mail.MailAddress.TryCreate(value, out var address)
            && address.Address.Equals(value, StringComparison.OrdinalIgnoreCase);
        return Email(p.ProviderEmail) && Text(p.ProviderPhone) && Email(p.ProviderPrivacyContact)
            && Pair(p.ProviderRetention) && Text(p.ClientName) && Text(p.ClientAddress)
            && Email(p.ClientPrivacyContact) && Text(p.ClientDpoContact)
            && (p.HostingMode is "client-managed" or "tavro-managed" or "third-party-managed")
            && Text(p.HostingLocation) && (p.TavroRole is "licensor-only" or "processor")
            && Pair(p.ClientPurposesAndBases) && Pair(p.ClientRecipients) && Pair(p.ClientRetention) && Pair(p.ClientTransfers);
    }

    public static void CheckPublication(IConfiguration config)
    {
        if (config.GetValue<bool>("Legal:RequireApprovedProfile") && !Build(config).Published)
            throw new InvalidOperationException("Legal publication is incomplete. Configure and approve the current legal profile before serving this installation.");
    }

    static async Task<DateTime?> AcknowledgedAt(Db db, string actor, string digest) =>
        await db.Audits.AsNoTracking().Where(a => a.Actor == actor && a.Action == AcknowledgedAction
            && a.Entity == "Legal:" + digest).OrderBy(a => a.At).Select(a => (DateTime?)a.At).FirstOrDefaultAsync();

    public static void Map(WebApplication app, RouteGroupBuilder api)
    {
        app.MapGet("/api/legal/public", (IConfiguration config) => Results.Json(Build(config), Json)).AllowAnonymous();
        app.MapGet("/api/legal/public/download", (IConfiguration config) =>
        {
            var current = Build(config);
            return Results.File(JsonSerializer.SerializeToUtf8Bytes(current, new JsonSerializerOptions(Json) { WriteIndented = true }),
                "application/json; charset=utf-8", "decont-legal-" + current.Version + ".json");
        }).AllowAnonymous();
        api.MapGet("/legal/acknowledgment", async (IConfiguration config, Db db, HttpContext c) =>
        {
            var current = Build(config);
            var acknowledgedAt = await AcknowledgedAt(db, Reports.Actor(c.User), current.Digest);
            return Results.Ok(new { current.Version, current.Digest, current.Published, acknowledgedAt });
        });
        api.MapPost("/legal/acknowledgment", async (AcknowledgeInput input, IConfiguration config,
            Db db, HttpContext c) =>
        {
            var current = Build(config);
            Guard.Require(current.Published && input.Confirmed && input.Version == current.Version && input.Digest == current.Digest,
                "legal_version", "Informarea nu este aprobată sau versiunea s-a schimbat. Reîncarcă pagina.",
                "The notice is not approved or the version has changed. Reload the page.", 409);
            return await Api.Atomic(db, c, input, async () =>
            {
                var acknowledgedAt = await AcknowledgedAt(db, Reports.Actor(c.User), current.Digest);
                if (acknowledgedAt is null)
                {
                    // PostgreSQL timestamps are stored to microsecond precision; return the persisted precision.
                    var now = DateTime.UtcNow;
                    acknowledgedAt = new DateTime(now.Ticks - now.Ticks % 10, DateTimeKind.Utc);
                    db.Audits.Add(new Audit
                    {
                        Actor = Reports.Actor(c.User), Entity = "Legal:" + current.Digest, Action = AcknowledgedAction,
                        At = acknowledgedAt.Value,
                        After = Serialization.Write(new { current.Version, current.Digest, Kind = "notice-only" }),
                    });
                }
                return new { current.Version, current.Digest, acknowledgedAt };
            });
        });
    }
}
