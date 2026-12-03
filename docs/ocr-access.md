# OCR access and trusted learning

## Administration

In **Utilizatori și acces**, an administrator may grant **OCR Trainer – acces avansat OCR** (`OcrTrainer`) in addition to Employee. No existing or new account receives this role automatically. Removing the role uses the existing audited role-change and session revocation mechanism. The role never grants access to other employees' reports, approvals, or Finance.

## Receipt entry

- Ordinary employees upload originals in **Manual** mode. They enter and edit normal form values; the OCR mode selector, text mapping and technical OCR menus are not mounted.
- Existing OCR proposals can still initialize the form. Values are not authoritative and can be changed or cleared; restoring a private draft preserves deliberate deletions. The existing required-field and receipt checks remain in force.
- Trainers may choose OCR on their own editable drafts, inspect extraction text and map values to receipt fields.
- Finance keeps the advanced OCR editor during authorized Finance edits, with the existing reason and report/version checks. A user who also has Finance does not automatically gain the advanced editor on a personal draft.
- In Finance, **Activează OCR** prepares the existing receipt from a clean manual original linked to exactly one active expense. It preserves the original and the saved expense, refuses ambiguous extraction or a shared original, and does not create another expense. Explicitly save the reviewed receipt to confirm the prepared OCR. A failed extraction rolls back the operation; shared/ambiguous originals remain available for manual review.
- Historical OCR documents that need technical regrouping must be handled by an authorized user; ordinary owners can complete unambiguous groups and confirm visible receipt coverage. No document or verified value is deleted by the role change.

## Learning

A normal receipt save is not permission to train OCR. The server records an immutable authorization marker for a verification by an authorized trainer or Finance. Implicit text/geometry learning and new supplier examples use only groups whose latest verification matches this marker. Old, unmarked examples remain in audit history but do not become training data automatically. Existing explicitly versioned supplier templates are retained.

The ordinary owner still receives structured proposal values and retains access to their original documents. Report-list and mutation report DTOs contain OCR progress only; report detail contains full extraction only for an authorized OCR editor. Ordinary review responses contain suggested values without raw text evidence or alternative extraction lists. The dedicated raw-text list, extraction-history and advanced mapping operations require the appropriate permission. Finance/Auditor audit functions and original-document review remain available according to existing report access rules. This change is not a deletion or privacy redaction of all historical OCR metadata.
