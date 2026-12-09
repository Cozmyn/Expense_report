using System.Text.Json;
using Decont;
using Xunit;

namespace Decont.Tests;

[Collection("OCR timing process state")]
public class OcrCrossChecksTests
{
    const string Flag = "Ocr__CrossChecks";
    const string Header = "FACTURA\nFURNIZOR: FIRMA FICTIVA\n";
    const string Footer = "\nDATA EMITERII 15.01.2026\nTOTAL GENERAL 111,00 RON";
    const string Receipt = "BON FISCAL NR 1\nCUI RO0000000027\nDATA 15.01.2026\n";
    const string Marker = "PRIVATE_SYNTHETIC_CROSS_CHECK_MARKER";

    static OcrResult Parse(string mode, string text, bool boundary = false)
    {
        var previous = Environment.GetEnvironmentVariable(Flag);
        try
        {
            Environment.SetEnvironmentVariable(Flag, mode);
            return ReceiptParser.Parse([new OcrPage(1, text, BoundaryReview: boundary)], null);
        }
        finally { Environment.SetEnvironmentVariable(Flag, previous); }
    }

    static OcrCandidate Candidate(string mode, string text, bool boundary = false) =>
        Assert.Single(Parse(mode, text, boundary).Candidates);
    static string Json(OcrResult result) => JsonSerializer.Serialize(result);
    static void Warns(OcrCandidate candidate, string code) =>
        Assert.Contains(candidate.Warnings, w => w.StartsWith(code + ":", StringComparison.Ordinal));
    static void NoWarning(OcrCandidate candidate, string code) =>
        Assert.DoesNotContain(candidate.Warnings, w => w.StartsWith(code + ":", StringComparison.Ordinal));

    [Theory]
    [InlineData("Nr.facturii TEST-0042", "TEST-0042")]
    [InlineData("Numar Factura: 00042", "00042")]
    [InlineData("Număr factură:\nTEST-0042", "TEST-0042")]
    [InlineData("Nr. facturii\n00042", "00042")]
    [InlineData("Seria TEST Nr. 00042", "00042")]
    [InlineData("Seria TEST Nr.:\n00042", "00042")]
    public void MissingInvoiceNumberUsesExplicitPrintedLabel(string label, string expected)
    {
        var text = Header + label + Footer;
        Assert.False(Candidate("off", text).Fields.ContainsKey("invoice"));
        var result = Candidate("on", text);
        Assert.Equal(expected, result.Fields["invoice"].Value);
        Assert.Equal("ReviewRequired", result.Fields["invoice"].State);
        Assert.Contains(label, result.Fields["invoice"].Evidence);
    }

    [Theory]
    [InlineData("Nr. comanda 12345")]
    [InlineData("Contract nr. 12345")]
    [InlineData("Seria TEST")]
    [InlineData("Nr.facturii:\n15/01/2026")]
    [InlineData("Nr.facturii:\nFURNIZOR")]
    [InlineData("Nr.facturii: ABC")]
    public void DoesNotGuessUnrelatedNumbers(string label)
    {
        var result = Candidate("on", Header + label + Footer);
        Assert.False(result.Fields.ContainsKey("invoice"));
    }

    [Fact]
    public void CompetingNewNumbersStayMissing()
    {
        var result = Candidate("on", Header + "Nr.facturii: TEST-001\nNumar factura: TEST-002" + Footer);
        Assert.False(result.Fields.ContainsKey("invoice"));
        Warns(result, "OCR_XCHECK_INVOICE_NUMBER");
    }

    [Fact]
    public void ExistingNumberIsNeverReplaced()
    {
        var text = "FACTURA NR TEST-001\nFURNIZOR: FIRMA FICTIVA\nNr.facturii: TEST-002" + Footer;
        var baseline = Candidate("off", text);
        var result = Candidate("on", text);
        Assert.Equal(baseline.Fields["invoice"], result.Fields["invoice"]);
        Warns(result, "OCR_XCHECK_INVOICE_NUMBER");
    }

    [Theory]
    [InlineData("off")]
    [InlineData("shadow")]
    [InlineData("on")]
    public void InvoiceNumberLabelCannotBecomeTheValue(string mode)
    {
        const string reference = "REFERINTA DOCUMENT\nNr.facturii: EX-005";
        Assert.False(Candidate(mode, "ANEXA LA FACTURA\n" + reference + Footer).Fields.ContainsKey("invoice"));
        var actual = Candidate(mode, Header + reference + "\nFACTURA NR AB-009" + Footer);
        Assert.Equal("AB-009", actual.Fields["invoice"].Value);
    }

    [Fact]
    public void NoNewNumberForAuxiliaryOrUncertainRegion()
    {
        var auxiliary = "ANEXA LA FACTURA\nREFERINTA DOCUMENT\nNr.facturii TEST-0042" + Footer;
        Assert.False(Candidate("on", auxiliary).Fields.ContainsKey("invoice"));
        var ambiguous = Header + "Nr.facturii TEST-0042" + Footer;
        Assert.False(Candidate("on", ambiguous, boundary: true).Fields.ContainsKey("invoice"));
    }

    [Fact]
    public void NewNumberCannotCreateCandidateByItself()
    {
        Assert.Empty(Parse("on", "Nr.facturii TEST-0042").Candidates);
    }

    [Fact]
    public void VatInconsistencyNeverRemapsRateOrInventsBase()
    {
        var text = Receipt + "TVA 19% 100,00 11,00\nTOTAL 111,00 RON";
        var baseline = Candidate("off", text);
        var result = Candidate("on", text);
        Assert.Equal(JsonSerializer.Serialize(baseline.Taxes), JsonSerializer.Serialize(result.Taxes));
        Assert.Equal(19m, Assert.Single(result.Taxes).Rate);
        Warns(result, "OCR_XCHECK_VAT_RATE");
        var valid = Candidate("on", Receipt + "TVA 11% 100,00 11,00\nTOTAL 111,00 RON");
        NoWarning(valid, "OCR_XCHECK_VAT_RATE");
        var derived = Candidate("on", Receipt + "TVA 19% 11,00\nTOTAL 111,00 RON");
        Assert.Equal("Derived", Assert.Single(derived.Taxes).Source);
        NoWarning(derived, "OCR_XCHECK_VAT_RATE");
    }

    [Fact]
    public void AggregateCheckRequiresBothExplicitTotalsAndOneCurrency()
    {
        var rows = Receipt + "TOTAL BAZA 100,00 RON\nTOTAL TVA 11,00 RON\nTOTAL GENERAL ";
        Warns(Candidate("on", rows + "119,00 RON"), "OCR_XCHECK_TOTAL");
        NoWarning(Candidate("on", rows + "111,02 RON"), "OCR_XCHECK_TOTAL");
        NoWarning(Candidate("on", rows + "111,00 RON"), "OCR_XCHECK_TOTAL");
        NoWarning(Candidate("on", Receipt + "TVA 11% 100,00 11,00\nTOTAL 119,00 RON"), "OCR_XCHECK_TOTAL");
        NoWarning(Candidate("on", rows + "119,00 RON\nAVANS 8,00 RON"), "OCR_XCHECK_TOTAL");
        NoWarning(Candidate("on", rows + "119,00 RON\nECHIVALENT 23,80 EUR"), "OCR_XCHECK_TOTAL");
    }

    [Fact]
    public void CurrencyConflictIsAgainstSelectedTotalNotAnotherLine()
    {
        var text = "BON FISCAL NR 1\nMONEDA RON\nTOTAL DE PLATA 20,00 EUR";
        var before = Candidate("off", text);
        var result = Candidate("on", text);
        Assert.Equal(before.Fields["currency"], result.Fields["currency"]);
        Assert.Equal(before.Fields["amount"], result.Fields["amount"]);
        Warns(result, "OCR_XCHECK_CURRENCY");
        var same = Candidate("on", "BON FISCAL NR 1\nTOTAL 20,00 LEI");
        NoWarning(same, "OCR_XCHECK_CURRENCY");
    }

    [Fact]
    public void ChecksumIsDomesticOnlyAndDigitsAreNotChanged()
    {
        const string invalid = "0000000028";
        Assert.False(Rules.ValidCui(invalid));
        var domestic = "BON FISCAL NR 1\nCUI RO" + invalid + "\nTOTAL 111,00 RON";
        var result = Candidate("on", domestic);
        Assert.Equal(Candidate("off", domestic).Fields["cui"], result.Fields["cui"]);
        Warns(result, "OCR_XCHECK_CUI");
        var foreign = Candidate("on", "GERMANY\nVAT ID " + invalid + "\nINVOICE NO 1\nTOTAL 20,00 EUR");
        NoWarning(foreign, "OCR_XCHECK_CUI");
    }

    [Fact]
    public void ShadowAndInvalidModeKeepLegacyByteForByteAndLogNoContent()
    {
        var text = Header + Marker + "\nNr.facturii TEST-0042" + Footer +
            "\nTVA 19% 100,00 11,00";
        var previous = Console.Out;
        using var output = new StringWriter();
        Console.SetOut(output);
        try
        {
            var baseline = Json(Parse("off", text));
            Assert.Equal(baseline, Json(Parse("shadow", text)));
            Assert.Equal(baseline, Json(Parse("INVALID_SYNTHETIC_FLAG", text)));
            var log = output.ToString();
            Assert.Contains("ocr_cross_checks", log);
            Assert.Contains("INVALID_CROSS_CHECKS_MODE", log);
            Assert.Contains("\"invoiceMissingRecovered\":1", log);
            Assert.DoesNotContain(Marker, log);
            Assert.DoesNotContain("TEST-0042", log);
            Assert.DoesNotContain("111,00", log);
            Assert.DoesNotContain("INVALID_SYNTHETIC_FLAG", log);
        }
        finally { Console.SetOut(previous); }
    }
}
