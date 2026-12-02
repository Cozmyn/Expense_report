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

The semantic tints, borders, spacing, shadows and future dark theme are
application adaptations, not assertions of official brand specifications.
No proprietary logo, typeface, image or other brand asset is included.

## Foundation implementation status

This commit introduces the light design tokens and applies them to shared
UI styles, without changing application data, validation or navigation.
Tailwind compilation and shadcn integration are deferred: the reference
@tailwindcss/vite 4.1.16 lock supports Vite 5–7, while this application
uses Vite 8. The npm registry was inaccessible in the authoring environment.
No dependency or lockfile changes are included. Enable system/dark theme
only after reviewing hard-coded backgrounds, document viewers and contrast
in both themes; do not activate an incomplete dark theme globally.
