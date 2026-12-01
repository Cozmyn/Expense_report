using System.Diagnostics;
using System.Globalization;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;

namespace Decont;

// Valid means the external service located/confirmed the identity. VAT status
// is a separate, nullable observation and must never be inferred from Valid.
public record ExternalSupplierResult(
    string State, bool? Valid, string? Name, string MessageRo, string MessageEn,
    string? Provider = null, DateOnly? QueryDate = null, bool? VatRegistered = null,
    bool? VatOnCash = null, bool? Inactive = null, bool? SplitVat = null,
    bool? EInvoice = null, string? RegistrationState = null);

public interface ISupplierValidator
{
    Task<ExternalSupplierResult> Check(string cui, DateOnly date, CancellationToken ct);
}

public class SupplierValidator : ISupplierValidator, IDisposable
{
    public const string AnafEndpoint = "https://webservicesp.anaf.ro/api/PlatitorTvaRest/v9/tva";
    readonly IConfiguration config;
    readonly HttpClient client;
    readonly bool ownsClient;
    // The registered singleton is shared across authenticated sessions. Never
    // queue/retry ANAF calls automatically: the service permits one per second.
    readonly SemaphoreSlim anafGate = new(1, 1);
    long? lastAnafStart;

    public SupplierValidator(IConfiguration config) : this(config, new HttpClient(
        new HttpClientHandler { AllowAutoRedirect = false })
    {
        Timeout = TimeSpan.FromSeconds(8),
        MaxResponseContentBufferSize = 1024 * 1024,
    }, true) { }

    public SupplierValidator(IConfiguration config, HttpClient client) : this(config, client, false) { }

    SupplierValidator(IConfiguration config, HttpClient client, bool ownsClient)
    {
        this.config = config;
        this.client = client;
        this.ownsClient = ownsClient;
    }

    public void Dispose()
    {
        if (ownsClient) client.Dispose();
        anafGate.Dispose();
    }

    static string? Scalar(JsonElement value) => value.ValueKind switch
    {
        JsonValueKind.String => value.GetString(),
        JsonValueKind.Number => value.GetRawText(),
        _ => null
    };

    static JsonElement Property(JsonElement value, string name) =>
        value.ValueKind == JsonValueKind.Object && value.TryGetProperty(name, out var item) ? item : default;

    static bool? Flag(JsonElement value, string name)
    {
        var item = Property(value, name);
        return item.ValueKind switch
        {
            JsonValueKind.True => true,
            JsonValueKind.False => false,
            JsonValueKind.String when bool.TryParse(item.GetString(), out var parsed) => parsed,
            _ => null
        };
    }

    static string? NumericCui(string? value)
    {
        if (string.IsNullOrEmpty(value) || !value.All(char.IsAsciiDigit)) return null;
        var normalized = value.TrimStart('0');
        return normalized == "" ? "0" : normalized;
    }

    static ExternalSupplierResult Failure(string state, string ro, string en, DateOnly date, string? provider = null) =>
        new(state, null, null, ro, en, provider, date);

    public async Task<ExternalSupplierResult> Check(string cui, DateOnly date, CancellationToken ct)
    {
        var provider = config["SupplierValidation:Provider"]?.Trim();
        var endpoint = config["SupplierValidation:Endpoint"];
        if (string.Equals(provider, "Disabled", StringComparison.OrdinalIgnoreCase))
            return Failure("NotConfigured", "Verificarea externă este dezactivată.", "External validation is disabled.", date);
        // Existing explicitly configured ANAF URLs use the native v9 contract
        // too. Other approved endpoints keep the previous adapter contract.
        if (string.Equals(provider, "ANAF", StringComparison.OrdinalIgnoreCase) ||
            (string.IsNullOrEmpty(provider) && string.Equals(endpoint?.TrimEnd('/'), AnafEndpoint, StringComparison.OrdinalIgnoreCase)))
            return await CheckAnaf(cui, date, ct);
        if (!string.IsNullOrEmpty(provider) && !string.Equals(provider, "Adapter", StringComparison.OrdinalIgnoreCase))
            return Failure("NotConfigured", "Furnizorul serviciului extern nu este configurat corect.", "External validation provider is not configured correctly.", date);
        if (string.IsNullOrEmpty(endpoint))
            return Failure("NotConfigured", "Verificarea externă nu este configurată.", "External validation is not configured.", date);
        try
        {
            Guard.Require(Uri.TryCreate(endpoint, UriKind.Absolute, out var uri) && uri.Scheme == "https",
                "configuration", "Serviciul extern necesită HTTPS.", "External service requires HTTPS.");
            using var request = new HttpRequestMessage(HttpMethod.Post, uri);
            if (config["SupplierValidation:ApiKey"] is string key)
                request.Headers.Add("X-API-Key", key);
            request.Content = JsonContent.Create(new { country = "RO", cui, date = date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) });
            using var response = await client.SendAsync(request, ct);
            response.EnsureSuccessStatusCode();
            var json = await response.Content.ReadFromJsonAsync<JsonElement>(cancellationToken: ct);
            var valid = Flag(json, "valid") ?? throw new JsonException("Missing valid flag.");
            return new("Verified", valid, Scalar(Property(json, "name")),
                valid ? "Validat de serviciul extern." : "Serviciul extern nu confirmă CUI-ul.",
                valid ? "Validated by external service." : "External service does not confirm the VAT ID.",
                "Adapter", date);
        }
        catch (Exception ex) when (ex is HttpRequestException or JsonException or DomainException or InvalidOperationException
            || ex is OperationCanceledException && !ct.IsCancellationRequested)
        {
            return Failure("Unavailable",
                "Serviciul extern nu este disponibil. Verificarea este opțională; poți continua completarea bonului.",
                "External service unavailable. The check is optional; you can continue entering the receipt.", date, "Adapter");
        }
    }

    async Task<ExternalSupplierResult> CheckAnaf(string cui, DateOnly date, CancellationToken ct)
    {
        const string provider = "ANAF v9";
        var printed = Rules.ReceiptCui(cui);
        var numeric = NumericCui(printed == null ? null : Rules.Cui(printed));
        if (numeric == null)
            return Failure("InvalidInput", Rules.ReceiptCuiFormatRo, Rules.ReceiptCuiFormatEn, date, provider);
        ExternalSupplierResult Limited() => Failure("RateLimited",
            "ANAF permite o interogare pe secundă. Reîncearcă după o secundă; verificarea nu blochează bonul.",
            "ANAF allows one request per second. Try again after a second; this check does not block the receipt.", date, provider);
        if (!await anafGate.WaitAsync(0, ct)) return Limited();
        try
        {
            if (lastAnafStart is long previous && Stopwatch.GetElapsedTime(previous) < TimeSpan.FromSeconds(1))
                return Limited();
            // The documented CUI is a JSON number, not a string. Preserve
            // arbitrary printed digit counts locally; do not cast to Int32/64.
            // No receipt image, amounts, names or account secrets leave the app.
            using var numericJson = JsonDocument.Parse(numeric);
            var day = date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            using var request = new HttpRequestMessage(HttpMethod.Post, AnafEndpoint)
            {
                Content = JsonContent.Create(new[] { new { cui = numericJson.RootElement, data = day } })
            };
            lastAnafStart = Stopwatch.GetTimestamp();
            using var response = await client.SendAsync(request, ct);
            if (response.StatusCode == HttpStatusCode.TooManyRequests) return Limited();
            if (!response.IsSuccessStatusCode)
                return Failure("Unavailable",
                    $"ANAF a răspuns cu HTTP {(int)response.StatusCode}. Nu înseamnă că CUI-ul este invalid. Poți continua bonul.",
                    $"ANAF returned HTTP {(int)response.StatusCode}. This does not mean the tax ID is invalid. You can continue the receipt.", date, provider);
            var json = await response.Content.ReadFromJsonAsync<JsonElement>(cancellationToken: ct);
            var found = Property(json, "found");
            var notFound = Property(json, "notFound");
            ExternalSupplierResult Unexpected() => Failure("Unavailable",
                "Răspunsul ANAF nu corespunde interogării CUI și datei bonului. Statutul fiscal nu a putut fi confirmat.",
                "ANAF returned an unexpected response for the requested ID and receipt date. Tax status could not be confirmed.", date, provider);
            if (Scalar(Property(json, "cod")) != "200" || found.ValueKind != JsonValueKind.Array || notFound.ValueKind != JsonValueKind.Array)
                return Unexpected();
            var matches = found.EnumerateArray().Where(item =>
                NumericCui(Scalar(Property(Property(item, "date_generale"), "cui"))) == numeric).ToArray();
            var absent = notFound.EnumerateArray().Any(item => NumericCui(Scalar(item)) == numeric);
            if (matches.Length == 0 && absent)
                return new("NotFound", false, null,
                    "CUI-ul nu a fost găsit de ANAF la data solicitată. Verifică documentul; poți continua cu confirmarea manuală.",
                    "ANAF did not find the ID on the requested date. Check the original; manual confirmation is still available.", provider, date);
            if (matches.Length != 1 || absent) return Unexpected();
            var record = matches[0];
            var general = Property(record, "date_generale");
            if (Scalar(Property(general, "data")) != day) return Unexpected();
            var vat = Flag(Property(record, "inregistrare_scop_Tva"), "scpTVA");
            return new("Verified", true, Scalar(Property(general, "denumire")),
                "Furnizor găsit în registrul ANAF la data bonului. Verifică separat statutul TVA și inactivitatea.",
                "Supplier found in ANAF on the receipt date. Check VAT status and inactivity separately.",
                provider, date, vat, Flag(Property(record, "inregistrare_RTVAI"), "statusTvaIncasare"),
                Flag(Property(record, "stare_inactiv"), "statusInactivi"),
                Flag(Property(record, "inregistrare_SplitTVA"), "statusSplitTVA"),
                Flag(general, "statusRO_e_Factura"), Scalar(Property(general, "stare_inregistrare")));
        }
        catch (Exception ex) when (ex is HttpRequestException or JsonException or InvalidOperationException
            || ex is OperationCanceledException && !ct.IsCancellationRequested)
        {
            return Failure("Unavailable",
                "Serviciul ANAF nu a răspuns sau a returnat date neinterpretabile. CUI-ul nu este declarat invalid; verificarea rămâne opțională.",
                "ANAF did not respond or returned unreadable data. The ID is not marked invalid; the check remains optional.", date, provider);
        }
        finally { anafGate.Release(); }
    }
}

public static class SupplierValidation
{
    public static void Map(RouteGroupBuilder api)
    {
        api.MapPost(
            "/suppliers/validate",
            async (SupplierCheckInput i, ISupplierValidator validator, Reports svc, Db db, HttpContext c) =>
                await Api.Atomic(
                    db,
                    c,
                    i,
                    async () =>
                    {
                        var cui = Rules.Cui(i.Cui);
                        Guard.Require(Rules.ValidReceiptCui(i.Cui), "cui", Rules.ReceiptCuiFormatRo, Rules.ReceiptCuiFormatEn);
                        var result = await validator.Check(cui, i.Date, c.RequestAborted);
                        svc.Log(c.User, null, cui, "SupplierExternallyChecked", after: result with { QueryDate = i.Date });
                        return result;
                    }
                )
        );
        api.MapPost(
                "/suppliers/validation-override",
                async (SupplierOverrideInput i, Reports svc, Db db, HttpContext c) =>
                    await Api.Atomic(
                        db,
                        c,
                        i,
                        async () =>
                        {
                            Guard.Reason(i.Reason);
                            Guard.Require(Rules.ValidReceiptCui(i.Cui), "cui", Rules.ReceiptCuiFormatRo, Rules.ReceiptCuiFormatEn);
                            svc.Log(
                                c.User,
                                null,
                                Rules.Cui(i.Cui),
                                "SupplierValidationOverridden",
                                after: new { i.Date },
                                reason: i.Reason
                            );
                            return new { state = "ManuallyVerified" };
                        }
                    )
            )
            .RequireAuthorization(p => p.RequireRole("Finance"));
    }
}

public record SupplierCheckInput(string Cui, DateOnly Date);

public record SupplierOverrideInput(string Cui, DateOnly Date, string Reason);
