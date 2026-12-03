# Employee reimbursements / Rambursări angajați

Finance prepares lots from current ERP-posted, unclosed reports with positive personal amounts. Company card amounts are excluded. Verify external payment history, including payments predating this release. Bank details are restricted to Finance, validated and independently verified; lists and audit show only the last four IBAN characters. Protected snapshots and exact exported files use the application Data Protection key ring. Back up the key ring securely.

## ING MT100 domestic RON

Official format: https://business.ing.ro/ing2/ingdocuments/MT100-file-formats.pdf (sections File header and Domestic payment).

The serializer emits a header with exact total and count, followed by orders with references, value date, RON amount, payer, ING debit IBAN, beneficiary IBAN/name and remittance. ASCII, CRLF. No budget or foreign-currency orders. Export is disabled unless deployment has configured and validated these settings:

- Payments__BankFormat=ING_MT100_DOMESTIC_V1
- Payments__DebitIban (actual authorised ING RON account)
- Payments__PayerName (actual company account holder)
- Payments__BankTemplateVerified=true (only after controlled synthetic import acceptance)

The date is the Romanian local date at approval. The approved file is stored encrypted and its SHA-256 verified on every download; changes to configuration do not change a previously approved file. No direct bank submission or automatic transfer is implemented. Import once in ING Business under Administration and Tools / Import templates / MT100 domestic payments, then record acceptance and separately verify each actual payment. Do not retry an uncertain or rejected transfer automatically. Only never-exported lots can be cancelled.

Run the reviewed additive schema release 16 migration before runtime, on SQLite or PostgreSQL. Existing records are not overwritten. Test with synthetic recipients before using real employee accounts.

## Notifications

One approval request with employee in CC, a final manager approval message and processed-for-payment confirmation upon recorded ING import. Daily manager digests start at 08:00 Europe/Bucharest and only include pending reports. Draft reminders occur after 3 and 7 days of inactivity, at most twice. Other status changes remain in the application. SMTP configuration and delivery must be validated in deployment.

Before SMTP delivery, the system rechecks current recipients, report state and applicable approval authority. Obsolete queued reports/reminders are marked skipped, not delivered. Legacy report-status emails that predate the allow-list are also skipped. The background-job UI displays localized outcomes instead of raw errors.

## Independent exception resolution (schema release 17)
A rejected transfer stays locked. If evidence confirms that it was actually executed, Finance may record settlement with the real reference. Only definitive evidence of non-execution or a full return may support a retry request. A different Finance user must independently re-enter the bank document reference and approve release. The original payment snapshot, export and rejection remain in history; a fresh lot must pass the normal duplicate checks and independent approval. Never release an uncertain payment. An outstanding request can be withdrawn. Positive personal expenses cannot be closed with an ordinary confirmation: either an active payment is fully settled, or (if no active payment exists) Finance explicitly attests to an already-executed external payment and records the real bank reference in audit. No automatic bank retry, transfer or SMTP delivery is triggered by migration.
