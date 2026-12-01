using Decont;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Decont.Tests;

public class ReceiptEntryAndTextLearningTests
{
    static Master Vat(List<Master> masters, int rate) => masters.Single(m => m.Kind == "vat" && Rules.Number(m, "rate") == rate);

    static ExpenseData Expense(decimal gross, List<TaxData> taxes) => new(
        "DEMO Market SRL (fictiv)", DemoData.SupplierCui, "DEMO-001", "2026-11-29", "RO",
        "Receipt", "DEMO-GENERAL", "Demo office supplies", "Personal", null,
        DemoData.Center, "DEMO-PROJECT", gross, "RON", taxes, true, true, CalculateVatBases: true);

    [Fact]
    public async Task PaidVatForNonRegisteredSupplierIsAFinanceWarning()
    {
        await using var f = new Factory();
        await f.Seed();
        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        var masters = DemoData.Masters();
        var data = Expense(121m, [new(Vat(masters,21).Id,100m,21m)]) with
        { Cui = "RO18546294", HasCompanyCui = true, SupplierVatRegistered = true };
        var line = new Line { Json = Serialization.Write(data) };
        var report = new Report { Lines = [line] };
        db.Audits.Add(new Audit { Entity=Rules.Cui(data.Cui), Action="SupplierExternallyChecked", Actor="test",
            After=Serialization.Write(new ExternalSupplierResult("Verified",true,"Registry name","ro","en","ANAF v9",DateOnly.Parse(data.Date),VatRegistered:false)) });
        await db.SaveChangesAsync();
        Assert.Contains(await SupplierValidation.ReviewWarnings(db,report), p=>p.Code=="supplier_registry_vat" && !p.Blocking);
    }

    [Fact]
    public void ReceiptParserSeparatesCompanyCuiFromSupplierCui()
    {
        const string company = "9000000046";
        var text = "DEMO MARKET\nBON FISCAL NR 100\nCUI " + DemoData.SupplierCui + "\n15.10.2026\nTOTAL 121,00 RON";
        var without = Assert.Single(ReceiptParser.Parse([new OcrPage(1, text)], company).Candidates);
        Assert.Equal("false", without.Fields["hasCompanyCui"].Value);
        Assert.Equal(DemoData.SupplierCui, without.Fields["cui"].Value);
        var with = Assert.Single(ReceiptParser.Parse([new OcrPage(1, text + "\nCLIENT VAT ID RO" + company)], company).Candidates);
        Assert.Equal("true", with.Fields["hasCompanyCui"].Value);
        Assert.Equal(DemoData.SupplierCui, with.Fields["cui"].Value);
    }

    [Theory]
    [InlineData("R018546294", "RO18546294")]
    [InlineData("r0 18546294", "RO18546294")]
    [InlineData("R0 1", "RO1")]
    [InlineData("R0 123456789012345", "RO123456789012345")]
    [InlineData("R0 000123", "RO000123")]
    [InlineData("000123", "000123")]
    [InlineData("RO12O34", null)]
    [InlineData("R0", null)]
    [InlineData("R0 12A", null)]
    [InlineData("R0 12 34", null)]
    public void OcrPrefixRepairNeverChangesFiscalDigits(string raw, string? expected)
    {
        Assert.Equal(expected, Rules.OcrReceiptCui(raw));
        Assert.Equal(expected, OcrTextSelection.NormalizeCorrection("cui", raw));
        if (expected != null)
        {
            Assert.Equal(new[] { expected }, OcrTextSelection.Values("cui", "CUI: " + raw));
            Assert.Equal(expected, OcrFieldSelection.Extract("cui", "CUI: " + raw));
        }
    }

    [Fact]
    public void ReceiptParserCorrectsR0AndPreservesRawEvidence()
    {
        const string company = "9000000046";
        const string raw = "CUI R0 18546294";
        var text = "DEMO MARKET\nBON FISCAL NR 100\n" + raw +
            "\nCLIENT VAT ID R0" + company + "\n15.10.2026\nTOTAL 121,00 RON";
        var result = ReceiptParser.Parse([new OcrPage(1, text)], company);
        var candidate = Assert.Single(result.Candidates);
        Assert.Equal("RO18546294", candidate.Fields["cui"].Value);
        Assert.Equal(raw, candidate.Fields["cui"].RawValue);
        Assert.Contains(raw, result.Pages[0].Text);
        Assert.Equal("true", candidate.Fields["hasCompanyCui"].Value);
        Assert.Equal(new[] { company }, OcrTextSelection.Values("hasCompanyCui", "CLIENT VAT ID R0" + company));
        Assert.False(Rules.ValidReceiptCui("R0 18546294")); // strict non-OCR validation remains unchanged
    }

    [Fact]
    public void CompanyCuiCanBeSelectedButMustNotTeachTaxClassification()
    {
        Assert.Contains("hasCompanyCui", OcrTextSelection.Fields);
        Assert.Equal(new[] { "9000000046" }, OcrTextSelection.Values("hasCompanyCui", "CLIENT VAT ID RO9000000046"));
        Assert.Null(OcrTextSelection.NormalizeCorrection("hasCompanyCui", "true"));
        Assert.False(OcrTextSelection.Learnable("hasCompanyCui"));
        Assert.DoesNotContain("description", OcrTextSelection.Fields);
        Assert.Empty(OcrTextSelection.Values("description", "DESCRIPTION: motorina"));
        Assert.Null(OcrTextSelection.NormalizeCorrection("description", "motorina"));
        Assert.Empty(OcrTextSelection.Values("currency", "TOTAL 121,00"));
        Assert.Equal("RON", OcrTextSelection.NormalizeCorrection("currency", "RON"));
    }

    [Fact]
    public void UnprefixedSupplierNeedsConfirmationWithoutVatAndPreservesCompanyCui()
    {
        var masters = DemoData.Masters();
        var original = Expense(121m, [new(Vat(masters, 21).Id, 100m, 21m)]);
        var d = original with { Cui = "123456789012345", SupplierVatRegistered = false, SupplierConfirmed = false, Taxes = [] };
        Assert.True(Rules.ValidReceiptCui(d.Cui));
        Assert.False(Rules.ValidCui(d.Cui)); // registry checksum remains separate
        Assert.True(Rules.DomesticCompanyCui(d));
        Assert.False(Rules.DomesticVat(d));
        var fields = Rules.FieldStates(d, masters);
        Assert.Equal("REQUIRED", fields["cui"]);
        Assert.Equal("REQUIRED", fields["supplier"]);
        Assert.Equal("NOT_APPLICABLE", fields["taxes"]);
        var line = new Line { Json = Serialization.Write(d), EstimatedRon = 121m };
        var report = new Report { Lines = [line], State = States.Draft };
        Assert.Contains(Rules.Validate(report, masters), x => x.Code == "supplier_vat_confirmation" && x.Blocking);
        line.Json = Serialization.Write(d with { SupplierConfirmed = true });
        Assert.DoesNotContain(Rules.Validate(report, masters), x => x.Code is "supplier_vat_confirmation" or "supplier_confirmation" or "vat_missing" or "cui");
        Assert.Empty(ReceiptVatEntry.Calculate(d with { CalculateVatBases = true }, masters, new()).Taxes);
        Assert.True(Rules.DomesticVat(original)); // backward-compatible legacy receipt
        Assert.Equal(new[] { "RO123456789012345" }, OcrTextSelection.Values("cui", "CUI RO 123456789012345"));
        Assert.Equal(new[] { "1" }, OcrTextSelection.Values("cui", "CIF 1"));
        Assert.Equal(new[] { "RO123456789012345" }, OcrTextSelection.Values("cui", "CUI:RO 123456789012345"));
        Assert.Equal(new[] { "1" }, OcrTextSelection.Values("cui", "CUI:1"));
        Assert.Empty(OcrTextSelection.Values("cui", "ORA 12:30"));
        Assert.Empty(OcrTextSelection.Values("cui", "TOTAL 12.50 RON"));
    }

    [Fact]
    public void CompanyCuiDeterminesWhichFieldsAreRequired()
    {
        var masters = DemoData.Masters();
        var withCui = Expense(121m, [new(Vat(masters, 21).Id, 100m, 21m)]);
        var withoutCui = withCui with { HasCompanyCui = false, Supplier = "", Cui = null, Invoice = "" };
        var withoutFields = Rules.FieldStates(withoutCui, masters);
        var withFields = Rules.FieldStates(withCui, masters);
        foreach (var key in new[] { "supplier", "cui", "taxes" })
        {
            Assert.Equal("REQUIRED", withFields[key]);
            Assert.Equal("NOT_APPLICABLE", withoutFields[key]);
        }
        Assert.Equal("REQUIRED", withFields["invoice"]);
        Assert.Equal("OPTIONAL", withoutFields["invoice"]);
        foreach (var key in new[] { "amount", "date", "currency", "description", "category", "costCenter" })
            Assert.Equal("REQUIRED", withoutFields[key]);
        Assert.Empty(ReceiptVatEntry.Calculate(withoutCui, masters, new()).Taxes);
    }

    [Fact]
    public void ServerReconstructsBothBasesAndChecksGross()
    {
        var masters = DemoData.Masters();
        var input = Expense(232m, [new(Vat(masters, 11).Id, 999m, 11m), new(Vat(masters, 21).Id, 1m, 21m)]);
        var result = ReceiptVatEntry.Calculate(input, masters, new());
        Assert.False(result.CalculateVatBases);
        Assert.All(result.Taxes, t => Assert.Equal(100m, t.Base));
        Assert.Equal(232m, Rules.TaxTotal(result));
        var mismatched = new Line { Json = Serialization.Write(result with { Amount = 260m }), EstimatedRon = 260m };
        Assert.Contains(Rules.VatIssues(mismatched, masters), p => p.Blocking && p.Code == "vat_total");
    }

    [Fact]
    public void DraftCanRoundTripUnmappedPrintedRateWithoutInventingAnAccountingCode()
    {
        var masters = DemoData.Masters();
        var draft = Expense(121m, [new(Guid.Empty, 100m, 21m, PrintedRate: 21m)]);
        var restored = Serialization.Read<ExpenseData>(Serialization.Write(draft));
        var row = Assert.Single(restored.Taxes);
        Assert.Equal(Guid.Empty, row.RateId);
        Assert.Equal(21m, row.PrintedRate);
        Assert.Equal(21m, row.Vat);
        Assert.Equal(100m, row.Base);
        var result = ReceiptVatEntry.Calculate(restored, masters, new());
        Assert.False(result.CalculateVatBases);
        Assert.Equal(21m, Assert.Single(result.Taxes).PrintedRate);
        Assert.Equal(100m, Assert.Single(result.Taxes).Base);
        var line = new Line { Json = Serialization.Write(result), EstimatedRon = 121m };
        var issues = Rules.VatIssues(line, masters);
        Assert.Contains(issues, p => p.Blocking && p.Code == "vat_mapping");
        Assert.DoesNotContain(issues, p => p.Blocking && p.Code != "vat_mapping");
        var report = new Report { Lines = [line], State = States.Draft };
        Assert.DoesNotContain(Rules.Validate(report, masters), p => p.Code == "vat_mapping");
        report.State = States.Manager;
        Assert.DoesNotContain(Rules.Validate(report, masters), p => p.Code == "vat_mapping");
        report.State = States.Reapproval;
        Assert.DoesNotContain(Rules.Validate(report, masters), p => p.Code == "vat_mapping");
        report.State = States.Finance;
        Assert.Contains(Rules.Validate(report, masters), p => p.Code == "vat_mapping" && p.Blocking);
        report.State = States.Draft;
        Assert.Contains(Rules.Validate(report, masters, erp: true), p => p.Code == "vat_mapping" && p.Blocking);
        var mismatched = new Line { Json = Serialization.Write(result with { Amount = 130m }), EstimatedRon = 130m };
        Assert.Contains(Rules.VatIssues(mismatched, masters), p => p.Code == "vat_total" && p.Blocking);
        var resolved = ReceiptVatEntry.Calculate(Expense(121m,
            [new(Vat(masters, 21).Id, 0m, 21m, PrintedRate: 21m)]), masters, new());
        Assert.Null(Assert.Single(resolved.Taxes).PrintedRate);
        Assert.DoesNotContain(Rules.VatIssues(new Line { Json = Serialization.Write(resolved), EstimatedRon = 121m }, masters),
            p => p.Code == "vat_mapping");
        Assert.Throws<DomainException>(() => ReceiptVatEntry.Calculate(
            Expense(121m, [new(Guid.Empty, 0m, 21m, PrintedRate: 19m)]), masters, new()));
        Assert.Throws<DomainException>(() => ReceiptVatEntry.Calculate(
            Expense(121m, [new(Guid.NewGuid(), 0m, 21m, PrintedRate: 21m)]), masters, new()));
    }

    [Fact]
    public void ZeroRateRequiresExplicitConfirmationAndCannotMaskNegativeResidual()
    {
        var masters = DemoData.Masters();
        var taxes = new List<TaxData> { new(Vat(masters, 21).Id, 0m, 21m), new(Vat(masters, 0).Id, 0m, 0m) };
        Assert.Throws<DomainException>(() => ReceiptVatEntry.Calculate(Expense(171m, taxes), masters, new()));
        taxes[1] = taxes[1] with { State = VatEvidenceState.ExplicitZero };
        var calculated = ReceiptVatEntry.Calculate(Expense(171m, taxes), masters, new());
        Assert.Equal(50m, calculated.Taxes.Single(t => t.RateId == Vat(masters, 0).Id).Base);
        Assert.Throws<DomainException>(() => ReceiptVatEntry.Calculate(Expense(100m, taxes), masters, new()));
    }

    static OcrResult TextReceipt(string cui, string total, string vat, bool parsedCui = true, bool repeated = false)
    {
        var fields = new Dictionary<string, OcrField> { ["amount"] = new("99.00", 1, "wrong parser amount") };
        if (parsedCui) fields["cui"] = new(cui, 1, "CUI " + cui);
        var text = "DEMO MARKET\nCUI " + cui + "\nTOTAL " + total + " RON\nTVA 21% 100,00 " + vat;
        if (repeated) text += "\nTOTAL 900,00 RON";
        return new("PaddleOCR", "ReviewRequired", text, [new OcrPage(1, text)],
            [new OcrCandidate(Guid.NewGuid(), [1], fields, [], [])]);
    }

    [Theory]
    [InlineData("amount", "121,5", "121.50")]
    [InlineData("amount", "1 234,50", "1234.50")]
    [InlineData("amount", "121", "121.00")]
    [InlineData("taxVat:21", "-21,00", "-21.00")]
    [InlineData("amount", "TOTAL 121,00", null)]
    [InlineData("amount", "121,005", null)]
    [InlineData("amount", "1.234,50", null)]
    [InlineData("date", "1/2/2026", "2026-02-01")]
    [InlineData("date", "31.02.2026", null)]
    [InlineData("currency", "lei", "RON")]
    [InlineData("currency", "X1Y", null)]
    [InlineData("cui", "RO18546294", "RO18546294")]
    [InlineData("cui", "RO18546295", "RO18546295")]
    [InlineData("cui", "RO 1", "RO1")]
    [InlineData("cui", "ro 123456789012345", "RO123456789012345")]
    [InlineData("cui", "123456789012345", "123456789012345")]
    [InlineData("cui", "RO 12A", null)]
    [InlineData("cui", "12 34", null)]
    [InlineData("cui", "RO", null)]
    [InlineData("invoice", "AB 012/26", "AB 012/26")]
    [InlineData("supplier", "  DEMO Market SRL ", "DEMO Market SRL")]
    public void ManualOcrCorrectionValidatesWholeValue(string field, string input, string? expected)
        => Assert.Equal(expected, OcrTextSelection.NormalizeCorrection(field, input));

    [Theory]
    [InlineData("DATA: 1.2.2026 12:45", "2026-02-01")]
    [InlineData("Data 01 / 02 / 2026 Ora 10:30", "2026-02-01")]
    [InlineData("DATE 2026-2-1", "2026-02-01")]
    [InlineData("DATA: 01.02.26", "2026-02-01")]
    [InlineData("01-02-2026", "2026-02-01")]
    [InlineData("2026/02/01", "2026-02-01")]
    public void OcrDateCanBeChosenDirectlyInCommonPrintedFormats(string input, string expected)
        => Assert.Equal(expected, Assert.Single(OcrTextSelection.Values("date", input)));

    [Fact]
    public void InvalidDatesAndTimeOnlyAreNotOfferedAsDateValues()
    {
        Assert.Empty(OcrTextSelection.Values("date", "DATA 31.02.2026"));
        Assert.Empty(OcrTextSelection.Values("date", "ORA 12:30:45"));
        Assert.Empty(OcrTextSelection.Values("date", "DATA 2026-13-01"));
        Assert.Equal(new[] { "2026-02-01", "2026-02-02" },
            OcrTextSelection.Values("date", "01.02.2026 - 02.02.2026"));
    }

    [Fact]
    public void TextSelectionLearnsFreshValuesEvenWhenParserWasWrong()
    {
        var old = TextReceipt(DemoData.SupplierCui, "121,00", "21,00");
        var lines = OcrTextSelection.Lines(old, [new SourceRegion(1)]);
        var total = lines.Single(l => l.Text.StartsWith("TOTAL"));
        var vat = lines.Single(l => l.Text.StartsWith("TVA"));
        Assert.Equal(new[] { "100.00", "21.00" }, OcrTextSelection.Values("taxVat:21", vat.Text));
        var examples = new OcrTextLearning.Example[]
        {
            new(DemoData.SupplierCui, "amount", total.Anchor!, 0, 1),
            new(DemoData.SupplierCui, "taxVat:21", vat.Anchor!, 1, 2),
        };
        var result = OcrTextLearning.Suggest(TextReceipt(DemoData.SupplierCui, "242,00", "42,00"), examples);
        Assert.Equal("242.00", result.Candidates[0].Fields["amount"].Value);
        Assert.Equal("42.00", result.Candidates[0].Fields["taxVat:21"].Value);
        Assert.Equal("SupplierTextTemplate", result.Candidates[0].Fields["amount"].Source);
        Assert.Equal("ReviewRequired", result.Candidates[0].Fields["amount"].State);
        Assert.Equal("99.00", OcrTextLearning.Suggest(TextReceipt("9000000020", "242,00", "42,00"), examples).Candidates[0].Fields["amount"].Value);
        Assert.Equal("99.00", OcrTextLearning.Suggest(TextReceipt(DemoData.SupplierCui, "242,00", "42,00", repeated: true), examples).Candidates[0].Fields["amount"].Value);
        Assert.Empty(OcrTextSelection.Lines(old, [new SourceRegion(1, 0, 0, .5m, 1)]));
    }

    [Fact]
    public void ConfirmedReceiptLearnsLabelAndColumnNotPreviousAmountOrRate()
    {
        var masters = DemoData.Masters();
        var vendor = "RO" + DemoData.SupplierCui;
        var original = TextReceipt(vendor, "121,00", "21,00");
        var text = "DEMO MARKET\nCUI " + vendor + "\nTOTAL: 121,00 RON\nTVA A 21.00 21,00\nTVA B 11.00 11,00";
        original = original with { Text = text, Pages = [new OcrPage(1, text)] };
        var expense = Expense(121m, [new(Vat(masters, 21).Id, 100m, 21m)]) with { Cui = vendor };
        var examples = OcrTextLearning.ConfirmedExamples(original, [new SourceRegion(1)], expense, masters);
        Assert.Contains(examples, e => e.Field == "amount");
        Assert.Contains(examples, e => e.Field == "taxVat:21" && e.ValueIndex == 0 && e.ValueCount == 1);
        var freshText = "DEMO MARKET\nCUI R0" + DemoData.SupplierCui + "\nTVA B 11.00 99,00\nOTHER LINE\nTVA A 21.00 210,00\nTOTAL   1 210.00 RON";
        var fresh = TextReceipt(vendor, "1210,00", "210,00") with { Text = freshText, Pages = [new OcrPage(1, freshText)] };
        var fields = OcrTextLearning.Suggest(fresh, examples).Candidates[0].Fields;
        Assert.Equal("1210.00", fields["amount"].Value);
        Assert.Equal("210.00", fields["taxVat:21"].Value);
        Assert.Equal("SupplierTextTemplate", fields["amount"].Source);
        var ambiguousText = freshText + "\nTOTAL 900,00 RON";
        var ambiguous = fresh with { Text = ambiguousText, Pages = [new OcrPage(1, ambiguousText)] };
        Assert.Equal("99.00", OcrTextLearning.Suggest(ambiguous, examples).Candidates[0].Fields["amount"].Value);
        var wrong = freshText.Replace("TVA A 21.00", "TVA A 11.00");
        Assert.DoesNotContain("taxVat:21", OcrTextLearning.Suggest(fresh with { Text = wrong, Pages = [new OcrPage(1, wrong)] }, examples).Candidates[0].Fields.Keys);
        Assert.Empty(OcrTextLearning.ConfirmedExamples(original, [new SourceRegion(1, 0, 0, .5m, 1)], expense, masters));
        Assert.DoesNotContain(OcrTextLearning.ConfirmedExamples(original, [new SourceRegion(1)], expense with { Amount = 999m }, masters), e => e.Field == "amount");
    }

    [Fact]
    public void FiscalReceiptAnchorsTransferAcrossSuppliersAndDoNotRememberValues()
    {
        var masters = DemoData.Masters();
        var sourceText = "BON FISCAL NR 00125\nCUI RO" + DemoData.SupplierCui
            + "\nDATA: 01/02/2026\nTOTAL 121,00\nTVA A 21.00 21,00\nMONEDA RON";
        var original = TextReceipt(DemoData.SupplierCui, "121,00", "21,00") with
            { Text = sourceText, Pages = [new OcrPage(1, sourceText)] };
        var expense = Expense(121m, [new(Vat(masters, 21).Id, 100m, 21m)])
            with { Invoice = "00125", Date = "2026-02-01" };
        var rules = OcrTextLearning.ConfirmedExamples(original, [new SourceRegion(1)], expense, masters);
        Assert.Contains(rules, e => e.Field == "amount");
        Assert.Contains(rules, e => e.Field == "cui");
        Assert.All(rules, e => { Assert.True(e.SharedReceipt); Assert.Equal("", e.Cui); });
        Assert.DoesNotContain(rules, e => e.Anchor.Contains("00125") || e.Anchor.Contains("121,00"));
        var newText = "BON FISCAL NR 00999\nCUI 9000000020\nDATA: 03/04/2026\nOTHER LINE\nTOTAL 242,00\nTVA A 21.00 42,00\nMONEDA EUR";
        var fresh = TextReceipt("9000000020", "242,00", "42,00", parsedCui: false) with
            { Text = newText, Pages = [new OcrPage(1, newText)] };
        var fields = OcrTextLearning.Suggest(fresh, rules).Candidates[0].Fields;
        Assert.Equal("242.00", fields["amount"].Value);
        Assert.Equal("42.00", fields["taxVat:21"].Value);
        Assert.Equal("00999", fields["invoice"].Value);
        Assert.Equal("2026-04-03", fields["date"].Value);
        Assert.Equal("EUR", fields["currency"].Value);
        Assert.Equal("ReceiptTextTemplate", fields["amount"].Source);
        Assert.All(fields.Values, f => Assert.Equal("ReviewRequired", f.State));
        var invoiceText = newText.Replace("BON FISCAL", "FACTURA");
        var invoice = fresh with { Text = invoiceText, Pages = [new OcrPage(1, invoiceText)] };
        Assert.Equal("99.00", OcrTextLearning.Suggest(invoice, rules).Candidates[0].Fields["amount"].Value);
        var conflicting = newText + "\nDATA: 04/03/2026\nTOTAL 999,00";
        var ambiguous = fresh with { Text = conflicting, Pages = [new OcrPage(1, conflicting)] };
        var ambiguousFields = OcrTextLearning.Suggest(ambiguous, rules).Candidates[0].Fields;
        Assert.Equal("99.00", ambiguousFields["amount"].Value);
        Assert.DoesNotContain("date", ambiguousFields.Keys);
    }

    [Fact]
    public void SharedFiscalAnchorsUseFreshIdentityDescriptionAndNextLine()
    {
        var masters = DemoData.Masters();
        var originalText = "BON FISCAL NR 001\nFURNIZOR: Alpha SRL\nCUI FURNIZOR: RO" + DemoData.SupplierCui
            + "\nDESCRIERE: Papetarie\nTOTAL\n121,00\nTVA A 21.00 100,00 21,00";
        var old = TextReceipt(DemoData.SupplierCui, "121,00", "21,00") with
            { Text = originalText, Pages = [new OcrPage(1, originalText)] };
        var expense = Expense(121m, [new(Vat(masters, 21).Id, 100m, 21m)])
            with { Invoice = "001", Supplier = "Alpha SRL", Description = "Papetarie" };
        var examples = OcrTextLearning.ConfirmedExamples(old, [new SourceRegion(1)], expense, masters);
        Assert.Contains(examples, e => e.Field == "taxBase:21");
        Assert.Contains(examples, e => e.Field == "supplier");
        Assert.Contains(examples, e => e.Field == "description");
        Assert.Contains(examples, e => e.Field == "amount" && e.Anchor.StartsWith("next:"));
        var next = "BON FISCAL NR 002\nFURNIZOR: Beta SRL\nCUI FURNIZOR: RO9000000020"
            + "\nDESCRIERE: Combustibil\nTOTAL\n242,00\nTVA A 21.00 200,00 42,00";
        var fresh = TextReceipt("9000000020", "242,00", "42,00", parsedCui: false) with
            { Text = next, Pages = [new OcrPage(1, next)] };
        var fields = OcrTextLearning.Suggest(fresh, examples).Candidates[0].Fields;
        Assert.Equal("Beta SRL", fields["supplier"].Value);
        Assert.Equal("Combustibil", fields["description"].Value);
        Assert.Equal("RO9000000020", fields["cui"].Value);
        Assert.Equal("242.00", fields["amount"].Value);
        Assert.Equal("200.00", fields["taxBase:21"].Value);
        Assert.Equal("42.00", fields["taxVat:21"].Value);
        Assert.DoesNotContain("cui", OcrTextLearning.Suggest(fresh, examples, companyIds: new HashSet<string> { "9000000020" }).Candidates[0].Fields.Keys);
    }

    [Fact]
    public void NewLabelsLearnFromTwoDistinctHumanConfirmedDocumentsNotRepeatedUploads()
    {
        var masters = DemoData.Masters();
        OcrResult Source(string amount)
        {
            var text = "BON FISCAL\nSUMA ACHITATA: " + amount;
            return TextReceipt("", amount, "0", parsedCui: false) with { Text = text, Pages = [new OcrPage(1, text)] };
        }
        var bundle = Guid.NewGuid();
        List<OcrTextLearning.Example> Teach(string amount, decimal verified, Guid id)
        {
            var evidence = new Dictionary<string, OcrField> {
                ["amount"] = new(verified.ToString("0.00", System.Globalization.CultureInfo.InvariantCulture), 1,
                    "SUMA ACHITATA: " + amount, Source: "HumanTextSelected")
            };
            return OcrTextLearning.ConfirmedExamples(Source(amount), [new SourceRegion(1)],
                Expense(verified, []) with { Cui = null }, masters, evidence, id);
        }
        var first = Teach("121,00", 121m, bundle);
        Assert.Contains(first, e => e.Anchor == "learned:amount:SUMA ACHITATA");
        Assert.Equal("99.00", OcrTextLearning.Suggest(Source("363,00"), first.Concat(first).ToList()).Candidates[0].Fields["amount"].Value);
        var both = first.Concat(Teach("242,00", 242m, Guid.NewGuid())).ToList();
        Assert.Equal("363.00", OcrTextLearning.Suggest(Source("363,00"), both).Candidates[0].Fields["amount"].Value);
        var conflict = Source("363,00");
        var text = conflict.Text + "\nSUMA ACHITATA: 999,00";
        Assert.Equal("99.00", OcrTextLearning.Suggest(conflict with { Text = text, Pages = [new OcrPage(1, text)] }, both).Candidates[0].Fields["amount"].Value);
        Assert.DoesNotContain(first, e => e.Anchor.Contains("121"));
    }

    [Theory]
    [InlineData("01/02/2026", "2026-02-01")]
    [InlineData("3-4-2026", "2026-04-03")]
    [InlineData("01 . 02 . 26", "2026-02-01")]
    [InlineData("2026-02-01", "2026-02-01")]
    public void RomanianFiscalReceiptDateUsesDayMonthYear(string printed, string expected)
    {
        var text = "BON FISCAL NR 123\nDATA: " + printed + "\nTOTAL 121,00 RON";
        var candidate = Assert.Single(ReceiptParser.Parse([new OcrPage(1, text)], "9000000046").Candidates);
        Assert.Equal(expected, candidate.Fields["date"].Value);
        Assert.Equal(expected, OcrFieldSelection.Extract("date", "DATA " + printed));
        Assert.DoesNotContain(candidate.Warnings, w => w.StartsWith("DATE_AMBIGUOUS"));
    }

    [Fact]
    public void FinanceDateFormattingNeverReinterpretsDayAndMonth()
    {
        Assert.Equal("2026-02-01", Posting.FormatDocumentDate("2026-02-01", ""));
        Assert.Equal("01/02/2026", Posting.FormatDocumentDate("2026-02-01", "dd/MM/yyyy"));
        Assert.Equal("02/01/2026", Posting.FormatDocumentDate("2026-02-01", "MM/dd/yyyy"));
        Assert.Throws<DomainException>(() => Posting.FormatDocumentDate("2026-02-01", "mm/DD/YYYY"));
    }

    [Fact]
    public void TillVatLabelWithClassAndDecimalRateDoesNotReadRateAsTaxAmount()
    {
        var text = "DEMO MARKET\nBON FISCAL NR 100\nCUI RO" + DemoData.SupplierCui + "\n15.10.2026\nTOTAL 121,00 RON\nTVA A 21.00 21,00";
        var candidate = Assert.Single(ReceiptParser.Parse([new OcrPage(1, text)], "9000000046").Candidates);
        var tax = Assert.Single(candidate.Taxes);
        Assert.Equal(21m, tax.Rate);
        Assert.Equal(21m, tax.Vat);
        Assert.Equal(100m, tax.Base);
        Assert.False(OcrTextSelection.VatLabel("TVA 21,00").Success);
    }

    [Fact]
    public void ReceiptAnchorsSeparatePrintedRatesFromPaidAmounts()
    {
        Assert.Equal(new[]{"42.00"},OcrTextSelection.Values("taxVat:21","TVA A 21.00% 42,00"));
        Assert.Equal(new[]{"11.00"},OcrTextSelection.Values("taxVat:11","TVA B11.00% 11,00"));
        Assert.Empty(OcrTextSelection.Values("taxVat:11","TVA B 5.00% 5,00"));
        Assert.Equal(new[]{"0.00"},OcrTextSelection.Values("taxVat:0","TVA C 0.00% 0,00"));
        Assert.Null(OcrFieldSelection.Extract("taxVat:11","TVA B 5.00% 5,00"));
        var source="BON FISCAL NR 100\nCIF: RO18546294\nTOTAL\n121,00 RON\nTVA A 21.00% 21,00";
        var receipt=Assert.Single(ReceiptParser.Parse([new OcrPage(1,source)],"9000000046").Candidates);
        Assert.Equal("121.00",receipt.Fields["amount"].Value);
        Assert.Equal("RO18546294",receipt.Fields["cui"].Value);
        Assert.Equal(21m,Assert.Single(receipt.Taxes).Vat);
    }

    [Fact]
    public void DemoVatMappingsFillOnlyUncoveredPeriods()
    {
        var existing = DemoData.Masters().Where(m => m.Kind == "vat").ToList();
        var retired = existing.Single(m => Rules.Number(m, "rate") == 11);
        retired.To = new DateOnly(2026, 9, 30);
        var future = existing.Single(m => Rules.Number(m, "rate") == 21);
        future.From = new DateOnly(2027, 1, 1);
        var inactive = existing.Single(m => Rules.Number(m, "rate") == 0);
        inactive.Active = false;
        var gaps = DemoData.MissingVatMappings(existing);
        Assert.Equal(3, gaps.Count);
        Assert.Equal(new DateOnly(2026, 10, 1), gaps.Single(m => Rules.Number(m, "rate") == 11).From);
        Assert.Equal(new DateOnly(2026, 12, 31), gaps.Single(m => Rules.Number(m, "rate") == 21).To);
        Assert.Equal(3, gaps.Select(m => m.Code).Distinct().Count());
        Assert.All(gaps, m =>
        {
            Assert.DoesNotContain(existing, old => old.Code == m.Code);
            Assert.StartsWith("DEMO-", Rules.Text(m, "salesTaxGroup"));
            Assert.StartsWith("DEMO-", Rules.Text(m, "itemTaxGroup"));
            Assert.NotEmpty(Rules.Text(m, "deductible50Code"));
            Assert.NotEmpty(Rules.Text(m, "nonDeductible50Code"));
        });
        var combined = existing.Concat(gaps).ToList();
        foreach (var date in new[] { new DateOnly(2025, 8, 1), new DateOnly(2026, 10, 1), new DateOnly(2027, 1, 1) })
            foreach (var rate in new[] { 0, 11, 21 })
                Assert.Single(combined.Where(m => Rules.Number(m, "rate") == rate && Rules.Effective(m, date)));
        Assert.Empty(DemoData.MissingVatMappings(combined));
        Assert.False(inactive.Active);
        Assert.Equal(new DateOnly(2026, 9, 30), retired.To);
        Assert.Equal(new DateOnly(2027, 1, 1), future.From);
        Assert.DoesNotContain(gaps, m => m.From < new DateOnly(2025, 8, 1));
    }

    [Fact]
    public void DemoReceiptMastersUpgradeHistoricalCoverageWithoutChangingExistingConfiguration()
    {
        var existing = DemoData.Masters();
        var oldDate = new DateOnly(2025, 8, 1);
        var oldCenter = existing.Single(m => m.Kind == "costCenters" && m.Code == DemoData.Center);
        var oldCategory = existing.Single(m => m.Kind == "expenseTypes" && m.Code == "DEMO-GENERAL");
        var oldSupplier = existing.Single(m => m.Kind == "suppliers" && m.Code == DemoData.SupplierCui);
        foreach (var row in new[] { oldCenter, oldCategory, oldSupplier }) row.From = oldDate;
        var retired = existing.Single(m => m.Kind == "costCenters" && m.Code == "DEMO-SALES");
        retired.From = oldDate;
        retired.Active = false;
        var custom = existing.Single(m => m.Kind == "expenseTypes" && m.Code == "DEMO-FUEL");
        custom.From = oldDate;
        custom.NameRo = "Custom category";
        var missing = DemoData.MissingReceiptMasters(existing);
        Assert.Equal(3, missing.Count);
        foreach (var row in missing)
        {
            Assert.Equal(DemoData.ReceiptMasterFrom, row.From);
            Assert.Equal(oldDate.AddDays(-1), row.To);
            Assert.DoesNotContain(existing, m => m.Id == row.Id);
        }
        var combined = existing.Concat(missing).ToList();
        foreach (var date in new[] { new DateOnly(2019, 1, 1), oldDate, new DateOnly(2026, 12, 1) })
            foreach (var row in new[] { oldCenter, oldCategory, oldSupplier })
                Assert.Single(combined.Where(m => m.Kind == row.Kind && m.Code == row.Code && Rules.Effective(m, date)));
        Assert.Empty(DemoData.MissingReceiptMasters(combined));
        Assert.False(retired.Active);
        Assert.Equal(oldDate, oldCenter.From);
        Assert.Equal("Custom category", custom.NameRo);
        Assert.All(existing.Where(m => m.Kind == "vat"), m => Assert.Equal(oldDate, m.From));
    }

    [Fact]
    public async Task DemoSeedIsIdempotentAndSupportsCompleteReceiptValidationAndPosting()
    {
        await using var f = new Factory();
        await f.Seed();
        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<User>>();
        await DemoData.Seed(db, users, "Local-demo-Test1!");
        var masterCount = await db.Masters.CountAsync();
        var userCount = await db.Users.CountAsync();
        var employee = (await users.FindByNameAsync("demo_employee"))!;
        var manager = (await users.FindByNameAsync("demo_manager"))!;
        var hash = employee.PasswordHash;
        await DemoData.Seed(db, users, "Changed-demo-Test2!");
        Assert.Equal(masterCount, await db.Masters.CountAsync());
        Assert.Equal(userCount, await db.Users.CountAsync());
        Assert.Equal(hash, (await users.FindByNameAsync("demo_employee"))!.PasswordHash);
        Assert.True(await users.IsInRoleAsync(employee, "Employee"));
        Assert.True(await users.IsInRoleAsync(manager, "Manager"));
        Assert.True(Rules.ValidCui(DemoData.SupplierCui));
        Assert.True(Rules.ValidCui(DemoData.NonVatSupplierCui));
        var masters = await db.Masters.ToListAsync();
        foreach (var day in new[] { new DateOnly(2019, 1, 1), DateOnly.FromDateTime(DateTime.UtcNow) })
        {
            Assert.Contains(masters, m => m.Kind == "expenseTypes" && m.Code == "DEMO-GENERAL" && Rules.Effective(m, day));
            Assert.Contains(masters, m => m.Kind == "costCenters" && m.Code == DemoData.Center && Rules.Effective(m, day));
            Assert.Contains(masters, m => m.Kind == "suppliers" && m.Code == DemoData.SupplierCui && Rules.Effective(m, day));
            Assert.Contains(masters, m => m.Kind == "suppliers" && m.Code == DemoData.NonVatSupplierCui && Rules.Effective(m, day));
        }
        var data = ReceiptVatEntry.Calculate(Expense(121m, [new(Vat(masters, 21).Id, 0m, 21m)]), masters, new());
        var line = new Line { Json = Serialization.Write(data), EstimatedRon = 121m, Evidence = [new Evidence { Scan = "Clean" }] };
        var report = new Report { EmployeeId = employee.Id, EmployeeWorker = employee.Worker, ManagerId = manager.Id,
            Purpose = "Local demo", CostCenter = DemoData.Center, Payment = "Personal", Lines = [line] };
        var routing = await CostCenterRouting.Preview(db, report);
        Assert.True(routing.Ready, routing.MessageEn);
        Assert.Equal(manager.Id, routing.ManagerId);
        Assert.DoesNotContain(Rules.Validate(report, masters, erp: true), p => p.Blocking);
        var posting = new Posting().Build(report, employee, masters);
        Assert.NotEmpty(posting.Rows);
        Assert.Equal(0m, Assert.Single(posting.Reconciliation).DifferenceRon);

        var withoutVat = data with {
            Cui = DemoData.NonVatSupplierCui,
            Supplier = "DEMO Atelier fără TVA (fictiv)",
            SupplierVatRegistered = false, SupplierConfirmed = true, Taxes = [],
            CalculateVatBases = false
        };
        line.Json = Serialization.Write(withoutVat);
        Assert.DoesNotContain(Rules.Validate(report, masters, erp: true), p => p.Blocking);
        Assert.NotEmpty(new Posting().Build(report, employee, masters).Rows);
    }
}
