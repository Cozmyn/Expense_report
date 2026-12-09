using Decont;
using Xunit;
namespace Decont.Tests;
public class ReceiptNumberLabelTests
{
    [Theory]
    [InlineData("NUMĂR BON: 0071", "BON FISCAL", false, "0071")]
    [InlineData("NUMAR BON: 901\nNUMAR POS: 890", "BON FISCAL", false, "901")]
    [InlineData("NUMAR BON: 901\nNUMAR BON: 902", "BON FISCAL", false, null)]
    [InlineData("NUMAR BON: 901", "SOLICITATI BONUL FISCAL", false, null)]
    [InlineData("NUMAR BON: 901", "BON FISCAL", true, null)]
    [InlineData("NUMAR BON: 901", "COPIE CLIENT", false, null)]
    public void ReadNumberWithinFiscalReceipt(string label, string footer, bool uncertain, string? expected)
    {
        var page = new OcrPage(1, $"{label}\nTOTAL 52.13 RON\n{footer}", BoundaryReview: uncertain);
        var candidate = Assert.Single(ReceiptParser.Parse([page], null).Candidates);
        Assert.Equal(expected, candidate.Fields.GetValueOrDefault("invoice")?.Value);
    }
}
