using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using Decont;
using Microsoft.Extensions.Configuration;
using Xunit;
using static Decont.DocumentOrientation;

namespace Decont.Tests;

[CollectionDefinition("OCR orientation v2 diagnostics", DisableParallelization = true)]
public sealed class OcrOrientationV2Collection { }

[Collection("OCR orientation v2 diagnostics")]
public class DocumentOrientationV2Tests
{
    // Leading-zero synthetic checksum-valid ID, never a real document fixture.
    const string SyntheticId = "0000000019";
    static readonly string[] Receipt = ["VENDOR TEST", "CUI RO" + SyntheticId,
        "DATA 15.01.2026", "PRODUS TEST 10,00", "TOTAL 10,00 RON", "BON FISCAL"];
    static readonly string[] Complete = ["FACTURA NR TEST-1", "DATA EMITERII 15.01.2026", "TOTAL 10,00 RON"];

    static string Payload(IEnumerable<string> lines, decimal confidence = .97m) => JsonSerializer.Serialize(new
    {
        width = 800, height = 1200,
        words = lines.Select((text, i) => new { text, x = .1m, y = .05m + i * .06m, width = .6m, height = .02m, confidence }),
    });

    static OcrPage Page(IEnumerable<string> lines, decimal confidence = .97m) =>
        PaddleOcrClient.ConvertResult(1, Payload(lines, confidence));

    static RetryV2Reason Evaluate(OcrPage page, bool single = true) =>
        EvaluateRetryV2(page, ReceiptParser.Parse([page], null), single);

    [Fact]
    public void ClearSingleReceiptWithoutNumberHasEnoughIndependentAnchors()
    {
        Assert.True(Rules.ValidCui(SyntheticId));
        var page = Page(Receipt);
        var parsed = ReceiptParser.Parse([page], null);
        var candidate = Assert.Single(parsed.Candidates);
        Assert.False(candidate.Fields.ContainsKey("invoice"));
        Assert.Equal(RetryV2Reason.StrongAnchors, EvaluateRetryV2(page, parsed, true));
    }

    [Fact]
    public void ClearSingleInvoiceWithoutNumberMaySkipOnlyWithStrongAnchors()
    {
        var page = Page(["FACTURA", "VENDOR TEST", "CUI RO" + SyntheticId,
            "DATA EMITERII 15.01.2026", "PRODUS TEST 10,00", "TOTAL 10,00 RON"]);
        Assert.Equal(RetryV2Reason.StrongAnchors, Evaluate(page));
    }

    [Theory]
    [InlineData(4, "TOTAL 10,00 RON 20,00 RON")]
    [InlineData(2, "DATA 15.01.2026 16.01.2026")]
    public void CompetingValuesAreNotStrongAnchors(int index, string replacement)
    {
        // Competing values on a single row avoid accidentally testing segmentation.
        var lines = Receipt.ToArray();
        lines[index] = replacement;
        Assert.Equal(RetryV2Reason.AmbiguousField, Evaluate(Page(lines)));
    }

    [Theory]
    [InlineData("amount")]
    [InlineData("date")]
    [InlineData("cui")]
    public void NullOrAmbiguousFieldCannotContributeToV2(string key)
    {
        var page = Page(Receipt);
        var parsed = ReceiptParser.Parse([page], null);
        var candidate = Assert.Single(parsed.Candidates);
        var fields = new Dictionary<string, OcrField>(candidate.Fields);
        fields[key] = fields[key] with { Value = null, State = "Ambiguous" };
        Assert.Equal(RetryV2Reason.AmbiguousField,
            EvaluateRetryV2(page, parsed with { Candidates = [candidate with { Fields = fields }] }, true));
    }

    [Fact]
    public void MissingIdentityOrLowConfidenceKeepsLegacyRetry()
    {
        var badId = Receipt.Select(s => s.Replace(SyntheticId, "0000000018"));
        Assert.Equal(RetryV2Reason.InsufficientAnchors, Evaluate(Page(badId)));
        Assert.Equal(RetryV2Reason.InsufficientText, Evaluate(Page(Receipt, .40m)));
        var page = Page(Receipt);
        var parsed = ReceiptParser.Parse([page], null);
        var candidate = Assert.Single(parsed.Candidates);
        var fields = new Dictionary<string, OcrField>(candidate.Fields);
        fields["amount"] = fields["amount"] with { Confidence = .60m };
        Assert.Equal(RetryV2Reason.InsufficientAnchors,
            EvaluateRetryV2(page, parsed with { Candidates = [candidate with { Fields = fields }] }, true));
    }

    [Theory]
    [InlineData("BON NEFISCAL")]
    [InlineData("SOLICITATI BONUL FISCAL")]
    [InlineData("ANEXA DOCUMENT")]
    [InlineData("SLIP POS")]
    [InlineData("NU REPREZINTA O FACTURA FISCALA")]
    public void AuxiliaryOrConflictingMarkersDoNotPermitSkip(string extra)
    {
        Assert.Equal(RetryV2Reason.ConflictingMarker, Evaluate(Page(Receipt.Prepend(extra))));
    }

    [Fact]
    public void MultipleBoundaryErrorAndSparseTextKeepLegacyRetry()
    {
        var page = Page(Receipt);
        Assert.Equal(RetryV2Reason.MultipleOrBoundary, Evaluate(page, false));
        Assert.Equal(RetryV2Reason.MultipleOrBoundary, Evaluate(page with { BoundaryReview = true }));
        Assert.Equal(RetryV2Reason.PageUnavailable, Evaluate(page with { Error = "ExtractionFailed" }));
        Assert.Equal(RetryV2Reason.PageUnavailable, Evaluate(page with { FailureReason = "OCR_TIMEOUT" }));
        Assert.Equal(RetryV2Reason.PageUnavailable, Evaluate(page with { Words = null }));
        Assert.Equal(RetryV2Reason.InsufficientText, Evaluate(Page(["BON FISCAL", "TOTAL 10,00 RON"])));
    }

    [Fact]
    public void LegacyStrongScoreStillUsesLegacyEarlyExit()
    {
        Assert.Equal(RetryV2Reason.LegacySufficient, Evaluate(Page(Complete)));
    }

    static IConfiguration Config(string mode, string executable, string endpoint) =>
        new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Ocr:OrientationRetryV2"] = mode, ["Ocr:ImageRotator"] = executable, ["Ocr:ServiceUrl"] = endpoint,
        }).Build();

    // Fake image conversion and recognition: exercise the real Recover I/O,
    // ordering, cleanup, and geometry without Paddle weights or real receipts.
    sealed class Fixture : IDisposable
    {
        public string Root { get; } = Path.Combine(Path.GetTempPath(), "orientation-v2-test-" + Guid.NewGuid());
        public string Input => Path.Combine(Root, "synthetic.png");
        public string Rotator => Path.Combine(Root, "rotate.sh");
        public Fixture()
        {
            Directory.CreateDirectory(Root);
            File.WriteAllText(Input, "synthetic input");
            File.WriteAllText(Rotator, "#!/bin/sh\nangle=''\nprevious=''\nfor arg in \"$@\"; do\n  if [ \"$previous\" = '-rotate' ]; then angle=\"$arg\"; fi\n  previous=\"$arg\"\ndone\nprintf '%s' \"$angle\" > \"${previous#png:}\"\n");
            File.SetUnixFileMode(Rotator, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
        }
        public void AssertClean() => Assert.Empty(Directory.GetFiles(Root, "orientation-*.png"));
        public void Dispose() => Directory.Delete(Root, true);
    }

    sealed class Stub : IAsyncDisposable
    {
        readonly HttpListener listener = new();
        readonly CancellationTokenSource stop = new();
        readonly Task worker;
        public List<int> Angles { get; } = [];
        public List<string?> SingleHeaders { get; } = [];
        public string Endpoint { get; }
        public Stub(Func<int, CancellationToken, Task<(int Status, string Body)>> response)
        {
            using var probe = new TcpListener(IPAddress.Loopback, 0);
            probe.Start();
            var port = ((IPEndPoint)probe.LocalEndpoint).Port;
            probe.Stop();
            Endpoint = $"http://127.0.0.1:{port}";
            listener.Prefixes.Add(Endpoint + "/");
            listener.Start();
            worker = Serve(response);
        }
        async Task Serve(Func<int, CancellationToken, Task<(int Status, string Body)>> response)
        {
            try
            {
                while (!stop.IsCancellationRequested)
                {
                    var context = await listener.GetContextAsync().WaitAsync(stop.Token);
                    try
                    {
                        using var reader = new StreamReader(context.Request.InputStream);
                        var angle = int.Parse(await reader.ReadToEndAsync(stop.Token), System.Globalization.CultureInfo.InvariantCulture);
                        Angles.Add(angle);
                        SingleHeaders.Add(context.Request.Headers["X-OCR-Single-Region"]);
                        var reply = await response(angle, stop.Token);
                        var bytes = Encoding.UTF8.GetBytes(reply.Body);
                        context.Response.StatusCode = reply.Status;
                        context.Response.ContentType = "application/json";
                        context.Response.ContentLength64 = bytes.Length;
                        await context.Response.OutputStream.WriteAsync(bytes, stop.Token);
                    }
                    finally { context.Response.Close(); }
                }
            }
            catch (Exception) when (stop.IsCancellationRequested) { }
        }
        public async ValueTask DisposeAsync()
        {
            stop.Cancel();
            listener.Close();
            try { await worker; }
            finally { stop.Dispose(); }
        }
    }

    static IEnumerable<JsonElement> Events(string log, string name) => log.Split('\n', StringSplitOptions.RemoveEmptyEntries)
        .Where(l => l.StartsWith('{')).Select(l => JsonSerializer.Deserialize<JsonElement>(l))
        .Where(e => e.TryGetProperty("event", out var ev) && ev.GetString() == name);

    [Fact]
    public async Task OffAndShadowReturnIdenticalResultsAndOnAvoidsOnlyMeasuredRetry()
    {
        if (OperatingSystem.IsWindows()) return;
        using var fixture = new Fixture();
        var baseline = Page(Receipt);
        await using var stub = new Stub((_, _) => Task.FromResult((200, Payload(["UNREADABLE"]))));
        var prior = Console.Out;
        using var log = new StringWriter();
        Console.SetOut(log);
        try
        {
            var off = await Recover(baseline, fixture.Input, Config("off", fixture.Rotator, stub.Endpoint), default, true);
            Assert.Empty(Events(log.ToString(), "ocr_orientation_v2"));
            var shadow = await Recover(baseline, fixture.Input, Config("shadow", fixture.Rotator, stub.Endpoint), default, true);
            Assert.Equal(JsonSerializer.Serialize(off), JsonSerializer.Serialize(shadow));
            Assert.Equal(new[] { 90, 270, 180, 90, 270, 180 }, stub.Angles);
            var observation = Assert.Single(Events(log.ToString(), "ocr_orientation_v2"));
            Assert.Equal(3, observation.GetProperty("shadowWouldAvoidAttempts").GetInt32());
            Assert.Equal(0, observation.GetProperty("rotationSelected").GetInt32());
            Assert.DoesNotContain(SyntheticId, log.ToString());
            var on = await Recover(baseline, fixture.Input, Config("on", fixture.Rotator, stub.Endpoint), default, true);
            Assert.Same(baseline, on);
            Assert.Equal(6, stub.Angles.Count);
            fixture.AssertClean();
        }
        finally { Console.SetOut(prior); }
    }

    [Theory]
    [InlineData(90)]
    [InlineData(270)]
    [InlineData(180)]
    public async Task RotatedRecognitionStillWinsInLegacyOrderAndMapsGeometry(int winningAngle)
    {
        if (OperatingSystem.IsWindows()) return;
        using var fixture = new Fixture();
        var baseline = Page(["UNREADABLE"]);
        await using var stub = new Stub((angle, _) => Task.FromResult((200, Payload(angle == winningAngle ? Complete : ["UNREADABLE"]))));
        var result = await Recover(baseline, fixture.Input, Config("on", fixture.Rotator, stub.Endpoint), default, true);
        Assert.Equal(winningAngle, result.RecognitionRotation);
        var ordered = new[] { 90, 270, 180 };
        Assert.Equal(ordered.Take(Array.IndexOf(ordered, winningAngle) + 1), stub.Angles);
        Assert.All(stub.SingleHeaders, h => Assert.Equal("1", h));
        var expected = Page(Complete);
        Assert.Equal(ToOriginal(expected.Words![0].Box, winningAngle), result.Words![0].Box);
        Assert.Equal(baseline.Width, result.Width);
        Assert.Equal(baseline.Height, result.Height);
        Assert.Null(result.DetectedRegions);
        fixture.AssertClean();
    }

    [Fact]
    public async Task ShadowRecordsSuppressedRetryThatWouldHaveWonWithoutChangingResult()
    {
        if (OperatingSystem.IsWindows()) return;
        using var fixture = new Fixture();
        var baseline = Page(Receipt);
        await using var stub = new Stub((_, _) => Task.FromResult((200, Payload(Complete))));
        var prior = Console.Out;
        using var log = new StringWriter();
        Console.SetOut(log);
        try
        {
            var shadow = await Recover(baseline, fixture.Input, Config("shadow", fixture.Rotator, stub.Endpoint), default, true);
            Assert.Equal(90, shadow.RecognitionRotation);
            Assert.Single(stub.Angles);
            var observation = Assert.Single(Events(log.ToString(), "ocr_orientation_v2"));
            Assert.Equal(1, observation.GetProperty("shadowWouldAvoidAttempts").GetInt32());
            Assert.Equal(1, observation.GetProperty("rotationSelected").GetInt32());
            fixture.AssertClean();
        }
        finally { Console.SetOut(prior); }
    }

    [Fact]
    public async Task MultipleAndHttpTimeoutRetainLegacyAttemptsAndCleanup()
    {
        if (OperatingSystem.IsWindows()) return;
        using var fixture = new Fixture();
        var baseline = Page(Receipt);
        await using var stub = new Stub((_, _) => Task.FromResult((408, "{}")));
        var result = await Recover(baseline, fixture.Input, Config("on", fixture.Rotator, stub.Endpoint), default, false);
        Assert.Equal(new[] { 90, 270, 180 }, stub.Angles);
        Assert.All(stub.SingleHeaders, h => Assert.Null(h));
        Assert.Equal(0, result.RecognitionRotation);
        Assert.Equal(3, result.OrientationEvidence!.Count(e => e.Method == "OrientationFailed"));
        fixture.AssertClean();
    }

    [Fact]
    public async Task CancellationDuringRecognitionPropagatesAndDeletesTemporaryFiles()
    {
        if (OperatingSystem.IsWindows()) return;
        using var fixture = new Fixture();
        using var ct = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        await using var stub = new Stub(async (_, stop) =>
        {
            ct.Cancel();
            await Task.Delay(Timeout.InfiniteTimeSpan, stop);
            return (200, "{}");
        });
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            Recover(Page(["UNREADABLE"]), fixture.Input, Config("shadow", fixture.Rotator, stub.Endpoint), ct.Token, true));
        fixture.AssertClean();
    }

    [Fact]
    public async Task InvalidModeIsOffAndDoesNotEchoInput()
    {
        if (OperatingSystem.IsWindows()) return;
        using var fixture = new Fixture();
        await using var stub = new Stub((_, _) => Task.FromResult((200, Payload(["UNREADABLE"]))));
        var prior = Console.Out;
        using var log = new StringWriter();
        Console.SetOut(log);
        try
        {
            const string invalid = "SYNTHETIC_MODE_MARKER";
            var baseline = Page(Receipt);
            var result = await Recover(baseline, fixture.Input, Config(invalid, fixture.Rotator, stub.Endpoint), default, true);
            Assert.Equal(new[] { 90, 270, 180 }, stub.Angles);
            Assert.DoesNotContain(invalid, log.ToString());
            Assert.Empty(Events(log.ToString(), "ocr_orientation_v2"));
            Assert.Equal("INVALID_ORIENTATION_MODE", Assert.Single(Events(log.ToString(), "ocr_orientation_v2_configuration"))
                .GetProperty("code").GetString());
            fixture.AssertClean();
        }
        finally { Console.SetOut(prior); }
    }
}
