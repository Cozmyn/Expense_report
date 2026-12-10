using Decont;
using Xunit;

namespace Decont.Tests;

public class FastMultipleOcrTests
{
    // Pure decision tests with fictional evidence; never a production corpus.
    static (OcrPage Page, OcrResult Parsed) Complete()
    {
        var regions = new List<SourceRegion> { new(1, 0, 0, .5m, 1), new(1, .5m, 0, .5m, 1) };
        List<OcrWord> words = [];
        List<string> text = [];
        List<OcrCandidate> candidates = [];
        for (int n = 0; n < 2; n++)
        {
            var id = n == 0 ? "0000000027" : "0000000035";
            var total = n == 0 ? "10.00" : "20.00";
            var lines = new[] { "FIRMA TEST", "BON FISCAL", "CUI RO" + id,
                "NUMAR BON: 00" + (n + 1), "DATA 01.01.2026", "TOTAL " + total + " RON" };
            for (int row = 0; row < lines.Length; row++)
            {
                text.Add(lines[row]);
                int i = 0;
                foreach (var token in lines[row].Split(' '))
                    words.Add(new(token, new(.02m + n * .5m + i++ * .09m, .05m + row * .12m, .08m, .03m), .96m));
            }
            var box = new SourceBox(.02m + n * .5m, .05m, .08m, .03m);
            OcrField Field(string value) => new(value, 1, value, Confidence: .96m, Box: box);
            candidates.Add(new(Guid.NewGuid(), [1], new()
            {
                ["documentType"] = Field("Receipt"), ["invoice"] = Field("00" + (n + 1)),
                ["supplier"] = Field("FIRMA TEST"), ["cui"] = Field("RO" + id),
                ["date"] = Field("2026-01-01"), ["amount"] = Field(total), ["currency"] = Field("RON")
            }, [], [], [regions[n]]));
        }
        var page = new OcrPage(1, string.Join("\n", text), Words: words, Method: "ImageOcr", DetectedRegions: regions);
        return (page, new OcrResult("test", "ReviewRequired", page.Text, [page], candidates, []));
    }

    [Fact]
    public void CompleteIndependentPanelsCanUseOnePass()
    {
        var (page, parsed) = Complete();
        Assert.True(DocumentSegmentation.CanUseFastMultiple(page, parsed));
    }

    [Fact]
    public void MissingCandidateOrAmountOrAmbiguousFieldRequiresRecursiveFallback()
    {
        var (page, parsed) = Complete();
        Assert.False(DocumentSegmentation.CanUseFastMultiple(page, parsed with { Candidates = [parsed.Candidates[0]] }));
        var candidate = parsed.Candidates[0];
        candidate.Fields.Remove("amount");
        Assert.False(DocumentSegmentation.CanUseFastMultiple(page, parsed));
        candidate.Fields["amount"] = new("10.00", 1, "TOTAL", State: "Ambiguous");
        Assert.False(DocumentSegmentation.CanUseFastMultiple(page, parsed));
    }

    [Fact]
    public void UncertainRotationMixedPrebillAndPaymentSlipRequireFallback()
    {
        var (page, parsed) = Complete();
        Assert.False(DocumentSegmentation.CanUseFastMultiple(page with { BoundaryReview = true }, parsed));
        Assert.False(DocumentSegmentation.CanUseFastMultiple(page with { RecognitionRotation = 90 }, parsed));
        Assert.False(DocumentSegmentation.CanUseFastMultiple(page with { Text = page.Text + "\nSOLICITATI BONUL FISCAL" }, parsed));
        Assert.False(DocumentSegmentation.CanUseFastMultiple(page with { Text = page.Text + "\nTRANZACTIE APROBATA" }, parsed));
    }

    [Fact]
    public void OverlapUnexpectedRegionOrTaxDisagreementRequiresFallback()
    {
        var (page, parsed) = Complete();
        var candidate = parsed.Candidates[1];
        parsed.Candidates[1] = candidate with { Regions = parsed.Candidates[0].Regions };
        Assert.False(DocumentSegmentation.CanUseFastMultiple(page, parsed));
        parsed.Candidates[1] = candidate;
        candidate.Taxes.Add(new(11, 100, 11, 1, "TVA", Box: candidate.Fields["amount"].Box, Confidence: .96m));
        Assert.False(DocumentSegmentation.CanUseFastMultiple(page, parsed));
    }
}
