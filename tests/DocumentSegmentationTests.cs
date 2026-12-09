using Decont;
using Xunit;

namespace Decont.Tests;

public class DocumentSegmentationTests
{
    [Theory]
    [InlineData("BON FISCAL NR A\nTOTAL 10.00 RON", 1, false)]
    [InlineData("BON FISCAL NR A\nTOTAL 10.00 RON\nBON FISCAL NR B\nTOTAL 20.00 RON", 2, false)]
    [InlineData("BON FISCAL NR A\nTOTAL 10.00 RON\nBON FISCAL NR B\nTOTAL 20.00 RON", 1, true)]
    public void FastMultipleOcrRetriesWhenSectionsAreUnaccounted(string text, int parsedCandidates, bool expected)
    {
        var page = new OcrPage(1, text);
        Assert.Equal(expected, DocumentSegmentation.NeedsRecursiveOcr(page, parsedCandidates));
    }

    [Fact]
    public void FastMultipleOcrRetriesBoundaryReviewPages()
    {
        var page = new OcrPage(1, "BON FISCAL NR A\nTOTAL 10.00 RON", BoundaryReview: true);
        Assert.True(DocumentSegmentation.NeedsRecursiveOcr(page, 1));
    }
    static List<OcrPage> Batch(bool twoOnPageSeven)
    {
        List<OcrPage> pages = [];
        for (int n = 1; n <= 10; n++)
        {
            if (n == 3)
                pages.Add(new(n, "VENDOR C\nINVOICE NO C100\n01.01.2026\nPage 1 of 3"));
            else if (n == 4)
                pages.Add(new(n, "Page 2 of 3\nContinued itemization"));
            else if (n == 5)
                pages.Add(new(n, "Page 3 of 3\nTVA 21% 100.00 21.00\nTOTAL 121.00 RON"));
            else if (n == 7 && twoOnPageSeven)
            {
                var lines = new[] { "BON FISCAL NR D7", "TOTAL 10.00 RON", "BON FISCAL NR E7", "TOTAL 20.00 RON" };
                List<OcrWord> words = [];
                for (int line = 0; line < lines.Length; line++)
                {
                    int col = 0;
                    foreach (var word in lines[line].Split(' '))
                        words.Add(new(word, new(.05m + col++ * .1m, .1m + line * .2m, .08m, .03m), .9m));
                }
                pages.Add(new(n, string.Join("\n", lines), Words: words, Method: "ImageOcr"));
            }
            else
                pages.Add(new(n, "BON FISCAL NR R" + n + "\n01.01.2026\nTOTAL 10.00 RON"));
        }
        return pages;
    }

    [Theory]
    [InlineData(false, 8)]
    [InlineData(true, 9)]
    public void TenPageFixturesAccountForEveryPageAndOneThreePageInvoice(bool sharedPage, int expected)
    {
        var result = ReceiptParser.Parse(Batch(sharedPage), null);
        Assert.Equal(expected, result.Candidates.Count);
        Assert.Empty(result.UnassignedPages!);
        var invoice = Assert.Single(result.Candidates.Where(c => c.Pages.Length > 1));
        Assert.Equal(new[] { 3, 4, 5 }, invoice.Pages);
        Assert.Equal("121.00", invoice.Fields["amount"].Value);
        Assert.Single(invoice.Taxes);
        Assert.Null(invoice.BoundaryConfidence);
        Assert.Equal(expected, ReceiptParser.Parse(Batch(sharedPage), null).Candidates.Count);
        if (sharedPage)
        {
            var two = result.Candidates.Where(c => c.Pages.SequenceEqual(new[] { 7 })).ToList();
            Assert.Equal(2, two.Count);
            Assert.False(OcrReviews.Overlap(two[0].Regions![0], two[1].Regions![0]));
        }
    }

    [Fact]
    public void ConflictingInvoiceNumbersAreNotSilentlyMerged()
    {
        var result = ReceiptParser.Parse(
            [
                new(1, "INVOICE NO A1\nPage 1 of 2\nTOTAL 10.00 RON"),
                new(2, "INVOICE NO B2\nPage 2 of 2\nTOTAL 20.00 RON"),
            ],
            null
        );
        Assert.Equal(2, result.Candidates.Count);
        Assert.All(result.Candidates, c => Assert.Contains(c.Warnings, w => w.StartsWith("AMBIGUOUS_BOUNDARY")));
    }

    [Fact]
    public void RepeatedIdenticalTotalsDoNotDoublePaidVat()
    {
        var result = ReceiptParser.Parse(
            [
                new(1, "INVOICE NO A1\nPage 1 of 2\nTVA 21% 100.00 21.00\nTOTAL 121.00 RON"),
                new(2, "INVOICE NO A1\nPage 2 of 2\nTVA 21% 100.00 21.00\nTOTAL 121.00 RON"),
            ],
            null
        );
        var group = Assert.Single(result.Candidates);
        Assert.Single(group.Taxes);
        Assert.Equal(21m, group.Taxes[0].Vat);
        Assert.Equal(2, group.TaxAlternatives!.Count);
    }

    [Theory]
    [InlineData("RO35898037")]
    [InlineData("RO 35898037")]
    public void CompanyIdentifierWithOrWithoutSpaceEnablesVatBranch(string marker)
    {
        var result = ReceiptParser.Parse(
            [new(1, "BON FISCAL\nBUCURESTI\nCUI: 12345678\nCUI CLIENT " + marker
                + "\n11.11.2026\nTVA 21% 100.00 21.00\nTOTAL DE PLATA 121.00 RON")],
            "35898037"
        );
        var receipt = Assert.Single(result.Candidates);
        Assert.Equal("RO", receipt.Fields["country"].Value);
        Assert.Equal("true", receipt.Fields["hasCompanyCui"].Value);
        Assert.Equal("121.00", receipt.Fields["amount"].Value);
        Assert.Single(receipt.Taxes);
        Assert.Equal(100m, receipt.Taxes[0].Base);
        Assert.Equal(21m, receipt.Taxes[0].Vat);
    }

    [Fact]
    public void DomesticReceiptWithoutCompanyCuiUsesGrossOnlyBranch()
    {
        var receipt = Assert.Single(ReceiptParser.Parse(
            [new(1, "BON FISCAL\nBUCURESTI\n10.11.2026\nTOTAL 89.40 RON")],
            "35898037"
        ).Candidates);
        Assert.Equal("RO", receipt.Fields["country"].Value);
        Assert.Equal("false", receipt.Fields["hasCompanyCui"].Value);
        Assert.Equal("89.40", receipt.Fields["amount"].Value);
        Assert.Empty(receipt.Taxes);
    }

    [Fact]
    public void ForeignSupplierCountryIsOnlySuggestedWithExplicitAddressClue()
    {
        var german = Assert.Single(ReceiptParser.Parse(
            [new(1, "Hotel Example\nBerlin, Germany\nINVOICE NO G-22\nTOTAL 55.00 EUR")],
            null
        ).Candidates);
        Assert.Equal("DE", german.Fields["country"].Value);
        Assert.Null(german.Fields.GetValueOrDefault("hasCompanyCui")?.Value);

        var unknown = Assert.Single(ReceiptParser.Parse(
            [new(1, "Example Hotel\nINVOICE NO U-22\nTOTAL 55.00 EUR")],
            null
        ).Candidates);
        Assert.False(unknown.Fields.ContainsKey("country"));
    }


    [Theory]
    [InlineData("SUMA DE PLATA: 123,45 RON")]
    [InlineData("SUMA ACHITATA 123,45 RON")]
    [InlineData("VALOARE TOTALA 123,45 RON")]
    public void RomanianPaidTotalLabelsAreRecognisedWithoutGuessing(string total)
    {
        var parsed = ReceiptParser.Parse(
            [new(1, "BON FISCAL\nBUCURESTI\n10.11.2026\n" + total)],
            null
        );
        var receipt = Assert.Single(parsed.Candidates);
        Assert.Equal("123.45", receipt.Fields["amount"].Value);
    }


    [Fact]
    public void MissingCompanyIdentityNeverSilentlyUsesAnotherCompanyCui()
    {
        var candidate = Assert.Single(ReceiptParser.Parse(
            [new(1, "BON FISCAL\nBUCURESTI\nCUI CLIENT RO35898037\nTVA 21% 100.00 21.00\nTOTAL 121.00 RON")],
            null
        ).Candidates);
        Assert.Null(candidate.Fields.GetValueOrDefault("hasCompanyCui")?.Value);
        Assert.Contains(candidate.Warnings, w => w.StartsWith("COMPANY_IDENTITY_NOT_CONFIGURED:"));
    }

    [Theory]
    [InlineData("35898037", "true")]
    [InlineData("12345678", "false")]
    public void ConfiguredCompanyCuiControlsVatClassification(string companyCui, string expected)
    {
        var candidate = Assert.Single(ReceiptParser.Parse(
            [new(1, "BON FISCAL\nBUCURESTI\nCUI CLIENT RO35898037\nTOTAL 121.00 RON")],
            companyCui
        ).Candidates);
        Assert.Equal(expected, candidate.Fields["hasCompanyCui"].Value);
        Assert.DoesNotContain(candidate.Warnings, w => w.StartsWith("COMPANY_IDENTITY_NOT_CONFIGURED:"));
    }

    [Fact]
    public void DerivedTaxBaseNeverClaimsToBePrintedSource()
    {
        var candidate = Assert.Single(ReceiptParser.Parse(
            [new(1, "FACTURA NR 77\nTVA 21% 21.00\nTOTAL 121.00 RON")],
            "35898037"
        ).Candidates);
        var tax = Assert.Single(candidate.Taxes);
        Assert.Equal(100m, tax.Base);
        Assert.Equal(21m, tax.Vat);
        Assert.Equal("Derived", tax.Source);
        Assert.Contains(candidate.Warnings, w => w.Contains("Baza TVA a fost dedusă"));
    }

}
