using System.Diagnostics;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace Decont;

/// <summary>
/// Single active image-recognition engine. PDF text layers remain lossless native text extraction.
/// The service is private to the deployment network; it never receives other user metadata.
/// </summary>
public static class PaddleOcrClient
{
    private static readonly HttpClient Client = new() { Timeout = TimeSpan.FromMinutes(2) };

    private static Uri Endpoint(IConfiguration config, string path)
    {
        var root = config["Ocr:ServiceUrl"] ?? "http://127.0.0.1:8750";
        Guard.Require(
            Uri.TryCreate(root, UriKind.Absolute, out var parsed)
                && (parsed.Scheme == Uri.UriSchemeHttp || parsed.Scheme == Uri.UriSchemeHttps)
                && parsed.UserInfo.Length == 0
                && parsed.Query.Length == 0
                && parsed.Fragment.Length == 0,
            "ocr_service",
            "Configurează serviciul intern PaddleOCR.",
            "Configure the internal PaddleOCR service."
        );
        return new Uri(parsed!.ToString().TrimEnd('/') + path);
    }

    public static async Task<(string? Engine, string[] Languages)> Health(IConfiguration config, CancellationToken ct)
    {
        using var timing = OcrTiming.Measure(OcrTiming.Stage.ClientHealth);
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(5));
        try
        {
            using var response = await Client.GetAsync(Endpoint(config, "/health"), timeout.Token);
            response.EnsureSuccessStatusCode();
            using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(timeout.Token));
            var root = json.RootElement;
            if (root.GetProperty("status").GetString() != "Ready")
                return (null, []);
            return (
                root.GetProperty("engine").GetString(),
                root.GetProperty("languages").EnumerateArray().Select(x => x.GetString() ?? "").ToArray()
            );
        }
        catch (Exception) when (!ct.IsCancellationRequested)
        {
            return (null, []);
        }
    }

    public static OcrPage ConvertResult(int number, string json)
    {
        using var timing = OcrTiming.Measure(OcrTiming.Stage.ClientConvert);
        using var data = JsonDocument.Parse(json);
        var root = data.RootElement;
        var width = root.GetProperty("width").GetDecimal();
        var height = root.GetProperty("height").GetDecimal();
        Guard.Require(
            width > 0 && height > 0,
            "ocr_geometry",
            "Dimensiuni OCR invalide.",
            "Invalid OCR dimensions."
        );
        // PaddleOCR reports bounding boxes per recognized *line*. The existing receipt
        // parser counts whitespace-separated words when locating several documents on one
        // page. Split line text into tokens with proportional approximate geometry, while
        // retaining the exact line text below for evidence and regex parsing.
        var lines = root.GetProperty("words")
            .EnumerateArray()
            .Take(5000)
            .Select(row => new OcrWord(
                row.GetProperty("text").GetString() ?? "",
                new SourceBox(
                    row.GetProperty("x").GetDecimal(),
                    row.GetProperty("y").GetDecimal(),
                    row.GetProperty("width").GetDecimal(),
                    row.GetProperty("height").GetDecimal()
                ),
                row.GetProperty("confidence").GetDecimal()
            ))
            .Where(line =>
                line.Box.X >= 0 && line.Box.Y >= 0 && line.Box.Width > 0 && line.Box.Height > 0
                && line.Box.X + line.Box.Width <= 1 && line.Box.Y + line.Box.Height <= 1
            )
            .ToList();
        List<OcrWord> words = [];
        foreach (var line in lines)
        {
            foreach (
                System.Text.RegularExpressions.Match token in
                System.Text.RegularExpressions.Regex.Matches(line.Text, @"\S+")
            )
            {
                var left = (decimal)token.Index / line.Text.Length;
                var fraction = (decimal)token.Length / line.Text.Length;
                words.Add(new OcrWord(
                    token.Value,
                    new SourceBox(
                        line.Box.X + line.Box.Width * left,
                        line.Box.Y,
                        line.Box.Width * fraction,
                        line.Box.Height
                    ),
                    line.Confidence
                ));
            }
        }
        // Paddle can return the label and amount in different boxes on the
        // same printed row. Reconstruct physical reading order before parsing,
        // keeping token order aligned with the geometry used by evidence.
        var layout = DocumentSegmentation.Layout(words);
        var text = layout.Text;
        words = layout.Words;
        Guard.Require(
            text.Length <= 200000,
            "ocr_text_limit",
            "Pagina are prea mult text. Verifică manual.",
            "Page text exceeds processing limits. Review manually."
        );
        List<SourceRegion>? panels = null;
        if (root.TryGetProperty("panels", out var detected) && detected.ValueKind == JsonValueKind.Array)
        {
            var proposals = detected.EnumerateArray().Take(24).Select(p => new SourceRegion(number,
                p.GetProperty("x").GetDecimal(), p.GetProperty("y").GetDecimal(),
                p.GetProperty("width").GetDecimal(), p.GetProperty("height").GetDecimal())).ToList();
            // The adapter uses normalized floating point. Snap contiguous
            // boundaries to avoid a microscopic gap/overlap during review.
            var normalized = proposals.Select(p => p with
            {
                X = Math.Round(p.X, 6), Y = Math.Round(p.Y, 6),
                Width = Math.Round(p.X + p.Width, 6) - Math.Round(p.X, 6),
                Height = Math.Round(p.Y + p.Height, 6) - Math.Round(p.Y, 6),
            }).ToList();
            if (normalized.Count > 1 && normalized.All(p => p.X >= 0 && p.Y >= 0 && p.Width > 0
                && p.Height > 0 && p.X + p.Width <= 1 && p.Y + p.Height <= 1)
                && normalized.SelectMany((p,i) => normalized.Skip(i+1).Select(q => OcrReviews.Overlap(p,q))).All(x => !x))
                panels = normalized;
        }
        bool boundaryReview = root.TryGetProperty("boundaryReview", out var uncertain) && uncertain.ValueKind == JsonValueKind.True;
        return new OcrPage(number, text, Words: words, Method: "ImageOcr", Width: width, Height: height, DetectedRegions: panels,
            BoundaryReview: boundaryReview || (root.TryGetProperty("panels", out var proposed) && proposed.ValueKind == JsonValueKind.Array && proposed.GetArrayLength() > 1 && panels == null));
    }

    public static async Task<OcrPage> Recognize(
        IConfiguration config,
        string imagePath,
        int page,
        CancellationToken ct,
        bool singleRegion = false
    )
    {
        using var timing = OcrTiming.Measure(OcrTiming.Stage.ClientRecognize);
        var bytes = await File.ReadAllBytesAsync(imagePath, ct);
        using var request = new HttpRequestMessage(HttpMethod.Post, Endpoint(config, "/ocr"))
        {
            Content = new ByteArrayContent(bytes)
        };
        request.Content.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
        if (singleRegion) request.Headers.Add("X-OCR-Single-Region", "1");
        if (OcrRuntimeSettings.Current is string timingMode)
            request.Headers.Add("X-OCR-Timing-Mode", timingMode);
        using var response = await Client.SendAsync(request, ct);
        response.EnsureSuccessStatusCode();
        var result = await response.Content.ReadAsStringAsync(ct);
        return ConvertResult(page, result);
    }
}

internal static class OcrTiming
{
    internal enum Stage { ClientHealth, ClientConvert, ClientRecognize, Parser, SupplierGeometry, RotationAttempt }
    private static int invalidReported;

    private static long? Start()
    {
        var mode = OcrRuntimeSettings.Current ?? Environment.GetEnvironmentVariable("OCR_TIMING_LOGS");
        if (mode is "on" or "shadow" or "1") return Stopwatch.GetTimestamp();
        if (mode is not (null or "" or "off" or "0") && Interlocked.Exchange(ref invalidReported, 1) == 0)
            Emit(new { @event = "ocr_timing_configuration", schemaVersion = 2, code = "INVALID_TIMING_MODE" });
        return null;
    }

    private static long Elapsed(long started) =>
        (long)Math.Round(Stopwatch.GetElapsedTime(started).TotalMilliseconds);

    private static void Emit(object record)
    {
        try { Console.WriteLine(JsonSerializer.Serialize(record)); }
        catch (Exception) { /* Diagnostics cannot change extraction. */ }
    }

    internal static Scope Measure(Stage stage) => new(stage, Start());

    internal readonly struct Scope(Stage stage, long? started) : IDisposable
    {
        public void Dispose()
        {
            if (started is long t)
                Emit(new { @event = "ocr_stage_timing", schemaVersion = 2,
                    stage = stage.ToString(), elapsedMs = Elapsed(t), calls = 1 });
        }
    }

    internal static RotationScope? MeasureRotation() =>
        Start() is long t ? new RotationScope(t) : null;

    internal sealed class RotationScope(long started) : IDisposable
    {
        internal int Attempts { get; set; }
        internal int Wins { get; set; }

        public void Dispose() => Emit(new
        {
            @event = "ocr_orientation_timing",
            schemaVersion = 2,
            elapsedMs = Elapsed(started),
            rotationAttempts = Attempts,
            rotationRankWins = Wins,
            rotationSelected = Wins > 0 ? 1 : 0,
        });
    }
}
