using System.Reflection;
using System.Text.Json;
using Decont;
using Xunit;

namespace Decont.Tests;

[Collection("OCR timing process state")]
public class InvoiceOnlySupplierLearningTests
{
    const string Flag = "Ocr__InvoiceOnlySupplierLearning";
    const string Seller = "0000000027";
    const string Different = "0000000035";
    const string Marker = "PRIVATE_SYNTHETIC_TRAINING_SENTINEL";
    static readonly SourceBox TotalBox = new(.10m, .72m, .5m, .04m);

    static OcrResult Input(string heading = "FACTURA NR TEST-1", string? printedSeller = null,
        string? candidateId = Seller, bool boundary = false)
    {
        var identity = printedSeller ?? "CUI FURNIZOR: RO" + Seller;
        var text = heading + "\n" + Marker + "\n" + identity +
            "\nDATA EMITERII 15.01.2026\nTOTAL 123,45 RON";
        var fields = new Dictionary<string, OcrField>();
        if (candidateId != null) fields["cui"] = new("RO" + candidateId, 1, identity);
        var candidate = new OcrCandidate(Guid.NewGuid(), [1], fields, [], [], [new SourceRegion(1)]);
        var words = new List<OcrWord> { new("TOTAL 123,45 RON", TotalBox, .95m) };
        return new("PaddleOCR", "ReviewRequired", text,
            [new OcrPage(1, text, Words: words, BoundaryReview: boundary)], [candidate]);
    }

    static SupplierOcrLearning.Example[] Geometry() =>
        [new(Seller, Guid.NewGuid(), "amount", TotalBox), new(Seller, Guid.NewGuid(), "amount", TotalBox)];

    static List<OcrTextLearning.Example> TextExamples(OcrResult input, bool shared = false)
    {
        var line = OcrTextSelection.Lines(input, [new SourceRegion(1)]).Single(l => l.Text.StartsWith("TOTAL"));
        Assert.NotNull(line.Anchor);
        return [new(shared ? "" : Seller, "amount", shared ? "money:total:TOTAL" : line.Anchor!, 0, 1, shared)];
    }

    static T InMode<T>(string mode, Func<T> action)
    {
        var previous = Environment.GetEnvironmentVariable(Flag);
        try { Environment.SetEnvironmentVariable(Flag, mode); return action(); }
        finally { Environment.SetEnvironmentVariable(Flag, previous); }
    }

    static string Serialize(OcrResult result) => JsonSerializer.Serialize(result);
    static bool HasSupplier(OcrResult result) => result.Candidates.Any(c =>
        c.Fields.Values.Any(f => f.Source is "SupplierTemplate" or "SupplierTextTemplate"));

    static Type Gate => typeof(SupplierOcrLearning).Assembly.GetType("Decont.InvoiceLearningScope", throwOnError: true)!;
    static bool Eligible(OcrResult input) => (bool)Gate.GetMethod("Eligible",
        BindingFlags.NonPublic | BindingFlags.Static)!.Invoke(null, [input, input.Candidates[0]])!;
    static ExpenseData Expense(string type = "InvoiceWithCui", string cui = Seller) =>
        new("FIRMA FICTIVA", cui, "TEST-1", "2026-01-15", "RO", type,
            "TEST", "TEST", "Personal", null, "TEST", null, 123.45m, "RON", []);
    static bool Historical(OcrResult input, ExpenseData expense, IReadOnlyList<SourceRegion>? regions = null) =>
        (bool)Gate.GetMethod("HistoricalEligible", BindingFlags.NonPublic | BindingFlags.Static, null,
            [typeof(OcrResult), typeof(IReadOnlyList<SourceRegion>), typeof(ExpenseData)], null)!
            .Invoke(null, [input, regions ?? new[] { new SourceRegion(1) }, expense])!;

    [Fact]
    public void PositiveInvoiceRequiresPrintedSellerAndValidCui()
    {
        Assert.True(Rules.ValidCui(Seller));
        Assert.True(Eligible(Input()));
        Assert.True(Eligible(Input(printedSeller: "FURNIZOR: FIRMA FICTIVA\nCUI RO" + Seller)));
        Assert.False(Eligible(Input(printedSeller: "CLIENT CUI RO" + Seller)));
        Assert.False(Eligible(Input(printedSeller: "CUI RO" + Seller)));
        Assert.False(Eligible(Input(printedSeller: "CUI FURNIZOR RO" + Different)));
        Assert.False(Eligible(Input(candidateId: "0000000028")));
        Assert.False(Eligible(Input(candidateId: null)));
        Assert.False(Eligible(Input(boundary: true)));
        Assert.False(Eligible(Input(printedSeller: "CUI FURNIZOR RO" + Seller +
            "\nCUI FURNIZOR RO" + Different)));
    }

    [Theory]
    [InlineData("BON FISCAL NR 1")]
    [InlineData("SLIP POS")]
    [InlineData("INSTIINTARE DE PLATA")]
    [InlineData("ANEXA LA FACTURA")]
    [InlineData("BON NEFISCAL")]
    [InlineData("CONTRACT")]
    [InlineData("DOCUMENT NECUNOSCUT")]
    [InlineData("FACTURA NR TEST-1\nNU REPREZINTA O FACTURA FISCALA")]
    public void NonInvoiceNeverGetsSupplierHints(string heading)
    {
        var input = Input(heading);
        Assert.False(Eligible(input));
        Assert.False(HasSupplier(InMode("on", () => SupplierOcrLearning.Suggest(input, Geometry()))));
        Assert.False(HasSupplier(InMode("on", () => OcrTextLearning.Suggest(input, TextExamples(input)))));
    }

    [Fact]
    public void RetainedHistoryRequiresFinalInvoiceAndMatchingOriginalRegionAndCui()
    {
        var input = Input();
        Assert.True(Historical(input, Expense()));
        Assert.False(Historical(input, Expense("Receipt")));
        Assert.False(Historical(input, Expense(cui: Different)));
        Assert.False(Historical(Input("SLIP POS"), Expense()));
        Assert.False(Historical(Input(printedSeller: "CLIENT CUI RO" + Seller), Expense()));
        Assert.False(Historical(input, Expense(), [new SourceRegion(1, 0, 0, .5m, 1)]));
        Assert.False(Historical(input with { Candidates = [] }, Expense()));
        Assert.False(Historical(input with { Pages = [] }, Expense()));
        Assert.False(Historical(input, Expense() with { Country = "DE" }));
    }

    [Fact]
    public void RawExamplesCannotBypassHistoryGateEvenForAnInvoice()
    {
        var invoice = Input();
        Assert.True(HasSupplier(InMode("off", () => SupplierOcrLearning.Suggest(invoice, Geometry()))));
        Assert.True(HasSupplier(InMode("off", () => OcrTextLearning.Suggest(invoice, TextExamples(invoice)))));
        Assert.Equal(Serialize(invoice), Serialize(InMode("on", () => SupplierOcrLearning.Suggest(invoice, Geometry()))));
        Assert.Equal(Serialize(invoice), Serialize(InMode("on", () => OcrTextLearning.Suggest(invoice, TextExamples(invoice)))));
    }

    [Fact]
    public void CommonReceiptRulesRemainIndependentOfSupplierHistory()
    {
        var receipt = Input("BON FISCAL NR 1");
        var rules = TextExamples(receipt, shared: true);
        var legacy = InMode("off", () => OcrTextLearning.Suggest(receipt, rules));
        var strict = InMode("on", () => OcrTextLearning.Suggest(receipt, rules));
        Assert.Equal(Serialize(legacy), Serialize(strict));
        Assert.Equal("123.45", strict.Candidates[0].Fields["amount"].Value);
        Assert.Equal("ReceiptTextTemplate", strict.Candidates[0].Fields["amount"].Source);
        Assert.Equal("ReviewRequired", strict.Candidates[0].Fields["amount"].State);
    }

    [Fact]
    public void FilteredCoreAcceptsProvenInvoiceButRejectsOtherDocumentTypes()
    {
        // The DB path alone supplies proven history to the private core.
        // Reflection exercises application filtering without widening the API.
        var geo = typeof(SupplierOcrLearning).GetMethod("SuggestCore", BindingFlags.Static | BindingFlags.NonPublic)!;
        var txt = typeof(OcrTextLearning).GetMethod("SuggestCore", BindingFlags.Static | BindingFlags.NonPublic)!;
        var invoice = Input();
        var receipt = Input("BON FISCAL NR 1");
        var samples = Geometry();
        OcrResult Geo(OcrResult r) => (OcrResult)geo.Invoke(null, [r, samples, true])!;
        OcrResult Text(OcrResult r) => (OcrResult)txt.Invoke(null, [r, TextExamples(r), null, null, true])!;
        Assert.True(HasSupplier(Geo(invoice)));
        Assert.True(HasSupplier(Text(invoice)));
        Assert.False(HasSupplier(Geo(receipt)));
        Assert.False(HasSupplier(Text(receipt)));
        Assert.Equal("ReviewRequired", Geo(invoice).Candidates[0].Fields["amount"].State);
        Assert.Equal("123.45", Text(invoice).Candidates[0].Fields["amount"].Value);
    }

    [Fact]
    public void ShadowRetainsLegacyProposalsAndLogsOnlyFiniteCounts()
    {
        var input = Input();
        var geometry = Geometry();
        var text = TextExamples(input);
        var baselineGeometry = InMode("off", () => SupplierOcrLearning.Suggest(input, geometry));
        var baselineText = InMode("off", () => OcrTextLearning.Suggest(input, text));
        var previous = Console.Out;
        using var output = new StringWriter();
        Console.SetOut(output);
        try
        {
            Assert.Equal(Serialize(baselineGeometry), Serialize(InMode("shadow", () =>
                SupplierOcrLearning.Suggest(input, geometry))));
            Assert.Equal(Serialize(baselineText), Serialize(InMode("shadow", () =>
                OcrTextLearning.Suggest(input, text))));
            var events = output.ToString().Split('\n', StringSplitOptions.RemoveEmptyEntries)
                .Select(line => JsonSerializer.Deserialize<JsonElement>(line)).ToList();
            Assert.Equal(2, events.Count);
            Assert.All(events, e =>
            {
                Assert.Equal("ocr_invoice_learning", e.GetProperty("event").GetString());
                Assert.Equal("Invoice", e.GetProperty("kind").GetString());
                Assert.Equal(1, e.GetProperty("legacyProposals").GetInt32());
                Assert.Equal(1, e.GetProperty("suppressed").GetInt32());
            });
            Assert.DoesNotContain(Seller, output.ToString());
            Assert.DoesNotContain(Marker, output.ToString());
            Assert.DoesNotContain("123,45", output.ToString());
            output.GetStringBuilder().Clear();
            Assert.Equal(Serialize(baselineGeometry), Serialize(InMode("INVALID_SYNTHETIC_MODE", () =>
                SupplierOcrLearning.Suggest(input, geometry))));
            Assert.Contains("INVALID_INVOICE_LEARNING_MODE", output.ToString());
            Assert.DoesNotContain("INVALID_SYNTHETIC_MODE", output.ToString());
        }
        finally { Console.SetOut(previous); }
    }
}
