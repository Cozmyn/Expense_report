# UI Modernization v2 — Step 1 / Design Foundation

Baseline: main `a708d6c2ed35d1e6ac351cb8e3a8726c5a68d440` (PR #61 merged). Staged frontend-only proposal; no automatic merge.

## Scope

- Small shared visual layer, using the existing Lantmännen light/dark palette and typography. Shared/native buttons gain consistent color/shadow transitions and non-moving pressed feedback, respecting reduced motion and disabled semantics.
- Reusable StatePanel for informational/empty views; adopted first in ReportList. Existing translated text and filters are unchanged. Existing Alert and Skeleton remain the live feedback primitives.
- Report-list visual status mapping aligned with existing badge colors. Icons remain decorative; actual labels, state transitions and access are unchanged.
- Static TypeScript AST inventory of all TSX files: actions, fields, forms, tables/headers, visualization candidates, feedback and dialog declarations. Includes source locations, component, labels/props, handlers, disabled/conditional expressions and spreads. It reads the route rule object and evaluates the existing route function; no authorization code is changed.
- Existing report-list Playwright journey gets status/empty-state assertions and light/dark screenshots. Existing tests remain required.

## Generate the inventory

From the checkout after the normal locked dependency install:

    npm ci --prefix ui
    node ui/scripts/ui-inventory.mjs --summary
    node ui/scripts/ui-inventory.mjs > ui-inventory.json

The JSON is an audit aid, not a production asset. A declaration rendered repeatedly by a map is one candidate. Conditional/dynamic labels and handlers are source expressions, not evaluated content. SVG candidates may be decorative. Spreads, alias wrappers, render-time conditions, dynamically generated controls, object permissions and actual accessible names require browser review. Do not equate static candidates with runtime counts. Do not commit generated fixture or production data.

## Page and role review matrix

| Surface / route | Scope (existing rules; additional object checks remain) | Main source / later step |
|---|---|---|
| Login / recovery / change password / error | Authentication context | main.tsx, PasswordRecovery.tsx, AuthLayout.tsx / 2 |
| Dashboard, reports, reporting, profile | Authenticated; scope from server and role | main.tsx, ReportList.tsx, PlatformPages.tsx, ProfilePage.tsx / 2–3 |
| Notifications, shell, language, theme | Authenticated shell; theme/language also on auth | components/layout, components/theme / 2 |
| Approvals | Manager | main.tsx, ManagerDecisionPanel.tsx, ManagerFinanceActions.tsx / 2, 5 |
| Report detail, expenses, attachments, history | Authenticated plus object access | main.tsx, ReceiptModal.tsx, CapturePanel.tsx, ReportAttachments.tsx / 4 |
| OCR review, split/count, original viewer, correction | Existing report and OCR permissions; OCR Trainer is not a route grant | OcrGroupBoard.tsx, CountedReceiptIntake.tsx, DocumentViewer.tsx, OcrTextPicker.tsx, ReceiptAuditReview.tsx / 4 |
| Financials / ERP on ordinary detail | Finance or Auditor plus object access | FinancialWorkspace.tsx, PostingPanels.tsx / 4–5 |
| Finance report workspace / edit / approvals tab | Finance plus mutation checks | main.tsx, FinanceWorklist.tsx, PlatformPages.tsx / 5 |
| Finance, posting, cards | Finance | FinanceWorklist.tsx, FinanceQueues.tsx, PostingPanels.tsx, Reconciliation.tsx, ReimbursementWorkspace.tsx, BankCharges.tsx / 3, 5 |
| Finance overview and audit | Finance, Admin, Auditor | FinanceLiveOverview.tsx, PlatformPages.tsx / 3, 5 |
| Finance settings, settings, imports | Admin | FinanceControls.tsx, AdminPages.tsx, MasterImport.tsx, EmployeeImport.tsx, SupplierTemplates.tsx / 5 |
| Email settings, ERP settings, policy settings | Admin | EmailSettings.tsx, PostingPanels.tsx, FinanceControls.tsx / 5 |
| Users, delegations, assignments, jobs | Admin | AdminPages.tsx, PlatformPages.tsx, BackgroundJobs.tsx / 5 |
| Legal center and document variants | Existing legal access/acknowledgment | LegalCenter.tsx / 5–6 |

Role combinations (Employee+Manager, Employee+Finance, Admin+Finance, Auditor, OCR Trainer, FinanceReopen) require verification. A route being visible or unrestricted does not grant data access. Legal paths and authentication screens are outside the route-rule extractor.

## Visual contract

- Primary = existing green for the immediate action; secondary/outline for alternatives; ghost/icon for familiar supporting actions. No icon-only approval, financial mutation or destructive action. Keep native button type, submit behavior, disabled conditions and focus.
- Keep existing approved tokens and semantic contrast. Report tones: neutral draft, warning manager review, info Finance review/ERP exported, review Finance correction/reapproval, danger rejected/employee correction, success ERP-ready/posted/closed. Text always disambiguates ERP-ready from posted/paid. No financial or workflow meaning is inferred from color alone.
- Keep 44px shared touch target, established rem typography and keyboard outlines. No movement on press, no all-property transition, no compulsory animation.
- Cards and data tables: no loss of columns or values. Do not replace professional ledgers with mandatory cards. Table changes are Step 3; document viewer changes are Step 4.
- Loading: Skeleton for a pending read, actual OCR progress for processing, persistent Alert for blocking errors. StatePanel is informational; do not use it to suppress an error or required data.
- Images: use local, optimized original assets in Step 6. No new runtime dependencies, fonts, icon services or remote imagery. Existing third-party notices remain applicable.

## Verification and release gate

Run:

    npm test --prefix ui
    npm run build --prefix ui
    npm run test:e2e --prefix ui -- --list

Run full CI workflows on the PR head. Review browser-results artifacts from the exact baseline and PR commit. Existing platform, role-scope, layout, reduced-motion, localization, and OCR tests remain required. The report-list journey adds synthetic light/dark captures and checks filtering, resetting, pagination and navigation. Review desktop/mobile, RO/EN, reduced motion, forced colors, 200% zoom, keyboard focus, contrast and long labels. Check actual authorization, validation and accessible names on isolated local/UAT, never Production.

Before Step 1 acceptance: record baseline/current screenshots for every applicable page/role in the matrix (including empty, error, loading and populated views); reconcile each static control candidate against runtime behavior and mark reviewed. Measure first-paint/layout and interaction timings using the same fixture and viewport. Verify exact financial values, state permissions, OCR geometry and native form behavior through existing end-to-end gates. No screenshot results, performance numbers, CI success or WCAG conformance are asserted here.

## Deferred / limits

Initial foundation, not a completed full-application visual audit. No redesign by role, dashboard, table functionality, OCR workflow changes or generated images yet. No business/API/database/permission changes. No dependency or license changes. Manual exhaustive screenshot comparison and accessibility review must be recorded before accepting this step. Subsequent steps build on the approved foundation in separate draft PRs.
