# Romanian / English parity

The application uses a single set of routes, authorization checks, forms, data and workflow rules in both languages. The interface locale is persisted locally and synchronized across same-origin tabs (including the legal center). Changing it does not reload the report editor or modify financial values, role identifiers, OCR source text, customer master-data codes, user-written descriptions, audit records or ERP file schemas.

## Terminology and display

- Expense report = decont; receipt = bon/document justificativ; cost centre = centru de cost; manager/approver = manager/aprobator; Finance = Finance; VAT = TVA; posted = postat.
- English uses British English, en-GB formats, a dot decimal separator and comma thousands separator; Romanian uses ro-RO. Localized display dates do not shift stored date-only values. Numeric inputs and API requests retain the canonical decimal format; currency remains the document currency.
- Status, job, audit, approval mode and field vocabularies are shared presentation labels. Technical codes remain in audit/exports for traceability. Unknown technical codes and user content are not silently reinterpreted.
- Import preview errors include ro/en and code (legacy message retained). API fallbacks are localized; data format exceptions are returned as actionable messages rather than raw framework exceptions.
- Legal content has one version/digest and equal section structure for both languages. A locale change does not constitute a new legal approval or acknowledgment.

## QA

Unit tests inventory literal translation pairs, vocabulary, exact decimal display, error messages and the legal documents. Playwright validates switching language without changing visible report scope, totals, notification counts or read-only permissions, plus English report filters, audit, admin jobs, profile and existing real workflow scenarios for employee/Finance. Both desktop and mobile run in CI.

Limitations: user-written content, client-provided master names, OCR text, system identifiers and machine-oriented export schemas are intentionally not auto-translated. Customer masters need both nameRo/nameEn supplied by their administrators; native browser/OS UI (file dialogs and certain constraint-validation messages) follows browser language. PDF exports are currently bilingual. Technical diagnostic details can remain in their original language. A human product-language review of every conditional form and actual client configuration is still necessary before certifying absolute translation parity.
