using System.Text.Json;
using Decont;
using Xunit;
using static Decont.ReceiptParser;

namespace Decont.Tests;

[Collection("OCR timing process state")]
public class DocumentTypeClassifierTests
{
    const string Flag = "Ocr__DocumentTypeClassifier";
    const string InvoiceText = "FACTURA NR TEST-1\nDATA EMITERII 15.01.2026\nTOTAL 10,00 RON";
    const string ReceiptText = "CUI RO0000000019\nTOTAL 10,00 RON\nBON FISCAL";

    // Deliberately artificial texts with independently specified expected
    // classes; these are rule fixtures, not a representative OCR corpus.
    public static TheoryData<string, string> Fixtures => new()
    {
        { InvoiceText, "Invoice" },
        { "Factură fiscală\nNr. facturii: TEST-2\nTotal de plată: 12,00", "Invoice" },
        { "TAX INVOICE\nINVOICE DATE 2026-01-15\nGRAND TOTAL 12.00 EUR", "Invoice" },
        { ReceiptText, "FiscalReceiptRO" },
        { "BON FISCAL NR 1\nCIF 0000000019\nTOTAL GENERAL 10,00", "FiscalReceiptRO" },
        { "SLIP POS\nNU REPREZINTĂ O FACTURĂ FISCALĂ\nTOTAL 10,00", "PosSlip" },
        { "MERCHANT COPY\nCARD PAYMENT\nNOT AN INVOICE", "PosSlip" },
        { "Înștiințare de plată\nNu reprezintă o factură fiscală", "PaymentNotice" },
        { "PAYMENT NOTICE\nNOT AN INVOICE", "PaymentNotice" },
        { "ANEXĂ LA FACTURĂ\nReferință: factura TEST-1", "InvoiceAnnex" },
        { "INVOICE ANNEX\nReference to invoice TEST-1", "InvoiceAnnex" },
        { "BON NEFISCAL\nSolicitați bonul fiscal\nTOTAL 10,00", "NonFiscalReceipt" },
        { "NON-FISCAL RECEIPT\nREQUEST THE FISCAL RECEIPT", "NonFiscalReceipt" },
        { "CONTRACT\nReferinta factura TEST-1", "Other" },
        { "AVIZ DE ÎNSOȚIRE A MĂRFII", "Other" },
        { "Nu reprezintă o factură fiscală\nTOTAL 10,00", "Unknown" },
        { "Solicitați bonul fiscal\nTOTAL 10,00", "Unknown" },
        { "BON FISCAL\nTOTAL 10,00", "Unknown" },
        { "FACTURA\nTOTAL 10,00", "Unknown" },
        { "FIRMA FICTIVA\nCUI RO0000000019\nTOTAL 10,00", "Unknown" },
        { "Referinta factura TEST-1\nTOTAL 10,00", "Unknown" },
        { InvoiceText + "\nBON FISCAL", "Unknown" },
        { InvoiceText + "\nNu reprezinta o factura fiscala", "Unknown" },
        { ReceiptText + "\nSolicitati bonul fiscal", "Unknown" },
        { "ANEXA FACTURA\n" + InvoiceText, "Unknown" },
        { "SLIP POS\nBON NEFISCAL", "Unknown" },
        { "", "Unknown" },
    };

    [Theory]
    [MemberData(nameof(Fixtures))]
    public void SyntheticRegionClass(string text, string expected)
    {
        Assert.Equal(Enum.Parse<DocumentClass>(expected), ClassifyDocument(text).Kind);
    }

    [Fact]
    public void ConflictsAreOrderIndependentAndNegationsNeverPositive()
    {
        Assert.Equal(DocumentClassReason.ConflictingSignals,
            ClassifyDocument(InvoiceText + "\nBON FISCAL").Reason);
        Assert.Equal(DocumentClassReason.ConflictingSignals,
            ClassifyDocument("BON FISCAL\n" + InvoiceText).Reason);
        Assert.Equal(DocumentClassReason.ExplicitNegation,
            ClassifyDocument("Nu reprezintă o factură fiscală").Reason);
        Assert.Equal(DocumentClassReason.ExplicitNegation,
            ClassifyDocument("Solicitați bonul fiscal").Reason);
        Assert.Equal(DocumentClassReason.InsufficientEvidence,
            ClassifyDocument("FACTURA").Reason);
        Assert.Equal(DocumentClassReason.MissingText, ClassifyDocument(null).Reason);
    }

    [Fact]
    public void UncertainRegionAlwaysFailsClosed()
    {
        Assert.Equal(new DocumentClassification(DocumentClass.Unknown, DocumentClassReason.UncertainRegion),
            ClassifyDocument(InvoiceText, uncertainRegion: true));
    }

    [Fact]
    public void SyntheticConfusionMatrixIsDiagonal()
    {
        var classes = Enum.GetValues<DocumentClass>();
        var matrix = new int[classes.Length, classes.Length];
        foreach (var row in Fixtures)
            matrix[(int)Enum.Parse<DocumentClass>((string)row[1]), (int)ClassifyDocument((string)row[0]).Kind]++;
        int total = 0, unknown = 0;
        foreach (var actual in classes)
        {
            Assert.True(matrix[(int)actual, (int)actual] > 0);
            foreach (var predicted in classes)
            {
                var count = matrix[(int)actual, (int)predicted];
                if (actual != predicted) Assert.Equal(0, count);
                total += count;
                if (predicted == DocumentClass.Unknown) unknown += count;
            }
        }
        Assert.Equal(Fixtures.Count, total);
        Assert.Equal(12, unknown);
    }

    [Fact]
    public void ShadowHasIdenticalSerializedResultsAndLogsOnlyFiniteCategories()
    {
        const string sentinel = "PRIVATE_SYNTHETIC_TEXT_MARKER";
        var prior = Environment.GetEnvironmentVariable(Flag);
        var stdout = Console.Out;
        using var output = new StringWriter();
        Console.SetOut(output);
        try
        {
            var pages = new List<OcrPage>
            {
                new(1, sentinel + "\n" + InvoiceText),
                new(2, ReceiptText),
                new(3, "SLIP POS\nNU REPREZINTA O FACTURA FISCALA"),
                new(4, InvoiceText, BoundaryReview: true),
                new(5, InvoiceText, Error: "PRIVATE_SYNTHETIC_ERROR"),
                new(6, InvoiceText + "\nBON FISCAL NR 2\nTOTAL 12,00"),
            };
            string Parse(string mode)
            {
                Environment.SetEnvironmentVariable(Flag, mode);
                return JsonSerializer.Serialize(ReceiptParser.Parse(pages, null));
            }

            var baseline = Parse("off");
            Assert.Empty(output.ToString());
            Assert.Equal(baseline, Parse("shadow"));
            var events = output.ToString().Split('\n', StringSplitOptions.RemoveEmptyEntries)
                .Select(line => JsonSerializer.Deserialize<JsonElement>(line))
                .Where(e => e.GetProperty("event").GetString() == "ocr_document_classifier").ToList();
            Assert.Equal(7, events.Count);
            Assert.Contains(events, e => e.GetProperty("kind").GetString() == "Invoice");
            Assert.Contains(events, e => e.GetProperty("kind").GetString() == "FiscalReceiptRO");
            Assert.Contains(events, e => e.GetProperty("kind").GetString() == "PosSlip");
            Assert.Equal(4, events.Count(e => e.GetProperty("reason").GetString() == "UncertainRegion"));
            foreach (var e in events)
            {
                Assert.Equal(1, e.GetProperty("schemaVersion").GetInt32());
                Assert.Equal(1, e.GetProperty("count").GetInt32());
                Assert.Equal("shadow", e.GetProperty("mode").GetString());
                Assert.True(Enum.TryParse<DocumentClass>(e.GetProperty("kind").GetString(), out _));
                Assert.True(Enum.TryParse<DocumentClassReason>(e.GetProperty("reason").GetString(), out _));
                Assert.Equal(6, e.EnumerateObject().Count());
            }
            Assert.DoesNotContain(sentinel, output.ToString());
            Assert.DoesNotContain("PRIVATE_SYNTHETIC_ERROR", output.ToString());
            Assert.DoesNotContain("0000000019", output.ToString());
            Assert.DoesNotContain("10,00", output.ToString());

            // C is deliberately shadow-only: even "on" is invalid/off.
            output.GetStringBuilder().Clear();
            Assert.Equal(baseline, Parse("on"));
            var invalid = JsonSerializer.Deserialize<JsonElement>(output.ToString());
            Assert.Equal("INVALID_DOCUMENT_CLASSIFIER_MODE", invalid.GetProperty("code").GetString());
            output.GetStringBuilder().Clear();
            Assert.Equal(baseline, Parse(sentinel));
            Assert.Empty(output.ToString());
        }
        finally
        {
            Environment.SetEnvironmentVariable(Flag, prior);
            Console.SetOut(stdout);
        }
    }
}
