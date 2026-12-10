# Frontend UX audit / Audit interfață

## Evidence and scope

Baseline: main 9736130, GitHub Actions run 46298751390 (browser-results artifact, 55 PNG captures). Reviewed the desktop and mobile captures of authentication, dashboard, reports, manual and OCR receipts, master data, users, finance/ERP and profile, together with the React components and CSS. This is a source and captured-browser audit, not a usability study with actual users.

| Observation | Evidence | Change |
| --- | --- | --- |
| The receipt form competes with the entire report and upload board | Manual VAT flow ~5,173 px tall; nested editor and redundant report header | Focused receipt workspace, compact report context and optional receipt index |
| OCR review contains repeated text, field evidence and alternatives | OCR demo ~12,358 px desktop and ~19,332 px mobile | Compact field rows, evidence and alternatives expandable, full transcript optional; selectable, readable OCR lines |
| VAT zero-rate checkbox is rendered like a text field | VAT receipt capture | Native 18 px checkbox; consistent VAT row alignment, calculated bases remain read-only |
| Clicking source of OCR field can retain first group page | OCR board source logic | Focus page belongs to selected group/field; selecting OCR line also navigates the original |
| Dashboard has isolated KPI and narrow list; small type | Desktop dashboard capture | Fluid KPI grid, full-width list, expandable guides |
| Fixed widths and excessive outer padding waste room | Desktop/profile/admin captures | Responsive full-width workspace, compact sidebar, stronger typographic hierarchy |
| Master data and user screens prioritize long creation forms | Admin captures | Editor and existing records/list alongside on desktop, stacked on narrow screens; import optional |
| ERP repeats technical identifiers and mapping evidence | Finance/ERP captures | Responsive posting cards with details available on demand |
| Romanian interface mixes English role/key labels | Sidebar and OCR alternatives | Localized role labels, field labels and master display names |

## Guardrails
- No changes to database, backend, OCR extraction, VAT rules, calculations, permissions, exports or dependencies.
- All source evidence, audit details, mandatory confirmations and blocking errors remain accessible. Expandable sections contain secondary information, not mandatory fields.
- Responsive layout preserves mobile controls and keyboard focus; test assertions cover checkbox dimensions, noneditable VAT bases, isolated edit view, viewport overflow and OCR selection.
- CI tests and captures must be reviewed separately; baseline dimensions are not claims about the new build.
