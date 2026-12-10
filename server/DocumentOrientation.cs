using System.Globalization;
using System.Text.RegularExpressions;

namespace Decont;

public record OrientationEvidence(int Degrees, string Text, string Method);

public static class DocumentOrientation
{
    public static SourceBox ToOriginal(SourceBox b, int degrees) =>
        degrees switch
        {
            90 => new(b.Y, 1 - b.X - b.Width, b.Height, b.Width),
            180 => new(1 - b.X - b.Width, 1 - b.Y - b.Height, b.Width, b.Height),
            270 => new(1 - b.Y - b.Height, b.X, b.Height, b.Width),
            _ => b,
        };

    static int Rank(OcrPage page) => Rank(ReceiptParser.Parse([page], null));

    static int Rank(OcrResult result) =>
        result.Candidates.Sum(c =>
            (c.Fields.ContainsKey("invoice") ? 5 : 0)
            + (c.Fields.ContainsKey("amount") ? 10 : 0)
            + (c.Fields.ContainsKey("date") ? 2 : 0)
            + (c.Fields.ContainsKey("currency") ? 1 : 0)
        );

    // Deliberately conservative: V2 only suppresses legacy retries. It does not
    // create new ones, classify documents for learning, or modify any OCR field.
    // These provisional thresholds must be validated on the private corpus.
    static readonly Regex ReceiptHeading = new(@"^BON[ \t]+FISCAL[.!]?$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    static readonly Regex InvoiceHeading = new(@"^(?:FACTUR[ĂA](?:[ \t]+FISCAL[ĂA])?|INVOICE)[:.!]?$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    static readonly Regex Auxiliary = new(
        @"BON\s+NEFISCAL|SOLICITA[TȚ]I\s+BONUL\s+FISCAL|NU\s+REPREZINT[ĂA]\s+O\s+FACTUR[ĂA]|DOES\s+NOT\s+REPRESENT\s+A\s+(?:FISCAL\s+)?INVOICE|ANEX[ĂA]\s+(?:LA\s+)?(?:FACTUR|DOCUMENT)|DOCUMENT\s+ANNEX|[IÎ]N[SȘ]TIIN[TȚ]ARE\s+DE\s+PLAT[ĂA]|PAYMENT\s+NOTICE|SLIP\s+POS|POS\s+SLIP|CARDHOLDER\s+COPY|KORTHOLDERSKOPI|EXEMPLAR\s+(?:CLIENT|COMERCIANT)|COPIE\s+CLIENT",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    public enum RetryV2Reason
    {
        LegacySufficient, MultipleOrBoundary, PageUnavailable, CandidateCount,
        InsufficientText, ConflictingMarker, InsufficientAnchors, AmbiguousField,
        StrongAnchors, Cancelled
    }

    // Pure decision: no config, I/O, logging, learning, or mutation.
    public static RetryV2Reason EvaluateRetryV2(OcrPage page, OcrResult parsed, bool singleRegion)
    {
        if (Rank(parsed) >= 15) return RetryV2Reason.LegacySufficient;
        if (!singleRegion || page.BoundaryReview || page.DetectedRegions is { Count: > 1 })
            return RetryV2Reason.MultipleOrBoundary;
        if (page.Error != null || page.FailureReason != null || page.Method != "ImageOcr" || page.Words == null)
            return RetryV2Reason.PageUnavailable;
        if (parsed.Candidates.Count != 1) return RetryV2Reason.CandidateCount;
        var candidate = parsed.Candidates[0];
        if (candidate.Pages.Length != 1 || candidate.Pages[0] != page.Number || candidate.Regions is { Count: > 1 }
            || candidate.Warnings.Any(w => w.StartsWith("AMBIGUOUS_BOUNDARY:", StringComparison.Ordinal)
                || w.StartsWith("BOUNDARY_REVIEW:", StringComparison.Ordinal)))
            return RetryV2Reason.MultipleOrBoundary;

        var lines = page.Text.Split('\n').Select(l => l.Trim()).Where(l => l.Count(char.IsLetterOrDigit) >= 2).ToList();
        var words = page.Words.Where(w => w.Text.Any(char.IsLetterOrDigit)).ToList();
        if (lines.Count < 5 || words.Count < 10 || words.Count(w => w.Confidence is >= .80m and <= 1m) * 5 < words.Count * 4)
            return RetryV2Reason.InsufficientText;

        var fiscal = lines.Count(l => ReceiptHeading.IsMatch(l));
        var invoices = lines.Count(l => InvoiceHeading.IsMatch(l));
        var type = candidate.Fields.GetValueOrDefault("documentType");
        if (Auxiliary.IsMatch(page.Text) || fiscal + invoices != 1
            || (fiscal == 1 && type?.Value != "Receipt") || (invoices == 1 && type?.Value != "Invoice"))
            return RetryV2Reason.ConflictingMarker;

        // ReviewRequired is a usable OCR proposal, NOT financial verification.
        static bool Usable(OcrField? f) => f is { State: "ReviewRequired", Confidence: >= .85m and <= 1m, Box: not null }
            && !string.IsNullOrWhiteSpace(f.Value);
        foreach (var key in new[] { "amount", "date", "currency", "invoice", "cui", "documentType" })
            if (candidate.Fields.TryGetValue(key, out var field)
                && (string.IsNullOrWhiteSpace(field.Value) || field.State != "ReviewRequired"))
                return RetryV2Reason.AmbiguousField;
        var amount = candidate.Fields.GetValueOrDefault("amount");
        var date = candidate.Fields.GetValueOrDefault("date");
        var cui = candidate.Fields.GetValueOrDefault("cui");
        // Four independent anchors (total, printed fiscal ID, issue date, marker).
        // Missing document number alone is not a reason to rotate.
        if (!Usable(amount) || !Usable(date) || !Usable(cui) || !Usable(type)
            || ReceiptParser.Number(amount!.Value!) == null
            || !DateOnly.TryParseExact(date!.Value, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _)
            || !Rules.ValidCui(cui!.Value))
            return RetryV2Reason.InsufficientAnchors;
        return RetryV2Reason.StrongAnchors;
    }

    enum RetryMode { Off, Shadow, On }
    static int invalidModeReported;

    static RetryMode Mode(IConfiguration config)
    {
        return (OcrRuntimeSettings.Current ?? config["Ocr:OrientationRetryV2"]) switch
        {
            null or "" or "off" => RetryMode.Off,
            "shadow" => RetryMode.Shadow,
            "on" => RetryMode.On,
            _ => InvalidMode(),
        };
    }

    static RetryMode InvalidMode()
    {
        if (Interlocked.Exchange(ref invalidModeReported, 1) == 0)
            Emit(new { @event = "ocr_orientation_v2_configuration", schemaVersion = 1, code = "INVALID_ORIENTATION_MODE" });
        return RetryMode.Off;
    }

    static void Emit(object record)
    {
        try { Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(record)); }
        catch (Exception) { /* Numeric diagnostics cannot change extraction. */ }
    }

    sealed class RetryObservation(RetryMode mode, RetryV2Reason reason, bool legacyRetry, bool v2Retry) : IDisposable
    {
        public int Attempts;
        public int Wins;
        public bool Completed;

        public void Dispose() => Emit(new
        {
            @event = "ocr_orientation_v2", schemaVersion = 1,
            mode = mode.ToString(), reason = reason.ToString(),
            legacyRetry = legacyRetry ? 1 : 0, v2Retry = v2Retry ? 1 : 0,
            rotationAttempts = Attempts, rotationRankWins = Wins, rotationSelected = Wins > 0 ? 1 : 0,
            shadowWouldAvoidAttempts = mode == RetryMode.Shadow && legacyRetry && !v2Retry && Completed ? Attempts : 0,
            completed = Completed ? 1 : 0,
        });
    }

    public static async Task<OcrPage> Recover(
        OcrPage baseline,
        string image,
        IConfiguration config,
        CancellationToken ct,
        bool singleRegion = false
    )
    {
        using var timing = OcrTiming.MeasureRotation();
        var mode = Mode(config);
        // Use the same parse as the legacy score, never a second recognition.
        var parsed = ReceiptParser.Parse([baseline], null);
        var rank = Rank(parsed);
        var legacyRetry = rank < 15;
        var reason = RetryV2Reason.LegacySufficient;
        if (mode != RetryMode.Off && legacyRetry)
            reason = ct.IsCancellationRequested ? RetryV2Reason.Cancelled : EvaluateRetryV2(baseline, parsed, singleRegion);
        var v2Retry = legacyRetry && reason != RetryV2Reason.StrongAnchors;
        using var observation = mode == RetryMode.Off ? null : new RetryObservation(mode, reason, legacyRetry, v2Retry);
        if (!legacyRetry || (mode == RetryMode.On && !v2Retry))
        {
            if (observation != null) observation.Completed = true;
            return baseline;
        }
        var best = baseline;
        List<OrientationEvidence> evidence = [new(0, baseline.Text, "PaddleOCR")];
        foreach (var degrees in new[] { 90, 270, 180 })
        {
            if (timing != null) timing.Attempts++;
            if (observation != null) observation.Attempts++;
            using var attemptTiming = OcrTiming.Measure(OcrTiming.Stage.RotationAttempt);
            var output = Path.Combine(Path.GetDirectoryName(image)!, "orientation-" + Guid.NewGuid() + ".png");
            try
            {
                var format = Path.GetExtension(image).ToLowerInvariant() is ".jpg" or ".jpeg" ? "jpeg:" : "png:";
                await LocalDocumentExtractor.Run(
                    config["Ocr:ImageRotator"] ?? "convert",
                    [
                        "-limit",
                        "memory",
                        "128MiB",
                        "-limit",
                        "map",
                        "128MiB",
                        "-limit",
                        "disk",
                        "0",
                        "-limit",
                        "thread",
                        "1",
                        format + image,
                        "-resize",
                        "2400x2400>",
                        "-rotate",
                        degrees.ToString(),
                        "png:" + output,
                    ],
                    ct
                );
                var page = await PaddleOcrClient.Recognize(config, output, baseline.Number, ct, singleRegion: singleRegion);
                page = page with
                {
                    Words = page.Words?.Select(w => w with { Box = ToOriginal(w.Box, degrees) }).ToList(),
                    Width = baseline.Width,
                    Height = baseline.Height,
                    RecognitionRotation = degrees,
                    DetectedRegions = null, // Rotated region proposals must be recomputed in original coordinates.
                    BoundaryReview = baseline.BoundaryReview || page.BoundaryReview,
                };
                evidence.Add(new(degrees, page.Text, "PaddleOCRRotated"));
                var next = Rank(page);
                if (next > rank)
                {
                    if (timing != null) timing.Wins++;
                    if (observation != null) observation.Wins++;
                    best = page;
                    rank = next;
                }
                if (rank >= 15)
                    break;
            }
            catch (Exception) when (!ct.IsCancellationRequested)
            {
                evidence.Add(new(degrees, "", "OrientationFailed"));
            }
            finally
            {
                if (File.Exists(output))
                    File.Delete(output);
            }
        }
        if (observation != null) observation.Completed = true;
        return best with { OrientationEvidence = evidence };
    }
}
