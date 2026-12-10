using System.Diagnostics;
using System.Globalization;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;

namespace Decont;

public record OcrField(
    string? Value,
    int Page,
    string Evidence,
    string State = "ReviewRequired",
    decimal? Confidence = null,
    SourceBox? Box = null,
    string? RawValue = null,
    string Source = "Text",
    [property: System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    string? TextAnchor = null,
    [property: System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    int? TextValueIndex = null,
    [property: System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    int? TextValueCount = null
);

public record OcrTax(
    decimal Rate,
    decimal Base,
    decimal Vat,
    int Page,
    string Evidence,
    SourceBox? Box = null,
    decimal? Confidence = null,
    string Source = "Printed"
);

public record OcrPage(
    int Number,
    string Text,
    string? Error = null,
    List<OcrWord>? Words = null,
    string Method = "Text",
    decimal? Width = null,
    decimal? Height = null,
    int Rotation = 0,
    SourceRegion? Region = null,
    int RecognitionRotation = 0,
    List<OrientationEvidence>? OrientationEvidence = null,
    List<SourceRegion>? DetectedRegions = null,
    bool BoundaryReview = false,
    string? FailureReason = null
);

public record OcrCandidate(
    Guid Id,
    int[] Pages,
    Dictionary<string, OcrField> Fields,
    List<OcrTax> Taxes,
    List<string> Warnings,
    List<SourceRegion>? Regions = null,
    string GroupingReason = "Unverified text boundary",
    decimal? BoundaryConfidence = null,
    Dictionary<string, List<OcrField>>? Alternatives = null,
    List<OcrTax>? TaxAlternatives = null
);

public record OcrResult(
    string Provider,
    string State,
    string Text,
    List<OcrPage> Pages,
    List<OcrCandidate> Candidates,
    int[]? UnassignedPages = null,
    string ExtractorVersion = "receipt-parser/3",
    string? EngineVersion = null,
    string? Languages = null
);

public record OcrProviderHealth(
    string Status,
    string ParserVersion,
    string? TextEngineVersion,
    string? ImageEngineVersion,
    string Languages,
    string[]? MissingLanguages = null,
    string NormalizationStatus = "Unknown",
    string ImageRotationStatus = "Unknown"
);

public record OcrProgress(string Stage, int CompletedPages, int TotalPages, int FailedPages);

public interface IDocumentExtractor
{
    string Version => "unknown";
    Task<OcrProviderHealth> Health(CancellationToken ct) =>
        Task.FromResult(new OcrProviderHealth("Unknown", Version, null, null, ""));
    Task<OcrResult> Extract(byte[] bytes, string name, string mime, string? companyCui, CancellationToken ct);
    Task<OcrResult> ExtractProgress(
        byte[] bytes,
        string name,
        string mime,
        string? companyCui,
        Func<OcrProgress, Task> progress,
        CancellationToken ct
    ) => Extract(bytes, name, mime, companyCui, ct);
    Task<OcrResult> ExtractIntake(
        byte[] bytes, string name, string mime, string? companyCui, string? receiptMode,
        Func<OcrProgress, Task> progress, CancellationToken ct
    ) => ExtractProgress(bytes, name, mime, companyCui, progress, ct);
}

public static class ReceiptParser
{
    static readonly Regex Amounts = new(
        @"(?<![\d])[-+]?\d+(?:[ .,\u00a0\u202f]\d{3})*[.,]\d{2}(?!\d)",
        RegexOptions.Compiled
    );

    public static decimal? Number(string text)
    {
        var s = text.Trim().Replace(" ", "").Replace("\u00a0", "").Replace("\u202f", "");
        var comma = s.LastIndexOf(',');
        var dot = s.LastIndexOf('.');
        if (comma > dot)
            s = s.Replace(".", "").Replace(',', '.');
        else
            s = s.Replace(",", "");
        return decimal.TryParse(
            s,
            NumberStyles.AllowDecimalPoint | NumberStyles.AllowLeadingSign,
            CultureInfo.InvariantCulture,
            out var n
        )
            ? n
            : null;
    }

    static Guid CandidateId(int page, string text, int ordinal, SourceRegion? region = null)
    {
        var hash = System.Security.Cryptography.SHA256.HashData(
            System.Text.Encoding.UTF8.GetBytes(
                page + "|" + ordinal + "|" + text + (region == null ? "" : "|" + Serialization.Write(region))
            )
        );
        return new Guid(hash.AsSpan(0, 16));
    }


    // PR E: isolated, opt-in fiscal identifier evidence. No database or registry access.
    enum CuiCoverageMode { Off, Shadow, On }
    static int invalidCuiCoverageFlagReported;

    static void CuiCoverageLog(object diagnostic)
    {
        try { Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(diagnostic)); }
        catch (Exception) { /* Diagnostics must not change extraction. */ }
    }

    static CuiCoverageMode ReadCuiCoverageMode()
    {
        var mode = OcrRuntimeSettings.Current ?? Environment.GetEnvironmentVariable("Ocr__CuiCoverage");
        if (mode == "on") return CuiCoverageMode.On;
        if (mode == "shadow") return CuiCoverageMode.Shadow;
        if (mode is not (null or "" or "off") &&
            Interlocked.Exchange(ref invalidCuiCoverageFlagReported, 1) == 0)
            CuiCoverageLog(new { @event = "ocr_cui_coverage_configuration", schemaVersion = 1, code = "INVALID_CUI_COVERAGE_MODE" });
        return CuiCoverageMode.Off;
    }

    const string FiscalRolePattern = @"FURNIZOR|EMITENT|V[ÂA]NZ[ĂA]TOR|SUPPLIER|SELLER|CLIENT|BENEFICIAR|CUMP[ĂA]R[ĂA]TOR|CUSTOMER|BUYER";
    const string FiscalLabelPattern =
        @"C[ \t]*\.?[ \t]*U[ \t]*\.?[ \t]*I[ \t]*\.?|C[ \t]*\.?[ \t]*I[ \t]*\.?[ \t]*F[ \t]*\.?|COD[ \t]+FISCAL|VAT[ \t]*(?:ID|NO)|(?:(?:COD|ID)[ \t]+)?(?:DE[ \t]+)?IDENTIFICARE[ \t]+FISCAL[ĂA]|COD[ \t]+(?:DE[ \t]+)?[ÎI]NREG(?:ISTRARE|\.?)?[ \t]+FISCAL[ĂA]|COD[ \t]+(?:DE[ \t]+)?PL[ĂA]TITOR[ \t]+TVA";
    static readonly Regex CoverageId = new(
        @"\b(?<label>(?:" + FiscalLabelPattern + @"))(?!\p{L})(?:[ \t\u00a0\u202f]+(?<suffix>" + FiscalRolePattern
        + @")\b)?[ \t\u00a0\u202f]*[:#-]?\s*(?<prefix>R[O0][ \u00a0\u202f]*)?(?<digits>[0-9]+)(?![\p{L}\d.,/-])",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant
    );
    static readonly Regex CoverageRole = new(@"\b(?:" + FiscalRolePattern + @")\b",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    static readonly Regex CoverageHeading = new(@"^\s*(?<role>" + FiscalRolePattern + @")\b",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    static readonly Regex CoverageBuyerRole = new(@"^(?:CLIENT|BENEFICIAR|CUMP[ĂA]R[ĂA]TOR|CUSTOMER|BUYER)$",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    static readonly Regex CoverageNextValue = new(@"^\s*(?:R[O0][ \u00a0\u202f]*)?[0-9]+\s*$",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    static readonly Regex CoverageToken = new(@"\S+");

    // Role: 0 unlabelled, 1 supplier, 2 buyer, 3 contradictory/unclear.
    static int FiscalRole(string value) =>
        string.IsNullOrEmpty(value) ? 0 : CoverageBuyerRole.IsMatch(value) ? 2 : 1;

    sealed record FiscalIdHit(string Value, string Digits, string Evidence, int Role,
        bool ExplicitRo, bool RomanianLabel);
    sealed record CuiCoverageResult(string? Value, string? Evidence, string? CompanyEvidence,
        int BuyerExcluded, int NearCompany, bool LegacyExcluded, bool Conflict, bool InvalidChecksum);

    // Exactly one substitution, insertion or deletion. Never synthesize a corrected ID.
    static bool OneDigitEdit(string first, string second)
    {
        if (first.Length == 0 || second.Length == 0 || Math.Abs(first.Length - second.Length) > 1)
            return false;
        if (first.Length == second.Length)
        {
            int differences = 0;
            for (int i = 0; i < first.Length; i++)
                if (first[i] != second[i] && ++differences > 1) return false;
            return differences == 1;
        }
        if (first.Length > second.Length) (first, second) = (second, first);
        int a = 0, b = 0, skipped = 0;
        while (a < first.Length)
        {
            if (first[a] == second[b]) { a++; b++; }
            else if (++skipped > 1) return false;
            else b++;
        }
        return true;
    }

    static CuiCoverageResult AssessCuiCoverage(OcrPage page, string text, int wordOffset,
        string company, string? foreignCountry, string? legacyValue, string? legacyEvidence)
    {
        // Foreign fiscal IDs are not required for this form. Preserve the existing
        // foreign path; do not add country-specific IDs or infer a new country.
        if (foreignCountry != null)
            return new(legacyValue, legacyEvidence, null, 0, 0, false, false, false);

        List<FiscalIdHit> hits = [];
        var rawLines = text.Split('\n');
        int section = 0, sectionUntil = -1, columnsUntil = -1;
        decimal? supplierX = null, buyerX = null;
        bool conflict = false;
        bool geometry = page.Words != null && page.RecognitionRotation == 0 && !page.BoundaryReview;
        decimal regionWidth = page.Region?.Width ?? 1m;
        int offset = wordOffset;
        for (int i = 0; i < rawLines.Length; i++)
        {
            var line = rawLines[i];
            var tokens = geometry ? CoverageToken.Matches(line) : null;
            int lineOffset = offset;
            if (tokens != null) offset += tokens.Count;
            bool aligned = tokens != null && lineOffset + tokens.Count <= page.Words!.Count;
            if (aligned)
                for (int j = 0; j < tokens!.Count; j++)
                    if (tokens[j].Value != page.Words![lineOffset + j].Text) { aligned = false; break; }
            decimal? XAt(int index)
            {
                if (!aligned) return null;
                for (int j = 0; j < tokens!.Count; j++)
                    if (index >= tokens[j].Index && index < tokens[j].Index + tokens[j].Length)
                    {
                        var box = page.Words![lineOffset + j].Box;
                        if (box.Width <= 0 || box.X < 0 || box.X + box.Width > 1) return null;
                        return box.X + box.Width / 2;
                    }
                return null;
            }

            // A mixed heading is not a permanent ambiguous section. Use its
            // two clearly separated column anchors when aligned word geometry
            // is available; otherwise rely on explicit labels and exact IDs.
            if (i > sectionUntil) section = 0;
            if (i > columnsUntil) { supplierX = null; buyerX = null; }
            var heading = CoverageHeading.Match(line);
            if (heading.Success)
            {
                var roles = CoverageRole.Matches(line).Cast<System.Text.RegularExpressions.Match>().ToList();
                var sellers = roles.Where(m => FiscalRole(m.Value) == 1).ToList();
                var buyers = roles.Where(m => FiscalRole(m.Value) == 2).ToList();
                supplierX = null; buyerX = null; columnsUntil = -1;
                if (sellers.Count > 0 && buyers.Count > 0)
                {
                    section = 0; sectionUntil = -1;
                    if (sellers.Count == 1 && buyers.Count == 1)
                    {
                        supplierX = XAt(sellers[0].Index);
                        buyerX = XAt(buyers[0].Index);
                        if (supplierX.HasValue && buyerX.HasValue &&
                            Math.Abs(supplierX.Value - buyerX.Value) >= .20m * regionWidth)
                            columnsUntil = i + 12;
                        else { supplierX = null; buyerX = null; }
                    }
                }
                else
                {
                    section = FiscalRole(heading.Groups["role"].Value);
                    sectionUntil = i + 12;
                }
            }

            int ColumnRole(int index)
            {
                var x = XAt(index);
                if (i > columnsUntil || !x.HasValue || !supplierX.HasValue || !buyerX.HasValue) return 0;
                decimal middle = (supplierX.Value + buyerX.Value) / 2;
                if (Math.Abs(x.Value - middle) < .04m * regionWidth) return 0;
                return Math.Abs(x.Value - supplierX.Value) < Math.Abs(x.Value - buyerX.Value) ? 1 : 2;
            }

            // Only a directly adjacent value-only line may complete an ID label.
            var scan = i + 1 < rawLines.Length && CoverageNextValue.IsMatch(rawLines[i + 1])
                ? line + "\n" + rawLines[i + 1] : line;
            int previousEnd = 0;
            foreach (System.Text.RegularExpressions.Match match in CoverageId.Matches(scan))
            {
                var preceding = CoverageRole.Matches(scan[previousEnd..match.Index])
                    .Select(m => FiscalRole(m.Value)).Distinct().ToList();
                int columnRole = ColumnRole(match.Groups["label"].Index);
                int prefixRole = preceding.Count == 1 ? preceding[0] : preceding.Count > 1 ? (columnRole == 0 ? 3 : columnRole) : 0;
                int suffixRole = FiscalRole(match.Groups["suffix"].Value);
                int role = prefixRole != 0 && suffixRole != 0 && prefixRole != suffixRole
                    ? 3 : suffixRole != 0 ? suffixRole : prefixRole != 0 ? prefixRole : columnRole != 0 ? columnRole : section;
                previousEnd = match.Index + match.Length;
                var label = match.Groups["label"].Value;
                var digits = match.Groups["digits"].Value;
                var prefix = match.Groups["prefix"].Value;
                var printedValue = Rules.OcrReceiptCui(prefix + digits);
                if (printedValue == null) continue;
                hits.Add(new(printedValue, digits, match.Value, role, prefix.Length != 0,
                    !label.StartsWith("VAT", StringComparison.OrdinalIgnoreCase)));
            }
        }

        // A literal, exact company ID is positive evidence even if seller/buyer
        // attribution is unclear. Never infer an exact match from one edit.
        var companyEvidence = company.Length == 0 ? null : hits.FirstOrDefault(h => h.Digits == company)?.Evidence;
        bool validCompany = Rules.ValidCui(company);
        int buyersExcluded = 0, near = 0;
        List<FiscalIdHit> eligible = [];
        HashSet<string> excluded = new(StringComparer.Ordinal);
        foreach (var hit in hits)
        {
            if (company.Length > 0 && hit.Digits == company)
            {
                excluded.Add(hit.Digits);
                continue;
            }
            bool nearCompany = validCompany && OneDigitEdit(hit.Digits, company);
            if (nearCompany) near++;
            if (hit.Role == 2)
            {
                buyersExcluded++;
                excluded.Add(hit.Digits);
                continue;
            }
            // A valid explicitly labelled seller may genuinely differ from the
            // company by one digit; keep that printed value with a review warning.
            if (nearCompany && !(hit.Role == 1 && Rules.ValidCui(hit.Value)))
            {
                excluded.Add(hit.Digits);
                continue;
            }
            if (hit.Role == 3) { conflict = true; continue; }
            eligible.Add(hit);
        }

        string legacyDigits = Rules.Cui(legacyValue);
        bool legacyExcluded = legacyValue != null && excluded.Contains(legacyDigits) &&
            !eligible.Any(h => h.Digits == legacyDigits);
        var explicitSeller = eligible.Where(h => h.Role == 1).ToList();
        var pool = explicitSeller.Count > 0 ? explicitSeller : eligible;
        var identities = pool.Select(h => h.Digits).Distinct().ToList();
        if (identities.Count > 1) conflict = true;
        var selected = identities.Count == 1 ? pool.OrderByDescending(h => h.ExplicitRo).First() : null;

        // A weak new reading must not overwrite a different existing candidate.
        // On conflict, retain legacy for review unless positively excluded as
        // buyer/company-like. No first-match resolution of competing new IDs.
        if (selected != null && legacyValue != null && !legacyExcluded &&
            selected.Digits != legacyDigits && selected.Role != 1)
        {
            conflict = true;
            selected = null;
        }
        string? value = selected?.Value ?? (legacyExcluded ? null : legacyValue);
        string? evidence = selected?.Evidence ?? (legacyExcluded ? null : legacyEvidence);
        bool romanianChecksum = value != null && (value.StartsWith("RO", StringComparison.Ordinal) ||
            hits.Any(h => h.Digits == Rules.Cui(value) && h.RomanianLabel));
        bool invalid = romanianChecksum && !Rules.ValidCui(value);
        return new(value, evidence, companyEvidence, buyersExcluded, near, legacyExcluded, conflict, invalid);
    }

    // PR C: independent region classifier. This is diagnostic only; it never
    // writes documentType, suggestions, warnings or any other public field.
    internal enum DocumentClass { FiscalReceiptRO, Invoice, PosSlip, PaymentNotice, InvoiceAnnex, NonFiscalReceipt, Other, Unknown }
    internal enum DocumentClassReason
    {
        FiscalReceiptEvidence, InvoiceEvidence, PosHeading, PaymentNoticeHeading,
        AnnexHeading, NonFiscalMarker, OtherHeading, ConflictingSignals,
        ExplicitNegation, InsufficientEvidence, MissingText, UncertainRegion, DiagnosticFailure
    }
    internal readonly record struct DocumentClassification(DocumentClass Kind, DocumentClassReason Reason);
    static int invalidDocumentClassifierFlagReported;

    static Regex DocumentPattern(string pattern) => new(pattern, RegexOptions.CultureInvariant);
    static readonly Regex InvoiceHeading = DocumentPattern(
        @"^(?:FACTURA(?: FISCALA)?|(?:TAX )?INVOICE)(?= *(?:$|[:#-]|NR\.?\b|NO\.?\b|NUMBER\b|NUMAR\b|SERIA\b))");
    static readonly Regex ReceiptHeading = DocumentPattern(@"^BON FISCAL(?= *(?:$|[:#-]|NR\.?\b|NUMAR\b))");
    static readonly Regex PosHeading = DocumentPattern(
        @"^(?:(?:SLIP|BON|CHITANTA) POS|POS (?:SLIP|RECEIPT)|CARD PAYMENT RECEIPT|COPIE COMERCIANT|MERCHANT COPY)\b|^POS$");
    static readonly Regex PaymentNoticeHeading = DocumentPattern(
        @"^(?:INSTIINTARE(?: DE)? PLATA|NOTIFICARE(?: DE)? PLATA|SOMATIE(?: DE)? PLATA|PAYMENT NOTICE|NOTICE OF PAYMENT)\b");
    static readonly Regex AnnexHeading = DocumentPattern(
        @"^(?:ANEXA(?: (?:LA|DE))? (?:FACTURA|FACTURII)|INVOICE ANNEX|ANNEX TO (?:AN )?INVOICE)\b");
    static readonly Regex NonFiscalMarker = DocumentPattern(
        @"\b(?:BON NEFISCAL|NON[ -]?FISCAL RECEIPT)\b");
    static readonly Regex OtherHeading = DocumentPattern(
        @"^(?:CONTRACT|OFERTA|DEVIZ|AVIZ DE INSOTIRE(?: A MARFII)?|QUOTATION|DELIVERY NOTE)\b");
    static readonly Regex InvoiceDenial = DocumentPattern(
        @"\b(?:NU (?:ESTE|REPREZINTA|CONSTITUIE|TINE LOC DE) (?:O )?FACTURA(?: FISCALA)?|NOT (?:AN? )?(?:TAX )?INVOICE|DOES NOT (?:CONSTITUTE|REPRESENT) (?:AN? )?(?:TAX )?INVOICE)\b");
    static readonly Regex ReceiptDenial = DocumentPattern(
        @"\b(?:NU (?:ESTE|REPREZINTA|CONSTITUIE|TINE LOC DE) (?:UN )?BON FISCAL|(?:SOLICITATI|CERETI) (?:BONUL|BON) FISCAL|NOT (?:A )?FISCAL RECEIPT|REQUEST (?:THE |A )?FISCAL RECEIPT)\b");
    static readonly Regex InvoiceNumberEvidence = DocumentPattern(
        @"^(?:(?:FACTURA(?: FISCALA)?|(?:TAX )?INVOICE) *(?:NR\.?|NO\.?|NUMBER|NUMAR|#)|(?:NR\.?|NUMAR) *(?:FACTURII|FACTURA)) *[:#-]? *[A-Z0-9/-]*[0-9][A-Z0-9/-]*(?:$| )");
    static readonly Regex IssueDateEvidence = DocumentPattern(
        @"^(?:DATA (?:EMITERII|EMISIEI|FACTURII)|ISSUE DATE|INVOICE DATE|DATE OF ISSUE) *[:#-]? *(?:[0-9]{1,2}[./-][0-9]{1,2}[./-][0-9]{2,4}|[0-9]{4}-[0-9]{2}-[0-9]{2})(?:$| )");
    static readonly Regex TotalEvidence = DocumentPattern(
        @"^(?:TOTAL(?: GENERAL| FACTURA| DE PLATA| DE ACHITAT)?|GRAND TOTAL|INVOICE TOTAL|AMOUNT DUE)\b *[:=-]? *(?:RON |LEI |EUR |USD |GBP )?[0-9][0-9 .,]*[.,][0-9]{2}(?:$| )");
    static readonly Regex ReceiptFiscalEvidence = DocumentPattern(
        @"\b(?:CUI|CIF|COD FISCAL|COD(?: DE)? IDENTIFICARE FISCALA) *[:#-]? *(?:R[O0] *)?[0-9]+\b|^(?:SERIE FISCALA|NR\.? BON|BON NR\.?)\b");

    static string NormalizeDocumentClassText(string text)
    {
        // Remove diacritics (including both Romanian comma/cedilla variants)
        // and normalize whitespace without joining independent headings.
        var decomposed = text.Normalize(System.Text.NormalizationForm.FormD);
        var plain = new string(decomposed.Where(c =>
            CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark).ToArray());
        return plain.ToUpperInvariant().Replace("\r", "");
    }

    internal static DocumentClassification ClassifyDocument(string? text, bool uncertainRegion = false)
    {
        if (uncertainRegion)
            return new(DocumentClass.Unknown, DocumentClassReason.UncertainRegion);
        if (string.IsNullOrWhiteSpace(text))
            return new(DocumentClass.Unknown, DocumentClassReason.MissingText);

        var lines = NormalizeDocumentClassText(text).Split('\n')
            .Select(line => Regex.Replace(line, @"[^\S\r\n]+", " ").Trim())
            .Where(line => line.Length > 0).ToArray();
        // Evaluate negations before headings. A reference inside a denial
        // cannot serve as positive evidence. Contradictions across lines
        // are Unknown, never guessed from the first textual match.
        bool deniesInvoice = lines.Any(InvoiceDenial.IsMatch);
        bool deniesReceipt = lines.Any(ReceiptDenial.IsMatch);
        var positive = lines.Where(line => !InvoiceDenial.IsMatch(line) && !ReceiptDenial.IsMatch(line)).ToArray();
        bool invoice = positive.Any(InvoiceHeading.IsMatch);
        bool receipt = positive.Any(ReceiptHeading.IsMatch);
        bool pos = lines.Any(PosHeading.IsMatch);
        bool payment = lines.Any(PaymentNoticeHeading.IsMatch);
        bool annex = lines.Any(AnnexHeading.IsMatch);
        bool nonFiscal = lines.Any(NonFiscalMarker.IsMatch);
        bool other = lines.Any(OtherHeading.IsMatch);
        int families = new[] { invoice, receipt, pos, payment, annex, nonFiscal, other }.Count(x => x);
        if (families > 1 || (invoice && deniesInvoice) || (receipt && (deniesReceipt || nonFiscal)))
            return new(DocumentClass.Unknown, DocumentClassReason.ConflictingSignals);
        if (nonFiscal) return new(DocumentClass.NonFiscalReceipt, DocumentClassReason.NonFiscalMarker);
        if (pos) return new(DocumentClass.PosSlip, DocumentClassReason.PosHeading);
        if (payment) return new(DocumentClass.PaymentNotice, DocumentClassReason.PaymentNoticeHeading);
        if (annex) return new(DocumentClass.InvoiceAnnex, DocumentClassReason.AnnexHeading);
        if (other) return new(DocumentClass.Other, DocumentClassReason.OtherHeading);

        bool total = positive.Any(TotalEvidence.IsMatch);
        if (invoice)
        {
            int anchors = new[] { positive.Any(InvoiceNumberEvidence.IsMatch),
                positive.Any(IssueDateEvidence.IsMatch), total }.Count(x => x);
            if (anchors >= 2)
                return new(DocumentClass.Invoice, DocumentClassReason.InvoiceEvidence);
        }
        if (receipt && total && positive.Any(ReceiptFiscalEvidence.IsMatch))
            return new(DocumentClass.FiscalReceiptRO, DocumentClassReason.FiscalReceiptEvidence);
        if (deniesInvoice || deniesReceipt)
            return new(DocumentClass.Unknown, DocumentClassReason.ExplicitNegation);
        return new(DocumentClass.Unknown, DocumentClassReason.InsufficientEvidence);
    }

    static void DocumentClassifierLog(object diagnostic)
    {
        try { Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(diagnostic)); }
        catch (Exception) { /* Diagnostic sink cannot change extraction. */ }
    }

    static bool ReadDocumentClassifierShadow()
    {
        // C remains diagnostic-only, even when the global mode is ON.
        var mode = OcrRuntimeSettings.Current is string active
            ? (active == "on" ? "shadow" : active)
            : Environment.GetEnvironmentVariable("Ocr__DocumentTypeClassifier");
        if (mode == "shadow") return true;
        if (mode is not (null or "" or "off") &&
            Interlocked.Exchange(ref invalidDocumentClassifierFlagReported, 1) == 0)
            DocumentClassifierLog(new { @event = "ocr_document_classifier_configuration", schemaVersion = 1,
                code = "INVALID_DOCUMENT_CLASSIFIER_MODE" });
        return false;
    }

    static void ObserveDocumentClass(string text, bool uncertainRegion)
    {
        DocumentClassification result;
        try { result = ClassifyDocument(text, uncertainRegion); }
        catch (Exception)
        {
            // Invalid/unsupported text must never change shadow extraction.
            result = new(DocumentClass.Unknown, DocumentClassReason.DiagnosticFailure);
        }
        DocumentClassifierLog(new { @event = "ocr_document_classifier", schemaVersion = 1,
            mode = "shadow", kind = result.Kind.ToString(), reason = result.Reason.ToString(), count = 1 });
    }


    // PR F: read-only consistency evidence and missing invoice number recovery.
    // Never repair a printed digit/rate, derive a new tax base, change a
    // populated/ambiguous field or create a new candidate from these checks.
    enum CrossChecksMode { Off, Shadow, On }
    static int invalidCrossChecksFlagReported;
    static readonly decimal CrossChecksTolerance = .03m;

    static CrossChecksMode ReadCrossChecksMode()
    {
        var mode = OcrRuntimeSettings.Current ?? Environment.GetEnvironmentVariable("Ocr__CrossChecks");
        if (mode == "shadow") return CrossChecksMode.Shadow;
        if (mode == "on") return CrossChecksMode.On;
        if (mode is not (null or "" or "off") &&
            Interlocked.Exchange(ref invalidCrossChecksFlagReported, 1) == 0)
            CrossChecksLog(new { @event = "ocr_cross_checks_configuration", schemaVersion = 1,
                code = "INVALID_CROSS_CHECKS_MODE" });
        return CrossChecksMode.Off;
    }

    static void CrossChecksLog(object diagnostic)
    {
        try { Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(diagnostic)); }
        catch (Exception) { /* Diagnostics do not change extraction. */ }
    }

    static Regex CrossPattern(string pattern) => new(pattern,
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    // Label must identify the invoice number, not an order, contract, series
    // alone or arbitrary ID. A following value must occupy the entire next row.
    const string CrossNumberLabel =
        @"(?:(?:NR\.?|NUM[ĂA]R)\s*FACTUR(?:II|[ĂA])|(?:FACTUR[ĂA](?:\s+FISCAL[ĂA])?|(?:TAX\s+)?INVOICE)\s*(?:NR\.?|NO\.?|NUMBER|NUM[ĂA]R|#)|SERIA\s+[A-Z0-9/-]{1,24}\s+NR\.?)";
    static readonly Regex CrossInvoiceRow = CrossPattern(
        @"^\s*" + CrossNumberLabel + @"\s*[:#=]?\s*(?<value>[A-Z0-9][A-Z0-9/-]{0,59})?\s*$");
    static readonly Regex CrossNumberToken = CrossPattern(@"^[A-Z0-9][A-Z0-9/-]{0,59}$");
    static readonly Regex CrossCurrency = CrossPattern(
        @"\b(?:RON|LEI|EUR|USD|GBP|CHF|HUF|PLN|CZK|BGN|DKK|NOK|SEK|MDL|TRY)\b|€");
    const string CrossMoneyPattern = @"[-+]?\d+(?:[ .,\u00a0\u202f]\d{3})*[.,]\d{2}";
    const string CrossCurrencyPattern = @"(?:RON|LEI|EUR|USD|GBP|CHF|HUF|PLN|CZK|BGN|DKK|NOK|SEK|MDL|TRY|€)";
    static readonly Regex CrossBaseTotal = CrossPattern(
        @"^\s*TOTAL\s+BAZ[ĂA](?:\s+IMPOZABIL[ĂA])?\s*[:=]?\s*(?:" + CrossCurrencyPattern +
        @"\s*)?(?<amount>" + CrossMoneyPattern + @")\s*(?:" + CrossCurrencyPattern + @")?\s*$");
    static readonly Regex CrossVatTotal = CrossPattern(
        @"^\s*TOTAL\s+(?:TVA|VAT)\s*[:=]?\s*(?:" + CrossCurrencyPattern +
        @"\s*)?(?<amount>" + CrossMoneyPattern + @")\s*(?:" + CrossCurrencyPattern + @")?\s*$");
    static readonly Regex CrossPartialSettlement = CrossPattern(
        @"\b(?:AVANS|ADVANCE|DEPOZIT|DEPOSIT|BALANCE BROUGHT|ECHIVALENT|EQUIVALENT|ROUNDING|ROTUNJIRE|DISCOUNT|REDUCERE|PARTIAL PAYMENT)\b");
    static readonly Regex CrossRate = CrossPattern(@"(?<!\d)(\d{1,2}(?:[.,]\d+)?)\s*%");

    sealed record CrossChecksResult(string? Invoice, string? InvoiceEvidence,
        bool NumberConflict, bool CuiInvalid, bool CurrencyConflict, bool TotalConflict,
        bool VatConflict, bool Uncertain);

    static string[] CrossCurrencies(string text) => CrossCurrency.Matches(text)
        .Select(m => m.Value.ToUpperInvariant() is "LEI" ? "RON"
            : m.Value == "€" ? "EUR" : m.Value.ToUpperInvariant())
        .Distinct(StringComparer.Ordinal).ToArray();

    static bool CrossValidInvoiceToken(string token) => CrossNumberToken.IsMatch(token)
        && token.Any(char.IsAsciiDigit) && OcrTextSelection.DateTokens(token).Count == 0;

    static decimal? CrossExplicitAggregate(string[] rows, Regex label)
    {
        var matches = rows.Select(row => label.Match(row)).Where(m => m.Success).ToList();
        if (matches.Count == 0) return null;
        var values = matches.Select(m => Number(m.Groups["amount"].Value)).Distinct().ToList();
        return values.Count == 1 && values[0] >= 0 ? values[0] : null;
    }

    static bool CrossPrintedVatMismatch(OcrTax tax)
    {
        if (tax.Source != "Printed" || tax.Rate is < 0 or > 100 ||
            tax.Base < 0 || tax.Vat < 0 || CrossCurrencies(tax.Evidence).Length > 1)
            return false;
        // A rate or a VAT-only row is not independent printed base evidence.
        var till = OcrTextSelection.VatLabel(tax.Evidence);
        var rate = till.Success ? till : CrossRate.Match(tax.Evidence);
        if (!rate.Success) return false;
        var printedRate = Number(till.Success ? rate.Groups["rate"].Value : rate.Groups[1].Value);
        var amounts = Amounts.Matches(tax.Evidence[(rate.Index + rate.Length)..])
            .Select(m => Number(m.Value)).ToList();
        if (printedRate != tax.Rate || amounts.Count != 2 || amounts[0] != tax.Base || amounts[1] != tax.Vat)
            return false;
        var gross = tax.Base + tax.Vat;
        if (gross <= 0) return false;
        var expected = Rules.Money(gross * (tax.Rate / (100m + tax.Rate)));
        return Math.Abs(expected - tax.Vat) > CrossChecksTolerance;
    }

    static CrossChecksResult AssessCrossChecks(string text, Dictionary<string, OcrField> fields,
        List<OcrTax> taxes, bool uncertainRegion)
    {
        if (uncertainRegion) return new(null, null, false, false, false, false, false, true);
        var rows = text.Split('\n').Select(line => line.Trim()).ToArray();
        List<(string Value, string Evidence)> numbers = [];
        for (int i = 0; i < rows.Length; i++)
        {
            var match = CrossInvoiceRow.Match(rows[i]);
            if (!match.Success) continue;
            var token = match.Groups["value"].Value;
            var evidence = rows[i];
            if (token.Length == 0 && i + 1 < rows.Length)
            {
                token = rows[i + 1];
                evidence += "\n" + token;
            }
            if (CrossValidInvoiceToken(token))
                numbers.Add((token, evidence));
        }
        string? invoice = null, invoiceEvidence = null;
        bool numberConflict = false;
        // No positive invoice classification => no new number or invoice
        // warning, even if an auxiliary document mentions a valid number.
        if (numbers.Count > 0 && ClassifyDocument(text).Kind == DocumentClass.Invoice)
        {
            var distinct = numbers.Select(n => n.Value).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
            var existing = fields.GetValueOrDefault("invoice");
            if (distinct.Count > 1 ||
                (existing?.Value != null && !distinct.Contains(existing.Value, StringComparer.OrdinalIgnoreCase)))
                numberConflict = true;
            else if (existing == null && distinct.Count == 1)
            {
                invoice = numbers[0].Value;
                invoiceEvidence = numbers[0].Evidence;
            }
        }

        // Do not impose a Romanian checksum on foreign numeric identifiers.
        var cui = fields.GetValueOrDefault("cui")?.Value;
        bool cuiInvalid = fields.GetValueOrDefault("country")?.Value == "RO" &&
            !string.IsNullOrWhiteSpace(cui) && !Rules.ValidCui(cui);

        bool currencyConflict = false, totalConflict = false;
        var amountField = fields.GetValueOrDefault("amount");
        if (amountField?.State == "ReviewRequired" && amountField.Value != null &&
            Number(amountField.Value) is decimal gross && gross >= 0)
        {
            // Compare only the currency associated with the selected printed
            // total. Do not select the first currency appearing elsewhere.
            var printedAmounts = Amounts.Matches(amountField.Evidence)
                .Select(m => Number(m.Value)).Distinct().ToArray();
            var totalCurrencies = CrossCurrencies(amountField.Evidence);
            var proposedCurrency = fields.GetValueOrDefault("currency")?.Value;
            if (printedAmounts.Length == 1 && printedAmounts[0] == gross &&
                totalCurrencies.Length == 1 && proposedCurrency != null)
                currencyConflict = totalCurrencies[0] != proposedCurrency;

            // Compare independent, explicitly printed aggregate base and VAT
            // totals, not a possibly incomplete set of VAT rows. Ignore mixed
            // currencies, ambiguous total evidence and partial settlements.
            var allCurrencies = CrossCurrencies(text);
            if (printedAmounts.Length == 1 && printedAmounts[0] == gross &&
                allCurrencies.Length == 1 && !currencyConflict && !CrossPartialSettlement.IsMatch(text) &&
                CrossExplicitAggregate(rows, CrossBaseTotal) is decimal printedBase &&
                CrossExplicitAggregate(rows, CrossVatTotal) is decimal printedVat)
                totalConflict = Math.Abs(gross - (printedBase + printedVat)) > CrossChecksTolerance;
        }
        return new(invoice, invoiceEvidence, numberConflict, cuiInvalid, currencyConflict,
            totalConflict, taxes.Any(CrossPrintedVatMismatch), false);
    }

    public static OcrResult Parse(List<OcrPage> pages, string? companyCui)
    {
        using var timing = OcrTiming.Measure(OcrTiming.Stage.Parser);
        var cuiCoverageMode = ReadCuiCoverageMode();
        var classifierShadow = ReadDocumentClassifierShadow();
        var crossChecksMode = ReadCrossChecksMode();
        // Keep the #83 label-guard regression fix permanent. The three
        // development parser improvements #84-86 follow the runtime mode.
        var extraMode = OcrRuntimeSettings.Current ?? "on";
        List<OcrCandidate> candidates = [];
        foreach (var page in pages.SelectMany(DocumentSegmentation.Panels))
        {
            var segments = DocumentSegmentation.TextSections(page.Text);
            var ordinal = 0;
            var wordOffset = 0;
            foreach (var text in segments)
            {
                ordinal++;
                var currentOffset = wordOffset;
                var wordCount = Regex.Matches(text, @"\S+").Count;
                wordOffset += wordCount;
                if (classifierShadow)
                    ObserveDocumentClass(text, page.BoundaryReview || page.Error != null ||
                        page.FailureReason != null || segments.Count > 1);
                if (segments.Count > 1 && !Regex.IsMatch(text, @"(?i)TOTAL|FACTUR|INVOICE|BON\s+FISCAL"))
                    continue;
                Dictionary<string, OcrField> fields = [];
                List<OcrTax> taxes = [];
                List<string> warnings = [];
                if (page.BoundaryReview)
                    warnings.Add("BOUNDARY_REVIEW: OCR nu poate delimita sigur toate bonurile. Verifică sau corectează regiunile pe original. / OCR cannot safely delimit every receipt. Verify or correct the regions on the original.");
                if (page.RecognitionRotation != 0)
                    warnings.Add(
                        "ORIENTATION_REVIEW: Imaginea a necesitat o rotație de recunoaștere. Confirmă valorile pe original. / Recognition required image rotation. Confirm values against the original."
                    );
                void Put(string key, string? value, string evidence)
                {
                    if (!string.IsNullOrWhiteSpace(value))
                    {
                        var geometry = DocumentGeometry.Find(page, evidence, currentOffset, wordCount);
                        fields[key] = new(
                            value,
                            page.Number,
                            evidence,
                            Confidence: geometry.Confidence,
                            Box: geometry.Box,
                            RawValue: evidence,
                            Source: page.Method
                        );
                    }
                }
                var detectedType = Regex.Match(text, @"(?i)FACTUR[ĂA]|INVOICE|BON\s+FISCAL");
                if (detectedType.Success)
                    Put(
                        "documentType",
                        Regex.IsMatch(detectedType.Value, @"(?i)FACTUR|INVOICE") ? "Invoice" : "Receipt",
                        detectedType.Value
                    );
                var lines = text.Split('\n').Select(x => x.Trim()).Where(x => x != "").ToList();
                var description = lines.FirstOrDefault(l =>
                    Regex.IsMatch(l, @"(?i)^(?:DESCRIERE|DENUMIRE|DESCRIPTION|ITEM|SERVICII)\s*[:\-]\s*\S")
                );
                if (description != null)
                    Put(
                        "description",
                        Regex.Replace(
                            description,
                            @"(?i)^(?:DESCRIERE|DENUMIRE|DESCRIPTION|ITEM|SERVICII)\s*[:\-]\s*",
                            ""
                        )[
                            ..Math.Min(
                                240,
                                Regex
                                    .Replace(
                                        description,
                                        @"(?i)^(?:DESCRIERE|DENUMIRE|DESCRIPTION|ITEM|SERVICII)\s*[:\-]\s*",
                                        ""
                                    )
                                    .Length
                            )
                        ],
                        description
                    );
                // Distinguish issue date from due date before proposing a date.
                // A bare date is safe only when no competing printed dates exist.
                var dateCandidates = lines
                    .SelectMany((line, lineIndex) => OcrTextSelection.DateTokens(line)
                        .Select(m => new { Match = m, Line = line, LineIndex = lineIndex }))
                    .ToList();
                var issueDates = dateCandidates.Where(x => Regex.IsMatch(x.Line,
                    @"(?i)\b(?:DATA\s*(?:EMITERII|EMISIEI|BONULUI|FACTURII)|EMIS(?:A|Ă)|ISSUE\s*DATE|INVOICE\s*DATE|DATE\s*OF\s*ISSUE)\b")
                    && !Regex.IsMatch(x.Line, @"(?i)\b(?:SCADEN[TȚ][AĂ]|DUE\s*DATE|PAY\s*BY)\b")).ToList();
                var eligibleDates = issueDates.Count > 0 ? issueDates : dateCandidates.Where(x =>
                    !Regex.IsMatch(x.Line, @"(?i)\b(?:SCADEN[TȚ][AĂ]|DUE\s*DATE|PAY\s*BY)\b")).ToList();
                var distinctDates = eligibleDates.Select(x => x.Match.Value).Distinct().ToList();
                var date = eligibleDates.Count > 0 ? eligibleDates[0].Match : Regex.Match("", @"\d+");
                if (distinctDates.Count > 1)
                {
                    var geometry = DocumentGeometry.Find(page, date.Value, currentOffset, wordCount);
                    fields["date"] = new(null, page.Number, string.Join(" / ", distinctDates),
                        "Ambiguous", geometry.Confidence, geometry.Box, date.Value, page.Method);
                    warnings.Add("DATE_MULTIPLE: Există mai multe date posibile. Selectează data emiterii. / Multiple candidate dates; select the issue date.");
                }
                var normalizedDate = date.Success ? OcrTextSelection.NormalizeDate(date.Value) : null;
                if (distinctDates.Count == 1 && normalizedDate != null)
                {
                    var parts = Regex.Replace(date.Value, @"\s+", "").Split('/');
                    // Romanian fiscal receipts and Romanian invoice headings use
                    // day/month/year. Unknown foreign slash dates still need review.
                    var romanian = OcrTextLearning.IsFiscalReceipt(lines)
                        || lines.Any(l => Regex.IsMatch(l, @"(?i)^\s*FACTUR[ĂA]\b"))
                            && lines.Any(l => Regex.IsMatch(l, @"(?i)\b(?:CUI|CIF|COD\s+FISCAL)\b"));
                    if (!romanian && parts.Length == 3 && parts[0].Length <= 2
                        && int.TryParse(parts[0], out var first)
                        && int.TryParse(parts[1], out var second)
                        && first <= 12 && second <= 12 && first != second)
                    {
                        var geometry = DocumentGeometry.Find(page, date.Value, currentOffset, wordCount);
                        fields["date"] = new(null, page.Number, date.Value, "Ambiguous",
                            geometry.Confidence, geometry.Box, date.Value, page.Method);
                        warnings.Add(
                            "DATE_AMBIGUOUS: Confirmă manual ziua și luna de pe original. / Confirm the printed day and month manually.");
                    }
                    else
                        Put("date", normalizedDate, date.Value);
                }
                var cuiMatches = Regex
                    .Matches(text, @"(?i)\b(?:C\s*\.?\s*U\s*\.?\s*I\s*\.?|C\s*\.?\s*I\s*\.?\s*F\s*\.?|COD\s+FISCAL|VAT\s*(?:ID|NO))\s*[:#-]?\s*(R[O0][ \u00a0\u202f]*)?([0-9]+)(?![\p{L}\d.,/-])")
                    .Select(m => m)
                    .ToList();
                var cui = cuiMatches.Select(m => Rules.Cui(m.Groups[2].Value)).Distinct().ToList();
                // Never infer a tenant's fiscal identity from a sample CUI.
                // Without a configured company CUI, leave the company-VAT branch
                // unclassified and require explicit human review/configuration.
                var company = Rules.Cui(companyCui);
                var printedCompany = company.Length == 0
                    ? null
                    : Regex.Match(text, @"(?i)\bR[O0][ \u00a0\u202f]*" + Regex.Escape(company) + @"\b");
                var hasCompanyCui = (printedCompany?.Success ?? false) || (company != "" && cui.Contains(company));
                string? companyEvidence = hasCompanyCui
                    ? printedCompany?.Success == true ? printedCompany.Value
                        : cuiMatches.First(m => Rules.Cui(m.Groups[2].Value) == company).Value
                    : null;
                var supplier = cui.FirstOrDefault(x => x != company);
                var legacySupplierMatch = supplier == null ? null
                    : cuiMatches.First(m => Rules.Cui(m.Groups[2].Value) == supplier);
                string? selectedCui = legacySupplierMatch == null ? null
                    : Rules.OcrReceiptCui(legacySupplierMatch.Groups[1].Value + legacySupplierMatch.Groups[2].Value);
                string? selectedEvidence = legacySupplierMatch?.Value;
                string? selectedCountry = legacySupplierMatch == null ? null : "RO";
                // Country inference uses explicit supplier-address clues, not a
                // generic guess from document language or invoice currency.
                var supplierBlock = string.Join(" ", lines.Take(12));
                var countryClues = new (string Code, string Pattern)[]
                {
                    ("DE", @"(?i)\b(?:GERMANY|DEUTSCHLAND|GERMANIA|BERLIN|HAMBURG|MÜNCHEN|MUNICH)\b"),
                    ("FR", @"(?i)\b(?:FRANCE|FRANȚA|FRANTA|PARIS|LYON)\b"),
                    ("IT", @"(?i)\b(?:ITALY|ITALIA|MILANO|MILAN|ROMA|ROME)\b"),
                    ("ES", @"(?i)\b(?:SPAIN|ESPANA|ESPAÑA|SPANIA|MADRID|BARCELONA)\b"),
                    ("AT", @"(?i)\b(?:AUSTRIA|ÖSTERREICH|VIENNA|WIEN|VIENA)\b"),
                    ("HU", @"(?i)\b(?:HUNGARY|UNGARIA|MAGYARORSZÁG|BUDAPEST)\b"),
                    ("GB", @"(?i)\b(?:UNITED KINGDOM|GREAT BRITAIN|LONDON|REGATUL UNIT)\b"),
                    ("US", @"(?i)\b(?:UNITED STATES|USA|NEW YORK|SAN FRANCISCO)\b"),
                    ("NL", @"(?i)\b(?:NETHERLANDS|OLANDA|AMSTERDAM)\b"),
                    ("BE", @"(?i)\b(?:BELGIUM|BELGIA|BRUSSELS|BRUXELLES)\b"),
                    ("CH", @"(?i)\b(?:SWITZERLAND|ELVEȚIA|ELVETIA|SCHWEIZ|ZÜRICH|ZURICH)\b"),
                    ("BG", @"(?i)\b(?:BULGARIA|SOFIA)\b"),
                    ("GR", @"(?i)\b(?:GREECE|GRECIA|ATHENS|ATENA)\b"),
                    ("PL", @"(?i)\b(?:POLAND|POLONIA|WARSZAWA|WARSAW)\b"),
                };
                var foreign = countryClues
                    .Select(c => (c.Code, Evidence: Regex.Match(supplierBlock, c.Pattern)))
                    .FirstOrDefault(c => c.Evidence.Success);
                bool companyUncertain = false;
                if (cuiCoverageMode != CuiCoverageMode.Off)
                {
                    var foreignCountry = foreign.Evidence?.Success == true ? foreign.Code : null;
                    var proposed = AssessCuiCoverage(page, text, currentOffset, company, foreignCountry, selectedCui, selectedEvidence);
                    CuiCoverageLog(new
                    {
                        @event = "ocr_cui_coverage", schemaVersion = 2,
                        mode = cuiCoverageMode == CuiCoverageMode.Shadow ? "shadow" : "on",
                        legacyPresent = selectedCui == null ? 0 : 1,
                        v2Present = proposed.Value == null ? 0 : 1,
                        valueChanged = string.Equals(selectedCui, proposed.Value, StringComparison.Ordinal) ? 0 : 1,
                        buyerExcluded = proposed.BuyerExcluded, nearCompany = proposed.NearCompany,
                        legacyExcluded = proposed.LegacyExcluded ? 1 : 0,
                        conflict = proposed.Conflict ? 1 : 0, invalidChecksum = proposed.InvalidChecksum ? 1 : 0
                    });
                    if (cuiCoverageMode == CuiCoverageMode.On)
                    {
                        selectedCui = proposed.Value;
                        selectedEvidence = proposed.Evidence;
                        if (foreignCountry == null && selectedCui != null)
                        {
                            selectedCountry = "RO";
                            var selectedDigits = Rules.Cui(selectedCui);
                            if (!cui.Contains(selectedDigits)) cui.Add(selectedDigits);
                        }
                        // Preserve exact legacy evidence; the extended labels may add
                        // another exact match, never erase a positive one.
                        companyEvidence ??= proposed.CompanyEvidence;
                        hasCompanyCui = companyEvidence != null;
                        companyUncertain = !hasCompanyCui && proposed.NearCompany > 0;
                        if (proposed.InvalidChecksum)
                            warnings.Add("CUI_OCR_CHECKSUM: CUI-ul citit nu trece verificarea cifrei de control; confirmă originalul. / Printed fiscal ID fails its checksum; verify the original.");
                        if (proposed.NearCompany > 0)
                            warnings.Add("CUI_OCR_NEAR_COMPANY: Un identificator diferă de CUI-ul companiei printr-o cifră schimbată, lipsă sau în plus; verifică rolul și originalul. / A fiscal ID differs from the company ID by one digit substitution, insertion or deletion; verify the role and original.");
                        if (proposed.Conflict)
                            warnings.Add("CUI_OCR_CONFLICT: Identitatea sau rolul fiscal este ambiguu; verifică originalul. / Fiscal identity or role is ambiguous; verify the original.");
                    }
                }
                if (hasCompanyCui)
                    Put("hasCompanyCui", "true", companyEvidence!);
                if (selectedEvidence != null)
                {
                    Put("cui", selectedCui, selectedEvidence);
                    Put("country", selectedCountry, selectedEvidence);
                }
                if (foreign.Evidence != null && foreign.Evidence.Success)
                {
                    Put("country", foreign.Code, foreign.Evidence.Value);
                    if (hasCompanyCui)
                        warnings.Add("CUI-ul companiei apare într-un document de furnizor străin. Verifică țara. / Company CUI appears on a foreign document; verify supplier country.");
                }
                else if (hasCompanyCui || cui.Count > 0 || Regex.IsMatch(supplierBlock, @"(?i)\b(?:ROMANIA|ROMÂNIA|BUCUREȘTI|BUCURESTI|CLUJ-NAPOCA|TIMIȘOARA|TIMISOARA|IAȘI|IASI)\b"))
                {
                    if (!fields.ContainsKey("country"))
                        Put("country", "RO", "Romania / CUI RO");
                    if (!hasCompanyCui && company.Length > 0 && !companyUncertain)
                    {
                        Put("hasCompanyCui", "false", "Configured company CUI " + company + " not detected");
                        warnings.Add("CUI-ul companiei configurate (" + company + ") nu a fost detectat; confirmă pe document. / Configured company CUI (" + company + ") was not detected; confirm against the source.");
                    }
                }
                if (company.Length == 0 && (cui.Count > 0 || fields.GetValueOrDefault("country")?.Value == "RO"))
                    warnings.Add("COMPANY_IDENTITY_NOT_CONFIGURED: Configurează CUI-ul companiei înainte de clasificarea fiscală. / Configure the company VAT ID before determining the VAT treatment.");
                if (company != "" && !hasCompanyCui && cui.Count > 0)
                    warnings.Add(
                        "CUI-ul companiei nu a fost detectat; confirmă pe original. / Company VAT ID was not detected; check the original."
                    );
                int receiptNumberCandidate = 0, exemptCategoryRows = 0, supplierTrimCandidate = 0;
                var invoice = Regex.Match(
                    text,
                    @"(?im)(?:FACTUR[ĂA](?:\s+FISCAL[ĂA])?|INVOICE|BON(?:\s+FISCAL)?|DOCUMENT)\s*(?:NR\.?|NO\.?|NUMBER|#)\s*[:#-]?\s*(?!FACTUR(?:II|[ĂA])\b)([A-Z0-9/-]+)"
                );
                if (invoice.Success)
                    Put("invoice", invoice.Groups[1].Value, invoice.Value);
                else if (extraMode != "off" && fields.GetValueOrDefault("documentType")?.Value == "Receipt"
                    && page.Error == null && page.FailureReason == null
                    && !page.BoundaryReview && segments.Count == 1
                    && lines.Any(line => Regex.IsMatch(line, @"(?i)^BON\s+FISCAL\s*$")))
                {
                    var receiptNumbers = lines.Select(line => Regex.Match(line,
                        @"(?i)^NUM[ĂA]R\s+BON\s*[:#]\s*(?<number>[0-9]{1,20})\s*$"))
                        .Where(match => match.Success).ToList();
                    if (receiptNumbers.Select(match => match.Groups["number"].Value).Distinct().Count() == 1)
                    {
                        receiptNumberCandidate = 1;
                        if (extraMode == "on")
                            Put("invoice", receiptNumbers[0].Groups["number"].Value, receiptNumbers[0].Value);
                    }
                }
                var currency = Regex.Match(
                    text,
                    @"\b(RON|LEI|EUR|USD|GBP|CHF|HUF|PLN|CZK|BGN|DKK|NOK|SEK|MDL|TRY)\b",
                    RegexOptions.IgnoreCase
                );
                if (currency.Success)
                    Put(
                        "currency",
                        currency.Value.ToUpperInvariant() == "LEI" ? "RON" : currency.Value.ToUpperInvariant(),
                        currency.Value
                    );
                else if (text.Contains('€'))
                    Put("currency", "EUR", "€");
                else
                {
                    var symbol = Regex.Match(text, @"[$£]");
                    if (symbol.Success)
                    {
                        var geometry = DocumentGeometry.Find(page, symbol.Value, currentOffset, wordCount);
                        fields["currency"] = new(
                            null,
                            page.Number,
                            symbol.Value,
                            "Ambiguous",
                            geometry.Confidence,
                            geometry.Box,
                            symbol.Value,
                            page.Method
                        );
                        warnings.Add(
                            "CURRENCY_AMBIGUOUS: Simbolul nu identifică sigur moneda. Selectează moneda de pe document. / Currency symbol is ambiguous. Select the document currency."
                        );
                    }
                }
                // A last matching number can be change, an advance, or a RON
                // equivalent. Prefer labelled payable/gross totals; ambiguous
                // alternatives need a human choice rather than a silent guess.
                bool ExemptCategory(string row) => fields.GetValueOrDefault("documentType")?.Value == "Receipt"
                    && Regex.IsMatch(row, @"(?i)^\s*TOTAL\s+EXCEPTAT(?:[ĂA])?\b");
                if (extraMode == "shadow")
                    exemptCategoryRows = lines.Count(ExemptCategory);
                var totalCandidates = lines
                    .Where(l => Regex.IsMatch(l,
                        @"(?i)\b(?:TOTAL|SUMA(?:\s+TOTAL[ĂA])?\s+(?:DE\s+)?(?:PLAT[ĂA]|ACHITAT[ĂA])|VALOARE(?:A)?\s+TOTAL[ĂA]|AMOUNT\s+DUE|GRAND\s+TOTAL)\b")
                        && !(extraMode == "on" && ExemptCategory(l))
                        && !Regex.IsMatch(l,
                            @"(?i)SUB[ -]?TOTAL|TOTAL\s*(?:TVA|TAX|VAT|BAZ[ĂA])|REST|CHANGE|AVANS|ADVANCE|ECHIVALENT|EQUIVALENT|BALANCE\s+BROUGHT"))
                    .Select(l => new
                    {
                        Line = l,
                        Amounts = Amounts.Matches(l).Select(m => Number(m.Value))
                            .Where(v => v != null).Select(v => v!.Value).ToList(),
                        Score = Regex.IsMatch(l,
                            @"(?i)TOTAL\s*DE\s*PLAT[ĂA]|TOTAL\s*GENERAL|GRAND\s+TOTAL|AMOUNT\s+DUE|(?:DE\s+)?ACHITAT[ĂA]?")
                            ? 2 : 1
                    })
                    .Where(x => x.Amounts.Count > 0)
                    .ToList();
                // OCR often puts a label and its right-hand value on
                // separate rows. Accept only an immediate, value-only line.
                for (int i=0;i+1<lines.Count;i++)
                {
                    if(!Regex.IsMatch(lines[i],@"(?i)^\s*(?:TOTAL(?:\s+(?:DE\s+PLAT[ĂA]|GENERAL))?|GRAND\s+TOTAL|AMOUNT\s+DUE)\s*(?:RON|LEI|EUR|USD|GBP|CHF|HUF|PLN|CZK|BGN|DKK|NOK|SEK|MDL|TRY)?\s*[:=]?\s*$")) continue;
                    var value=Regex.Match(lines[i+1],@"(?i)^\s*(?:RON|LEI|EUR|USD|GBP|CHF|HUF|PLN|CZK|BGN|DKK|NOK|SEK|MDL|TRY)?\s*(?<amount>[-+]?\d+(?:[ .,\u00a0\u202f]\d{3})*[.,]\d{2})\s*(?:RON|LEI|EUR|USD|GBP|CHF|HUF|PLN|CZK|BGN|DKK|NOK|SEK|MDL|TRY)?\s*$");
                    if(value.Success && Number(value.Groups["amount"].Value) is decimal gross)
                        totalCandidates.Add(new { Line=lines[i]+"\n"+lines[i+1], Amounts=new List<decimal>{gross},
                            Score=Regex.IsMatch(lines[i],@"(?i)DE\s+PLAT|GENERAL|GRAND\s+TOTAL|AMOUNT\s+DUE")?2:1 });
                }
                if (totalCandidates.Count > 0)
                {
                    var bestScore = totalCandidates.Max(x => x.Score);
                    var best = totalCandidates.Where(x => x.Score == bestScore).ToList();
                    var alternatives = best.SelectMany(x => x.Amounts).Distinct().ToList();
                    if (alternatives.Count == 1)
                        Put("amount", alternatives[0].ToString("0.00", CultureInfo.InvariantCulture), best[0].Line);
                    else
                    {
                        var evidence = string.Join(" / ", best.Select(x => x.Line).Distinct());
                        var geometry = DocumentGeometry.Find(page, best[0].Line, currentOffset, wordCount);
                        fields["amount"] = new(null, page.Number, evidence, "Ambiguous",
                            geometry.Confidence, geometry.Box, evidence, page.Method);
                        warnings.Add("TOTAL_AMBIGUOUS: Sunt mai multe totaluri posibile. Confirmă suma de plată pe original. / Multiple possible totals; verify the payable amount.");
                    }
                }
                foreach (var line in lines)
                {
                    var rate = Regex.Match(line, @"(?<!\d)(\d{1,2}(?:[.,]\d+)?)\s*%");
                    var tillRate = OcrTextSelection.VatLabel(line);
                    if (!rate.Success && !tillRate.Success)
                        continue;
                    if (tillRate.Success) rate = tillRate;
                    if (!Regex.IsMatch(line, @"(?i)\b(?:TVA|VAT|TAX)\b"))
                    {
                        warnings.Add(
                            "VAT_AMOUNT_NOT_PRINTED: Cota nu dovedește TVA-ul plătit; verifică documentul. / A rate alone does not prove paid VAT; check the document."
                        );
                        continue;
                    }
                    var pct = Number(tillRate.Success ? tillRate.Groups["rate"].Value : rate.Groups[1].Value);
                    if (pct == null)
                        continue;
                    if (pct is 5 or 19)
                        warnings.Add(
                            "VAT_RATE_UNSUPPORTED: Cotele 5% și 19% sunt dezactivate. Nu schimba automat cota citită. / Rates 5% and 19% are disabled. Do not automatically change the extracted rate."
                        );
                    var numbers = Amounts
                        .Matches(line[(rate.Index + rate.Length)..])
                        .Select(m => Number(m.Value))
                        .Where(n => n != null)
                        .Select(n => n!.Value)
                        .ToList();
                    if (numbers.Count >= 2)
                        taxes.Add(new(pct.Value, numbers[0], numbers[1], page.Number, line));
                    else if (numbers.Count == 1 && pct == 0)
                        taxes.Add(new(0, numbers[0], 0, page.Number, line));
                    else if (numbers.Count == 1 && Regex.IsMatch(line, @"(?i)TVA|VAT|TAX"))
                    {
                        var paid = numbers[0];
                        taxes.Add(new(pct.Value, Rules.Money(paid * 100 / pct.Value), paid, page.Number, line, Source: "Derived"));
                        warnings.Add(
                            "Baza TVA a fost dedusă din TVA; verifică baza exactă de pe document. / VAT base was derived; verify the exact printed base."
                        );
                    }
                }
                // Explicit exempt category: this is a printed OCR proposal, not
                // a fiscal decision. Do not invent a rate or overwrite another
                // zero-rate proposal. Off/Shadow retain their prior output.
                if (extraMode == "on" && fields.GetValueOrDefault("documentType")?.Value == "Receipt"
                    && page.Error == null && page.FailureReason == null && !page.BoundaryReview
                    && segments.Count == 1 && !taxes.Any(tax => tax.Rate == 0)
                    && Number(fields.GetValueOrDefault("amount")?.Value ?? "") is decimal payable && payable >= 0
                    && ClassifyDocument(text).Kind == DocumentClass.FiscalReceiptRO)
                {
                    var exemptLines = lines.Where(line =>
                        Regex.IsMatch(line, @"(?i)^\s*TOTAL\s+EXCEPTAT(?:[ĂA])?\s+S\b")).ToList();
                    var exemptMatches = exemptLines.Select(line => Regex.Match(line,
                        @"(?i)^\s*TOTAL\s+EXCEPTAT(?:[ĂA])?\s+S\s*[:=]?\s*(?<amount>[-+]?\d+(?:[ .,\u00a0\u202f]\d{3})*[.,]\d{2})\s*(?:RON|LEI)?\s*$")).ToList();
                    // A malformed/ambiguous explicit row must not be discarded
                    // merely because a different row contains one clean value.
                    var values = exemptMatches.Select(match => match.Success
                        ? Number(match.Groups["amount"].Value) : null).ToList();
                    if (values.Count > 0 && values.All(value => value.HasValue)
                        && values.Distinct().Count() == 1 && values[0] is decimal exempt
                        && exempt >= 0 && exempt <= payable)
                        taxes.Add(new(0, exempt, 0, page.Number, exemptLines[0]));
                }
                var name = lines.FirstOrDefault(l =>
                    l.Length >= 3
                    && !Regex.IsMatch(l, @"(?i)BON\s+FISCAL|FACTURA|INVOICE|CUI|CIF|TOTAL|\d{2}[./]\d{2}[./]\d{4}")
                );
                // A payment label can share a reconstructed line with the end of the seller name.
                if (extraMode != "off" && name != null && fields.GetValueOrDefault("documentType")?.Value == "Invoice")
                {
                    var trimmedName = Regex.Replace(name,
                        @"(?<=\bSRL)\s+(?:TERMEN DE PLAT[ĂA]|PAYMENT TERMS)\s*:.*$",
                        "", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
                    supplierTrimCandidate = trimmedName != name ? 1 : 0;
                    if (extraMode == "on") name = trimmedName;
                }
                if (extraMode == "shadow")
                    CrossChecksLog(new { @event = "ocr_field_refinements", schemaVersion = 1, mode = "shadow",
                        receiptNumberCandidate, exemptCategoryRows, supplierTrimCandidate });
                Put("supplier", name, name ?? "");
                if (taxes.Select(t => t.Rate).Distinct().Count() != taxes.Count)
                    warnings.Add(
                        "Mai multe valori pentru aceeași cotă; verifică și cumulează baza/TVA. / Multiple entries for one rate; verify and aggregate."
                    );
                warnings.Add(
                    "Propuneri OCR: verifică toate valorile pe original. / OCR suggestions: verify all values against the original."
                );
                if (taxes.Count == 0 && Regex.IsMatch(text, @"(?i)\b(?:TVA|VAT)\b"))
                    warnings.Add(
                        "VAT_UNCERTAIN: TVA-ul plătit nu a putut fi citit. Verifică originalul; nu presupune zero. / Paid VAT could not be read. Check the original; do not assume zero."
                    );
                taxes = taxes
                    .Select(t =>
                    {
                        var geometry = DocumentGeometry.Find(page, t.Evidence, currentOffset, wordCount);
                        return t with { Box = geometry.Box, Confidence = geometry.Confidence };
                    })
                    .ToList();
                // A strongly identifiable fiscal receipt remains a useful
                // review candidate even when its monetary line is unreadable.
                // Never invent a total or VAT, or turn arbitrary text into a receipt.
                bool identifiableReceipt = fields.GetValueOrDefault("documentType")?.Value == "Receipt"
                    && !string.IsNullOrWhiteSpace(fields.GetValueOrDefault("date")?.Value)
                    && !string.IsNullOrWhiteSpace(fields.GetValueOrDefault("cui")?.Value);
                if (identifiableReceipt && !fields.ContainsKey("amount"))
                    warnings.Add("TOTAL_MISSING: Totalul nu a putut fi citit. Verifică și introdu suma de pe original. / Total could not be read. Check and enter the printed amount.");
                if (fields.ContainsKey("amount") || fields.ContainsKey("invoice") || taxes.Count > 0 || identifiableReceipt)
                {
                    if (crossChecksMode != CrossChecksMode.Off)
                    {
                        CrossChecksResult? check = null;
                        try
                        {
                            check = AssessCrossChecks(text, fields, taxes, page.BoundaryReview ||
                                page.Error != null || page.FailureReason != null || segments.Count > 1);
                        }
                        catch (Exception)
                        {
                            CrossChecksLog(new { @event = "ocr_cross_checks_diagnostic", schemaVersion = 1,
                                code = "CROSS_CHECK_EVIDENCE_UNAVAILABLE" });
                        }
                        if (check != null)
                        {
                            CrossChecksLog(new
                            {
                                @event = "ocr_cross_checks", schemaVersion = 1,
                                mode = crossChecksMode == CrossChecksMode.Shadow ? "shadow" : "on",
                                invoiceMissingRecovered = check.Invoice != null ? 1 : 0,
                                numberConflict = check.NumberConflict ? 1 : 0,
                                cuiInvalid = check.CuiInvalid ? 1 : 0,
                                currencyConflict = check.CurrencyConflict ? 1 : 0,
                                totalConflict = check.TotalConflict ? 1 : 0,
                                vatConflict = check.VatConflict ? 1 : 0,
                                uncertain = check.Uncertain ? 1 : 0
                            });
                            if (crossChecksMode == CrossChecksMode.On)
                            {
                                if (check.Invoice != null && !fields.ContainsKey("invoice"))
                                    Put("invoice", check.Invoice, check.InvoiceEvidence!);
                                if (check.NumberConflict)
                                    warnings.Add("OCR_XCHECK_INVOICE_NUMBER: Există numere de factură diferite; confirmă numărul tipărit. / Invoice number evidence differs; verify the printed number.");
                                if (check.CuiInvalid)
                                    warnings.Add("OCR_XCHECK_CUI: Verifică CUI-ul românesc pe original; cifra de control nu concordă. / Verify the Romanian fiscal ID; its checksum differs.");
                                if (check.CurrencyConflict)
                                    warnings.Add("OCR_XCHECK_CURRENCY: Moneda de lângă total diferă de moneda propusă. Verifică originalul. / Currency next to the total differs from the proposed currency. Check the original.");
                                if (check.TotalConflict)
                                    warnings.Add("OCR_XCHECK_TOTAL: Totalul diferă de suma bazei totale și TVA-ului total citite. Verifică originalul. / Printed gross differs from the sum of the extracted aggregate base and VAT. Check the original.");
                                if (check.VatConflict)
                                    warnings.Add("OCR_XCHECK_VAT_RATE: Baza, TVA-ul și cota citite nu concordă aritmetic. Verifică valorile tipărite; nu modifica automat cota. / Extracted base, VAT and rate disagree arithmetically. Verify printed values; do not automatically change the rate.");
                            }
                        }
                    }
                    candidates.Add(
                        new(
                            CandidateId(page.Number, text, ordinal, page.Region),
                            [page.Number],
                            fields,
                            taxes,
                            warnings,
                            DocumentSegmentation.RegionsFor(page, currentOffset, wordCount, segments.Count > 1)
                        )
                    );
                }
            }
        }
        candidates = DocumentSegmentation.Group(pages, candidates);
        return new(
            "Tesseract",
            pages.Any(p => p.Error != null) ? "PartiallyProcessed"
                : candidates.Count > 0 ? "ReviewRequired"
                : "ManualEntryRequired",
            string.Join("\n\n", pages.Select(p => p.Text)),
            pages,
            candidates,
            pages.Where(p => !candidates.Any(c => c.Pages.Contains(p.Number))).Select(p => p.Number).ToArray()
        );
    }
}

public sealed class LocalDocumentExtractor(IConfiguration config) : IDocumentExtractor
{
    public string Version => "receipt-parser/3";
    OcrProviderHealth? cached;
    DateTime checkedAt;
    readonly SemaphoreSlim healthLock = new(1, 1);

    public static string[] MissingModels(string requested, string? installed) =>
        requested
            .Split('+', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Where(language =>
                !(installed ?? "")
                    .Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                    .Contains(language, StringComparer.Ordinal)
            )
            .ToArray();

    public async Task<OcrProviderHealth> Health(CancellationToken ct)
    {
        await healthLock.WaitAsync(ct);
        try
        {
            if (cached != null && DateTime.UtcNow - checkedAt < TimeSpan.FromMinutes(1))
                return cached;
            async Task<string?> Check(string executable, string argument)
            {
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
                timeout.CancelAfter(TimeSpan.FromSeconds(5));
                try
                {
                    return await Run(executable, [argument], timeout.Token, true);
                }
                catch (Exception) when (!ct.IsCancellationRequested)
                {
                    return null;
                }
            }
            var tools = await Task.WhenAll(
                Check(config["Ocr:PdfText"] ?? "pdftotext", "-v"),
                Check(config["Ocr:PdfInfo"] ?? "pdfinfo", "-v"),
                Check(config["Ocr:PdfRenderer"] ?? "pdftoppm", "-v"),
                Check(config["Ocr:ImageRotator"] ?? "convert", "-version")
            );
            var paddle = await PaddleOcrClient.Health(config, ct);
            string? First(string? value) =>
                value
                    ?.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                    .FirstOrDefault();
            var text = First(tools[0]);
            var image = paddle.Engine;
            const string languages = "ro+en";
            var missing = MissingModels(languages, string.Join("\n", paddle.Languages));
            var normalization = tools[1] != null && tools[2] != null ? "Ready" : "Unavailable";
            var ready =
                text != null && image != null && missing.Length == 0 && normalization == "Ready" && tools[3] != null;
            cached = new(
                ready ? "Ready" : image == null ? "Unavailable" : "Partial",
                Version,
                text,
                image,
                languages,
                missing,
                normalization,
                tools[3] != null ? "Ready" : "Unavailable"
            );
            checkedAt = DateTime.UtcNow;
            return cached;
        }
        finally
        {
            healthLock.Release();
        }
    }

    public Task<OcrResult> Extract(byte[] bytes, string name, string mime, string? companyCui, CancellationToken ct) =>
        ExtractProgress(bytes, name, mime, companyCui, _ => Task.CompletedTask, ct);

    // A PDF may contain native text (for example a title or a partial
    // hidden text layer) AND photographs of receipts. Do not treat any text
    // layer as proof that all visible documents have been read.
    public static HashSet<int> RasterReceiptPages(string inventory)
    {
        var pages = new HashSet<int>();
        foreach (System.Text.RegularExpressions.Match image in Regex.Matches(inventory, @"(?m)^\s*(\d+)\s+\d+\s+image\s+(\d+)\s+(\d+)\b"))
            if (int.TryParse(image.Groups[1].Value, out var page)
                && int.TryParse(image.Groups[2].Value, out var width)
                && int.TryParse(image.Groups[3].Value, out var height)
                && page > 0 && Math.Min(width,height) >= 100 && (long)width * height >= 50000)
                pages.Add(page);
        return pages;
    }

    public static OcrPage PreferCompletePage(OcrPage native, OcrPage raster, string? companyCui)
    {
        var textCandidates = ReceiptParser.Parse([native], companyCui).Candidates;
        var imageCandidates = ReceiptParser.Parse([raster], companyCui).Candidates;
        int Strength(List<OcrCandidate> items) => items.Sum(c => c.Fields.Count);
        bool separated = raster.DetectedRegions is { Count: > 1 } && imageCandidates.Count > 1;
        bool useRaster = imageCandidates.Count > textCandidates.Count
            || (separated && imageCandidates.Count == textCandidates.Count)
            || (imageCandidates.Count == textCandidates.Count && Strength(imageCandidates) > Strength(textCandidates));
        // A disagreement not explained by independently checked regions
        // is exposed for visual review instead of merging unrelated totals.
        bool uncertain = raster.BoundaryReview || native.BoundaryReview
            || (textCandidates.Count != imageCandidates.Count && !separated && textCandidates.Count > 0)
            || (textCandidates.Count > imageCandidates.Count);
        return (useRaster ? raster : native) with { BoundaryReview = uncertain };
    }

    public Task<OcrResult> ExtractProgress(
        byte[] bytes, string name, string mime, string? companyCui,
        Func<OcrProgress, Task> progress, CancellationToken ct
    ) => ExtractIntake(bytes, name, mime, companyCui, null, progress, ct);

    public async Task<OcrResult> ExtractIntake(
        byte[] bytes, string name, string mime, string? companyCui, string? receiptMode,
        Func<OcrProgress, Task> progress, CancellationToken ct
    )
    {
        // The performance pilot is separately opt-in, and never active in
        // Off/Shadow or when the setting is unavailable. The existing path
        // remains the default until independent real-document acceptance.
        bool singleReceipt = receiptMode == "Single";
        bool fastMultiple = receiptMode == "Multiple" && OcrRuntimeSettings.Current == "on"
            && config["Ocr:FastMultiplePilot"] == "on";
        var temp = Path.Combine(Path.GetTempPath(), "decont-ocr-" + Guid.NewGuid());
        Directory.CreateDirectory(temp);
        try
        {
            var input = Path.Combine(temp, "original" + Path.GetExtension(name));
            await File.WriteAllBytesAsync(input, bytes, ct);
            await progress(new("Normalizing", 0, 0, 0));
            Dictionary<int, int> rotations = [];
            HashSet<int> rasterPages = [];
            List<string> images = [];
            if (mime == "application/pdf")
            {
                var info = await Run(config["Ocr:PdfInfo"] ?? "pdfinfo", [input], ct);
                var count = Regex.Match(info, @"(?m)^Pages:\s*(\d+)");
                Guard.Require(
                    count.Success && int.Parse(count.Groups[1].Value) <= (config.GetValue<int?>("Ocr:MaxPages") ?? 50),
                    "ocr_pages",
                    "Fișierul depășește limita OCR. Completează manual sau separă documentele.",
                    "File exceeds the OCR page limit. Enter manually or separate documents."
                );
                var metadata = await Run(
                    config["Ocr:PdfInfo"] ?? "pdfinfo",
                    ["-f", "1", "-l", count.Groups[1].Value, input],
                    ct
                );
                foreach (
                    System.Text.RegularExpressions.Match rotation in Regex.Matches(
                        metadata,
                        @"(?m)^Page\s+(\d+) rot:\s*(-?\d+)"
                    )
                )
                    rotations[int.Parse(rotation.Groups[1].Value)] = int.Parse(rotation.Groups[2].Value);
                try
                {
                    rasterPages = RasterReceiptPages(await Run(config["Ocr:PdfImages"] ?? "pdfimages", ["-list", input], ct));
                }
                catch (Exception) when (!ct.IsCancellationRequested)
                {
                    // Text-only extraction still works if this optional Poppler tool is unavailable.
                }
                await progress(new("Rendering", 0, int.Parse(count.Groups[1].Value), 0));
                images = Enumerable
                    .Range(1, int.Parse(count.Groups[1].Value))
                    .Select(n => Path.Combine(temp, "page-" + n + ".png"))
                    .ToList();
            }
            else if (mime == "image/heic")
            {
                var output = Path.Combine(temp, "image.png");
                await Run(config["Ocr:HeicConverter"] ?? "heif-convert", [input, output], ct);
                images.Add(output);
            }
            else
                images.Add(input);
            Guard.Require(
                images.Count <= (config.GetValue<int?>("Ocr:MaxPages") ?? 50),
                "ocr_pages",
                "Fișierul depășește limita OCR. Completează manual sau separă documentele.",
                "File exceeds the OCR page limit. Enter manually or separate documents."
            );
            List<OcrPage> pages = [];
            await progress(new("Extracting", 0, images.Count, 0));
            for (int i = 0; i < images.Count; i++)
            {
                try
                {
                    OcrPage? page = null;
                    if (mime == "application/pdf")
                    {
                        try
                        {
                            var layout = await Run(
                                config["Ocr:PdfText"] ?? "pdftotext",
                                ["-f", (i + 1).ToString(), "-l", (i + 1).ToString(), "-bbox-layout", input, "-"],
                                ct
                            );
                            page = DocumentGeometry.PdfBbox(i + 1, layout);
                            if (string.IsNullOrWhiteSpace(page.Text))
                                page = null;
                        }
                        catch (Exception) when (!ct.IsCancellationRequested)
                        {
                            page = null;
                        }
                    }
                    if (page == null || rasterPages.Contains(i + 1))
                    {
                        var native = page;
                        try
                        {
                        if (mime == "application/pdf")
                        {
                            await progress(new("Rendering", i, images.Count, pages.Count(p => p.Error != null)));
                            await Run(
                                config["Ocr:PdfRenderer"] ?? "pdftoppm",
                                [
                                    "-f",
                                    (i + 1).ToString(),
                                    "-l",
                                    (i + 1).ToString(),
                                    "-singlefile",
                                    "-scale-to",
                                    "2400",
                                    "-png",
                                    input,
                                    Path.Combine(temp, "page-" + (i + 1)),
                                ],
                                ct
                            );
                            await progress(new("Extracting", i, images.Count, pages.Count(p => p.Error != null)));
                        }
                        OcrPage? raster = null;
                        // Never skip the established native/raster comparison.
                        // A failed one-pass experiment is not a failed page:
                        // retry the unchanged recursive/rotation workflow.
                        if (fastMultiple && native == null)
                        {
                            try
                            {
                                var fullPage = await PaddleOcrClient.Recognize(config, images[i], i + 1, ct, singleRegion: true);
                                ct.ThrowIfCancellationRequested();
                                if (fullPage.Text.Length <= 200000 && DocumentSegmentation.CanUseFastMultiple(
                                    fullPage, ReceiptParser.Parse([fullPage], companyCui)))
                                    raster = fullPage;
                            }
                            catch (Exception) when (!ct.IsCancellationRequested)
                            {
                                // No document contents or exception details are logged.
                            }
                        }
                        raster ??= await DocumentOrientation.Recover(
                            await PaddleOcrClient.Recognize(config, images[i], i + 1, ct, singleRegion: singleReceipt),
                            images[i],
                            config,
                            ct,
                            singleRegion: singleReceipt
                        );
                        page = native == null ? raster : PreferCompletePage(native, raster, companyCui);
                        }
                        catch (Exception) when (native != null && !ct.IsCancellationRequested)
                        {
                            // Some visible raster evidence could not be verified.
                            // Preserve the text layer and require manual review.
                            page = native with { BoundaryReview = true };
                        }
                    }
                    Guard.Require(
                        page.Text.Length <= 200000,
                        "ocr_text_limit",
                        "Pagina are prea mult text. Verifică manual.",
                        "Page text exceeds processing limits. Review manually."
                    );
                    pages.Add(page with { Rotation = rotations.GetValueOrDefault(i + 1) });
                }
                catch (Exception error) when (!ct.IsCancellationRequested)
                {
                    // Stable, non-sensitive diagnostic codes. Do not expose
                    // exception messages, receipt text, paths or stack traces.
                    var reason = error switch
                    {
                        OperationCanceledException => "OCR_TIMEOUT",
                        HttpRequestException { StatusCode: System.Net.HttpStatusCode.RequestEntityTooLarge } => "OCR_IMAGE_TOO_LARGE",
                        HttpRequestException { StatusCode: System.Net.HttpStatusCode.UnprocessableEntity } => "OCR_RECOGNITION_FAILED",
                        HttpRequestException => "OCR_SERVICE_UNAVAILABLE",
                        System.Text.Json.JsonException => "OCR_INVALID_RESPONSE",
                        _ => "OCR_EXTRACTION_FAILED",
                    };
                    pages.Add(new(i + 1, "", "ExtractionFailed", FailureReason: reason));
                }
                if (mime == "application/pdf" && File.Exists(images[i]))
                    File.Delete(images[i]);
                await progress(new("Extracting", i + 1, images.Count, pages.Count(p => p.Error != null)));
            }
            await progress(new("Validating", images.Count, images.Count, pages.Count(p => p.Error != null)));
            var result = ReceiptParser.Parse(pages, companyCui);
            var health = await Health(ct);
            return result with
            {
                Provider = "PaddleOCR",
                EngineVersion = string.Join(
                    " | ",
                    new[]
                    {
                        pages.Any(p => p.Method == "TextLayer") ? health.TextEngineVersion : null,
                        pages.Any(p => p.Method == "ImageOcr") ? health.ImageEngineVersion : null,
                    }.Where(v => v != null)
                ),
                Languages = health.Languages,
            };
        }
        finally
        {
            Directory.Delete(temp, true);
        }
    }

    public static async Task<string> Run(
        string exe,
        IEnumerable<string> args,
        CancellationToken ct,
        bool includeError = false
    )
    {
        using var p = new Process();
        p.StartInfo = new(exe)
        {
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
        };
        foreach (var a in args)
            p.StartInfo.ArgumentList.Add(a);
        p.Start();
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(ct);
        limit.CancelAfter(TimeSpan.FromMinutes(3));
        var stdout = p.StandardOutput.ReadToEndAsync(limit.Token);
        var stderr = p.StandardError.ReadToEndAsync(limit.Token);
        try
        {
            await p.WaitForExitAsync(limit.Token);
        }
        catch
        {
            if (!p.HasExited)
                p.Kill(true);
            throw;
        }
        var error = await stderr;
        Guard.Require(
            p.ExitCode == 0,
            "ocr",
            "Extragerea a eșuat. Poți completa manual.",
            "Extraction failed. You can enter manually."
        );
        var output = await stdout;
        return includeError ? output + "\n" + error : output;
    }
}

public static class DocumentCapture
{
    public static void Map(RouteGroupBuilder api)
    {
        api.MapPost(
            "/reports/{id:guid}/capture",
            async (Guid id, HttpContext c, Db db, Reports svc, IStore store) =>
                await ReceiptFiles.Upload(id, null, c, db, svc, store)
        );
        api.MapPost(
            "/reports/{id:guid}/documents/{document:guid}/extract",
            async (Guid id, Guid document, VersionRequest i, HttpContext c, Db db, Reports svc) =>
                await Api.Atomic(
                    db,
                    c,
                    i,
                    async () =>
                    {
                        var r = await svc.Version(id, i.Version, c.User);
                        svc.Edit(r, c.User, i.Reason);
                        IOriginalDocument? file =
                            r.Attachments.FirstOrDefault(e => e.Id == document && !e.Archived)
                            ?? (IOriginalDocument?)
                                r
                                    .Lines.SelectMany(l => l.Evidence)
                                    .FirstOrDefault(e => e.Id == document && !e.Archived);
                        OcrAccess.RequireIntake(r, c.User, (file as ReportAttachment)?.ReceiptMode);
                        Guard.Require(
                            file != null && file.Scan == "Clean",
                            "scan",
                            "Documentul trebuie să fie verificat.",
                            "Document must be scanned."
                        );
                        Guard.Require(file is not ReportAttachment { ReceiptMode: "Manual" }, "ocr_disabled",
                            "Documentul a fost încărcat fără OCR.", "This document was uploaded without OCR.", 409);
                        Guard.Require(
                            !await db.Jobs.AnyAsync(j =>
                                j.Json == document.ToString()
                                && (j.Kind == "Ocr" || j.Kind == "OcrReport")
                                && (j.State == "Pending" || j.State == "Processing")
                            ),
                            "pending",
                            "Extragerea este deja în curs.",
                            "Extraction is already queued."
                        );
                        file!.Ocr = Serialization.Write(new { state = "Pending" });
                        db.Jobs.Add(
                            new() { Kind = file is ReportAttachment ? "OcrReport" : "Ocr", Json = document.ToString() }
                        );
                        Reports.Touch(r);
                        svc.Log(c.User, id, document.ToString(), "ExtractionRequested", reason: i.Reason);
                        return Api.View(r);
                    }
                )
        );
    }

    public static void Link(Report r, Line line, Guid? document, Reports svc, HttpContext c, string? reason = null)
    {
        if (document == null)
            return;
        var file = r.Attachments.SingleOrDefault(e => e.Id == document && !e.Archived);
        Guard.Require(
            file != null && file.Scan == "Clean",
            "source",
            "Originalul nu este disponibil sau verificat.",
            "Original is unavailable or unscanned."
        );
        var ids = Serialization.Read<List<Guid>>(file!.CoveredLines);
        if (!ids.Contains(line.Id))
            ids.Add(line.Id);
        file.CoveredLines = Serialization.Write(ids);
        svc.Log(
            c.User,
            r.Id,
            line.Id.ToString(),
            file.ReceiptMode == "Manual" ? "ManualReceiptSourceLinked" : "OcrSuggestionsReviewed",
            after: new { document, line.Json },
            reason: reason
        );
    }
}
