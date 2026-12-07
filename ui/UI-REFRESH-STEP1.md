# UI refresh — pasul 1: fundație și plasă de siguranță

**Stare:** Draft. Validarea CI și aprobarea proprietarului sunt obligatorii. Nu se trece la Pasul 2.

## Product/UX Lead
- Problemă: culori istorice distribuite, fără o matrice vizuală și de regresie completă.
- Soluție: referință completă din commitul main `324d9630464676bdb8658b4df8ebe2be7c94ca51`, înainte de tokenizare; 335 ocurențe CSS trec la tokeni constanți de compatibilitate, fără schimbare intenționată a valorilor.
- Fluxuri și clickuri: niciuna dintre acțiunile existente nu a fost eliminată. Deschiderea editorului din detaliu rămâne un click. Riscuri: cascade, stări asincrone, rasterizare, teme, panouri OCR și elemente de confirmare.
- Tokenii compatibili sunt temporari. Pasul 5 conține o sub-etapă explicită de consolidare în 15–20 de roluri semantice, cu aprobarea schimbărilor vizuale, eliminarea aliasurilor și ștergerea inventarului după acceptare.

## Regression Guardian — protocol specific fiecărei etape
- `e2e/ui-refresh-policy.json` fixează etapa, SHA-ul de referință și lista exactă de căi UI permise pentru etapa respectivă. `ui-refresh-scope.spec.ts` verifică separat diff-ul Git și interzice fișierele din afara UI și modulele invariabile de API, rute, calcule, validări, ciorne și geometrie. Nu există verificare universală care să înghețe toate fișierele React pentru pașii viitori.
- În CI, `git archive` extrage întregul folder UI din commitul fixat; dacă shallow checkout nu conține SHA-ul, se cere explicit acel commit. Nu se folosește main/HEAD ca fallback. Referința și candidatul se compilează separat în temporare, cu lockfile-ul fiecărei versiuni. Nu se stochează copii ale CSS sau hash-uri masive în repository.
- La următorul pas, după acceptarea celui curent, actualizați prin review SHA-ul referinței la commitul acceptat și lista exactă a fișierelor permise. Căile protejate rămân interzise. Testul scope nu se dezactivează. Nu se aprobă anticipat diferențe vizuale.
- Fixture read-only: proiecție izolată a conturilor/nomenclatoarelor din `server/DemoData.cs`, cu exemplul documentat `DEMO-001`, 121 RON, TVA 21 RON din `docs/LOCAL-DEMO.md`. Admin folosește identitatea bootstrap CI existentă, OCR folosește combinația de roluri Employee/OcrTrainer deja testată în `ocr-demo.spec.ts`. ID-urile sunt deterministe și documentul SVG redă exclusiv exemplul demonstrativ; nu se creează conturi sau date reale și nu se inserează nimic în DB.
- Orice cerere externă sau endpoint neprevăzut e blocat. Sunt permise numai citiri și cele două POST existente de calcul TVA/verificare registru în scenariile demo. Se înregistrează metodă, URL complet inclusiv query, corp exact și multiplicitate; se compară cu referința. Nu se confirmă aprobarea din modal și nu se aplică propunerile OCR.
- Confirmarea „payload-uri API identice, rute identice, permisiuni identice” este condiționată de testele și artefactele reale, nu se declară anticipat. Testele existente rămân intacte.

## QA / Release — matrice extinsă
- 15 scenarii × 3 viewport-uri (1440, 1024, 390×844) × light/dark × RO/EN = **180 perechi** PNG și transcript JSON (360 imagini așteptate).
- Șapte ecrane inițiale: login, dashboard, listă, detaliu, editor bon cu original, Finance, Admin.
- Opt scenarii suplimentare: editor OCR real `unified-ocr-editor` (formular unic, opt rânduri OCR, document încărcat), notificări deschise, modal Radix de confirmare aprobare Manager, listă goală, eroare de citire, previzualizare Finance cu original, focus vizibil din tastatură, hover desktop / focus prin tap pe mobil.
- Screenshot-uri full-page pentru ecranele de bază și OCR, viewport pentru interacțiunile cu overlay/focus/hover. Se verifică starea vizibilă efectivă a componentelor și încărcarea documentului, nu doar existența în DOM. Lista acceptă cardurile existente sub 1100px.
- Pasul 1: **0 pixeli RGBA modificați și dimensiuni identice**, fără toleranță de culoare, fără excepții. La pașii vizuali ulteriori, se admit numai praguri pe cheia exactă a unei capturi, cu motiv și, pentru dimensiuni schimbate, perechile înainte/după aprobate explicit în policy. Pixelii din afara suprapunerii sunt numărați ca schimbați. Nicio relaxare globală.
- Capturi, transcripturi, rezultatele diferențelor și raportul scope sunt publicate în artefactul `browser-results` existent. Build-urile de referință/candidat scriu exclusiv în temporare; server, teste backend, pipeline și schema nu sunt modificate.
- `npm test --prefix ui`, `npm run build --prefix ui` și `npm run test:e2e --prefix ui` trebuie să fie verzi pe head exact. Matricea rulează în proiectele Playwright existente, fără omiterea sau relaxarea testelor vechi.
- Blocaj anterior: validarea Chromium locală nu a fost disponibilă; rezultatele vizuale și API sunt încă de verificat pe candidatul revizuit în GitHub Actions. Rulările mai vechi nu certifică noul head.
- PR-ul rămâne draft. Pașii 2–5 sunt blocați până la confirmarea etapei curente. Niciun merge automat.

## Revalidare după aprobarea de review — 05d443d
- Ambele rulări CI: backend/frontend SQLite și PostgreSQL, containere, migrări și controale offline verzi. Browser: 141/142 (PR) și 138/142 (push). Toate testele funcționale existente au trecut; eșecurile sunt exclusiv comparațiile vizuale noi.
- Eșecuri: detail 1440 dark RO (3 pixeli), modal Manager 1024 light RO (7), login-focus 1440 dark EN (13), login-focus 390 light RO (9) și login-focus 390 dark RO (13). Artefactul PR arată 13 pixeli în marginea antialiasată a câmpului Worker, diferențe de maximum 1 unitate pe canal RGB; cauza exactă trebuie confirmată, nu se consideră egalitate.
- Remediere: așteptare animații/tranziții finite și două frame-uri; fiecare versiune trebuie să producă independent două capturi consecutive identice înainte de comparație. Nu se reîncearcă perechea după diferență, nu se aplică mască, nu se schimbă pragul de 0 pixeli. Noua rulare este obligatorie.
- Pasul 2 este aprobat de utilizator pentru pregătire, dar acceptarea lui depinde de închiderea acestei porți CI. Niciun merge automat.

## Stabilizare — verificare artefact CI pentru 8d4a722
- [PR run 47566106959](https://github.com/Cozmyn/Expense_report/actions/runs/47566106959): 140/142 Playwright, 2 esecuri login-focus (13 si 9 pixeli).
- [Push run 47566207332](https://github.com/Cozmyn/Expense_report/actions/runs/47566207332): 138/142 Playwright. Analiza offline a PNG-urilor originale din browser-results (artifact 15953111946) a gasit **156/180 perechi**: 152 exact identice, 4 diferite, 24 necapturate din cauza opririi la prima asertiune vizuala.
- Cele 156 jurnale capturate in ambele build-uri au aceleasi rute si aceleasi cereri API (metoda, URL, corp, multiplicitate), fara pageErrors sau unexpected. Nu este dovada pentru perechile lipsa si nu certifica singura permisiunile.

| Captura | Pixeli diferiti | Delta maxima RGBA | Dimensiuni |
|---|---:|---:|---|
| receipt-ocr-1440-light-en | 182 | 2 | 1440 x 4910, identice |
| detail-1440-light-ro | 39 | 1 | 1440 x 2744, identice |
| login-focus-1440-dark-en | 13 | 1 | 1440 x 844, identice |
| approval-modal-1440-light-ro | 2 | 1 | 1440 x 844, identice |

- Diferenta OCR este concentrata pe marginile rotunjite ale randurilor (x=729..1022, y=1260..1707); nu s-a observat deplasarea formularului. Compatibil cu rasterizarea; cauza exacta nu este demonstrata. Nu se aproba diferentele.
- Modificare de diagnostic: asertiunile vizuale Stage 1 raman exact zero si dimensiuni identice, dar sunt soft pentru a colecta restul cazurilor; orice asertiune soft ratata lasa testul rosu. Ruta/API raman hard. Raportul diferentelor include bounding box, delta maxima si numarul pixelilor pe magnitudini; fisierele .paint.json captureaza proprietati CSS efective si geometria controalelor pentru ambele build-uri, dupa captura. Fara masca, toleranta, retry selectiv sau schimbare a fixture-ului.
- Nu s-a putut rula local build-ul complet (acces Git/DNS indisponibil; browserul local blocheaza navigarea). Noua rulare CI este obligatorie; acesta este un commit de diagnostic, nu o remediere demonstrata a rasterizarii.
- #71: 116/148 Playwright in run 47567611853; detaliu la 1920 light RO masoara 1650 px fata de maximul 1440.5 px; celelalte diferente vizuale neaprobate raman blocante. #72/#73: browser in curs la verificare. Cifrele meniului raman estimari pana la raportul DOM efectiv.
- **STOP:** Pasul 1 neacceptat. Nu se actualizeaza referintele pasilor dependenti, nu se deschide Pasul 4 si nu se face merge.

## Stabilizare: nondeterminism confirmat între rulări independente
- Am comparat PNG-urile originale din artefactele [push 47566207332](https://github.com/Cozmyn/Expense_report/actions/runs/47566207332) și [PR 47566106959](https://github.com/Cozmyn/Expense_report/actions/runs/47566106959), ambele pe același head 8d4a722 și aceeași referință. 308 imagini comune: 304 identice, 4 diferite. Aceeași referință login-focus-390-light-en diferă cu 9 pixeli între rulări; același candidat receipt-ocr-1440-light-en diferă cu 182, detail cu 39, approval cu 2. În rularea PR, referința și candidatul OCR au 0 pixeli diferiți. Diferențele nu sunt exclusiv efectul migrării CSS.
- Build-urile de aplicație din artefactele main 15949682099 și candidat 15954518476 au bundle JavaScript identic byte-cu-byte (SHA256 919982e47164204c20eaa1884a395acd157f8b12ac522176a36e4f530a3d4b78). Verificarea sursei: după substituirea celor 261 de tokeni compat cu valorile originale, style.css, workspace.css, compact-tables-and-inputs.css, layout.css și legal.css sunt textual identice după normalizarea reprezentării hex.
- Intervenție QA: numai suita vizuală nouă lansează Chromium cu --disable-gpu și --disable-partial-raster pentru a folosi aceeași cale software și a evita optimizarea rasterizării parțiale. Se păstrează comparatorul RGBA exact și pragul 0, dimensiunile, imaginile întregi, focusul, interacțiunile, toate viewport-urile și temele. Nicio schimbare a configurației testelor funcționale existente. Două cazuri cunoscute au controale independente A/A și B/B obligatorii, capturate indiferent de rezultatul A/B; nicio alegere a celei mai favorabile imagini. Orice diferență este eșec.
- Verificare locală izolată în Chromium 144, cu CSS-ul compilat din cele două artefacte și un DOM minimal pentru rânduri OCR și inputuri focusabile: patru randări în contexte separate (A/B/A/B) au PNG identic și proprietăți CSS/geometrie identice, în fiecare temă. Nu este rularea completă a aplicației sau npm test. Accesul Git/DNS și navigarea la serverul local sunt blocate în mediu.
- CI pe head nou este obligatoriu; această corecție este un candidat pentru determinism, nu dovadă că matricea completă este verde. Fără schimbări ale politicii vizuale sau integrare automată. 
