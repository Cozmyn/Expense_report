# Global OCR operating mode

Owner decision (2026-12-09): make the new OCR improvements ON by default and provide an administrator-controlled rollback/evaluation setting. Existing independent real-corpus accuracy acceptance remains unmeasured; the owner explicitly requests activation. No claim of measured speed/precision. CI on this integration must pass before merge.

Go to Administration → System & OCR status → OCR settings — operating mode. Choose Off, Shadow or On, provide a reason, and save. Only Admin may read/write this global setting; existing CSRF, idempotency, audit and transaction controls apply. The selected mode persists in a reserved system Preference row, with no migration or schema change. No row means On; invalid/unreadable data means Off. A stale expected mode is rejected. Each new OCR job, authorized Finance re-read and scoped crop re-read takes a single immutable operation snapshot; in-flight work keeps its mode. No restart, no rewrite of existing OCR reviews or data. No change to scan or financial authorization.

| Setting | Operation behavior |
|---|---|
| off | Legacy OCR proposals; optional A/B/E/C/D/F features and #84–86 disabled |
| shadow | Evaluate A/B/E/C/D/F and #84–86 with numeric/category diagnostics; do not apply optional proposals |
| on | Enable new CUI, orientation, supplier-learning restrictions, cross-checks, #84–86 and numeric timing; C remains internal, diagnostic-only |

The permanent #83 label-guard regression correction remains in all modes. PaddleOCR stays enabled and all suggestions remain subject to human review. Legacy environment flags are preserved for direct library/test use outside the operation snapshot. Operation mode is passed to the internal Paddle service for per-request numeric timing; health probe timing outside an operation still follows its existing environment flag. The global control is not a switch for disabling the OCR engine itself. No additional inference requests. No real documents or new sensitive logs.

This is an isolated, explicitly approved settings/UI extension of the earlier OCR-only scope. Changes outside the original allowed file list are restricted to the admin endpoint, operation entry points, the existing system-status screen and exact CI scope pins. No change to financial calculations, permissions, schema or unrelated UI. Keep draft until combined tests pass.
