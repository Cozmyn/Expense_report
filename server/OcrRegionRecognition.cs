using System.Globalization;
using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;

namespace Decont;

/// <summary>
/// Re-recognise only an explicitly selected source crop with the existing private
/// PaddleOCR engine. This does not modify the original, verified accounting data,
/// or historical extraction attempts.
/// </summary>
public static class OcrRegionRecognition
{
    public static (int X, int Y, int Width, int Height) Crop(SourceRegion region, int width, int height)
    {
        Guard.Require(width is > 0 and <= 2400 && height is > 0 and <= 2400,
            "ocr_crop_size", "Dimensiuni invalide pentru OCR.", "Invalid OCR crop dimensions.");
        var left = Math.Clamp((int)Math.Floor(region.X * width), 0, width - 1);
        var top = Math.Clamp((int)Math.Floor(region.Y * height), 0, height - 1);
        var right = Math.Clamp((int)Math.Ceiling((region.X + region.Width) * width), left + 1, width);
        var bottom = Math.Clamp((int)Math.Ceiling((region.Y + region.Height) * height), top + 1, height);
        Guard.Require(right - left >= 12 && bottom - top >= 12,
            "ocr_crop_size", "Selectează o zonă mai mare pentru recitire.", "Select a larger region to re-read.");
        return (left, top, right - left, bottom - top);
    }

    public static async Task<string> Recognize(
        IOriginalDocument original, IStore store, IConfiguration config,
        SourceRegion region, CancellationToken cancellationToken)
    {
        var page = await RecognizePage(original, store, config, region, cancellationToken);
        Guard.Require(page.Text.Length <= 1000, "ocr_crop_text",
            "Zona conține prea mult text; selectează o regiune mai mică.",
            "Region contains too much text; select a smaller area.");
        return page.Text;
    }

    // Re-read a complete selected receipt; all returned coordinates remain in
    // the original page coordinate system, including edge pixels.
    public static async Task<OcrPage> RecognizePage(
        IOriginalDocument original, IStore store, IConfiguration config,
        SourceRegion region, CancellationToken cancellationToken)
    {
        Guard.Require(original.Mime is "application/pdf" or "image/png" or "image/jpeg" or "image/heic",
            "ocr_crop_type", "Acest tip de fișier nu poate fi recitit.", "This file type cannot be re-read.");
        var bytes = await store.Get(original.Key, cancellationToken);
        Guard.Require(
            Convert.ToHexString(SHA256.HashData(bytes)) == original.Hash,
            "integrity", "Integritatea originalului nu este validă.", "Original file integrity check failed.");
        var temp = Path.Combine(Path.GetTempPath(), "decont-crop-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(temp);
        try
        {
            var extension = original.Mime switch
            {
                "application/pdf" => ".pdf",
                "image/jpeg" => ".jpg",
                "image/heic" => ".heic",
                _ => ".png",
            };
            var input = Path.Combine(temp, "original" + extension);
            await File.WriteAllBytesAsync(input, bytes, cancellationToken);
            var page = Path.Combine(temp, "page.png");
            if (original.Mime == "application/pdf")
            {
                await LocalDocumentExtractor.Run(
                    config["Ocr:PdfRenderer"] ?? "pdftoppm",
                    ["-f", region.Page.ToString(CultureInfo.InvariantCulture),
                     "-l", region.Page.ToString(CultureInfo.InvariantCulture),
                     "-singlefile", "-scale-to", "2400", "-png",
                     input, Path.Combine(temp, "page")],
                    cancellationToken);
            }
            else if (original.Mime == "image/heic")
            {
                await LocalDocumentExtractor.Run(
                    config["Ocr:HeicConverter"] ?? "heif-convert",
                    [input, page], cancellationToken);
            }
            else
                page = input;

            var convert = config["Ocr:ImageRotator"] ?? "convert";
            var normalized = Path.Combine(temp, "normalized.png");
            string[] limits = ["-limit", "memory", "128MiB",
                "-limit", "map", "128MiB", "-limit", "disk", "0",
                "-limit", "thread", "1"];
            await LocalDocumentExtractor.Run(convert,
                [..limits, page, "-auto-orient", "-resize", "2400x2400>", "png:" + normalized],
                cancellationToken);
            var dimensionText = await LocalDocumentExtractor.Run(convert,
                [..limits, normalized, "-format", "%w %h", "info:"], cancellationToken);
            var dimensions = dimensionText.Trim().Split(' ', StringSplitOptions.RemoveEmptyEntries);
            var width = 0;
            var height = 0;
            Guard.Require(dimensions.Length == 2
                && int.TryParse(dimensions[0], out width)
                && int.TryParse(dimensions[1], out height),
                "ocr_crop_size", "Imagine imposibil de măsurat.", "Could not measure image.");
            var box = Crop(region, width, height);
            var cropped = Path.Combine(temp, "selection.png");
            await LocalDocumentExtractor.Run(convert,
                [..limits, normalized, "-crop",
                 box.Width + "x" + box.Height + "+" + box.X + "+" + box.Y,
                 "+repage", "-resize", "1800x1800>", "png:" + cropped],
                cancellationToken);
            var recognised = await PaddleOcrClient.Recognize(config, cropped, region.Page, cancellationToken, singleRegion:true);
            var words = (recognised.Words ?? []).Select(w => w with { Box = new SourceBox(
                region.X + w.Box.X * region.Width, region.Y + w.Box.Y * region.Height,
                w.Box.Width * region.Width, w.Box.Height * region.Height) }).ToList();
            var ordered = DocumentSegmentation.Layout(words);
            return recognised with { Text = ordered.Text, Words = ordered.Words, Region = region,
                Width = width, Height = height, DetectedRegions = null, BoundaryReview = false };
        }
        finally
        {
            Directory.Delete(temp, true);
        }
    }
}


// Scoped recognition evidence is append-only and tied to the exact group
// geometry. It never replaces another receipt's original OCR attempt.
public record ScopedReceiptOcr(string Regions, OcrResult Result);

public static class ScopedReceiptRecognition
{
    static string EventType(Guid group) => "ScopedReceiptOcr:" + group.ToString("N");

    public static async Task<(Guid Id, OcrResult Result)?> Load(Db db, Guid report, Guid document, DocumentGroup group)
    {
        var type = EventType(group.Id);
        var entry = await db.DocumentEvents.AsNoTracking().Where(e => e.ReportId == report
            && e.DocumentId == document && e.Type == type)
            .OrderByDescending(e => e.Created).ThenByDescending(e => e.Id).FirstOrDefaultAsync();
        if (entry == null) return null;
        var evidence = Serialization.Read<ScopedReceiptOcr>(entry.Payload);
        return evidence.Regions == group.Regions ? (entry.Id, evidence.Result) : null;
    }

    public static async Task<OcrResult> Reread(Db db, Report report, ReportAttachment original, DocumentGroup group,
        IStore store, IConfiguration config, HttpContext context)
    {
        var regions = OcrReviews.Regions(group);
        Guard.Require(regions.Count is > 0 and <= 6, "ocr_crop_count",
            "Recitește cel mult șase zone odată sau completează manual.",
            "Re-read at most six regions at once or enter details manually.");
        using var ocrMode = OcrRuntimeSettings.Enter(await OcrRuntimeSettings.ForOperation(db, context.RequestAborted));
        var crops = new List<OcrPage>();
        foreach (var region in regions)
            crops.Add(await OcrRegionRecognition.RecognizePage(original, store, config, region, context.RequestAborted));
        // Several non-overlapping rectangles may describe the visible parts of
        // one physical receipt. Reconstruct only text inside those rectangles.
        var pages = crops.GroupBy(p => p.Number).OrderBy(g => g.Key).Select(g =>
        {
            var first = g.First();
            if (g.Count() == 1) return first;
            var ordered = DocumentSegmentation.Layout(g.SelectMany(p => p.Words ?? []).ToList());
            return first with { Text = ordered.Text, Words = ordered.Words, Region = new SourceRegion(g.Key) };
        }).ToList();
        var policies = await db.Masters.Where(m => m.Kind == "policies" && m.Code == "company").ToListAsync();
        var policy = policies.FirstOrDefault(m => Rules.Effective(m, DateOnly.FromDateTime(DateTime.UtcNow)));
        var result = ReceiptParser.Parse(pages, policy == null ? null : Rules.Text(policy, "cui")) with { Provider = "PaddleOCR" };
        DocumentEvents.Emit(db, report.Id, original.Id, EventType(group.Id), Reports.Actor(context.User),
            group.Id + "|" + report.Version + "|reread", new ScopedReceiptOcr(group.Regions, result));
        return result;
    }
}
