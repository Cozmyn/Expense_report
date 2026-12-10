using Decont;
using Xunit;

namespace Decont.Tests;

public class OcrSafetyTests
{
    [Fact]
    public void CandidateIdsRemainStableForSameSourceText()
    {
        List<OcrPage> pages = [new(1, "INVOICE NO ABC123\n01.01.2026\nTOTAL 121.00 RON")];
        var a = ReceiptParser.Parse(pages, null);
        var b = ReceiptParser.Parse(pages, null);
        Assert.Equal(Assert.Single(a.Candidates).Id, Assert.Single(b.Candidates).Id);
    }

    [Fact]
    public void BlankAndCoverPagesRemainExplicitlyUnassigned()
    {
        var r = ReceiptParser.Parse(
            [new(1, "Cover letter\nSupporting documents"), new(2, ""), new(3, "INVOICE NO ABC123\nTOTAL 121.00 RON")],
            null
        );
        Assert.Equal(new[] { 1, 2 }, r.UnassignedPages);
        Assert.Single(r.Candidates);
        Assert.Equal(3, r.Candidates[0].Pages[0]);
    }

    [Fact]
    public void GrossAndRateDoNotFabricatePrintedVat()
    {
        var r = ReceiptParser.Parse([new(1, "INVOICE NO ABC123\nTOTAL 121.00 RON\n21% 121.00")], null);
        var c = Assert.Single(r.Candidates);
        Assert.Empty(c.Taxes);
        Assert.Contains(c.Warnings, w => w.Contains("VAT_AMOUNT_NOT_PRINTED"));
        Assert.Equal("121.00", c.Fields["amount"].Value);
    }

    [Fact]
    public void ManuallySelectedTaxableBaseAndPaidVatRemainSourceBoundSuggestions()
    {
        Assert.True(OcrFieldSelection.Supported("taxBase:21"));
        Assert.True(OcrFieldSelection.Supported("taxVat:11"));
        Assert.False(OcrFieldSelection.Supported("unknown:rate"));
        Assert.Equal("100.00", OcrFieldSelection.Extract("taxBase:21", "100.00"));
        Assert.Equal("21.00", OcrFieldSelection.Extract("taxVat:21", "21,00"));
        Assert.Null(OcrFieldSelection.Extract("taxVat:21", "fără sumă"));
        Assert.Null(OcrFieldSelection.Extract("notAllowed", "100.00"));
    }

    [Theory]
    [InlineData("amount", "TOTAL 100.00 EUR / 500.00 RON", null)]
    [InlineData("amount", "TOTAL 100.00 EUR ECHIVALENT RON 500.00", "100.00")]
    [InlineData("amount", "100.00\nTOTAL 200.00", null)]
    [InlineData("amount", "1\u00a0234,56", "1234.56")]
    [InlineData("amount", "1\u202f234,56", "1234.56")]
    [InlineData("amount", "21.00%", null)]
    [InlineData("taxBase:21", "TVA 21% 100.00 21.00", "100.00")]
    [InlineData("taxVat:21", "TVA 21% 100.00 21.00", "21.00")]
    [InlineData("taxBase:21", "TVA 21% 21.00 100.00", "100.00")]
    [InlineData("taxVat:21", "TVA A 21.00% 21.00 100.00", "21.00")]
    [InlineData("taxBase:21", "TVA 21% 100.00 20.00", null)]
    [InlineData("taxVat:11", "TVA 21% 100.00 21.00", null)]
    [InlineData("taxVat:21", "100.00 21.00", null)]
    [InlineData("taxVat:21", "TVA 21% 100.00 21.00 121.00", null)]
    [InlineData("taxVat:0", "TVA 0% 0.00 0.00", null)]
    [InlineData("taxVat:21", "TVA 21% 21.00 TVA 11% 11.00", null)]
    [InlineData("currency", "100.00 EUR / 500.00 RON", null)]
    [InlineData("currency", "TOTAL 100.00 EUR EQUIVALENT 500.00 RON", "EUR")]
    [InlineData("currency", "RON LEI", "RON")]
    [InlineData("currency", "TOTAL 121.00 MDL", "MDL")]
    [InlineData("date", "10.11.2026 12.11.2026", null)]
    [InlineData("date", "31.02.2026 12.11.2026", null)]
    [InlineData("date", "DATA 01/02/2026", "2026-02-01")]
    [InlineData("cui", "CUI RO0000000027 CUI RO0000000035", null)]
    [InlineData("cui", "CUI RO0000000027", "RO0000000027")]
    public void RegionSelectionRejectsAmbiguousValuesWithoutChangingExplicitSingleValues(
        string field, string evidence, string? expected)
        => Assert.Equal(expected, OcrFieldSelection.Extract(field, evidence));

    [Theory]
    [InlineData("1.234,56")]
    [InlineData("1,234.56")]
    [InlineData("1\u00a0234,56")]
    [InlineData("1\u202f234,56")]
    public void LocalizedAmountsPreserveValue(string text) => Assert.Equal(1234.56m, ReceiptParser.Number(text));

    [Theory]
    [InlineData("RON")]
    [InlineData("BGN")]
    [InlineData("CHF")]
    [InlineData("CZK")]
    [InlineData("DKK")]
    [InlineData("EUR")]
    [InlineData("GBP")]
    [InlineData("HUF")]
    [InlineData("NOK")]
    [InlineData("PLN")]
    [InlineData("SEK")]
    [InlineData("USD")]
    public void WorkbookCurrencyIsNotSilentlyChanged(string currency)
    {
        var r = ReceiptParser.Parse([new(1, "INVOICE NO ABC123\nTOTAL 121.00 " + currency)], null);
        Assert.Equal(currency, Assert.Single(r.Candidates).Fields["currency"].Value);
    }
}
