# UI refresh — Pasul 5 (DRAFT)

## Baza acceptată și regulile

- Pașii 1–4: merge-commit în main `2f5d71b61b32fb68c723004ed20d645f5ce582df`, părinți `324d9630464676bdb8658b4df8ebe2be7c94ca51` și `dde34fcb5b89a7d489e87b6dc7c1efc1e3cfcde4`; tree identic cu SHA-ul acceptat. [CI PR](https://github.com/Cozmyn/Expense_report/actions/runs/47826259757) și [CI push](https://github.com/Cozmyn/Expense_report/actions/runs/47826246536): 280/280 Playwright fiecare.
- Owner-ul confirmă explicit criteriile API complete, densitatea nominală și pilotul OCR și autorizează integrarea prin merge-commit. Nu pretindem că am efectuat independent pilotul sau măsurătorile owner-ului. Commitul ulterior `bed5abfe` adaugă doar colectare de dovezi în teste și rămâne separat până la CI.
- Referința activă independentă pentru 5A/5B este SHA-ul de mai sus. `approvedVisualChanges` gol, zero pixeli RGBA diferiți, dimensiuni identice, rută și transcript API identice. Testele și manifestele istorice rămân intacte; nu mutăm retrospectiv referințele lor. Nicio derogare de contrast, permisiuni, calcule, OCR, documentGeometry, ciornă ori salvare.
- Un lot mic pe commit, CI complet PR/push verde și audit de artefact înaintea următorului lot. Modificări numai UI; fără forțare, squash sau eliminare de teste. Main nu este ținta commiturilor de lucru 5A.

## 5A — Lotul 1: mapare și fallback-uri inaccesibile

- Inventarul `design-token-inventory.json` rămâne intact. `design-token-map-step5a.json` conține toate 261 definițiile temporare, 17 aliasuri, 319 utilizări CSS la baseline, 283 utilizări legacy și consumatorii literali/statici din inventar. Maparea este per declarație, nu per asemănare RGB: același hex poate avea roluri diferite.
- 19 familii semantice (variante pentru light/dark, stări, efecte, print, grafice și contururi document), bazate pe rolurile existente. Rolurile noi propuse pentru culori fixe nu sunt încă introduse în runtime. Nu recolorăm originalele, graficele, faviconul sau contururile de document.
- Primul lot modifică exclusiv `workspace.css` în runtime: elimină 22 fallback-uri către tokenii temporari din `var(--lm-rol, var(--lm-compat-color-…))`, numai unde rolul existent este definit și rezolvat la o culoare validă în ambele teme. Toate valorile primare rămân identice; tokenii temporari, aliasurile și inventarul nu sunt șterși. Rămân 297 referințe CSS de compatibilitate. Toate cele 270 utilizări prin fallback legacy și celelalte culori fixe rămân neatinse în acest lot.
- Poarta nouă independentă compară 16 ecrane la 1920/1440/1024/390 × light/dark × RO/EN (256 perechi) și 10 scenarii de navigare la 1920/390 × light/dark × RO/EN (80 perechi). Se păstrează rută, metoda/URL/corp/multiplicitate, dimensiuni și zero pixeli. Randări reale separate pentru ambele builduri; în artefact, numai perechile PNG byte-identice folosesc o singură imagine partajată cu ambele hash-uri, orice diferență păstrează ambele PNG-uri. Testele existente rămân nemodificate.
- Buget JS+CSS brut și gzip: măsurat din cele două builduri reale, maximum +10% față de referință. Scope strict separat și aceleași gate-uri istorice.
- Diferențele de culoare intenționate (inclusiv unificările de nuanțe aproape identice) se separă de refactorurile cu zero pixeli. Se listează fiecare rol, declarație, culorile vechi/noi, contrastul și capturile înainte/după; nicio aprobare automată pe baza CI sau a unei distanțe RGB. Fără ștergere de definiții sau inventar până la review. Verificarea contrastului pe valori nu este încă axe pe DOM.
- Urmează după CI și audit: roluri cu valoare fixă exactă, eliminări dovedite, consolidări cromatice separate, contrast și verificare completă. Final 5A cere zero utilizări și declarații compat/legacy în runtime, fără pierderea semanticii.

## 5B — modularizare pură (neîncepută)

Mutări textuale ale handlerelor sensibile și ale componentelor, sub aproximativ 300 linii per modul în `ui/src/features/`. Păstrăm ordine efecte, contracte API, canVisit, decimal, OCR, documentGeometry, ciornă, i18n. CSS mutat fără schimbare de cascadă; nu eliminăm !important fără dovadă. Un modul pe commit/PR, CI complet și exact zero pixeli.

## 5C — accesibilitate, QA și curățenie (neîncepută)

axe-core pe login/dashboard/detail/editor/Finance/Admin în RO/EN light/dark; Lighthouse >=95, 320px/200%, 44px pe touch, tastatură, focus, reduced motion, forced colors, cititor de ecran real (NVDA/VoiceOver), Storybook sau galerie izolată și raport QA fără nume de client. Actualizăm DESIGN-TOKENS.md, CHANGELOG-UI.md și ghidul de contribuție. Curățarea manifestelor/politicilor istorice numai după înlocuire echivalentă demonstrată, nu eliminarea testelor de regresie.

Stare: lot candidat, nu acceptare. Revalidarea main și CI PR/push pentru acest commit sunt obligatorii înainte de următorul lot.
