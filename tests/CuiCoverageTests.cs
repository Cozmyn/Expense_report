using System.Text.Json;
using Decont;
using Xunit;

namespace Decont.Tests;

[Collection("OCR timing process state")]
public class CuiCoverageTests
{
    // Deliberately artificial leading-zero identities. No real documents.
    const string Seller = "0000000027";
    const string Company = "0000000019";
    const string Other = "0000000035";
    const string NearCompany = "0000000018";
    const string Invalid = "0000000028";
    const string ForeignId = "00000001";
    const string Flag = "Ocr__CuiCoverage";

    static OcrResult Parse(string mode, string body, string? company = Company)
    {
        var old = Environment.GetEnvironmentVariable(Flag);
        try
        {
            Environment.SetEnvironmentVariable(Flag, mode);
            return ReceiptParser.Parse([new OcrPage(1,
                "FIRMA FICTIVA TEST\nFACTURA NR TEST-1\nDATA EMITERII 15.01.2026\n" + body + "\nTOTAL 10,00 RON")], company);
        }
        finally { Environment.SetEnvironmentVariable(Flag, old); }
    }

    static OcrCandidate Candidate(string mode, string body, string? company = Company) =>
        Assert.Single(Parse(mode, body, company).Candidates);

    [Theory]
    [InlineData("COD IDENTIFICARE FISCALA")]
    [InlineData("ID IDENTIFICARE FISCALA")]
    [InlineData("ID IDENTIFICARE FISCALĂ")]
    [InlineData("IDENTIFICARE FISCALĂ")]
    [InlineData("Cod inreg. fiscala")]
    [InlineData("Cod plătitor TVA")]
    [InlineData("Cod de înregistrare fiscală")]
    public void ExpandedRomanianLabels(string label)
    {
        Assert.True(Rules.ValidCui(Seller));
        var body = label + ": RO " + Seller;
        Assert.False(Candidate("off", body).Fields.ContainsKey("cui"));
        var result = Candidate("on", body);
        Assert.Equal("RO" + Seller, result.Fields["cui"].Value);
        Assert.Equal("ReviewRequired", result.Fields["cui"].State);
        Assert.DoesNotContain(result.Warnings, w => w.StartsWith("CUI_OCR_CHECKSUM:"));
    }

    [Fact]
    public void ForeignSpecificIdentifierIsNotAdded()
    {
        var body = "CVR-nr.: " + ForeignId;
        var result = Candidate("on", body);
        Assert.False(result.Fields.ContainsKey("cui"));
        Assert.Equal(Candidate("off", body).Fields.GetValueOrDefault("country")?.Value,
            result.Fields.GetValueOrDefault("country")?.Value);
        Assert.DoesNotContain(result.Warnings, w => w.StartsWith("CUI_OCR_CHECKSUM:"));
    }

    [Theory]
    [InlineData("RO ")]
    [InlineData("R0 ")]
    public void PrefixNormalizedWithoutDigitChanges(string prefix)
    {
        var result = Candidate("on", "CUI: " + prefix + Seller);
        Assert.Equal("RO" + Seller, result.Fields["cui"].Value);
    }

    [Fact]
    public void InvalidRomanianChecksumPreservesPrintedDigitsAndReview()
    {
        Assert.False(Rules.ValidCui(Invalid));
        var result = Candidate("on", "CUI RO" + Invalid);
        Assert.Equal("RO" + Invalid, result.Fields["cui"].Value);
        Assert.Equal("ReviewRequired", result.Fields["cui"].State);
        Assert.Contains(result.Warnings, w => w.StartsWith("CUI_OCR_CHECKSUM:"));
    }

    [Theory]
    [InlineData("CLIENT: CUI RO")]
    [InlineData("CIF CLIENT: RO")]
    [InlineData("BENEFICIAR: CUI RO")]
    [InlineData("CUI BENEFICIAR: RO")]
    [InlineData("CLIENT:\nCIF RO")]
    public void BuyerBeforeSupplierDoesNotWin(string label)
    {
        var result = Candidate("on", label + Other + "\nFURNIZOR: CUI RO" + Seller);
        Assert.Equal("RO" + Seller, result.Fields["cui"].Value);
    }

    [Fact]
    public void SupplierIdentityLabelBeatsConfiguredBuyerRepeatedAsFiscalCode()
    {
        var result = Candidate("on", "ID IDENTIFICARE FISCALA: RO" + Seller +
            "\nCOD FISCAL: RO" + Company + "\nCUI CLIENT: RO" + Company);
        Assert.Equal("RO" + Seller, result.Fields["cui"].Value);
        Assert.Equal("true", result.Fields["hasCompanyCui"].Value);
        Assert.Equal("ReviewRequired", result.Fields["cui"].State);
    }

    [Theory]
    [InlineData("CLIENT: ID IDENTIFICARE FISCALĂ")]
    [InlineData("ID IDENTIFICARE FISCALĂ CLIENT")]
    public void ExplicitBuyerIdentityLabelDoesNotBecomeSupplier(string label)
    {
        var result = Candidate("on", label + ": RO" + Other);
        Assert.False(result.Fields.ContainsKey("cui"));
    }

    [Fact]
    public void ConflictingNewFiscalIdentityLabelsAbstain()
    {
        var body = "ID IDENTIFICARE FISCALĂ: RO" + Seller +
            "\nID IDENTIFICARE FISCALĂ: RO" + Other;
        var result = Candidate("on", body);
        Assert.False(result.Fields.ContainsKey("cui"));
        Assert.Contains(result.Warnings, w => w.StartsWith("CUI_OCR_CONFLICT:"));
    }

    [Fact]
    public void NewFiscalIdentityLabelShadowDoesNotChangeSuggestions()
    {
        var body = "ID IDENTIFICARE FISCALĂ: RO" + Seller;
        Assert.Equal(JsonSerializer.Serialize(Parse("off", body)),
            JsonSerializer.Serialize(Parse("shadow", body)));
    }

    [Fact]
    public void BuyerOnlyDoesNotBecomeSupplier()
    {
        var result = Candidate("on", "CIF CLIENT: RO" + Other);
        Assert.False(result.Fields.ContainsKey("cui"));
    }

    [Fact]
    public void ConfiguredBuyerIdentityRemainsPositiveOnlyWhenExact()
    {
        var result = Candidate("on", "COD IDENTIFICARE FISCALA CLIENT: RO" + Company +
            "\nFURNIZOR: CUI RO" + Seller);
        Assert.Equal("RO" + Seller, result.Fields["cui"].Value);
        Assert.Equal("true", result.Fields["hasCompanyCui"].Value);
    }

    [Fact]
    public void NearCompanyNeverBecomesSupplierOrExactCompany()
    {
        Assert.True(Rules.ValidCui(Company));
        var result = Candidate("on", "CUI RO" + NearCompany + "\nCUI RO" + Seller);
        Assert.Equal("RO" + Seller, result.Fields["cui"].Value);
        Assert.False(result.Fields.ContainsKey("hasCompanyCui"));
        Assert.Contains(result.Warnings, w => w.StartsWith("CUI_OCR_NEAR_COMPANY:"));
        var only = Candidate("on", "CUI RO" + NearCompany);
        Assert.False(only.Fields.ContainsKey("cui"));
        Assert.NotEqual("true", only.Fields.GetValueOrDefault("hasCompanyCui")?.Value);
    }

    [Fact]
    public void CompetingSellerIdsRetainLegacyOnlyForReview()
    {
        var body = "FURNIZOR CUI RO" + Seller + "\nFURNIZOR CUI RO" + Other;
        var result = Candidate("on", body);
        Assert.Equal(Candidate("off", body).Fields["cui"].Value, result.Fields["cui"].Value);
        Assert.Equal("ReviewRequired", result.Fields["cui"].State);
        Assert.Contains(result.Warnings, w => w.StartsWith("CUI_OCR_CONFLICT:"));
        var newOnly = Candidate("on", "COD IDENTIFICARE FISCALA RO" + Seller +
            "\nCOD IDENTIFICARE FISCALA RO" + Other);
        Assert.False(newOnly.Fields.ContainsKey("cui"));
        Assert.Contains(newOnly.Warnings, w => w.StartsWith("CUI_OCR_CONFLICT:"));
    }

    [Fact]
    public void ConflictingExplicitRolesAreNotSupplierEvidence()
    {
        var result = Candidate("on", "FURNIZOR CIF CLIENT RO" + Seller);
        Assert.False(result.Fields.ContainsKey("cui"));
        Assert.Contains(result.Warnings, w => w.StartsWith("CUI_OCR_CONFLICT:"));
    }

    [Fact]
    public void ForeignVatIdDoesNotUseRomanianChecksumOrNearCompanyRule()
    {
        var result = Candidate("on", "GERMANY\nVAT ID: " + NearCompany);
        Assert.Equal(NearCompany, result.Fields["cui"].Value);
        Assert.Equal("DE", result.Fields["country"].Value);
        Assert.DoesNotContain(result.Warnings, w => w.StartsWith("CUI_OCR_CHECKSUM:") ||
            w.StartsWith("CUI_OCR_NEAR_COMPANY:"));
        Assert.NotEqual("true", result.Fields.GetValueOrDefault("hasCompanyCui")?.Value);
    }

    [Fact]
    public void ForeignDocumentDoesNotGainNewFiscalIdProposal()
    {
        var body = "GERMANY\nCVR: " + ForeignId + "\nCOD IDENTIFICARE FISCALA: " + Seller;
        var result = Candidate("on", body);
        Assert.False(result.Fields.ContainsKey("cui"));
        Assert.Equal("DE", result.Fields["country"].Value);
        Assert.DoesNotContain(result.Warnings, w => w.StartsWith("CUI_OCR_"));
    }

    [Fact]
    public void AdjacentValueLineWorksWithoutChangingContract()
    {
        Assert.Equal("RO" + Seller, Candidate("on", "COD IDENTIFICARE FISCALA:\nRO " + Seller).Fields["cui"].Value);
    }

    [Fact]
    public void ShadowAndInvalidModeKeepLegacyByteForByteAndLogNoIdentifiers()
    {
        var oldOut = Console.Out;
        using var output = new StringWriter();
        Console.SetOut(output);
        try
        {
            var fixtures = new[] { "COD IDENTIFICARE FISCALA: RO" + Seller,
                "CLIENT CUI RO" + Other + "\nFURNIZOR CUI RO" + Seller,
                "CUI RO" + NearCompany, "CVR " + ForeignId, "CUI RO" + Invalid,
                "CUI RO" + Seller, "GERMANY\nVAT ID: " + Invalid };
            foreach (var fixture in fixtures)
                Assert.Equal(JsonSerializer.Serialize(Parse("off", fixture)),
                    JsonSerializer.Serialize(Parse("shadow", fixture)));
            Assert.Equal(JsonSerializer.Serialize(Parse("off", fixtures[0])),
                JsonSerializer.Serialize(Parse("SYNTHETIC_FLAG_SENTINEL", fixtures[0])));
            var log = output.ToString();
            Assert.Contains("ocr_cui_coverage", log);
            Assert.Contains("INVALID_CUI_COVERAGE_MODE", log);
            foreach (var id in new[] { Seller, Company, Other, NearCompany, Invalid, ForeignId, "SYNTHETIC_FLAG_SENTINEL", "FIRMA FICTIVA TEST" })
                Assert.DoesNotContain(id, log);
        }
        finally { Console.SetOut(oldOut); }
    }


    [Theory]
    [InlineData("000000019")]
    [InlineData("00000000019")]
    [InlineData("0000000018")]
    public void OneEditCompanyVariantsDoNotBecomeSupplier(string variant)
    {
        var result = Candidate("on", "CUI RO" + variant + "\nCUI RO" + Seller);
        Assert.Equal("RO" + Seller, result.Fields["cui"].Value);
        Assert.False(result.Fields.ContainsKey("hasCompanyCui"));
        Assert.Contains(result.Warnings, w => w.StartsWith("CUI_OCR_NEAR_COMPANY:"));
        var only = Candidate("on", "CUI RO" + variant);
        Assert.False(only.Fields.ContainsKey("cui"));
        Assert.NotEqual("true", only.Fields.GetValueOrDefault("hasCompanyCui")?.Value);
    }

    [Fact]
    public void ExactCompanyEvidenceDoesNotDependOnUncertainRole()
    {
        var result = Candidate("on", "FURNIZOR CIF CLIENT " + Company +
            "\nCOD IDENTIFICARE FISCALA: " + Seller);
        Assert.Equal("true", result.Fields["hasCompanyCui"].Value);
        Assert.Equal(Seller, result.Fields["cui"].Value);
    }

    [Fact]
    public void MixedHeadingWithoutGeometryDoesNotPoisonFollowingRows()
    {
        var result = Candidate("on", "FURNIZOR: TEST CLIENT: TEST\nCUI RO" + Company +
            "\nCOD IDENTIFICARE FISCALA RO" + Seller);
        Assert.Equal("true", result.Fields["hasCompanyCui"].Value);
        Assert.Equal("RO" + Seller, result.Fields["cui"].Value);
    }

    [Fact]
    public void PositiveBuyerEvidenceSuppressesLegacyWithoutInventingReplacement()
    {
        var body = "CLIENT:\nCUI RO" + Other;
        Assert.Equal("RO" + Other, Candidate("off", body).Fields["cui"].Value);
        Assert.False(Candidate("on", body).Fields.ContainsKey("cui"));
    }

    [Fact]
    public void TwoColumnsUseExistingAlignedWordGeometry()
    {
        var rows = new (string Left, string Right)[]
        {
            ("FACTURA NR TEST-1", ""),
            ("FURNIZOR: TEST", "CLIENT: TEST"),
            ("CUI RO" + Seller, "CUI RO" + Other),
            ("DATA EMITERII 15.01.2026", ""),
            ("TOTAL 10,00 RON", ""),
        };
        // Put buyer ID first in reading order on the fiscal row, but at the
        // buyer's x position. Geometry must distinguish the two columns.
        var words = new List<OcrWord>();
        var lines = new List<string>();
        for (int row = 0; row < rows.Length; row++)
        {
            var parts = row == 2
                ? new[] { (rows[row].Right, .60m), (rows[row].Left, .05m) }
                : new[] { (rows[row].Left, .05m), (rows[row].Right, .60m) };
            var tokens = new List<string>();
            foreach (var (part, x) in parts)
            {
                var split = part.Split(' ', StringSplitOptions.RemoveEmptyEntries);
                for (int col = 0; col < split.Length; col++)
                {
                    words.Add(new OcrWord(split[col], new SourceBox(x + col * .06m, .05m + row * .08m, .05m, .03m), .95m));
                    tokens.Add(split[col]);
                }
            }
            lines.Add(string.Join(" ", tokens));
        }
        var page = new OcrPage(1, string.Join("\n", lines), Words: words, Method: "ImageOcr",
            Region: new SourceRegion(1));
        var prior = Environment.GetEnvironmentVariable(Flag);
        try
        {
            Environment.SetEnvironmentVariable(Flag, "off");
            Assert.Equal("RO" + Other, Assert.Single(ReceiptParser.Parse([page], null).Candidates).Fields["cui"].Value);
            Environment.SetEnvironmentVariable(Flag, "on");
            Assert.Equal("RO" + Seller, Assert.Single(ReceiptParser.Parse([page], null).Candidates).Fields["cui"].Value);
        }
        finally { Environment.SetEnvironmentVariable(Flag, prior); }
    }

    [Fact]
    public void UnlabelledNewIdDoesNotOverwriteDifferentLegacyValue()
    {
        var body = "CUI RO" + Seller + "\nCOD IDENTIFICARE FISCALA RO" + Other;
        var result = Candidate("on", body);
        Assert.Equal("RO" + Seller, result.Fields["cui"].Value);
        Assert.Contains(result.Warnings, w => w.StartsWith("CUI_OCR_CONFLICT:"));
    }

    [Fact]
    public void SyntheticLabelCoverageGate()
    {
        // This is a deliberately bounded fixture check, not an estimate of real OCR accuracy.
        var fixtures = new[] { ("CUI RO" + Seller, "RO" + Seller), ("CIF RO" + Seller, "RO" + Seller),
            ("COD IDENTIFICARE FISCALA: RO" + Seller, "RO" + Seller), ("Cod inreg. fiscala RO" + Seller, "RO" + Seller),
            ("Cod platitor TVA RO" + Seller, "RO" + Seller) };
        var baseline = fixtures.Select(f => Candidate("off", f.Item1).Fields.GetValueOrDefault("cui")?.Value).ToArray();
        var improved = fixtures.Select(f => Candidate("on", f.Item1).Fields.GetValueOrDefault("cui")?.Value).ToArray();
        Assert.Equal(2, baseline.Count(v => v != null));
        Assert.Equal(5, improved.Count(v => v != null));
        Assert.Equal(2, baseline.Where((v, i) => v == fixtures[i].Item2).Count());
        Assert.Equal(5, improved.Where((v, i) => v == fixtures[i].Item2).Count());
    }
}
