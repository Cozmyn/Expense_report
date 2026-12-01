using System.Diagnostics;
using System.Globalization;
using System.Net;
using System.Net.Http.Json;
using System.Net.Http.Headers;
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
        Timeout = TimeSpan.FromSeconds(20),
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
            // Send a buffered UTF-8 body with the exact documented media
            // type and a known Content-Length, rather than chunked JSON.
            var payload = JsonSerializer.SerializeToUtf8Bytes(new[] { new { cui = numericJson.RootElement, data = day } });
            using var request = new HttpRequestMessage(HttpMethod.Post, AnafEndpoint)
            {
                Content = new ByteArrayContent(payload)
            };
            request.Content.Headers.ContentType = new MediaTypeHeaderValue("application/json");
            request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
            lastAnafStart = Stopwatch.GetTimestamp();
            using var response = await client.SendAsync(request, ct);
            if (response.StatusCode == HttpStatusCode.TooManyRequests) return Limited();
            var httpNotFound = response.StatusCode == HttpStatusCode.NotFound;
            ExternalSupplierResult MissingService() => Failure("Unavailable",
                $"ANAF HTTP 404: răspunsul nu conține un rezultat de registru pentru CUI-ul interogat la {day}. Serviciul sau ruta poate fi indisponibilă. Nu s-a stabilit că furnizorul este invalid. Reîncearcă ulterior; poți salva bonul.",
                $"ANAF HTTP 404: the response contains no registry result for the requested ID on {day}. The service or route may be unavailable. The supplier was not declared invalid. Try again later; you can save the receipt.", date, provider);
            if (!response.IsSuccessStatusCode && !httpNotFound)
                return Failure("Unavailable",
                    $"ANAF a răspuns cu HTTP {(int)response.StatusCode}. Nu s-a putut verifica furnizorul. Nu înseamnă că CUI-ul este invalid. Poți continua bonul.",
                    $"ANAF returned HTTP {(int)response.StatusCode}. The supplier could not be checked. This does not mean the tax ID is invalid. You can continue the receipt.", date, provider);
            // ANAF can use HTTP 404 for a valid notFound registry response.
            // A plain HTML 404, an unrelated ID, or contradictory JSON is
            // NOT proof that the requested supplier is missing.
            JsonElement json;
            try
            {
                json = await response.Content.ReadFromJsonAsync<JsonElement>(cancellationToken: ct);
            }
            catch (Exception ex) when (httpNotFound && (ex is JsonException or InvalidOperationException))
            {
                return MissingService();
            }
            var found = Property(json, "found");
            var notFound = Property(json, "notFound");
            ExternalSupplierResult Unexpected() => Failure("Unavailable",
                "Răspunsul ANAF nu corespunde interogării CUI și datei bonului. Statutul fiscal nu a putut fi confirmat.",
                "ANAF returned an unexpected response for the requested ID and receipt date. Tax status could not be confirmed.", date, provider);
            // The official example includes cod/message, but live v9
            // success bodies may omit both. If cod exists it must agree
            // with a recognized outcome; don't accept an explicit error.
            var codeElement = Property(json, "cod");
            var code = Scalar(codeElement);
            var envelopeOk = codeElement.ValueKind == JsonValueKind.Undefined ||
                code == "200" || (httpNotFound && code == "404");
            ExternalSupplierResult InvalidResponse() => httpNotFound ? MissingService() : Unexpected();
            if (!envelopeOk || found.ValueKind != JsonValueKind.Array || notFound.ValueKind != JsonValueKind.Array)
                return InvalidResponse();
            var matches = found.EnumerateArray().Where(item =>
                NumericCui(Scalar(Property(Property(item, "date_generale"), "cui"))) == numeric).ToArray();
            var absent = notFound.GetArrayLength() == 1 &&
                NumericCui(Scalar(notFound[0])) == numeric;
            // Each user click queries exactly one ID. Accept a negative
            // registry answer only if it explicitly names that ID.
            if (found.GetArrayLength() == 0 && absent)
                return new("NotFound", false, null,
                    $"ANAF nu a găsit CUI-ul interogat pentru data {day}. Verifică cifrele și data de pe document. Poți continua cu confirmarea manuală.",
                    $"ANAF did not find the queried ID on {day}. Check the digits and date on the original. Manual confirmation is still available.", provider, date);
            if (httpNotFound || found.GetArrayLength() != 1 || matches.Length != 1 || notFound.GetArrayLength() != 0)
                return InvalidResponse();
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
        catch (HttpRequestException ex)
        {
            var detail = ex.HttpRequestError switch
            {
                HttpRequestError.NameResolutionError => ("DNS: serverul aplicației nu poate rezolva webservicesp.anaf.ro.", "DNS: the application server cannot resolve webservicesp.anaf.ro."),
                HttpRequestError.ConnectionError => ("Conexiunea HTTPS către ANAF nu a putut fi stabilită. Verifică rețeaua și proxy-ul serverului.", "HTTPS connection to ANAF could not be established. Check the server network and proxy."),
                HttpRequestError.SecureConnectionError => ("Conexiunea TLS cu ANAF nu a putut fi verificată. Verifică certificatele și ora serverului.", "The TLS connection to ANAF could not be verified. Check server certificates and clock."),
                _ => ("Solicitarea HTTPS către ANAF a eșuat.", "The HTTPS request to ANAF failed.")
            };
            return Failure("Unavailable", detail.Item1 + " CUI-ul nu este declarat invalid.",
                detail.Item2 + " The ID is not marked invalid.", date, provider);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            return Failure("Unavailable", "ANAF nu a răspuns în timpul permis. Reîncearcă; CUI-ul nu este declarat invalid.",
                "ANAF did not respond before the timeout. Try again; the ID is not marked invalid.", date, provider);
        }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException)
        {
            return Failure("Unavailable", "ANAF a returnat date neinterpretabile. CUI-ul nu este declarat invalid.",
                "ANAF returned unreadable data. The ID is not marked invalid.", date, provider);
        }
        finally { anafGate.Release(); }
    }
}

public static class SupplierValidation
{
    // Reuse persisted fiscal checks from the audit trail without promoting an
    // external registry result to an ERP supplier master or account.
    public static async Task<Dictionary<(string Cui, DateOnly Date), ExternalSupplierResult>> LatestChecks(
        Db db, IReadOnlyCollection<string> cuis)
    {
        var result = new Dictionary<(string Cui, DateOnly Date), ExternalSupplierResult>();
        if (cuis.Count == 0) return result;
        var rows = await db.Audits.AsNoTracking()
            .Where(a=>a.Action=="SupplierExternallyChecked" && a.After!=null && cuis.Contains(a.Entity))
            .OrderByDescending(a=>a.Id).Select(a=>new {a.Entity,a.After}).ToListAsync();
        foreach (var row in rows)
            try
            {
                var check=Serialization.Read<ExternalSupplierResult>(row.After!);
                if (check.QueryDate is DateOnly date)
                    result.TryAdd((row.Entity,date),check);
            }
            catch (Exception ex) when (ex is JsonException or InvalidOperationException) { }
        return result;
    }

    public static async Task<List<Problem>> ReviewWarnings(Db db, Report report)
    {
        var lines=report.Lines.Where(l=>!l.Archived).Select(l=>(Line:l,Data:l.Data()))
            .Where(x=>Rules.DomesticCompanyCui(x.Data) && Rules.Cui(x.Data.Cui)!="").ToList();
        var cuis=lines.Select(x=>Rules.Cui(x.Data.Cui)).Distinct().ToList();
        var checks=await LatestChecks(db,cuis);
        var warnings=new List<Problem>();
        foreach(var entry in lines)
        {
            if(!DateOnly.TryParse(entry.Data.Date,out var date)) continue;
            var check=checks.GetValueOrDefault((Rules.Cui(entry.Data.Cui),date));
            var paidVat=entry.Data.Taxes.Any(t=>t.Vat!=0);
            if(paidVat && check?.VatRegistered==false)
                warnings.Add(new("supplier_registry_vat","Registrul fiscal indică un furnizor neînregistrat în scopuri de TVA, dar bonul conține TVA. Verifică documentul.",
                    "Fiscal register reports a non-VAT-registered supplier, but the receipt contains paid VAT. Review the document.",entry.Line.Id,false));
            else if(paidVat && check?.VatRegistered!=true && entry.Data.SupplierVatRegistered==false)
                warnings.Add(new("supplier_registry_vat","Bonul conține TVA, dar statutul TVA al furnizorului nu este confirmat.",
                    "Receipt contains paid VAT but supplier VAT registration is unconfirmed.",entry.Line.Id,false));
            if(check?.Inactive==true)
                warnings.Add(new("supplier_registry_inactive","Registrul fiscal indică un furnizor inactiv.","Fiscal register reports an inactive supplier.",entry.Line.Id,false));
            if(check?.Valid!=true || check.VatRegistered==null)
                warnings.Add(new("supplier_registry_unverified","Statutul fiscal al furnizorului nu a fost confirmat.","Supplier fiscal status was not confirmed.",entry.Line.Id,false));
        }
        return warnings;
    }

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
