# UI refresh — Pasul 3B: navigare simplificată (DRAFT)

**Stare:** candidat de implementare separat; nu este o acceptare a etapei. Referință fixă pentru navigare: `6e79298ed7466b3c40769052c429d50726d5dc0a` (PR #72, meniul vechi). Nu se face merge în main.

## Product/UX Lead

Problema: rolurile Finance și Admin au multe destinații individuale în rail. Soluția: hub-uri pe rute existente, fără rută nouă, fără eliminarea unei acțiuni. Finance folosește /finance cu grupurile Activități, Furnizori, Carduri, Contabilitate, Status. Administrare folosește /administration cu Persoane, Date și reguli, Financiar și ERP, Sistem, Monitorizare și control. Auditor fără Finance/Admin folosește /finance-overview (Status și audit), cu link către /audit. Rolurile mixte folosesc Finance pentru status/audit dacă este permis; Admin păstrează și propriile linkuri de monitorizare. Scurtăturile existente rămân neschimbate.

| Profil | Înainte | După | Reducere |
|---|---:|---:|---:|
| Employee | 4 | 4 | 0% |
| Manager | 5 | 5 | 0% |
| Finance | 10 | 5 | 50% |
| Admin | 17 | 5 | 70,59% |
| Auditor | 6 | 5 | 16,67% |
| Total cinci profiluri | 42 | 24 | 42,86% |
| Finance + Admin | 21 | 6 | 71,43% |

Măsurare efectuată pe funcția pură, nu pe browser. Măsurarea DOM este obligatorie în CI. Destinațiile comune: Overview, Deconturi, Raportare, Profil; Manager are Aprobări suplimentar. Cerința de 2–3 intrări suplimentare Manager nu poate fi atinsă fără duplicate sau o destinație nouă; păstrăm singura destinație exclusivă existentă (Aprobări), fără a inventa rute/acțiuni. Reducerea de 40% se aplică agregat celor cinci profiluri, nu individual Employee/Manager/Auditor.

Clickuri: destinație directă 1; destinație din hub 2 de la meniul deschis (față de 1 pentru vechea intrare directă, respectiv maximum 2 pentru destinațiile dedicate). Deschiderea rail-ului mobil se numără separat, ca în contractul #72. Căutarea continuă să deschidă destinația reală printr-un click după filtrare. Nu se introduc pași intermediari pentru a ajunge la pagini; secțiunile nu sunt acordeoane ascunse.

## Design System / Frontend

- Catalog complet, funcție pură buildNavigation, rute de hub existente, filtrare exclusiv prin canVisit. Etichetele noi sunt perechi RO/EN în i18n.mjs; etichetele vechi rămân aliasuri de căutare (inclusiv diacritice normalizate).
- data-nav-id rămâne pe destinațiile vizibile din sidebar și pe linkurile din hub-uri. Nu duplicăm intrările ascuns doar pentru teste. Aria-current distinge pagina exactă și hub-ul activ. Linkurile folosesc routePath și handlerul P existent, inclusiv modifier-click.
- Breadcrumb semantic, cu link spre hub și pagină curentă; titlul browserului și eticheta paginii folosesc același catalog. Titlurile H1 funcționale existente rămân. Pentru decont, browser title generic (fără date din decont), breadcrumb poate păstra numărul deja vizibil.
- 44px touch, focus-visible, reduced motion, forced colors, reflow. Fără hex-uri noi și fără schimbare de formular, editor OCR, date sau permisiuni.

## Regression Guardian

- PR #72 rămâne nemodificat: cele patru teste revizuite în pregătire, contractul browser, fixture-ul de permisiuni și helperul openPage sunt păstrate caracter cu caracter. Nu se rescriu teste după noul meniu ca să treacă. Nu sunt atinse routes.mjs, backend, API, decimal, OCR, migrații, ciorne, workflow-uri, protecția branch-urilor sau producția.
- Verificare izolată efectuată pe modelul nou: 128 combinații de roluri, 3968 verificări de rute statice, 2336 destinații autorizate verificate, 1616 legături din hub, 6288 segmente breadcrumb verificate. Toate au trecut; nu reprezintă execuția completă npm test/build/Playwright.
- Test unitar nou pentru reducere, acces în maximum două clickuri, căutare, scurtături, rute și firul de navigare. Testele originale 3A sunt refolosite nemodificate pe candidat.
- Matricea existentă de 256 perechi Pasul 2 rămâne activă, cu referința ei și aprobările neschimbate. O matrice suplimentară de 72 perechi (9 scenarii × 1920×1080/390×844 × light/dark × RO/EN) folosește separat arhiva exactă #72. Jurnale API exacte, dimensiuni, SHA256, DOM și ținte tactile. Orice diferență vizuală neaprobată rămâne eșec; nicio aprobare automată. Artefacte în browser-results, raport stage3-hubs-results.json.
- Scope suplimentar exact față de commitul pregătitor, fără slăbirea testului scope activ. Allowlist etapă 3B distinct. Aprobările și referința vizuală din Pasul 2 nu sunt mutate.
- Confirmarea formală „payload-uri API identice, rute identice, permisiuni identice” rămâne condiționată de testele și artefactele reale. Nu declarăm încă acceptarea.

## Release / blocaje

La începutul implementării, #70 avea trei browser-workflows eșuate (2–182 pixeli, inclusiv OCR), #71 și #72 aveau verificări în curs. La cererea de finalizare, pregătim candidatul 3B pe un branch derivat, **fără a modifica #72**: dovada pe meniul vechi trebuie obținută în acel PR înainte de acceptarea 3B. Nicio schimbare de prag, niciun merge automat. CI verde pentru pașii 1/2/3A, review vizual individual pentru 2 și 3B și toate testele candidatului verde sunt porți obligatorii. Pasul 4 rămâne blocat până la acceptarea Pasului 3.

## Primele rezultate CI și remediere

Pe `5c49fc37955ff6ec2ac86e560edf4bf5d0807969`, joburile SQLite și PostgreSQL au raportat aceleași două eșecuri unitare: `layout slots are presentational and retain the original app-owned navigation` (regex-ul verifică adnotarea existentă a filtrului pe grup) și `hub groups retain all destinations, bilingual search aliases and exact role boundaries` (pluralul „notificări” nu includea regulile de notificare). Remediere: păstrăm filtrul real din App cu adnotarea originală și adăugăm aliasul bilingv „notificări / notifications” prin i18n. Niciun test nu este modificat. Revalidarea CI pe noul SHA este obligatorie.

## Stabilizare: dovezi DOM și profil combinat
- CI PR [47570673831](https://github.com/Cozmyn/Expense_report/actions/runs/47570673831) pe cfc1df8: 154/208 Playwright, 54 eșecuri (32 Stage 2 visual, 18 Stage 3 visual, 4 execuții ale celor două fluxuri funcționale vechi). Joburile SQLite și PostgreSQL au trecut. Niciun caz vizual nu a fost aprobat.
- Toate cele 72 de chei Stage 3 au ajuns la aserțiunile vizuale după aserțiunile hard de rută, jurnal API, ID-uri DOM, breadcrumb și ținte tactile. Pentru cele cinci profiluri individuale, numărul de elemente data-nav-id a fost verificat în DOM în toate cele 8 combinații: Employee 4→4, Manager 5→5, Finance 10→5, Admin 17→5, Auditor 6→5; total 42→24 (42,86%). Contorul anterior nu filtra explicit elementele ascunse, iar profilul combinat 21→6 rămânea verificat numai pe model. Nu se confundă validarea acestor aserțiuni cu rezultatul integral CI.
- Remediere test: păstrăm registrul DOM integral (inclusiv elemente ascunse) pentru contractul de permisiuni, adăugăm visiblePrimaryIds și aserțiuni de egalitate cu registrul complet când meniul este deschis; adăugăm profilul demo combinat Finance+Admin în matrice (80 perechi total). Măsurătorile înainte/după și reducerea sunt scrise explicit în raport. Nu sunt acceptate intrări ascunse artificial, nu se schimbă aplicația, pragurile sau referințele.
- Blocaj funcțional separat: platform.spec.ts încă încearcă click direct pe butonul lateral Situație contabilă, z-finance-controls.spec.ts pe Carduri și tranzacții (desktop și mobil). Remedierea trebuie să folosească openPage cu ID-urile posting/cards/finance-settings/erp-settings, să păstreze verificările și să actualizeze exclusiv locatorul etichetei scurtate Excepții bancare; fără goto direct, fără relaxarea vreunei aserțiuni. Publicarea acelei adaptări nu a fost disponibilă prin conector; testele vechi rămân intacte și sunt blocante.
- Acceptarea rămâne blocată de etapele anterioare, CI funcțional și review vizual individual. Nu se face merge, nu se activează pasul 4.

## Stabilizare și sincronizare (06.12.2026)
- #70 la bc49c9cc5f099079933da616763747a6ee46ee6b verde integral, 142/142 în ambele rulări și 180/180 perechi identice în artefactul verificat. #73 la 49632fa: 154/210 în [PR 47573662495](https://github.com/Cozmyn/Expense_report/actions/runs/47573662495) și [push 47573657475](https://github.com/Cozmyn/Expense_report/actions/runs/47573657475). 32 teste vizuale Step 2 și 20 Step 3 neaprobate, patru execuții ale celor două fluxuri cu locatori vechi. Aserțiunea de lățime în detaliu încă eșua deoarece corecția din #71 nu fusese propagată.
- Sincronizăm non-destructiv cu head-ul draft #72 1e29560fde25eb52ee556380abb2efb439d5b66d, inclusiv corecția de lățime și toate diagnosticele de fundație. Fixăm referința independentă la acest SHA al meniului vechi corectat, nu la candidatul nou. Etapa activă rămâne 2; referința ei este fundația verde, fără praguri vizuale aprobate. Nu se declară acceptarea Step 2/3A/3B. Randarea software validată este folosită și pentru matricea Step 3. Numai pentru suitele vizuale se elimină trace.zip redundant; PNG-urile originale, jurnalele, SHA256, diagnosticele și toate aserțiunile rămân. Trace-urile funcționale rămân active.
- Înregistrăm separat corecțiile locatorilor funcționali și necesitatea review-ului vizual. Nicio modificare a permisiunilor, API, rutelor sau logicii de business, nicio integrare în main.

## Remediere a locatorilor funcționali (06.12.2026)
- Cele patru execuții eșuate din CI sunt aceleași două fluxuri în desktop și mobil. `platform.spec.ts`: păstrăm fluxul de postare/ERP și folosim `openPage(pp,'posting')` în locul unui helper care căuta vechiul buton lateral. `z-finance-controls.spec.ts`: cele patru navigări folosesc `openPage` către cards, finance-settings și erp-settings, iar click-ul din Carduri către excepții folosește eticheta RO scurtată, cu același URL exact verificat. Nu folosim goto pentru a ocoli meniul. Helperul existent verifică link vizibil, maximum două clickuri de la meniul deschis, ruta exactă și lipsa accesului refuzat.
- Audit static: inversarea substituțiilor exacte reconstruiește textual ambele fișiere originale; toate aserțiunile, payload-urile, datele demo, verificările de acces, valorile financiare și acțiunile ulterioare sunt intacte. Allowlist-ul este extins doar pentru cele două căi de teste din etapa 3B; pragurile vizuale rămân zero pentru cazurile neaprobate. Revalidare completă necesară.

## Review exact al capturilor Step 3 — 06.12.2026
- [Push CI 47614059296](https://github.com/Cozmyn/Expense_report/actions/runs/47614059296), head 76651e1e67696a1714c5006901802c7f85f72b2b: 158/210 Playwright; 52 eșecuri exclusiv vizuale, cele două fluxuri Finance reparate trec. [PR CI 47614064604](https://github.com/Cozmyn/Expense_report/actions/runs/47614064604): 157/210, aceleași 52 teste vizuale plus un eșec intermitent OCR desktop (mesaj de validare monedă în loc de CUI furnizor). SQLite/PostgreSQL/build/container verzi.
- Artefact [15973617246](https://github.com/Cozmyn/Expense_report/actions/runs/47614059296/artifacts/15973617246): 256/256 perechi cumulative față de fundație și 80/80 perechi independente față de meniul vechi, toate hash-urile PNG și dimensiunile validate; rute și jurnale metodă/URL/corp/multiplicitate identice, fără pageErrors, unexpected sau overflow global. 50 de perechi cumulative au același candidat byte-cu-byte ca Step 2 (toate 48 login/focus/pointer și două preview Finance); toate cele 256 referințe sunt identice cu Step 2. Review vizual pe familii: grupare rail, breadcrumb, hub-uri, căutare, aceeași suprafață de lucru și aceleași acțiuni; toate variantele meniurilor/hub-urilor inspectate în planșe. Reduceri DOM reale: 42→24 cumulat pentru cinci profiluri; 21→6 pentru Finance+Admin, 17→5 pentru Admin și 10→5 pentru Finance. Toate 80 de cazuri au trecut aserțiunile non-vizuale.
- Păstrăm manifestul Step 2 nemodificat. Manifestul cumulativ fixează separat cele 256 de perechi observate în Step 3 (12 grupuri login identice reutilizate, 52 grupuri actualizate), iar manifestul independent fixează cele 80 perechi de hub-uri. Formatul este același ca Step 2: patru cazuri explicite per viewport, dimensiuni și număr de pixeli exacți, SHA256 al perechilor originale și motiv per caz. Nicio toleranță de schimbare viitoare: inclusiv un PNG diferit cu același număr de pixeli pică. Nu generăm așteptări din capturile testului curent.
- Referința independentă din artefact este 1e29560fde25eb52ee556380abb2efb439d5b66d; noul părinte draft 82d3a9f31d53cf3c4e38032be389a727267ec2b1 diferă exclusiv prin fișiere QA și rapoarte (verificat Git compare). Build-ul UI de referință trebuie să aibă exact același PNG SHA256 ca artefactul; testul eșuează dacă nu. Scope Step 3 rămâne separat și folosește noul părinte exact. Referința cumulativă rămâne fundația verde, fără a înlocui evidența Step 2. Review tehnic realizat în rolul Product/UX și Regression Guardian, review-ul proprietarului și revalidarea completă rămân obligatorii. Fără modificări de aplicație, fără merge în main.

## Sincronizare a testului OCR intermitent — 06.12.2026
- Singurul eșec non-vizual din PR run 47614064604 a fost o corecție CUI interpretată drept monedă. În push run 47614059296 testul identic a trecut. Codul arată că Radix restaurează focusul triggerului de monedă după închidere, iar handlerul focusului din ReceiptModal selectează câmpul OCR corespunzător. Aceasta este cauza probabilă a cursei (nu am reprodus local eșecul complet).
- Testul așteaptă acum contractul real de închidere a listbox-ului și revenirea focusului pe triggerul de monedă, apoi face un singur click pe ținta CUI, verifică aria-pressed și titlul sursei OCR înaintea selecției. Fără sleep, retry, click repetat sau modificarea timeout-ului. Mesajul exact pentru CUI-ul companiei, absența cererii select-text, toate celelalte aserțiuni, payload-uri și pași sunt păstrate textual. Nu modificăm componentele OCR, selectarea câmpurilor sau validările. Dacă starea nu se stabilizează, testul rămâne roșu și problema reală de focus trebuie investigată. Verificarea CI este obligatorie.


## Sincronizare succesivă cu #72 — 06.12.2026

- #72 head `416c00f293590e4b9814608fe084147ee74ee8a6`: [PR 47694426775](https://github.com/Cozmyn/Expense_report/actions/runs/47694426775) și [push 47694421956](https://github.com/Cozmyn/Expense_report/actions/runs/47694421956) verzi integral. Audit independent al [artefactului 16007935076](https://github.com/Cozmyn/Expense_report/actions/runs/47694426775/artifacts/16007935076): toate cele 512 PNG-uri corespund hash-urilor din rapoarte; 256/256 perechi au aceleași dimensiuni, SHA256 și pixeli modificați ca în artefactul verde #71 16006646113.
- Preluăm exact cinci fișiere ale părintelui (rapoarte, teste stricte reflow, controale vizuale și CSS localizat). Pentru conflictul în helperul vizual păstrăm integral logica hub-urilor și preluăm blocul de ancorare modal și scrollY din părintele verificat. Policy păstrează referința istorică, manifestele și pragurile exacte, actualizează metadatele pregătirii și adaugă căile moștenite cu verificarea exactă a blob-urilor Git în testul scope. Fără aprobare vizuală nouă, fără schimbări de navigare, fără force-push sau merge main.
- #73 reintră în CI complet pe noul SHA. #74 nu poate fi considerat validat până la sincronizarea cu această bază și rezolvarea regresiilor proprii.
