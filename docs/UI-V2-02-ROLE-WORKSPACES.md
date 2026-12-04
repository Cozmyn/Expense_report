# UI modernization v2 — Step 2: Navigation and role workspaces

Base: Step 1 draft PR #62, commit `31de3b9d5cac878b71e24b85debe64aa3c72b51c` (both required workflows passed when checked). Stacked draft PR; do not merge Step 2 directly into main or treat Step 1 visual acceptance as complete.

## Implemented

- Optional desktop compact sidebar (80 CSS px), expanded by default. Visible icons retain their accessible names and titles; current route, approval counter, profile and sign-out remain. Below 761 CSS px the existing mobile drawer, focus trap and dismissal behavior remain. Density is session-memory only, reset on identity change. Mobile layout is always expanded by CSS; returning to desktop restores the explicit preference.
- Navigation search for longer menus (seven or more entries), case- and Romanian-diacritic-insensitive, against the existing role-filtered route IDs and localized labels only. No global document search or API calls. Empty results and an explicit clear action preserve focus. Search resets on navigation, language and identity changes.
- Compact quick-access area on elevated dashboards, up to four existing destinations, no new data fetches or action permissions. Existing Employee three-KPI overview, complete scoped report lists and Manager decision queue remain; no additional cards for Employee-only or Employee+Manager.
- Finance/Admin/Auditor overview copy distinguishes the personal dashboard from organization-wide tasks. Existing KPI values, charts, report list scope, notification center, theme and language controls are retained.

## Role matrix and scope

| Role | Dashboard / shortcuts |
|---|---|
| Employee | Existing personal KPIs, creation, complete scoped report list; no duplicate shortcuts |
| Manager | Existing actionable approval list and personal reports; no duplicate approval button |
| Finance | Finance worklist, live global status, audit, posting |
| Admin | Live global status, system/OCR jobs, audit, users |
| Auditor | Live global status, audit |
| Multiple roles | Union of already available links, four prioritized shortcuts maximum; complete sidebar still available |
| OCR Trainer / FinanceReopen | No new routes; existing object permission checks unchanged |

Quick access links navigate only; never approve, post, export, upload, create or mutate. Search does not authorize anything. Existing `routes.mjs`, API and server permissions remain the source of truth. No dependency, data, financial, OCR or export changes. No change to ordinary user's OCR upload behavior.

## Validation

- New unit tests for role-filtered shortcut selection, normalized search and presentation boundaries.
- New synthetic Playwright coverage for desktop and mobile, expanded/compact navigation, filtering and zero matches, focus restoration on clear, route changes/back, role-specific destinations, light/dark screenshots, no new API requests.
- Existing layout, route, localization, report scope, notification and platform tests remain mandatory. CI must pass on the exact head; no claim of actual browser results is made in this document.
- Review artifact screenshots, keyboard and screen-reader navigation, forced colors, 200% zoom, 320 CSS px, mixed roles, RO/EN labels, large menus and long role names. Record actual performance against the Step 1 baseline. Step 1 full screenshot/inventory acceptance remains outstanding.
- Step 3 owns table/filter/drill-down improvements; Step 4 owns receipt/OCR layout; Step 5 owns specialized operational screens; Step 6 owns custom illustrations and final polish.

## Follow-up from actual CI

Run 47376653657: 75 browser tests passed, one desktop compact-navigation re-expansion test failed after a full-page screenshot (expected aria-pressed=false, observed true); backend/frontend SQLite/Postgres and Windows integrity passed. The failure is not waived. Move the density control from the moving workspace header into the stationary sidebar, keep the same failing assertions, add keyboard re-toggle and focus checks, and rerun the full suite. This is a targeted mitigation; the trace has not been replayed locally, so the exact browser cause and resolution are not yet established. No change to navigation permissions.

## Root-cause correction after repeated CI failure

Run 47431759091 repeated the failure. In the actual Chromium trace from dependent PR #64 (run 47432857576), the first click resolved to aria-pressed=false, then the 80px assertion passed, but the second click after full-page capture again resolved to aria-pressed=false *before* clicking. Thus the original click was not lost: the preference was overwritten between assertions. The resize matchMedia listener was the only non-user reset other than identity change. Remove that listener and let the existing desktop-only CSS control responsive presentation, preserving the preference over transient viewport changes. Keep identity reset. Retain the screenshot/second-click assertion and explicitly assert compact state after capture and desktop/mobile/desktop roundtrip; mobile still uses full labels and its existing focus-managed drawer. No timeout/retry or forced click. Exact-head CI is required to confirm.
