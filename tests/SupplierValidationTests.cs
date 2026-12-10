using System.Net;
using System.Text;
using System.Text.Json;
using Decont;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace Decont.Tests;

public class SupplierValidationTests
{
    static readonly DateOnly ReceiptDate = new(2026, 11, 12);
    const string Code = "9000000011";

    sealed class Handler(string json, HttpStatusCode status = HttpStatusCode.OK) : HttpMessageHandler
    {
        public int Calls { get; private set; }
        public string? Body { get; private set; }
        public string? Url { get; private set; }
        public string? ContentType { get; private set; }
        public long? ContentLength { get; private set; }
        public string? Accept { get; private set; }
        public bool SentKey { get; private set; }
        public HttpMethod? Method { get; private set; }
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Calls++;
            ContentLength = request.Content!.Headers.ContentLength;
            Body = await request.Content.ReadAsStringAsync(ct);
            Url = request.RequestUri!.AbsoluteUri;
            ContentType = request.Content.Headers.ContentType?.ToString();
            Accept = request.Headers.Accept.ToString();
            SentKey = request.Headers.Contains("X-API-Key");
            Method = request.Method;
            return new(status) { Content = new StringContent(json, Encoding.UTF8, "application/json") };
        }
    }

    static IConfiguration Config(string? provider = "ANAF", string? endpoint = null) =>
        new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["SupplierValidation:Provider"] = provider,
            ["SupplierValidation:Endpoint"] = endpoint,
            ["SupplierValidation:ApiKey"] = "synthetic-adapter-key"
        }).Build();

    const string Found = """
        {"cod":200,"message":"SUCCESS","found":[{
          "date_generale":{"cui":9000000011,"data":"2026-11-12","denumire":"Fictional supplier","stare_inregistrare":"ACTIVA","statusRO_e_Factura":true},
          "inregistrare_scop_Tva":{"scpTVA":false},
          "inregistrare_RTVAI":{"statusTvaIncasare":true},
          "stare_inactiv":{"statusInactivi":false},
          "inregistrare_SplitTVA":{"statusSplitTVA":false}
        }],"notFound":[]}
        """;

    [Fact]
    public async Task AnafUsesNumericIdAndReceiptDateWithoutAdapterCredentials()
    {
        var handler = new Handler(Found);
        using var client = new HttpClient(handler);
        using var validator = new SupplierValidator(Config(), client);
        var result = await validator.Check("RO " + Code, ReceiptDate, default);
        Assert.Equal("Verified", result.State);
        Assert.True(result.Valid);
        Assert.Equal("Fictional supplier", result.Name);
        Assert.Equal(ReceiptDate, result.QueryDate);
        Assert.False(result.VatRegistered); // found does not mean VAT registered
        Assert.True(result.VatOnCash);
        Assert.False(result.Inactive);
        Assert.False(result.SplitVat);
        Assert.True(result.EInvoice);
        Assert.Equal("ACTIVA", result.RegistrationState);
        Assert.Equal(SupplierValidator.AnafEndpoint, handler.Url);
        Assert.Equal(HttpMethod.Post, handler.Method);
        Assert.Equal("application/json", handler.ContentType);
        Assert.Equal("application/json", handler.Accept);
        Assert.Equal((long)Encoding.UTF8.GetByteCount(handler.Body!), handler.ContentLength);
        Assert.False(handler.SentKey);
        using var body = JsonDocument.Parse(handler.Body!);
        var entry = Assert.Single(body.RootElement.EnumerateArray());
        Assert.Equal(JsonValueKind.Number, entry.GetProperty("cui").ValueKind);
        Assert.Equal(Code, entry.GetProperty("cui").GetRawText());
        Assert.Equal("2026-11-12", entry.GetProperty("data").GetString());
        Assert.Equal(2, entry.EnumerateObject().Count());
        Assert.Equal("RateLimited", (await validator.Check(Code, ReceiptDate, default)).State);
        Assert.Equal(1, handler.Calls);
    }

    [Fact]
    public async Task AnafUrlAloneUsesNativeContractAndUnknownFlagsRemainUnknown()
    {
        var handler = new Handler("""
            {"cod":200,"found":[{"date_generale":{"cui":"9000000011","data":"2026-11-12","denumire":"Test"}}],"notFound":[]}
            """);
        using var client = new HttpClient(handler);
        using var validator = new SupplierValidator(Config(null, SupplierValidator.AnafEndpoint), client);
        var result = await validator.Check(Code, ReceiptDate, default);
        Assert.True(result.Valid);
        Assert.Null(result.VatRegistered);
        Assert.Null(result.Inactive);
        Assert.False(handler.SentKey);
    }

    [Fact]
    public async Task NotFoundIsDistinctFromUnavailableAndSupportsLongPrintedIds()
    {
        const string longId = "1234567890123456789012345";
        var handler = new Handler("""{"cod":200,"found":[],"notFound":[1234567890123456789012345]}""");
        using var client = new HttpClient(handler);
        using var validator = new SupplierValidator(Config(), client);
        var result = await validator.Check("RO " + longId, ReceiptDate, default);
        Assert.Equal("NotFound", result.State);
        Assert.False(result.Valid);
        Assert.Null(result.VatRegistered);
        using var body = JsonDocument.Parse(handler.Body!);
        Assert.Equal(longId, body.RootElement[0].GetProperty("cui").GetRawText());
    }

    [Theory]
    [InlineData("{}", HttpStatusCode.OK, "Unavailable")]
    [InlineData("not json", HttpStatusCode.OK, "Unavailable")]
    [InlineData("{\"cod\":500,\"found\":[],\"notFound\":[]}", HttpStatusCode.OK, "Unavailable")]
    [InlineData("{\"cod\":200,\"found\":[],\"notFound\":[9000000020]}", HttpStatusCode.OK, "Unavailable")]
    [InlineData("{\"cod\":200,\"found\":[{\"date_generale\":{\"cui\":9000000011,\"data\":\"2026-11-11\"}}],\"notFound\":[]}", HttpStatusCode.OK, "Unavailable")]
    [InlineData("", HttpStatusCode.TooManyRequests, "RateLimited")]
    [InlineData("", HttpStatusCode.ServiceUnavailable, "Unavailable")]
    public async Task FailedOrMismatchedResponsesDoNotDeclareIdInvalid(string body, HttpStatusCode status, string state)
    {
        using var client = new HttpClient(new Handler(body, status));
        using var validator = new SupplierValidator(Config(), client);
        var result = await validator.Check(Code, ReceiptDate, default);
        Assert.Equal(state, result.State);
        Assert.Null(result.Valid);
        Assert.Null(result.VatRegistered);
        Assert.Equal(ReceiptDate, result.QueryDate);
    }

    [Fact]
    public async Task LiveV9SuccessMayOmitEnvelopeAndKeepsHistoricalDate()
    {
        var date = new DateOnly(2017, 1, 14);
        var handler = new Handler("""
            {"found":[{"date_generale":{"cui":9000000011,"data":"2017-01-14","denumire":"Synthetic historical supplier"},"inregistrare_scop_Tva":{"scpTVA":true}}],"notFound":[]}
            """);
        using var client = new HttpClient(handler);
        using var validator = new SupplierValidator(Config(), client);
        var result = await validator.Check(Code, date, default);
        Assert.Equal("Verified", result.State);
        Assert.True(result.Valid);
        Assert.True(result.VatRegistered);
        Assert.Equal(date, result.QueryDate);
        using var body = JsonDocument.Parse(handler.Body!);
        Assert.Equal("2017-01-14", body.RootElement[0].GetProperty("data").GetString());
        Assert.Equal(1, handler.Calls);
    }

    [Theory]
    [InlineData(HttpStatusCode.OK, """{"found":[],"notFound":[9000000011]}""")]
    [InlineData(HttpStatusCode.NotFound, """{"found":[],"notFound":[9000000011]}""")]
    [InlineData(HttpStatusCode.NotFound, """{"cod":404,"found":[],"notFound":["9000000011"]}""")]
    [InlineData(HttpStatusCode.NotFound, """{"cod":200,"found":[],"notFound":[9000000011]}""")]
    public async Task ExplicitMatchingNotFoundIsARegistryAnswerEvenOnHttp404(HttpStatusCode status, string body)
    {
        var date = new DateOnly(2017, 1, 14);
        var handler = new Handler(body, status);
        using var client = new HttpClient(handler);
        using var validator = new SupplierValidator(Config(), client);
        var result = await validator.Check("RO " + Code, date, default);
        Assert.Equal("NotFound", result.State);
        Assert.False(result.Valid);
        Assert.Null(result.VatRegistered);
        Assert.Equal(date, result.QueryDate);
        Assert.Contains("2017-01-14", result.MessageRo);
        Assert.Equal(1, handler.Calls);
    }

    [Theory]
    [InlineData("<html><body>404 Not Found</body></html>")]
    [InlineData("")]
    [InlineData("""{"message":"Not Found"}""")]
    [InlineData("""{"found":[],"notFound":[]}""")]
    [InlineData("""{"found":[],"notFound":[9000000020]}""")]
    [InlineData("""{"cod":500,"found":[],"notFound":[9000000011]}""")]
    [InlineData("""{"found":[{"date_generale":{"cui":9000000011,"data":"2017-01-14"}}],"notFound":[9000000011]}""")]
    [InlineData("""{"found":[{"date_generale":{"cui":9000000011,"data":"2017-01-14"}}],"notFound":[]}""")]
    public async Task Http404WithoutExplicitMatchingNegativeRegistryResultIsUnavailable(string body)
    {
        var handler = new Handler(body, HttpStatusCode.NotFound);
        using var client = new HttpClient(handler);
        using var validator = new SupplierValidator(Config(), client);
        var result = await validator.Check(Code, new DateOnly(2017, 1, 14), default);
        Assert.Equal("Unavailable", result.State);
        Assert.Null(result.Valid);
        Assert.Null(result.VatRegistered);
        Assert.Contains("HTTP 404", result.MessageRo);
        Assert.Contains("2017-01-14", result.MessageRo);
        Assert.Equal(1, handler.Calls);
    }

    [Fact]
    public async Task HistoricalPublicRegistryResponseMatchesPowerShellContract()
    {
        var date = new DateOnly(2017, 1, 14);
        var handler = new Handler("""
            {"found":[{"date_generale":{"data":"2017-01-14","cui":1590120,"denumire":"REGIA NATIONALA A PADURILOR ROMSILVA RA","stare_inregistrare":"TRANSFER(SOSIRE) din data 06.08.2013","statusRO_e_Factura":false},"inregistrare_scop_Tva":{"scpTVA":true,"perioade_TVA":[{"data_inceput_ScpTVA":"1993-07-01","data_sfarsit_ScpTVA":""}]},"inregistrare_RTVAI":{"statusTvaIncasare":false},"stare_inactiv":{"statusInactivi":false},"inregistrare_SplitTVA":{"statusSplitTVA":false}}],"notFound":[]}
            """);
        using var client = new HttpClient(handler);
        using var validator = new SupplierValidator(Config(), client);
        var result = await validator.Check("RO1590120", date, default);
        Assert.Equal("Verified", result.State);
        Assert.True(result.Valid);
        Assert.True(result.VatRegistered);
        Assert.False(result.Inactive);
        Assert.False(result.VatOnCash);
        Assert.False(result.EInvoice);
        Assert.Equal(date, result.QueryDate);
    }

    sealed class NetworkErrorHandler(HttpRequestError error) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct) =>
            throw new HttpRequestException(error, "synthetic network error");
    }

    [Theory]
    [InlineData(HttpRequestError.NameResolutionError, "DNS")]
    [InlineData(HttpRequestError.ConnectionError, "HTTPS")]
    [InlineData(HttpRequestError.SecureConnectionError, "TLS")]
    public async Task NetworkFailuresReturnActionableDiagnostics(HttpRequestError error, string expected)
    {
        using var client = new HttpClient(new NetworkErrorHandler(error));
        using var validator = new SupplierValidator(Config(), client);
        var result = await validator.Check(Code, ReceiptDate, default);
        Assert.Equal("Unavailable", result.State);
        Assert.Null(result.Valid);
        Assert.Contains(expected, result.MessageRo);
    }

    public sealed class AnafLiveFactAttribute : FactAttribute
    {
        public AnafLiveFactAttribute()
        {
            if (Environment.GetEnvironmentVariable("ANAF_LIVE_SMOKE") != "1")
                Skip = "External registry smoke test is explicit opt-in; deterministic CI uses recorded contracts.";
        }
    }

    [AnafLiveFact]
    public async Task LiveAnafPublicRegistrySmoke()
    {
        using var validator = new SupplierValidator(Config());
        var result = await validator.Check("1590120", new DateOnly(2017, 1, 14), default);
        Assert.True(result.State == "Verified", result.MessageEn);
        Assert.True(result.Valid);
        Assert.True(result.VatRegistered);
        Assert.Equal(new DateOnly(2017, 1, 14), result.QueryDate);
    }

    [Fact]
    public async Task DisabledProviderDoesNotContactRegistry()
    {
        var handler = new Handler(Found);
        using var client = new HttpClient(handler);
        using var validator = new SupplierValidator(Config("Disabled"), client);
        Assert.Equal("NotConfigured", (await validator.Check(Code, ReceiptDate, default)).State);
        Assert.Equal(0, handler.Calls);
    }

    [Fact]
    public async Task ApprovedLegacyAdapterKeepsItsOwnContract()
    {
        var handler = new Handler("""{"valid":true,"name":"Fictional adapter supplier"}""");
        using var client = new HttpClient(handler);
        using var validator = new SupplierValidator(Config("Adapter", "https://supplier.example.invalid/check"), client);
        var result = await validator.Check(Code, ReceiptDate, default);
        Assert.True(result.Valid);
        Assert.Equal("Adapter", result.Provider);
        Assert.True(handler.SentKey);
        using var body = JsonDocument.Parse(handler.Body!);
        Assert.Equal("RO", body.RootElement.GetProperty("country").GetString());
        Assert.Equal(Code, body.RootElement.GetProperty("cui").GetString());
        Assert.Equal("2026-11-12", body.RootElement.GetProperty("date").GetString());
    }
}
