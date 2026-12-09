using Decont;
using Xunit;
namespace Decont.Tests;
public class SupplierPaymentColumnTests
{
    [Theory]
    [InlineData("FACTURA NR AB-123", "FIRMA EXEMPLU SRL Termen de plată: 14 zile", "FIRMA EXEMPLU SRL")]
    [InlineData("INVOICE NO XY-87", "EXAMPLE SRL Payment terms: net 30", "EXAMPLE SRL")]
    [InlineData("FACTURA NR AB-123", "PLATA IMEDIATA SRL", "PLATA IMEDIATA SRL")]
    [InlineData("BON FISCAL NR 12", "EXEMPLU SRL Payment terms: TEST", "EXEMPLU SRL Payment terms: TEST")]
    public void SupplierNameUsesItsOwnText(string heading, string line, string expected)
    {
        var result = ReceiptParser.Parse([new OcrPage(1, $"{heading}\n{line}\nTOTAL 12.30 RON")], null);
        var field = Assert.Single(result.Candidates).Fields["supplier"];
        Assert.Equal(expected, field.Value);
        Assert.Equal(expected, field.Evidence);
    }
}
