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

## 5A — Lotul 1 confirmat / lotul 2 candidat (07.12.2026)

- Main [47844762918](https://github.com/Cozmyn/Expense_report/actions/runs/47844762918): 280/280 Playwright. [PR lotul 1](https://github.com/Cozmyn/Expense_report/actions/runs/47846161608) și [push lotul 1](https://github.com/Cozmyn/Expense_report/actions/runs/47846145575): 334/334 fiecare. Artefactele [PR 16075831829](https://github.com/Cozmyn/Expense_report/actions/runs/47846161608/artifacts/16075831829) și [push 16081151396](https://github.com/Cozmyn/Expense_report/actions/runs/47846145575/artifacts/16081151396) verificate independent: SHA256 arhive, 336/336 perechi cu zero pixeli, dimensiuni identice, ambele hash-uri PNG identice cu fișierul păstrat, 672 metadate per arhivă, rute/API brute identice, fără pageErrors/unexpected. Toate 336 perechile coincid între PR/push. PR checkout a9c1562 are exact același tree ca 2958c92.
- Buget măsurat lotul 1: JS+CSS brut 1.391.602 → 1.390.942 B (-660 B); gzip calculat de poarta CI 371.299 → 371.209 B (-90 B). Ambele sub limita +10%.
- Lotul 2: 12 declarații legacy cu fallback light și rol dark exact echivalente trec direct la `--lm-surface` / `--lm-surface-subtle`. Alte 17 consumuri de culoare fixă (auth story/mark, print, umbră/overlay) trec la 12 variante semantice fixe deja prevăzute în mapare; aceleași valori hex/RGBA în ambele teme. Mark ink reutilizează exact culoarea story surface. Nu modificăm stilul, geometria, alpha, !important sau semantica statusurilor.
- Referințe temporare CSS: 319 → 297 → 279; referințe legacy: 283 → 271. Toate cele 261 declarații de compatibilitate și 17 aliasuri sunt încă păstrate, inclusiv inventarul original. Maparea conține cele 29 schimbări exacte per declarație. Contrast calculat (light/dark identic pentru aceste roluri fixe): auth story text 13.25:1; auth story muted 11.986:1; auth mark ink 13.954:1; print text 18.883:1. Acesta nu înlocuiește axe ori QA manual.
- Scope lotul 2: tokens.css, style.css, workspace.css, legal.css, compact-tables-and-inputs.css, maparea, politica și prezentul raport. Extindere exactă doar a căilor necesare; zero modificări ale testelor sau manifestelor, zero excepții vizuale. Baseline rămâne `2f5d71b61b32fb68c723004ed20d645f5ce582df`. Lot candidat, validarea integrată PR/push și auditul real sunt obligatorii înainte de următorul lot.


## 5B — modul 1, în paralel, 08.12.2026 (DRAFT)

- Product/UX: nicio schimbare de ecran, click, flux sau acțiune. Separăm modelul bonului de orchestrarea App și formular.
- Bază: lotul 2 verde `8110bb03549231a48850d0de114b558438c10392` (334/334 în PR și push), referință vizuală main acceptat `2f5d71b61b32fb68c723004ed20d645f5ce582df`. Ramură independentă; nu include consolidarea cromatică neaprobată. PR către main doar pentru review; retarget pe 5A după acceptare, fără merge automat.
- `src/features/receipts/receiptModel.ts`: `newReceipt` și `receiptWithSource` mutate textual, inclusiv identificarea sursei, rutele API ale documentului, datele OCR, valorile inițiale, draftKey și data. Apelurile și exportul public rămân. Test nou reconstruiește exact cei doi blob Git originali (affd75fe8276e51b7f9dd86d8b507813596bc75c, 4808dd43a32fc142375591250a08ae3a4ef178c2) din codul mutat; nu are nevoie de istoricul Git local. Niciun handler de salvare, ciornă, OCR, validare sau permisiune modificat.
- Infrastructura compactă 5A este reutilizată textual (scripturi post-test și comandă npm); fără modificare a testelor istorice, toleranțelor sau manifestelor. Porțile de scope includ numai căile exacte necesare. CI complet obligatoriu; 336 perechi zero pixeli față de main și contracte API/rută identice. Rezultatele candidatului nu sunt încă măsurate.
- STOP pentru modulul 2 până la CI verde pe acest modul. 5A și 5B se verifică separat; nu combinăm sau aprobăm prematur.


### Dovadă textuală durabilă pentru modulul 1

Commitul inițial `808ff05c6833c56337fde25a87df011329d0a847` conține testul de reconstrucție integrală; npm test/build și discovery au trecut pe ambele matrice CI ale PR-ului [48035369206](https://github.com/Cozmyn/Expense_report/actions/runs/48035369206). Bloburile sursă originale: main `affd75fe8276e51b7f9dd86d8b507813596bc75c`, ReceiptModal `4808dd43a32fc142375591250a08ae3a4ef178c2`. După extragere: main `03f56bdfd80d9c07631e257136bf91f279db0a0c`, ReceiptModal `3951297c67f5df81c5d40de8ea060deeae70de31`, modul `3573ff77a8fb0ccc2abdc89f7005c5cd7b7f0ee1`. Reaplicarea inversă a mutării reproduce textual ambele bloburi originale.

Corectăm numai testul nou introdus în acest modul, înaintea acceptării sale: testul permanent fixează exact blobul modulului (ambele funcții identice), o singură implementare a fiecărei funcții, cele două apeluri și reexportul public. Nu blocăm hash-ul întregilor fișiere main/ReceiptModal, care trebuie modularizate ulterior. Dovada integrală și testul inițial rămân reproductibile la SHA-ul imutabil indicat mai sus. Niciun test preexistent, cod runtime, referință vizuală, manifest sau prag modificat. Același modul 1, nu avansăm la modulul 2; CI complet nou obligatoriu.


### 5B — modul 1: toate testele trecute; compactare rapidă (08.12.2026)

- [PR CI](https://github.com/Cozmyn/Expense_report/actions/runs/48036375463) și [push CI](https://github.com/Cozmyn/Expense_report/actions/runs/48036360516), head `b9492c0681cb5557f392916978c17d4324e0784d`: **334/334 Playwright în ambele rulări**, npm test/build, SQLite/PostgreSQL și container verzi. Jobul browser anulat la limita de 45 minute după testele verzi (39,8 min / 41,4 min Playwright); compactarea lentă a suprapus upload-ul artefactului. Nu declarăm CI complet verde.
- [Artefact push recuperat](https://github.com/Cozmyn/Expense_report/actions/runs/48036360516/artifacts/16159743307): 446.718.902 B, 696/696 comparații și transcripturi API/rute identice, hash-urile PNG originale verificate, poarta independentă 5B 336/336 cu zero pixeli. 1.460 căi PNG, 1.036 PNG unice; din dimensiunile ZIP reale, deduplicarea exactă fără conversie estimează aproximativ 328 MB (față de 447 MB).
- Pentru suitele verzi, `--png-only` face numai deduplicare SHA-256 (PNG-urile rămân byte-identice), fără procese costisitoare de compresie/decompresie. Indexul, verificarea tuturor bloburilor și a referințelor, galeria, JSON, trace și rapoarte rămân. Pentru suitele roșii păstrăm WebP lossless cu verificare RGBA, necesar pentru a descărca dovezile mult mai mari. Aceleași teste, aceleași praguri și același exit code. Nicio modificare workflow sau runtime.
- Revalidăm acest modul, inclusiv publicarea artefactului, înaintea următoarei mutări. Nicio integrare automată.


## 5B — modul 2: panoul sursă bon (08.12.2026)

- Baza modulului: `604e711bfe886740827ee59f371c6bb0fef4c608`. [CI PR](https://github.com/Cozmyn/Expense_report/actions/runs/48052174270) și [CI push](https://github.com/Cozmyn/Expense_report/actions/runs/48052166823) complet verzi, **334/334 Playwright** fiecare, npm test/build, SQLite/PostgreSQL și container verzi. Fast PNG dedup a durat aproximativ 3 secunde și a publicat artefacte de 328.229.341 și 319.712.394 B; cele 696 comparații exacte sunt păstrate.
- Product/UX: nicio schimbare intenționată de ecran, acțiune, click, layout sau tastatură. Extragem exclusiv markup-ul sursei documentului: original manual, taburi original/text, drawer OCR, viewer și picker în `src/features/receipts/ReceiptSourcePanel.tsx` (102 linii). Fără wrapper DOM nou; fragment React cu aceleași condiții, chei, ordine, props, atribute ARIA și text RO/EN.
- Regression Guardian: markup-ul celor 46 linii mutate este identic textual (Git blob SHA-1 `e19f39dcf09e5076c396b1f4153c1c3eac30de7a`). Reconstrucția inversă prin înlocuirea apelului și importurilor reproduce integral `ReceiptModal.tsx` din baza verde (blob `3951297c67f5df81c5d40de8ea060deeae70de31`). State, hooks, event handlers de salvare/ciornă/validare, coordonate, highlight, focus, OCR selection queue și funcții de asociere rămân în locurile originale; endpoint-ul și callback-ul inline din markup se mută textual identic. Nu introducem altă logică, nici cod CSS. Reutilizăm tipurile viewer/picker pentru contractul prop-urilor.
- `ReceiptModal.tsx`: 2084 → 2047 linii. Test nou verifică hash-ul exact al markup-ului mutat, o singură instanță a componentei, toate cele 33 prop-uri transmise identic și lipsa hook-urilor/API directe în noul modul. Niciun test existent, manifest vizual sau prag schimbat; cele două căi noi sunt adăugate explicit la gate-urile scope. Nu certificăm încă payload/rute/permisiuni pentru noul SHA: CI complet, toate cele 696 comparații și contractele funcționale trebuie să treacă înainte de modulul 3.
- 5A lucrează separat, push verde 334/334, PR anterior 333/334 din cauza unui hover de referință; fără integrare automată. Fără merge în main.
