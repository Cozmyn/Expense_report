using Decont;
using Xunit;
namespace Decont.Tests;
public class ExemptReceiptTotalTests
{
    [Theory]
    [InlineData("TOTAL 83,40\nTOTAL EXCEPTAT S 1,20", "83.40")]
    [InlineData("TOTAL EXCEPTAT S 1,20\nTOTAL 83,40", "83.40")]
    [InlineData("TOTAL EXCEPTAT S 1,20", null)]
    [InlineData("TOTAL 83,40\nTOTAL 62,50\nTOTAL EXCEPTAT S 1,20", null)]
    public void ExemptCategoryCannotSupplyThePayableTotal(string totals, string? expected)
    {
        var document = "BON FISCAL NR 901\n" + totals;
        var candidate = Assert.Single(ReceiptParser.Parse([new OcrPage(1, document)], null).Candidates);
        Assert.Equal(expected, candidate.Fields.GetValueOrDefault("amount")?.Value);
    }
}
