using Decont;
using Xunit;

namespace Decont.Tests;

public class ExemptVatRowTests
{
    static OcrCandidate Parse(string marker, string mode = "on", bool uncertain = false,
        string heading = "BON FISCAL", string total = "TOTAL 455.36")
    {
        using var scope = OcrRuntimeSettings.Enter(mode);
        var text = heading + "\nCUI RO0000000027\nTOTAL TVA A (21.00%) 77.42\nTOTAL TVA B (11.00%) 0.87\n" +
            marker + "\nTOTAL TVA 78.29\n" + total;
        return Assert.Single(ReceiptParser.Parse([new OcrPage(1, text, BoundaryReview: uncertain)], null).Candidates);
    }

    [Theory]
    [InlineData("TOTAL EXCEPTAT S 0.50")]
    [InlineData("TOTAL EXCEPTATĂ S: 0,50 RON")]
    [InlineData("TOTAL EXCEPTAT S 0.50\nTOTAL EXCEPTAT S 0.50")]
    public void PrintedExemptCategoryProducesOneExistingZeroRateTaxRow(string marker)
    {
        var candidate = Parse(marker);
        var exempt = Assert.Single(candidate.Taxes, tax => tax.Rate == 0);
        Assert.Equal(0.50m, exempt.Base);
        Assert.Equal(0m, exempt.Vat);
        Assert.Equal("Printed", exempt.Source);
        Assert.Equal(marker.Split('\n')[0], exempt.Evidence);
        Assert.Equal("455.36", candidate.Fields["amount"].Value);
    }

    [Theory]
    [InlineData("TOTAL EXCEPTAT S 0.50\nTOTAL EXCEPTAT S 0.75")]
    [InlineData("TOTAL EXCEPTAT S 0.50\nTOTAL EXCEPTAT S 0.50 0.75")]
    [InlineData("TOTAL EXCEPTAT S 0.50\nTOTAL EXCEPTAT S")]
    [InlineData("TOTAL EXCEPTAT 0.50")]
    [InlineData("TOTAL EXCEPTAT S -0.50")]
    [InlineData("TOTAL EXCEPTAT S 999.00")]
    public void AmbiguousUnsupportedOrInconsistentExemptEvidenceAbstains(string marker)
    {
        Assert.DoesNotContain(Parse(marker).Taxes, tax => tax.Rate == 0);
    }

    [Fact]
    public void ExistingZeroRateProposalIsNotDuplicatedOrOverwritten()
    {
        var candidate = Parse("TOTAL TVA S (0.00%) 1.00\nTOTAL EXCEPTAT S 0.50");
        var existing = Assert.Single(candidate.Taxes, tax => tax.Rate == 0);
        Assert.Equal(1.00m, existing.Base);
        Assert.Equal("TOTAL TVA S (0.00%) 1.00", existing.Evidence);
    }

    [Theory]
    [InlineData("off")]
    [InlineData("shadow")]
    public void DisabledAndShadowDoNotApplyTheProposal(string mode)
    {
        Assert.DoesNotContain(Parse("TOTAL EXCEPTAT S 0.50", mode).Taxes, tax => tax.Rate == 0);
    }

    [Theory]
    [InlineData("FACTURA NR TEST-1")]
    [InlineData("BON FISCAL\nNU ESTE UN BON FISCAL")]
    public void NonFiscalOrContradictoryEvidenceDoesNotCreateExemptProposal(string heading)
    {
        Assert.DoesNotContain(Parse("TOTAL EXCEPTAT S 0.50", heading: heading).Taxes, tax => tax.Rate == 0);
    }

    [Fact]
    public void UncertainBoundaryOrMissingPayableTotalAbstains()
    {
        Assert.DoesNotContain(Parse("TOTAL EXCEPTAT S 0.50", uncertain: true).Taxes, tax => tax.Rate == 0);
        Assert.DoesNotContain(Parse("TOTAL EXCEPTAT S 0.50", total: "").Taxes, tax => tax.Rate == 0);
    }
}
