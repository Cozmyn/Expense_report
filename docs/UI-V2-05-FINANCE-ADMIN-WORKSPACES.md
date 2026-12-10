# UI v2 — Step 5: Finance and Administration workspaces

## Intent and compatibility

The operational Finance workspace and global Administration configuration remain separate. The task-oriented directory is static, role-filtered and searchable in Romanian and English, without requesting any business records just to display navigation. Existing routes remain valid entry points. Child destinations are first-class browser routes with history, refresh and direct access controlled by the original role boundary. No backend endpoint, schema, calculation, ERP file format, audit contract or dependency is added or replaced.

## Information architecture

| Entry point | Focused destination | Required role | Existing capability retained |
|---|---|---|---|
| /finance | /finance-suppliers | Finance | Pending supplier mappings and versioned ERP account history |
| /cards | /card-exceptions | Finance | Principal, bank fees, FX markup, negative transactions, evidence, undo and classification history |
| /administration | Directory (5 task groups) | Admin | Accounts, assignments, delegations, master data, imports, policies, communications, system, control |
| /users | /employee-import | Admin | Employee/manager import preview and confirmation |
| /assignments | /cost-centre-owners | Admin | Cost-centre approval manager selection, coverage and responsibility import |
| /finance-settings | /finance-currency | Admin | Currency policy, rates, rounding and effective periods |
| /finance-settings | /finance-vehicles | Admin | Vehicle deductibility and effective periods |
| /finance-settings | /finance-tax | Admin | Policy draft, independent approval and retirement |
| /email-settings | /notification-rules | Admin | Notification rule versions; SMTP/test/history remain on original page |
| /erp-settings | /erp-acceptance | Admin | Evidence, controls and formal acceptance; parameters remain on original page |
| /jobs | /ocr-templates | Admin | OCR layout revisions and verified evidence |
| /posting | Exports / accounting totals / exceptions | Finance | Server-filtered totals, batch history, XLSX and full saved trace lines |
| /audit | Paged event search | Admin, Finance, Auditor | Complete authorized CSV scope, before/after details |

No new authority is granted by a route or menu. Supplementary roles alone cannot open operational Finance or Administration configuration. Shared Audit and live status do not expose operational Finance links to Admin-only or Auditor-only users. Existing employee and manager workflows remain unchanged.

## Interaction decisions

- Task groups, contextual links, current-page state, mobile wrapping and native accessible controls. Admin directory uses local vector artwork, shared design tokens, dark theme and reduced motion.
- Search matches normalized diacritics and all query terms. Pagers show the actual retrieved/filtered range; no server scope is widened. Paging is local only for results already fetched; accounting export pages retain server paging.
- Supplier editor is pinned to one supplier. Confirmation includes the supplier identity and account. No other assignment can be started concurrently. A successful command is distinct from a subsequent failed refresh; stale data cannot trigger another assignment.
- Separate approval-owner and organization lists; search/filter/paging and explicit status. Chosen managers are keyed by cost centre and not overwritten by page changes. Closing an assignment requires a distinct reason. Prevent obviously invalid self-selection and reversed dates in the UI; server remains authoritative.
- Accounting uses applied filters for server pagination. Tabs expose export batches, server totals, and exceptions independently. Saved trace lines and downloads remain accessible.
- Bank exception selection clears old evidence when report changes and guards against a late report read overwriting the selected record.
- Audit export uses last successfully applied criteria, is disabled when draft filters differ or the latest request fails, and does not export only the visible page.
- Live system operations remain live; filters and paging act on retrieved records. Dependency/metric detail is expandable; no synthetic health score. Master versions and delegations keep all records available through paging.
- No new storage of supplier accounts, employee identities or financial form values.

## Verification

New unit tests: exact route round trips, complete directory and role matrix, context isolation, bilingual normalization, page boundaries and row identity. New Playwright scenarios: directory navigation/search/locale/dark/mobile/no extraneous API reads, supplier assignment pinning and successful write followed by failed refresh, audit pagination and applied export scope. Existing end-to-end bank classification, independent tax approval, ERP acceptance and vehicle configuration assertions are migrated to focused routes, not removed. Finance worklist fixture no longer allows supplier GETs because those components are now unmounted.

Release gate: exact-head TypeScript/build, unit tests, both database matrices, browser workflows, container launch, migration integrity and screenshot inspection. Draft is not deployment approval. Synthetic fixtures contain no production data.
