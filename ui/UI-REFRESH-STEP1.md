# UI refresh — pasul 1: fundație și plasă de siguranță

**Stare:** implementare draft; validarea pe CI și aprobarea proprietarului sunt obligatorii. Nu se trece la pasul 2.

## Product/UX Lead
- Problemă: culori și stiluri distribuite în mai multe fișiere, fără referință vizuală completă pentru o schimbare controlată.
- Soluție: înaintea migrării, înghețăm CSS-ul din `324d9630464676bdb8658b4df8ebe2be7c94ca51` și construim separat versiunea de referință și cea candidat. Capturăm login, dashboard, listă, detaliu, editor bon, Finance, Admin.
- Clickuri: 0 schimbări de flux la acest pas; deschiderea editorului din detaliu rămâne un click. Nu eliminăm acțiuni.
- Riscuri: diferențe de font/rasterizare, stări asincrone, fallback-uri light/dark și culori neconvertibile în SVG/canvas. Comparăm pe același browser și în aceeași rulare. Documentul original nu este recolorat.

## Regression Guardian — protocol
- Manifestul păstrează hash-urile Git ale fișierelor CSS înainte și ale tuturor surselor non-CSS, resurselor, configurației build și testelor existente. Orice diferență neautorizată blochează matricea.
- Fixture read-only: proiecție a conturilor/nomenclatoarelor din `server/DemoData.cs`, cu exemplul deja documentat în `docs/LOCAL-DEMO.md` (DEMO-001, 121 RON, TVA 21 RON). Rolul Admin folosește identitatea bootstrap CI deja existentă, deoarece DEMO_DATA nu creează Admin. ID-urile sunt deterministe în mock; nu se conectează la un mediu real și nu se inserează date în DB.
- Orice cerere externă sau endpoint neprevăzut e blocat. Singura cerere POST permisă este calculul read-only TVA existent. Se înregistrează metodă, URL complet inclusiv query și corp exact; se compară și multiplicitatea. Comparația permisiunilor în această etapă este protejarea fișierelor de rutare și a întregului cod runtime; testele de rol existente rămân intacte.
- Nu se afirmă „payload-uri API identice, rute identice, permisiuni identice” până la rezultate efective ale matricei și testelor.

## QA / Release
- 7 ecrane × 3 viewport-uri (1440, 1024, 390×844) × 2 teme × 2 limbi = 84 perechi PNG și transcript JSON. Viewport-urile desktop au înălțimea 844 px pentru comparație. Capturile complete înainte/după și rapoartele pixelilor se publică în artefactul existent `browser-results`.
- Diferența strictă este numărul pixelilor RGBA diferiți / numărul total de pixeli; dimensiuni diferite eșuează. Prag strict sub 1%. Nu există update automat de baselines, skip sau toleranță de culoare.
- Build-urile de referință/candidat se scriu exclusiv în directoare temporare. Nu se modifică server, teste backend, pipeline sau schema.
- `npm test --prefix ui`, `npm run build --prefix ui`, `npm run test:e2e --prefix ui` trebuie să fie verzi. Matricea rulează în proiectele Playwright existente, fără omiterea testelor vechi.
- Etapa 1 rămâne draft până la confirmarea capturilor, tokenilor și testelor pe head exact. Raportul nu este o certificare de accesibilitate. Pașii 2–5 sunt blocați.

## Candidat de tokeni — pentru review, nu aprobat
- Referința CSS este fixată anterior migrării (commit `478e462fd3b0878dd6e078f25612d6867050a514`). Matricea construiește separat această referință și candidatul, capturând referința prima pentru fiecare combinație. Capturile nu sunt încă validate.
- 335 apariții de culori CSS trec la tokeni constanți; 261 tokeni de compatibilitate și 17 aliasuri legacy sunt inventariați. Valorile literale din desenul documentului, fallback-ul graficului și metadatele temei sunt mapate, nu înlocuite în runtime. Nu se schimbă cascadele intenționat și nu se elimină reguli `!important` fără confirmare.
- Rularea locală în Chromium nu a putut valida capturile: politica mediului blochează navigarea la localhost. Nu se revendică rezultate de pixeli, accesibilitate sau payload-uri încă neobținute. Verificarea se bazează pe GitHub Actions și artefactele head-ului exact.
- Pe commitul de referință cu infrastructura de teste, joburile backend/frontend (SQLite și PostgreSQL) și verificările de integritate/siguranță au trecut; browser-workflows era încă în curs la ultima verificare. Rezultatele respective nu certifică acest candidat.
- Pasul 2 rămâne blocat până la review-ul rezultatelor de pe candidatul final și confirmarea explicită a utilizatorului. Niciun merge automat.
