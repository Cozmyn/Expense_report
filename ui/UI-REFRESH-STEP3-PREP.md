# Pasul 3A — contractul de navigare înaintea redesignului

**Draft separat, fără schimbarea meniului și fără merge automat.** Bază: Pasul 2, `6bd9f8cb4888307a3becbad0040b737a5222101d`. Pasul 3B (hub-uri) este blocat până la review-ul și validarea acestui PR pe meniul vechi și până la închiderea porților Pasului 1 și 2.

## Product/UX / Frontend

Problema: testele de acces și cele care descriu structura sidebarului erau amestecate. Soluția: separare de contract și extragere mecanică a configurației vechi în `buildNavigation(roles)`. Aceleași 22 ID-uri principale distincte în catalog, aceleași etichete RO/EN, pictograme, ordine, grupuri, prag de căutare, scurtături și destinații dedicate. Zero clickuri adăugate/eliminate pentru fluxurile existente; nu introducem hub-uri noi în acest PR.

`WorkspaceLink` primește `data-nav-id` stabil; selectorul acceptă și vechile linkuri href. Nu introducem copii ascunse, `details` folosite ca artificiu de test sau destinații fictive. Autorizarea rămâne exclusiv `canVisit`.

## Regression Guardian — auditul schimbărilor autorizate

| Fișier | Aserțiune/pași vechi | Aserțiune/pași noi | Motiv și contract păstrat |
|---|---|---|---|
| `finance-masterdata.spec.ts` | Fiecare dintre cele 11 rădăcini Admin are exact un `data-nav-id` | Fiecare este atinsă prin `openPage`, maximum două clickuri, URL exact, fără acces refuzat | Loop-ul cu rute directe refuzate, absența intrărilor, interdicția requesturilor de configurare/email și testele SMTP sunt intacte caracter cu caracter |
| `overview-role-scope.spec.ts` | Status live apare ca intrare individuală pentru rolurile permise | Rolurile permise ajung la Status live prin destinații vizibile și văd titlul existent; aserțiunea negativă veche este păstrată textual | Nicio schimbare la KPI-uri, scope-ul rapoartelor, accesul direct refuzat, rolurile sau monitorizarea read-only |
| `ui-v2-role-workspaces.test.mjs` | Regex pe `main.tsx` pentru `nav.filter`, scurtături, aria-pressed, focus | Funcție pură utilizată de App, matrice exhaustivă a destinațiilor; testul browser existent pentru expand/collapse, aria-pressed, focus, tastatură, căutare și breakpoint rămâne nemodificat | Testul vechi al scurtăturilor (max 4, subset autorizat) și aserțiunea fără fetch/api/localStorage/history rămân textual identice; verificările CSS responsive/motion/forced colors rămân |
| `platform.spec.ts` | 5 clickuri prin etichetele Finance, Carduri, Utilizatori, Master Data | Aceleași navigări prin `openPage(page,id)` | Nicio modificare la requesturi, payload-uri, aserțiuni, login, fluxuri funcționale, date sau URL-uri goto |

Verificare statică efectuată: cele patru fișiere au fost reconstruite prin substituții delimitate, iar inversarea lor a reconstituit exact conținutul original. Fișierele `routes.mjs`, `routes.test.mjs`, backend și testele backend nu sunt atinse. Nicio derogare privind securitatea.

## QA — contract nou

- Snapshot independent al celor 31 rute statice (nu derivat din meniul candidat), 7 roluri cunoscute, 128 combinații, inclusiv roluri multiple și set vid; 3.968 verificări de rute/permisiuni statice și 2.176 verificări de deep link personal/Finance, tab/edit, inclusiv aliasul /expenses. Rezultatele verificării izolate a funcției pure: toate au trecut. Pentru toate cele 128 combinații, ordinea rădăcinilor și pragul de căutare coincid cu implementarea veche. Acesta nu este un rezultat npm test sau Playwright.
- Testul Playwright nou exercită cele 7 roluri individuale și 3 profiluri combinate, în ambele proiecte existente. Parcurge fiecare destinație statică permisă prin meniu: click direct sau click pe hub + destinație. Click-ul pentru deschiderea meniului mobil este înregistrat separat. Niciun goto către destinația permisă nu este folosit în helper.
- Pentru fiecare profil, rutele statice refuzate nu pot apărea în DOM-ul meniurilor/hub-urilor/scurtăturilor (inclusiv elemente ascunse); căutarea disponibilă este verificată. Toate rutele statice refuzate sunt încercate direct; titlul de acces refuzat și lipsa requesturilor specifice paginii sunt obligatorii. Numai citirile bootstrap existente sunt permise. Auditorul are Status și Audit, fără Finance.
- Browserul folosește proiecția izolată DEMO deja existentă; alte citiri ale paginilor permise, fără date demo, primesc 404 explicit și sunt jurnalizate. Această suită măsoară navigarea și frontiera de acces, nu certifică datele fiecărei pagini. Nicio mutație nu este permisă în această suită. Testele funcționale originale verifică în continuare datele și payload-urile.
- Artefacte: `navigation-contract.json` și `direct-route-contract.json` cu clickuri, rute, cereri, erori și profil; capturi browser ale ultimei destinații. CI trebuie să ruleze pe meniul vechi înainte de PR-ul vizual cu hub-uri.

## Release / blocaje

- `ui-refresh-policy.json` conține allowlist-ul explicit pentru Pasul 3A în `stage3Preparation`, inclusiv cele 4 fișiere aprobate. Allowlist-ul activ este extins doar cu căile acestui PR pentru ca verificarea existentă să poată continua. **Etapa activă rămâne 2**, SHA-ul referinței și `approvedVisualChanges` rămân intacte. Nu ascundem regresiile de layout sub o referință nouă.
- Pasul 1: remedierea anterioară de stabilizare nu este suficientă; browser-workflows are 3 eșecuri finale, inclusiv login-focus (9/13 pixeli), cu prag zero neschimbat. Pasul 2: validarea și review-ul vizual sunt încă necesare.
- Nu declarăm testele Playwright verzi sau acceptarea Pasului 3A înaintea rulării efective. Numai după închiderea dependențelor și acceptarea acestei pregătiri se deschide PR-ul 3B și se fixează referința acceptată a etapei 3. Fără merge automat.

## Stabilizare și sincronizare (06.12.2026)
- #70 este verde integral pe `bc49c9cc5f099079933da616763747a6ee46ee6b` (142/142 în ambele rulări, 180/180 perechi identice și jurnale API identice). #72 pe head 6e79298: 156/188 în [PR 47569112700](https://github.com/Cozmyn/Expense_report/actions/runs/47569112700) și [push 47570488512](https://github.com/Cozmyn/Expense_report/actions/runs/47570488512). Cele 32 de eșecuri sunt matricea vizuală moștenită a Pasului 2, inclusiv limita de lățime deja corectată în branch-ul părinte. Testele contractului și fluxurile funcționale au trecut.
- Sincronizăm branch-ul draft cu părintele `550885b7ffd34000ab45401e03520897142bdaa7`: păstrăm integral corecția CSS, diagnosticele de captură, raportul de fundație și randarea software. Referința activă rămâne etapa 2, acum fixată la fundația verde; stage3Preparation.baseCommit identifică exact noul părinte candidat, nu acceptarea acestuia. Fără aprobare vizuală, modificare de drepturi sau activare a unei noi etape. Fără force-push sau merge în main.
- Revalidare CI obligatorie; #71 rămâne blocat până la review al capturilor, #72 până la confirmarea dependenței și a contractului pe noul SHA.

## Review exact moștenit — 06.12.2026
- [CI PR 47613983953](https://github.com/Cozmyn/Expense_report/actions/runs/47613983953): 156/188; toate eșecurile sunt cele 32 teste de aspect moștenite. [Artefact 15973651416](https://github.com/Cozmyn/Expense_report/actions/runs/47613983953/artifacts/15973651416) verificat offline: toate cele 256 perechi PNG, inclusiv SHA256 înainte/după, sunt identice cu artefactul Step 2 push 15973188200; dimensiuni, API și rute verificate fără diferențe. Navigarea pregătitoare nu schimbă aspectul.
- Moștenim exact manifestul Step 2 verificat și gate-ul său mai strict (dimensiuni, pixel count și SHA256 exact; nicio toleranță). Nu aprobăm alte capturi în Step 3A și nu schimbăm sursele aplicației. Sincronizăm părintele draft la 30a6b03418a9307141c807888fd8eb89804a7305 fără force-push. Revalidarea completă rămâne obligatorie, la fel și review-ul proprietarului.


## Sincronizare succesivă cu #71 — 06.12.2026

- #71 head `79051cd884166a5900cff22ab458e6f3a4509af1`: [CI PR](https://github.com/Cozmyn/Expense_report/actions/runs/47691689471) și [CI push](https://github.com/Cozmyn/Expense_report/actions/runs/47691684800) finalizate cu succes, 156/156 Playwright fiecare, npm test/build, SQLite/PostgreSQL și container verzi.
- Audit independent [artefact 16006646113](https://github.com/Cozmyn/Expense_report/actions/runs/47691689471/artifacts/16006646113): 256/256 perechi, toate cele 512 PNG-uri cu hash și dimensiuni identice rapoartelor, diferențele de pixeli recalculate exact, zero neconcordanțe. Checkout PR `07d004567c3b095a16fc05c17589d7cd672052b1` are exact același Git tree ca head-ul #71. 32/32 reflow Admin 200% și 21/21 cazuri generale la dimensiunile cerute; controlul A/A și B/B al modalului 390/dark/EN are 0 pixeli diferenți. Captura modalului verificată vizual. Acesta nu înlocuiește review-ul uman al întregii matrice.
- Preluăm exact cele cinci blob-uri modificate în #71 de la baza `30a6b03418a9307141c807888fd8eb89804a7305`; intersecția cu fișierele schimbate de #72 este vidă. Actualizăm doar metadatele stage3Preparation.baseCommit și acest raport; active reference, allowlist, reviewedVisual și toate manifestele rămân intacte. Commit cu ambii părinți, fără force-push și fără merge în main.
- #72 nu este declarat verde înainte de noul CI. #73 și #74 rămân înghețate la head-urile lor până la revalidarea succesivă. Rămâne deschisă abaterea de la densitatea nominală de 36 px și review-ul proprietarului; nu declarăm acceptarea finală a etapei doar pe baza CI.
