namespace Decont;

/// <summary>VAT-only entry for the receipt editor. Historical printed bases remain unchanged.
/// A zero-rated row is explicit evidence that the document contains 0% items, never an
/// automatic allocation of a discrepancy. Existing Finance reconciliation still applies.</summary>
public static class ReceiptVatEntry
{
    public static ExpenseData Calculate(ExpenseData input, IReadOnlyList<Master> masters, CurrencyFinancePolicy policy)
    {
        if (!input.CalculateVatBases)
            return input;
        if (!Rules.DomesticVat(input) || input.VatTreatment != "STANDARD")
            return input with { CalculateVatBases = false, Taxes = [] };

        Guard.Require(DateOnly.TryParse(input.Date, out var day), "date", "Data nu este validă.", "Invalid date.");
        Guard.Require(input.Taxes.Count <= 3, "vat_rate", "Maximum trei cote TVA.", "Maximum three VAT rates.");
        Guard.Require(Math.Abs(input.Amount) <= 1000000000000m, "amount", "Totalul depășește limita.", "Gross exceeds the limit.");
        var rows = new List<TaxData>();
        var seen = new HashSet<decimal>();
        TaxData? zero = null;
        decimal total = 0;
        foreach (var sourceTax in input.Taxes)
        {
            var tax = sourceTax;
            var master = masters.SingleOrDefault(m => m.Id == tax.RateId && m.Kind == "vat" && Rules.Effective(m, day));
            // An unresolved mapping is a distinct Finance concern, not a missing
            // printed VAT rate. Reject arbitrary invalid IDs and mismatched rates.
            Guard.Require(master != null || (tax.RateId == Guid.Empty && tax.PrintedRate.HasValue),
                "vat_rate", "Cota TVA nu este valabilă.", "VAT rate is not effective.");
            var rate = master == null ? tax.PrintedRate!.Value : Rules.Number(master, "rate");
            Guard.Require(tax.PrintedRate == null || tax.PrintedRate == rate,
                "vat_rate", "Cota tipărită nu corespunde mapării TVA.", "Printed VAT rate does not match the mapping.");
            if (master != null)
                tax = tax with { PrintedRate = null };
            Guard.Require(rate is 0 or 11 or 21 && seen.Add(rate), "vat_rate", "Cota TVA este invalidă sau duplicată.", "Invalid or duplicate VAT rate.");
            Guard.Require(Math.Abs(tax.Vat) <= 1000000000000m, "vat_amount", "TVA-ul depășește limita.", "VAT exceeds the limit.");
            if (rate == 0)
            {
                Guard.Require(tax.Vat == 0 && tax.State == VatEvidenceState.ExplicitZero, "vat_zero", "Confirmă explicit pozițiile la 0% de pe document.", "Explicitly confirm documented 0% items.");
                zero = tax;
                continue;
            }
            var basis = InvoiceArithmetic.Quantize(tax.Vat * 100m / rate, policy.Exponent, policy.Rounding);
            rows.Add(tax with { Base = basis });
            total += basis + tax.Vat;
        }
        if (zero != null)
        {
            var remaining = input.Amount - total;
            Guard.Require(remaining == 0 || Math.Sign(remaining) == Math.Sign(input.Amount), "vat_zero", "Totalul nu poate acoperi bazele și TVA-ul introduse.", "Gross cannot cover the entered VAT and calculated bases.");
            rows.Add(zero with { Base = remaining });
        }
        // Do not store an editable client flag or a supplied taxable base.
        return input with { Taxes = rows, TaxCurrency = input.Currency, CalculateVatBases = false };
    }
}
