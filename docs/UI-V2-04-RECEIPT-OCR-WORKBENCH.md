# UI v2 — Step 4: Receipt and OCR workbench

## Scope and design rationale

Based on the repaired Step 3 branch. Review of the real Chromium/mobile screenshots and traces from the previous CI run showed that the single-form editor can extend beyond 6,000 px on desktop and 8,000 px on mobile. The original, OCR text, form fields and validation summary must remain accessible while users work through a long receipt. The redesign uses compact contextual navigation rather than a multi-form wizard or hiding mandatory sections.

| Surface | Employee | OCR trainer / authorized reviewer | Finance |
|---|---|---|---|
| Intake | Single chooser and optional drag/drop; automatic Counted mode | Existing Counted/Single/Multiple selection | Existing authorization and edit restrictions |
| Document status | Server-state counts and direct navigation | Same, with existing group-review tools | Same, subject to existing permissions |
| Receipt editor | Date, expense, description/TVA, allocation, original and save | Additional OCR text navigation only if the existing canMapText gate allows it | Finance section and existing required reason, verification and FX fields |
| OCR text | Not exposed to a standard employee | Search, actual page choices, compatible-value filter; explicit selection/correction | Same source controls when already permitted; reason requirement unchanged |
| Evidence viewer | Original unchanged; zoom/rotate/reset | Original page and existing source regions | Same preview, no modification to evidence |

## Functional decisions

- The illustrated drop area uses an original, local SVG. No network images, additional library, external template or new licensing requirement.
- A single selection is uploaded through the existing registration/transfer/completion pipeline. Multiple files remain in the existing confirmation queue. Cancel/remove, retry after interrupted registration, per-file mode for advanced roles, version and idempotency behavior remain unchanged. The client format check is only an early usability check; the backend still validates content and authorization.
- Lock an upload batch until its final refresh completes. Count only successful server completion as completed upload, never as completed OCR. The status overview is a read-only projection of active attachments; buttons focus the relevant existing card. Unknown/malformed OCR states explicitly require attention and do not open a review automatically. No invented processing percentages or confidence scores.
- The receipt navigator jumps to existing mounted sections and reflects focus. It does not duplicate fields or alter validity. Unique missing-field counts are shown only after a failed save, using the existing missingFields result. Returning from text/original restores the last form control if it is still mounted and enabled, otherwise the relevant section.
- The OCR filter preserves source line identity, page/line indexes, value indexes, order and the original text. Compatible means the existing eligibility predicate offers at least one selectable value, not that the OCR result is correct. Default shows all lines. No change to serialized selection requests, stale attempt checks, manual-edit protections, CUI exclusion or correction/audit logic.
- Viewer icons keep accessible labels. Keyboard zoom is limited to the focused image viewport outside crop mode. Reset uses the existing zoom/rotation/crop reset. No changes to geometry calculations, region selection, document bytes or evidence URLs.

## Validation

- New unit suite: formats/sizes, malformed and future OCR states, real server-state counts, deduplicated validation keys, accent-insensitive search/page/compatibility filtering and identity preservation, permission/geometry/pipeline invariants.
- Existing PDF02 real OCR walkthrough (desktop + mobile) now additionally verifies one form, role-aware navigation, restoration of focused field and unchanged value, keyboard zoom/reset with same source, compatible filter, empty state, reset, and zero association writes from filtering. It captures the workbench for visual comparison.
- Existing standard Employee workflow (desktop + mobile) now also covers drag/drop, queue identity, invalid file handling, cancellation with zero registered attachments, no advanced controls, post-save badges and clearing errors. Existing three-receipt OCR, exact values, VAT, permissions, source access 403, save-next and final covered-lines assertions remain.
- Existing backend SQLite/PostgreSQL, Windows checkout, container launch, all Playwright projects and safety audits remain required. Do not waive a failure to accept a design.
- Review the new screenshots at actual viewport widths in both themes and Romanian/English. Verify 320–1920 px, keyboard, reduced motion and forced colors. Check large documents and slow/rejected/partial OCR, interrupted upload, unsupported format, and mixed roles. A passing pipeline is necessary but not a substitute for visual review.
- Local source build and browser execution were not available in the editing environment (repository clone/network and local browser navigation restricted). CI on the exact head is the authoritative integration check. Do not treat isolated helper assertions or the previous screenshots as proof of the new UI's visual acceptance.

## Rollout and safety

Keep this as a stacked draft on Step 3 until both prerequisite repairs and this branch pass. No merge to main, deployment, production document access, change to monetary calculations, schema, API permissions or OCR engine. Retain all original tests and secure server-side gates. Final visual QA and release acceptance remain Step 6.

## CI repair record

The first Step 4 run (47438464042, head 4e5b2a4) passed all 102 frontend unit tests but TypeScript reported TS2345 at four CapturePanel call sites: the generic report attachment dictionary did not declare the required scan property. Project the existing scan/ocr values into the helper's explicit shape; retain the original attachment for all actions. The full pipeline must run again. The OCR viewer regression also waits for a loaded original before comparing its source URL.

Additional integration checks preserve the previous field-reselection invariant explicitly (compatibility filter resets off and manual lines remain available) and compare the real multi-page text filter to the authorized source API, including original line order. The standard intake area spans the full available grid when there is no advanced mode selector.
