using Decont;
using Xunit;

namespace Decont.Tests;

public class ExemptVatRowTests
{
    static OcrCandidate Parse(string marker)
    {
        var text = "BON FISCAL\nTOTAL TVA A (21.00%) 77.42\nTOTAL TVA B (11.00%) 0.87\n" +
            marker + "\nTOTAL TVA 78.29\nTOTAL 455.36";
        return Assert.Single(ReceiptParser.Parse([new OcrPage(1, text)], null).Candidates);
    }

    [Fact]
    public void PrintedExemptCategoryProducesAnExistingZeroRateTaxRow()
    {
        var exempt = Assert.Single(Parse("TOTAL EXCEPTAT S 0.50").Taxes, tax => tax.Rate == 0);
        Assert.Equal(0.50m, exempt.Base);
        Assert.Equal(0m, exempt.Vat);
        Assert.Equal("TOTAL EXCEPTAT S 0.50", exempt.Evidence);
    }

    [Fact]
    public void ConflictingExemptAmountsDoNotCreateAZeroRateProposal()
    {
        var candidate = Parse("TOTAL EXCEPTAT S 0.50\nTOTAL EXCEPTAT S 0.75");
        Assert.DoesNotContain(candidate.Taxes, tax => tax.Rate == 0);
    }

    [Fact]
    public void ExemptAmountWithoutTheExplicitCategoryIsNotTreatedAsVat()
    {
        var candidate = Parse("TOTAL EXCEPTAT 0.50");
        Assert.DoesNotContain(candidate.Taxes, tax => tax.Rate == 0);
    }
}
