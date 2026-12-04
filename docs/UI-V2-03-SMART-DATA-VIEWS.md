# UI modernization v2 — Step 3: Smart tables and dynamic charts

Base: Step 2 branch `4c019f165e864b016b9f400e44787da120ba49c1`. The original Step 2 PR #63 had 75 browser tests pass and one fail when re-expanding the compact desktop navigation after a screenshot (run 47376653657). A separate targeted correction moved the toggle into the stationary sidebar and added keyboard checks; the failing assertion was not removed. Do not treat the mitigation as verified until its exact-head CI is green. Step 3 is a stacked draft, not a merge into main.

## Reviewed data surfaces and decisions

| Surface / source | Step 3 decision and rationale |
|---|---|
| Employee reports, dashboard, Manager approval/personal lists — ReportList.tsx | Local case/diacritic-insensitive search, precise amount sort, explicit Auto/Table/Cards and Comfort/Compact options under one disclosure, bounded pages, zero-result panel instead of an empty table. Keep existing columns, visible roles, links and status labels. |
| DashboardCharts, ChartCard, FinanceLiveOverview | Keep native SVG and exact existing KPI/series. Pinned point alone highlights only; a separate action filters the same scoped list by status or creation month UTC. |
| Finance worklist — FinanceWorklist.tsx | Keep professional ledger, next-step/ERP restrictions, export and 30-row pagination. Make advanced filters visible when collapsed, allow individual clear and full-width detail expansion. |
| Reporting — PlatformPages.tsx | Group totals remain exact; explicit group drill-down affects receipt detail only, not saved filters, totals or CSV. Paginate 25 groups / 30 receipt details. Treat arbitrary group names as data. |
| Finance live exact status table | Preserve every status and exact totals including zero counts. Do not hide statuses that are used for monitoring. |
| ERP previews, financial calculations, revisions — PostingPanels, FinancialWorkspace, FinanceControls | Preserve native reconciliation/ledger comparisons, currency, VAT and posting evidence; detailed workflow changes reserved for Steps 4–5. |
| Bank charges, reconciliation, reimbursement, finance queues | Preserve eligibility, evidence, selection and mutation controls; workflow-specific redesign Step 5. |
| Admin master data, users, imports, assignments, delegations, jobs, email, supplier templates | Do not alter import preview/validation or versioning tables in a general visual refactor; Step 5 after dedicated role and action review. |
| Audit and legal | Preserve full chronological evidence and legal text; specialist review Step 5–6. |

## Behavior and invariants

- Existing ReportList simple view keeps 10 rows per page. Other lists default to 50 for larger collections (all rows still reachable, and explicit All option). Existing server order/default sort and complete smaller list are retained. User can choose 10/25/50/100/All; this is display-only, not API pagination. Search, status and chart selection combine; active chart filter is visibly named, individually clearable, and reset clears all search filters but preserves display preferences. No storage or extra network queries. Passive refresh clamps an out-of-range page without moving focus.
- Auto follows the existing responsive breakpoints. Explicit Table has a named, keyboard-focusable horizontal scroll region; explicit Cards preserves report ID, person when relevant, status, date, exact amount and navigation. Compact only reduces table cell padding; no smaller font, tap target or status information. Empty results show one explanatory state, not an empty ledger.
- Status grouping including unknown states and month grouping use one shared implementation for chart and list; dates are UTC and invalid dates are excluded from the month chart, not from overall reports. Charts/KPI remain based on full scoped rows, not display filters. Hover, keyboard highlighting, Escape and theme switching remain. No chart action changes role, route permissions, export or money.
- Finance CSV uses the existing refreshed full filtered selection, not the current page; ERP eligibility still requires READY_FOR_ERP and canExport=true, selected IDs/versions and confirmation, with 500 item maximum. Removing an advanced filter calls the existing filter handler (clears ERP selection as before). Expanded data is the same existing metadata, not new sensitive fields. Required next-step and error text stay visible.
- Reporting preserves the previous search/grouping rules, exact decimal sum and original CSV scope. Group detail selection does not modify saved preferences or export; this is explicitly indicated. Null-prototype grouping avoids inherited-key collisions. Unassigned bucket semantics are preserved. No additional reporting endpoints or write calls.
- No new dependencies, remote graphics, APIs, database, OCR, financial policy or permission changes.

## Test strategy and outstanding gates

1. Existing unit and end-to-end gates remain. Static assertions for intentionally migrated DataTable/Chart props are updated to verify new contracts, not deleted.
2. New Node tests cover normalization, scope, exact cents beyond Number safe integer, stable equal sort, invalid dates, unknown states, UTC offset boundary, contradictory filters, full page reconstruction with 10,003 synthetic rows, prototype-shaped group names, and preservation of export/ERP selection expressions.
3. New Playwright journeys cover desktop/mobile views and scroll, 63-row pagination, explicit chart filtering and unchanged totals, Auditor global read-only view, cross-page Finance selection/details and filter removal, reporting group/pagination and actual downloaded CSV scope. Synthetic fixtures intercept all API calls and assert no unexpected requests.
4. Pre-commit direct JS checks ran on the exact candidate pure functions and original decimal implementation: 13 report search/sort/UTC/pagination checks (including 10,000 rows, 39ms in that isolated execution) and six reporting grouping checks passed. These are isolated logic checks, not a browser performance claim, full Node suite, or CI result.
5. Exact-head full CI, screenshots and review at 320/390/768/1280/1440/1920 CSS px, 200% zoom, RO/EN, reduced motion, forced colors, keyboard and multi-role users remain required before acceptance. Benchmark real rendering and interactions on 1,000/10,000 synthetic rows; compare baseline and branch, including memory and query latency. Explicit All remains opt-in for large report lists, so measure its cost as well. No production data.
6. Step 1 exhaustive inventory reconciliation and Step 2 failed-test remediation still need formal acceptance. No automatic merge.

## Reversibility
Three small functional commits separate list controls, chart wiring, and Finance/reporting presentation; this verification commit adds tests and focused accessibility fixes. Revert changes in reverse order if necessary. Backend routes, financial and export logic remain owned by existing code. Continue to Steps 4–6 only after review of relevant regressions.

## CI repair (run 47432857576)

81 browser tests passed; five failed (three distinct causes). The dependent sidebar test reset its state between capture and second click; integrate the Step 2 root-cause commit with both histories. The exact label locators for display mode, density and page size failed despite the controls being rendered in the accessibility snapshot; give the native selects explicit localized accessible names and keep the original assertions. Both Finance tests had completed all interaction assertions but rejected the existing GET /api/finance/vendors, which was missing from the fixture. Add only that known read response to the synthetic fixture; all other unexpected reads and all writes still fail. No production API or export change. Re-run both project variants and the full exact-head pipeline; no claim that CI passed before it completes.

## Follow-up CI correction

Run 47437090622 passed 84/86 browser tests. Both remaining failures completed all Finance selection/filter assertions and reported only an unexpected GET /api/finance/vendor-accounts. FinanceQueue.load explicitly reads /finance/vendors and then /finance/vendor-accounts even inside a closed details element. Include the second existing read in the fixture; no catch-all route or relaxed mutation checks. Step 5 will separate supplier administration from the daily worklist to avoid mounting unrelated reads.
