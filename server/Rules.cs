using System.Text.Json;

namespace Decont;

public static class Rules
{
    public const int MaxLines = 50;

    public static decimal Money(decimal x) => decimal.Round(x, 2, MidpointRounding.AwayFromZero);

    public static string Cui(string? x)
    {
        var s = new string((x ?? "").Where(c => !char.IsWhiteSpace(c)).ToArray()).ToUpperInvariant();
        return s.StartsWith("RO") ? s[2..] : s;
    }

    // Receipt entry captures printed evidence, not a registry admission test.
    // Keep the RO prefix and any number of ASCII digits; only normalize
    // whitespace between RO and the digits. Strict master-data checks remain.
    public const string ReceiptCuiFormatRo = "CUI: introdu RO urmat de cifre (de exemplu RO 12345) sau numai cifre pentru un cod fără prefix. Nu folosi alte litere, semne sau spații între cifre.";
    public const string ReceiptCuiFormatEn = "Supplier tax ID: enter RO followed by digits (for example RO 12345), or digits only for an unprefixed code. Do not use other letters, symbols or spaces between digits.";
    public static string? ReceiptCui(string? value)
    {
        var s = (value ?? "").Trim().ToUpperInvariant();
        if (s.Length == 0) return null;
        var prefix = s.StartsWith("RO", StringComparison.Ordinal);
        var digits = prefix ? s[2..].TrimStart(' ', '\u00a0', '\u202f') : s;
        return digits.Length > 0 && digits.All(char.IsAsciiDigit)
            ? (prefix ? "RO" : "") + digits : null;
    }
    public static bool ValidReceiptCui(string? value) => ReceiptCui(value) != null;

    // OCR commonly reads the letter O in the Romanian VAT prefix as zero.
    // Repair only that prefix in a CUI-specific context, then validate the
    // complete value. Never change any character of the numeric identity.
    public static string? OcrReceiptCui(string? value)
    {
        var text = (value ?? "").Trim();
        if (text.StartsWith("R0", StringComparison.OrdinalIgnoreCase))
            text = "RO" + text[2..];
        return ReceiptCui(text);
    }

    public static bool ValidCui(string? value)
    {
        var s = Cui(value);
        if (s.Length is < 2 or > 10 || s.Any(c => !char.IsAsciiDigit(c)))
            return false;
        var p = s.PadLeft(10, '0');
        var sum = 0;
        for (var i = 0; i < 9; i++)
            sum += (p[i] - '0') * ("753217532"[i] - '0');
        var check = sum * 10 % 11;
        return (check == 10 ? 0 : check) == p[9] - '0';
    }

    public static bool Effective(Master m, DateOnly date) =>
        m.Active && m.From <= date && (m.To == null || m.To >= date);

    public static JsonElement Data(Master m) => JsonDocument.Parse(m.Json).RootElement.Clone();

    public static string Text(Master m, string key) =>
        Data(m).TryGetProperty(key, out var v) ? v.GetString() ?? "" : "";

    public static decimal Number(Master m, string key) => Data(m).TryGetProperty(key, out var v) ? v.GetDecimal() : 0;

    public static decimal Personal(Report r) =>
        Money(r.Lines.Where(l => !l.Archived && l.Data().Payment == "Personal").Sum(l => l.Final()));

    public static bool DomesticCompanyCui(ExpenseData d) =>
        d.Country == "RO" && (d.HasCompanyCui ?? d.DocumentType == "InvoiceWithCui");

    public static bool DomesticVat(ExpenseData d) =>
        DomesticCompanyCui(d) && (d.SupplierVatRegistered != false || d.Taxes.Any(t=>t.Vat!=0));

    public static bool SupplierVatChoiceMatches(ExpenseData d) =>
        d.SupplierVatRegistered == null || (ReceiptCui(d.Cui) is { } printed &&
            printed.StartsWith("RO", StringComparison.Ordinal) == d.SupplierVatRegistered.Value);

    public static int VatCodeCount(ExpenseData d, IReadOnlyList<Master> masters, decimal? ronFactor = null) =>
        d.Taxes.Count(t => t.Base != 0 || t.Vat != 0);

    public static decimal? PrintedVatRate(TaxData tax, IReadOnlyList<Master> masters) =>
        tax.PrintedRate ?? (masters.FirstOrDefault(m => m.Id == tax.RateId && m.Kind == "vat") is { } mapping
            ? Number(mapping, "rate") : null);

    // Employee entry and managerial approval check the receipt itself.
    // Finance acceptance and ERP preflight still enforce accounting mapping.
    public static bool ShowFinanceVatMapping(string state, bool erp = false) =>
        erp || (!States.EmployeeEdit(state) && state is not (States.Manager or States.Reapproval));

    public static decimal TaxTotal(ExpenseData d) => Money(d.Taxes.Sum(t => t.Base + t.Vat));

    public static decimal TaxExpected(Line l) => l.Data().Amount;

    public static List<Problem> VatIssues(Line l, IReadOnlyList<Master> masters)
    {
        if (!DateOnly.TryParse(l.Data().Date, out _))
            return [];
        return FinancialCalculations
            .Preview(
                l,
                masters.ToList(),
                FinancialCalculations.DefaultPolicy(l.Data().Currency),
                FinancialCalculations.OwnerPolicy
            )
            .Issues;
    }

    public static Dictionary<string, string> FieldStates(ExpenseData d, IReadOnlyList<Master> masters)
    {
        var fields = new Dictionary<string, string>
        {
            { "supplier", DomesticCompanyCui(d) ? "REQUIRED" : "NOT_APPLICABLE" },
            { "invoice", DomesticCompanyCui(d) ? "REQUIRED" : "OPTIONAL" },
            { "date", "REQUIRED" },
            { "country", "REQUIRED" },
            { "documentType", "REQUIRED" },
            { "category", "REQUIRED" },
            { "description", "REQUIRED" },
            { "payment", "REQUIRED" },
            { "costCenter", "REQUIRED" },
            { "amount", "REQUIRED" },
            { "currency", "REQUIRED" },
            { "cui", DomesticCompanyCui(d) ? "REQUIRED" : "NOT_APPLICABLE" },
            { "cardId", d.Payment == "CompanyCard" ? "REQUIRED" : "NOT_APPLICABLE" },
            { "project", "OPTIONAL" },
            { "taxes", DomesticVat(d) ? "REQUIRED" : "NOT_APPLICABLE" },
        };
        if (!DateOnly.TryParse(d.Date, out var date))
            return fields;
        var values = new Dictionary<string, string>
        {
            { "country", d.Country },
            { "documentType", d.DocumentType },
            { "category", d.Category },
            { "payment", d.Payment },
            { "currency", d.Currency },
        };
        foreach (
            var m in masters
                .Where(m => m.Kind == "fieldRules" && Effective(m, date))
                .OrderBy(m => Number(m, "priority"))
        )
        {
            var json = Data(m);
            if (
                json.TryGetProperty("conditions", out var conditions)
                && conditions.EnumerateObject().All(c => values.GetValueOrDefault(c.Name) == c.Value.GetString())
            )
            {
                var field = Text(m, "field");
                var state = Text(m, "state");
                if (fields.ContainsKey(field) && state is "REQUIRED" or "OPTIONAL" or "NOT_APPLICABLE")
                    fields[field] = state;
            }
        }
        if (DomesticCompanyCui(d))
        {
            fields["cui"] = "REQUIRED";
            fields["taxes"] = DomesticVat(d) && d.VatTreatment == "STANDARD" ? "REQUIRED" : "NOT_APPLICABLE";
            fields["supplier"] = "REQUIRED";
            fields["invoice"] = "REQUIRED";
        }
        else
        {
            fields["cui"] = "NOT_APPLICABLE";
            fields["taxes"] = "NOT_APPLICABLE";
            fields["supplier"] = "NOT_APPLICABLE";
            fields["invoice"] = "OPTIONAL";
        }
        foreach (
            var core in new[]
            {
                "date",
                "country",
                "documentType",
                "category",
                "description",
                "payment",
                "amount",
                "currency",
            }
        )
            fields[core] = "REQUIRED";
        fields["cardId"] = d.Payment == "CompanyCard" ? "REQUIRED" : "NOT_APPLICABLE";
        // Routing requires an allocation for every receipt, regardless of
        // other configurable form field rules.
        fields["costCenter"] = "REQUIRED";
        return fields;
    }

    public static List<Problem> Validate(
        Report r,
        IReadOnlyList<Master> masters,
        bool erp = false,
        IReadOnlyList<SupplierAccount>? supplierAccounts = null
    )
    {
        List<Problem> issues = [];
        var active = r.Lines.Where(l => !l.Archived).ToList();
        if (active.Select(l => l.Data().Payment).Distinct().Count() > 1)
            issues.Add(
                new(
                    "mixed_payment",
                    "Folosește deconturi separate pentru plata personală și cardul companiei.",
                    "Use separate reports for personal payments and company-card expenses."
                )
            );
        if (string.IsNullOrWhiteSpace(r.Purpose))
            issues.Add(new("purpose", "Scopul este obligatoriu.", "Business purpose is required."));
        if (active.Count is < 1 or > MaxLines)
            issues.Add(new("line_count", "Adaugă între 1 și 50 de cheltuieli.", "Add between 1 and 50 expenses."));
        if (!r.Attachments.Any(a => !a.Archived && a.Scan == "Clean") &&
            !active.SelectMany(l => l.Evidence).Any(e => !e.Archived && e.Scan == "Clean"))
            issues.Add(new("report_original_required", "Decontul trebuie să conțină cel puțin un atașament justificativ verificat.",
                "The report must contain at least one scanned supporting attachment."));
        if (string.IsNullOrWhiteSpace(r.ManagerId))
            issues.Add(new("manager", "Configurează managerul pentru aprobare.", "Configure the approval manager."));
        var workflow = masters.FirstOrDefault(m =>
            m.Kind == "policies" && m.Code == "workflow" && Effective(m, DateOnly.FromDateTime(DateTime.UtcNow))
        );
        var requireCard =
            workflow != null
            && Data(workflow).TryGetProperty("requireCardMatchBeforeApproval", out var requiredCard)
            && requiredCard.GetBoolean();
        foreach (var l in active)
        {
            var d = l.Data();
            if (r.Payment != null && (r.Payment != d.Payment || r.CardId != d.CardId))
                issues.Add(
                    new(
                        "report_payment",
                        "Datele de plată ale bonului diferă de antet.",
                        "Receipt payment details differ from the report header.",
                        l.Id
                    )
                );
            void Add(string code, string ro, string en) => issues.Add(new(code, ro, en, l.Id));
            if (!DateOnly.TryParse(d.Date, out var date) || date > DateOnly.FromDateTime(DateTime.UtcNow))
            {
                Add("date", "Data documentului nu este validă.", "Invalid document date.");
                continue;
            }
            var fields = FieldStates(d, masters);
            var data = JsonSerializer.SerializeToElement(d, Serialization.Options);
            var fieldNames = new Dictionary<string, (string Ro, string En)>
            {
                { "supplier", ("denumire furnizor", "supplier name") },
                { "invoice", ("număr bon/document", "document number") },
                { "date", ("data documentului", "document date") },
                { "country", ("țară", "country") },
                { "documentType", ("tip document", "document type") },
                { "category", ("tip cheltuială", "expense category") },
                { "description", ("descriere", "description") },
                { "payment", ("metodă de plată", "payment method") },
                { "costCenter", ("centru de cost", "cost centre") },
                { "amount", ("sumă", "amount") },
                { "currency", ("monedă", "currency") },
                { "cui", ("CUI furnizor", "supplier VAT ID") },
                { "cardId", ("card companie", "company card") },
                { "project", ("proiect", "project") },
                { "taxes", ("baze și TVA", "taxable bases and VAT") },
            };
            foreach (var p in fields.Where(p => p.Value == "REQUIRED"))
            {
                if (
                    !data.TryGetProperty(p.Key, out var v)
                    || v.ValueKind is JsonValueKind.Null
                    || v.ValueKind == JsonValueKind.String && string.IsNullOrWhiteSpace(v.GetString())
                    || v.ValueKind == JsonValueKind.Array && v.GetArrayLength() == 0
                )
                    Add("required", $"Completează câmpul {fieldNames[p.Key].Ro}.", $"Complete {fieldNames[p.Key].En}.");
            }
            if (d.Amount == 0)
                Add("amount", "Suma nu poate fi zero.", "Amount cannot be zero.");
            if (d.Payment is not ("Personal" or "CompanyCard"))
                Add("payment", "Metoda de plată nu este validă.", "Invalid payment method.");
            if (
                d.DocumentType is not ("InvoiceWithCui" or "InvoiceWithoutCui" or "Receipt")
                && !masters.Any(m => m.Kind == "documentTypes" && m.Code == d.DocumentType && Effective(m, date))
            )
                Add("document_type", "Tipul documentului nu este valid.", "Invalid document type.");
            if (
                d.Currency.Length != 3
                || !d.Currency.All(char.IsAsciiLetterUpper)
                || d.Country.Length != 2
                || !d.Country.All(char.IsAsciiLetterUpper)
            )
                Add("codes", "Codul țării sau monedei nu este valid.", "Invalid country or currency code.");
            if (fields["cui"] == "REQUIRED" && !ValidReceiptCui(d.Cui))
                Add("cui", ReceiptCuiFormatRo, ReceiptCuiFormatEn);
            if (DomesticCompanyCui(d) && !SupplierVatChoiceMatches(d))
                Add("supplier_vat_status", "Prefixul RO nu corespunde statutului TVA selectat. Verifică documentul.", "The RO prefix does not match the selected VAT status. Check the original.");
            if (DomesticCompanyCui(d) && d.SupplierVatRegistered == false && !d.SupplierConfirmed)
                Add("supplier_vat_confirmation", "Confirmă că furnizorul cu CUI fără RO nu este înregistrat în scopuri de TVA și că documentul nu conține TVA.", "Confirm that the supplier with an unprefixed ID is not VAT registered and that the document contains no VAT.");
            if (
                !erp
                && requireCard
                && (r.State is States.Manager or States.Reapproval)
                && d.Payment == "CompanyCard"
                && !l.Reconciled
                && string.IsNullOrWhiteSpace(l.OverrideReason)
            )
                Add(
                    "reconciliation",
                    "Politica solicită reconcilierea cardului înainte de aprobare.",
                    "Policy requires card reconciliation before approval."
                );
            if (d.Payment == "Personal" && d.CardId != null)
                Add(
                    "card_na",
                    "Cardul nu se aplică plății personale.",
                    "A company card does not apply to personal payment."
                );
            if (
                d.Payment == "CompanyCard"
                && !masters.Any(m => m.Kind == "cards" && m.Id == d.CardId && Effective(m, date))
            )
                Add("card", "Selectează un card activ.", "Select an active card.");
            foreach (
                var pair in new[]
                {
                    ("costCenters", d.CostCenter, "cost_center"),
                    ("expenseTypes", d.Category, "category"),
                }
            )
                if (
                    (
                        pair.Item1 != "costCenters"
                        || fields["costCenter"] != "NOT_APPLICABLE"
                            && !(fields["costCenter"] == "OPTIONAL" && string.IsNullOrEmpty(d.CostCenter))
                    ) && !masters.Any(m => m.Kind == pair.Item1 && m.Code == pair.Item2 && Effective(m, date))
                )
                    Add(
                        pair.Item3,
                        "Nomenclatorul nu este valid la data documentului.",
                        "The master value is invalid for the document date."
                    );
            if (
                fields["project"] != "NOT_APPLICABLE"
                && !string.IsNullOrEmpty(d.Project)
                && !masters.Any(m => m.Kind == "projects" && m.Code == d.Project && Effective(m, date))
            )
                Add("project", "Proiectul nu este valid.", "Invalid project.");
            if (d.Currency != "RON" && l.FxVersion == null)
                Add("fx", "Lipsește cursul intern.", "Internal FX rate is missing.");
            var files = l
                .Evidence.Where(e => !e.Archived)
                .Cast<IOriginalDocument>()
                .Concat(r.Attachments.Where(e => !e.Archived && e.Covers(l.Id)))
                .ToList();
            if (files.Count == 0)
                Add(
                    "evidence",
                    "Încarcă fișierul acestui bon sau un fișier comun care îl include.",
                    "Upload this receipt or a combined file covering it."
                );
            else if (files.Any(e => e.Scan != "Clean"))
                Add(
                    "evidence_scan",
                    "Așteaptă scanarea documentelor; fișierele respinse trebuie înlocuite sau arhivate.",
                    "Wait for document scans; replace or archive rejected files."
                );
            if (
                d.Country == "RO"
                && d.HasCompanyCui == null
                && d.DocumentType is not ("InvoiceWithCui" or "InvoiceWithoutCui")
            )
                Add(
                    "company_cui",
                    "Precizează dacă bonul are CUI-ul companiei.",
                    "Specify whether the receipt includes the company VAT ID."
                );
            if (DomesticCompanyCui(d))
            {
                var supplier = masters.SingleOrDefault(m =>
                    m.Kind == "suppliers" && m.Code == Cui(d.Cui) && Effective(m, date)
                );
                if (supplier == null && !d.SupplierConfirmed)
                    Add(
                        "supplier_confirmation",
                        "CUI-ul nu există în baza internă. Verifică-l pe bon și confirmă că este corect; Finance va adăuga furnizorul.",
                        "VAT ID is absent from the internal database. Check the receipt and confirm it is correct; Finance will add the supplier."
                    );
            }
            issues.AddRange(VatIssues(l, masters).Where(p => p.Code != "vat_mapping" || ShowFinanceVatMapping(r.State, erp)));
            if (erp)
            {
                var mapping = masters.SingleOrDefault(m =>
                    m.Kind == "accounting" && m.Code == d.Category && Effective(m, date)
                );
                if (
                    mapping == null
                    || d.Accounting == null
                        && (Text(mapping, "mainAccount") == "" || Text(mapping, "localAccount") == "")
                )
                    Add("mapping", "Lipsește maparea GL / cont local.", "GL / local account mapping is missing.");
                if (DomesticCompanyCui(d))
                {
                    var supplier = masters.SingleOrDefault(m =>
                        m.Kind == "suppliers" && m.Code == Cui(d.Cui) && Effective(m, date)
                    );
                    if (
                        supplier == null
                        || Text(supplier, "vendorAccount") == ""
                            && !(supplierAccounts ?? []).Any(a =>
                                a.Cui == Cui(d.Cui) && a.From <= date && (a.To == null || a.To >= date)
                            )
                    )
                        Add("vendor", "Lipsește contul ERP al furnizorului.", "ERP vendor account is missing.");
                }
                if (d.Payment == "CompanyCard" && !l.Reconciled && string.IsNullOrWhiteSpace(l.OverrideReason))
                    Add("reconciliation", "Cardul necesită reconciliere.", "Card reconciliation is required.");
            }
        }
        return issues;
    }
}
