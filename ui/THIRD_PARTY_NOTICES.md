# Frontend design references and notices

## Tailwind Admin

Visual reference: https://github.com/Tailwind-Admin/free-tailwind-admin-dashboard-template
(pinned revision 383285f4d3d462d64fd54691d1356a7f2bc89aa5, React variant).
The application retains its own React/Vite shell and workflows. This initial
CSS foundation is independently implemented; the upstream MIT notice is
retained here for any subsequent adapted template portions.

MIT License

Copyright (c) 2026 Tailwindadmin

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Lantmännen visual identity

The approved Lantmännen Modern Workspace palette informs the application
design tokens. Visual references:
- https://identitymanual.lantmannen.com/start/grafiska-byggstenar/farg/
- https://identitymanual.lantmannen.com/start/grafiska-byggstenar/farg/farg-for-informationsgrafik/

The semantic tints, borders, spacing, shadows and dark theme are
application adaptations, not assertions of official brand specifications.
No proprietary logo, typeface, image or other brand asset is included.

## Foundation implementation status

Tailwind CSS and its official Vite plugin are pinned at 4.3.5, which
supports Vite 8. The existing Vite 8.3.3, React, proxy and output path
are preserved. Preflight is deliberately omitted and utilities use the
Tailwind v4 `tw:` prefix to avoid legacy class-name collisions.
Theme preferences are appearance-only and stored locally under decont.theme.
The legacy bridge keeps the existing light colors as fallbacks and maps
fixed CSS colors to accessible dark semantic roles; original document
pixels are never filtered or inverted.

The additional lock entries are taken from npm-generated public
lockfiles (pinned references below); all existing lock entries are retained,
all new non-bundled tarballs reference registry.npmjs.org with recorded
integrity, and the dependency/peer ranges are checked. Actual installation
and build must pass the repository's existing npm ci and CI checks.
- https://github.com/ciphera-dev/deploy-hub/blob/c5ad42184638a2e2b686548055c06cd56820503d/web/package-lock.json
- https://github.com/ben-anass/CARNI/blob/a93403d0d72fb795e4ccd7eb996b37a02322d741/frontend/package-lock.json
- https://github.com/D-OneXXX/Moyu/blob/068a4e38e96e27d5dc9acb84146a13f668f9ad1e/package-lock.json

The shadcn configuration and theme tokens prepare the next component
migration. No shadcn generator has been run against the existing screens.
