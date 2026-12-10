# Lantmännen Modern Workspace — release QA

The six UI stages are implemented on `ui-upgrade`. This file describes
the release checks; it is not a claim that CI or WCAG conformance has passed.

## Scope

- Official Tailwind CSS v4 / Vite plugin, local New York shadcn components,
  Radix primitives, local Tabler icon objects through Iconify, and official
  ApexCharts packages remain in use.
- The owner confirmed the ApexCharts license entitlement in the conversation.
  Keep the applicable terms and third-party notices with the project; do not
  add license keys or proprietary fonts to the repository.
- Preserve the original role-filtered routes, API contracts, native validation,
  VAT/FX calculations, document pixels and coordinates, draft protection,
  posting/ERP workflow, and audit history. No production data is used for QA.

## Automated release gate

Run the existing Validate expense platform and Windows migration checkout
integrity workflows on the exact final commit. All existing tests remain
required. Do not ignore a failing test or substitute an older successful run.
The added tests cover official dependencies, theme selection, native form
semantics, chart counts and rendering, keyboard bypass, focus, reduced motion,
semantic color contrast, and representative viewport sizes (320–1920 CSS px).
Text resizing is tested independently from viewport reflow. Static contrast
checks cover selected semantic token pairs; they do not prove full WCAG 2.2 AA.

## Manual visual review (isolated local/UAT environment)

- Desktop, tablet and mobile: login, all role-specific navigation, dashboard,
  list filters, profile and notifications; light, dark and system modes; RO/EN.
- Donut and bar charts: real scoped rows, totals, percentages, hover, keyboard
  highlighting, no-data and theme changes. No remote icon or chart service.
- Receipt entry in each existing mode: validation, VAT groups, original
  document zoom/rotation, OCR matching and correction, save/retry, drafts.
- Manager/Finance/administrator/auditor workflows: amounts, approvals,
  adjustments, import, reconciliation, export and audit, using synthetic data.
- Keyboard and assistive-technology review: visible focus, menu opening and
  closing, logical focus order, persistent feedback, reflow at 320 CSS px,
  text size 200%, high-contrast and reduced-motion preferences.

Require a green pipeline and recorded manual review before release. Submit a
draft pull request for owner review; never merge automatically into main.
