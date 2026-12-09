# PR C — Internal document type classifier (shadow only)

Reference: 6be517e031e9ba11ebe13c2f930db7513cce444d; stacked on A, B and E (#77–#79). Their full validation workflows are green on their existing commits (B duplicate pull_request run was cancelled, but push CI on the same SHA passed). This does not establish real-corpus accuracy or production acceptance.

## Hypothesis and contract

Distinguish FiscalReceiptRO, Invoice, PosSlip, PaymentNotice, InvoiceAnnex, NonFiscalReceipt, Other, Unknown using positive independent evidence and explicit negations, not the first occurrence of "factura". Internal pure region classification with finite reason codes. Existing documentType, candidate fields, warnings, provider, result and all other contracts stay unchanged. No learning, DB, Finance, ANAF, UI application or engine changes.

Single flag: `Ocr__DocumentTypeClassifier=off|shadow`. Unset/empty/off is disabled. Other values (including on) are invalid/off with one fixed diagnostic per process. No active mode. Shadow logs only event, schemaVersion, mode, kind, reason and count; no OCR text, identifiers, financial values, paths or supplied config values. Diagnostic errors fail closed to Unknown; rollback is off/unset.

## Initial conservative rules

Normalize diacritics/case and horizontal whitespace without joining headings. Explicit invoice/receipt denials and requests for a fiscal receipt cannot become positive headings. Distinct incompatible document-family markers, or a positive heading contradicted by a denial, yield Unknown. Recognize explicit POS, payment notices, annexes, nonfiscal receipts and other document headings. Invoice requires an anchored positive invoice heading plus two of explicit invoice number, issue-date label, and total; fiscal receipt requires an anchored BON FISCAL heading plus total and fiscal identifier/serial evidence. A mention, a generic total, or absence of receipt evidence alone is insufficient. Empty text and uncertain segmentation/error are Unknown. Multiple heuristic text sections in one panel are treated conservatively as uncertain (physical panel separation already exists). Rule thresholds and vocabulary are provisional, not validated on a real corpus.

Logging is per region/segment per parser invocation, including segments the existing parser does not turn into candidates. Orientation ranking can call the parser repeatedly; these counts are not unique document counts and cannot be paired with human labels from public logs. For the private benchmark, call the pure classifier offline on human-labelled regions; verified ExpenseData.DocumentType is a weak label only. No raw benchmark records belong in the repository.

## Tests and acceptance

27 artificial text fixtures across all eight classes and checks for negation order, conflict, missing/uncertain text, matrix, off/shadow byte-for-byte result identity, fixed categories and log privacy. Fixture matrix assertions are expectations until CI runs; do not report them as observed results. Real per-class confusion matrix and Unknown rate: N/M (private region-level human labels unavailable). No claim of precision or production improvement. D must not activate supplier learning without validated strong invoice evidence and fail-closed checks.

Scope: ReceiptParser only within DocumentExtraction.cs, new synthetic test, this doc, and the previously owner-approved exact CI scope manifest/helper (two new paths and the new parser blob; existing visual/Finance gates unchanged). Full CI and private validation required, no merge/deploy.


Revised E dependency: domestic CUI coverage now preserves useful legacy evidence, resolves mixed headers using existing geometry, and omits new foreign fiscal IDs. C stays internal; tests call the pure method via reflection to correct the test assembly accessibility failure without introducing a public API. Revised E and C must pass their new CI runs; the older E green result applies only to its previous revision.
