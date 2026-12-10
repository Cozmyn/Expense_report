# Visual QA — native dashboard and legal center

The proprietary product uses original SVG/HTML charts rather than the previous ApexCharts runtime. The upgrade retains the existing workspace palette and scoped report values, with responsive typography, native proportional arc paths, gradient fills, precise counts and percentages, keyboard/mouse/touch highlighting, and no new external assets or requests. Monthly bars use native SVG and HTML labels, so text does not shrink with SVG viewport scaling. The bar insight refers only to the displayed months, not the entire report history.

The legal center retains every existing document, approval state, SHA-256, download, and acknowledgment behavior. The revised reading interface uses the same workspace tokens: document cards with meaningful iconography and bilingual summaries, section navigation, contents anchors, theme control, and print styles. No new legal approval or contractual rights are implied by visual styling.

## Verification
- Run the existing full CI workflow on the PR, including npm ci, audit, unit tests, TypeScript build, backend tests, browser workflows and container launch.
- Browser scenarios cover desktop/mobile, both themes, exact counts and unchanged financial totals, interaction and keyboard reset, legal links/contents, anonymous access and no horizontal overflow.
- The browser tests attach real screenshots to the Playwright HTML report: `dashboard-light-*`, `dashboard-dark-*`, `legal-center-light-*`, `legal-center-dark-*`. Review these before claiming visual parity; the tests alone cannot certify aesthetic quality.
- No new chart, icon or theme dependencies. Existing frontend license inventory remains applicable.
