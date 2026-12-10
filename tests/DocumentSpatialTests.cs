using Decont;
using Xunit;

namespace Decont.Tests;

public class DocumentSpatialTests
{
    static OcrPage TwoColumns(bool secondInvoice = true)
    {
        List<OcrWord> words = [];
        for (int column = 0; column < 2; column++)
        {
            var lines =
                column == 1 && !secondInvoice
                    ? new[] { "PAYMENT DETAILS", "TOTAL 20.00 RON" }
                    : new[]
                    {
                        "INVOICE NO " + (column == 0 ? "LEFT" : "RIGHT"),
                        "01.01.2026",
                        "TOTAL " + (column == 0 ? "10.00" : "20.00") + " RON",
                    };
            for (int line = 0; line < lines.Length; line++)
            {
                int index = 0;
                foreach (var text in lines[line].Split(' '))
                    words.Add(
                        new(text, new(.05m + column * .52m + index++ * .075m, .1m + line * .15m, .06m, .03m), .95m)
                    );
            }
        }
        return new(
            1,
            "INVOICE NO LEFT INVOICE NO RIGHT\nTOTAL 10.00 RON TOTAL 20.00 RON",
            Words: words,
            Method: "ImageOcr"
        );
    }

    [Fact]
    public void TwoSideBySideReceiptsHaveIndependentValuesAndNonOverlappingRegions()
    {
        var result = ReceiptParser.Parse([TwoColumns()], null);
        Assert.Equal(2, result.Candidates.Count);
        Assert.Equal(new[] { "10.00", "20.00" }, result.Candidates.Select(c => c.Fields["amount"].Value));
        Assert.False(OcrReviews.Overlap(result.Candidates[0].Regions![0], result.Candidates[1].Regions![0]));
        Assert.All(result.Candidates, c => Assert.NotNull(c.Fields["amount"].Box));
        Assert.Empty(result.UnassignedPages!);
        Assert.Equal(2, result.Candidates.Select(c => c.Id).Distinct().Count());
    }

    [Fact]
    public void ThreeNarrowFiscalReceiptsWithFootersHaveSeparateScopedTextAndTotals()
    {
        List<OcrWord> words = [];
        List<string> allText = [];
        var totals = new[] { "6.50", "4.58", "16.52" };
        for (int col = 0; col < 3; col++)
        {
            var lines = new[] { "FURNIZOR " + (col + 1), "C.I.F. RO" + (12345670 + col),
                "ITEM 1.00", "TOTAL " + totals[col], "DATA 09/04/2015", "BON FISCAL" };
            for (int row = 0; row < lines.Length; row++)
            {
                allText.Add(lines[row]);
                int i = 0;
                foreach (var token in lines[row].Split(' '))
                    words.Add(new(token, new(.001m + col * .333m + i++ * .105m, .001m + row * .18m, .099m, .025m), .96m));
            }
        }
        var result = ReceiptParser.Parse([new(1, string.Join("\n", allText), Words: words, Method: "ImageOcr")], null);
        Assert.Equal(3, result.Candidates.Count);
        Assert.Equal(totals, result.Candidates.Select(c => c.Fields["amount"].Value));
        for (int i = 0; i < 3; i++)
        {
            var regions = result.Candidates[i].Regions!;
            var text = OcrTextSelection.Lines(result, regions).Select(l => l.Text).ToArray();
            Assert.Contains("FURNIZOR " + (i + 1), text);
            Assert.Contains("TOTAL " + totals[i], text);
            Assert.Contains("BON FISCAL", text);
            Assert.DoesNotContain(text, l => l.StartsWith("TOTAL ") && l != "TOTAL " + totals[i]);
            Assert.Equal(0m, regions[0].Y);
            Assert.Equal(1m, regions[0].Height);
            if (i > 0) Assert.False(OcrReviews.Overlap(result.Candidates[i-1].Regions![0], regions[0]));
        }
    }

    [Fact]
    public void FiscalFooterKeepsTheOriginalFirstRow()
    {
        var text = "FURNIZOR TEST\nC.I.F. RO12345678\nTOTAL 6.50\nDATA 09/04/2015\nBON FISCAL";
        Assert.Equal(text, Assert.Single(DocumentSegmentation.TextSections(text)));
        var candidate = Assert.Single(ReceiptParser.Parse([new(1, text)], null).Candidates);
        Assert.Equal("6.50", candidate.Fields["amount"].Value);
        Assert.Equal("Receipt", candidate.Fields["documentType"].Value);
    }

    [Fact]
    public void UnequalStackedReceiptsAreSeparatedWithoutFixedRatios()
    {
        List<OcrWord> words = [];
        List<string> text = [];
        var starts = new[] { .001m, .21m, .63m };
        var heights = new[] { .021m, .048m, .048m };
        var totals = new[] { "6.50", "4.58", "16.52" };
        for (int n = 0; n < 3; n++)
        {
            var lines = new[] { "VENDOR " + n, "TOTAL " + totals[n], "BON FISCAL" };
            for (int j = 0; j < lines.Length; j++)
            {
                text.Add(lines[j]);
                int i = 0;
                foreach (var token in lines[j].Split(' '))
                    words.Add(new(token, new(.02m+n*.06m+i++*.14m, starts[n]+j*heights[n]*1.6m, .12m, heights[n]), .95m));
            }
        }
        var result = ReceiptParser.Parse([new(1, string.Join("\n", text), Words:words, Method:"ImageOcr")],null);
        Assert.Equal(3,result.Candidates.Count);
        Assert.Equal(totals,result.Candidates.Select(c=>c.Fields["amount"].Value));
        Assert.False(OcrReviews.Overlap(result.Candidates[0].Regions![0],result.Candidates[1].Regions![0]));
    }

    [Fact]
    public void UncertainCropCannotBeSilentlyPresentedAsVerifiedBoundary()
    {
        var result = ReceiptParser.Parse([new(1,"BON FISCAL\nTOTAL 10.00 RON",BoundaryReview:true)],null);
        Assert.Contains(Assert.Single(result.Candidates).Warnings,w=>w.StartsWith("BOUNDARY_REVIEW:"));
    }

    [Fact]
    public void MixedNativeAndRasterPdfPagesAreNotSilentlySkipped()
    {
        var inventory = "page num type width height color\n"
            + "  1  0 image 90 40 rgb\n"
            + "  2  1 image 600 1300 rgb\n"
            + "  3  2 smask 700 1200 gray\n"
            + "  4  3 image 1200 800 rgb\n";
        Assert.Equal(new[]{2,4}, LocalDocumentExtractor.RasterReceiptPages(inventory).Order());
        var native = new OcrPage(2, "TITLE OF SCANNED DOCUMENTS", Method:"TextLayer");
        var raster = new OcrPage(2, "BON FISCAL\nTOTAL 6.50 RON", Method:"ImageOcr");
        Assert.Equal("ImageOcr", LocalDocumentExtractor.PreferCompletePage(native,raster,null).Method);
        var uncertain = raster with { BoundaryReview = true };
        Assert.True(LocalDocumentExtractor.PreferCompletePage(native,uncertain,null).BoundaryReview);
    }

    [Fact]
    public void ATaxOrPaymentColumnIsNeverInventedAsASecondReceipt()
    {
        Assert.Single(DocumentSegmentation.Panels(TwoColumns(false)));
    }

    [Fact]
    public void PrebillAndPaymentSlipAreExcludedWhileStackedFiscalReceiptIsKept()
    {
        List<OcrWord> words = [];
        var records = new (string[] Lines, decimal X, decimal Y)[]
        {
            (["INSTIINTARE DE PLATA", "TOTAL PLATA 118.00", "SOLICITATI BONUL FISCAL"], .03m, .05m),
            (["BON FISCAL", "CUI RO15859769", "TVA 11% 11.69", "TOTAL 118.00"], .03m, .52m),
            (["BON FISCAL", "CUI RO11588780", "TVA 21% 9.19", "TVA 11% 26.99", "TOTAL 325.29"], .38m, .12m),
            (["TERMINAL VISA", "TRANZACTIE APROBATA", "TOTAL 325.29"], .73m, .20m),
        };
        foreach (var record in records)
        for (int row = 0; row < record.Lines.Length; row++)
        {
            var x = record.X;
            foreach (var token in record.Lines[row].Split(' '))
            {
                words.Add(new(token, new(x, record.Y + row * .07m, .045m, .025m), .95m));
                x += .047m;
            }
        }
        var page = new OcrPage(1, string.Join("\n", words.Select(w => w.Text)), Words: words, Method: "ImageOcr");
        var panels = DocumentSegmentation.Panels(page);
        Assert.Equal(2, panels.Count);
        var result = ReceiptParser.Parse([page], null);
        Assert.Equal(new[] { "118.00", "325.29" }, result.Candidates.Select(c => c.Fields["amount"].Value)
            .OrderBy(x => decimal.Parse(x!, System.Globalization.CultureInfo.InvariantCulture)));
        Assert.DoesNotContain(result.Candidates, c => c.Fields.GetValueOrDefault("supplier")?.Value?.Contains("INSTIINTARE") == true);
        Assert.Empty(result.UnassignedPages!);
    }
}
