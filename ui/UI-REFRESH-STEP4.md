# UI refresh — Pasul 4: editorul de bon și OCR (DRAFT)

## Product/UX Lead — problemă și limită

La cererea explicită de a începe acum, pregătim candidatul separat de #73 la `be64c59613830c37d6ae7e55a9c5be47a86207c2`. Aceasta NU certifică etapele precedente; #71 are revalidare în curs, iar #72/#73 nu conțin încă ultima corecție a bazei. Nu se face merge în main și nu se trece la Pasul 5.

Editorul OCR are în prezent formularul în stânga și două coloane înguste pentru text și original. Un câmp propus cere selectarea țintei și apoi a unei linii/valori. Soluția: originalul în stânga, formularul în dreapta; clasificare, categorie și furnizor înaintea sumelor; propuneri vizibile înainte de aplicare, cu confirmare explicită prin pipeline-ul existent; textul complet rămâne accesibil în panou extensibil. Câmpurile manuale, filtrele, corecția OCR, navigarea, zoom/rotire, ciorne, salvare și toate stările/validările rămân. Nicio sumă rotunjită diferit. Riscuri: vizibilitatea și focusul sertarului, provenance exactă a propunerii, ordinea de tabulare, text mărit și dimensiunea footerului.

## Regression Guardian — referință

- Referință Git fixă: `be64c59613830c37d6ae7e55a9c5be47a86207c2` (PR #73). [CI anterior PR](https://github.com/Cozmyn/Expense_report/actions/runs/47680872582) și [push](https://github.com/Cozmyn/Expense_report/actions/runs/47680866177) au fost verzi pe acest SHA, dar nu sunt dovada bazei sincronizate ulterioare.
- Matricea existentă Step 2/3 rămâne integral activă, cu toate manifestele și așteptările exacte nemodificate. Noul test independent compară originalul și candidatul Step 4 la 1440/1024/390, RO/EN, light/dark; zero diferențe neaprobate, metodă/URL/corp/multiplicitate și rută exacte. Referința este compilată din arhiva Git, nu din candidatul modificat.
- Se păstrează allowlist-urile cumulative cu extindere explicită numai pentru fișierele etapei 4 și un scope exact independent. Nu sunt aprobate anticipat imagini sau praguri.
- Dovezile din baseline-ul actual acoperă editorul demo existent, nu cele cinci payload-uri finale de salvare. Testele funcționale reale PDF02, cele trei ramuri și TVA mixt rămân obligatorii; compararea înainte/după a celor cinci scenarii și măsurarea clickurilor DOM rămân porți de acceptare. Nu declarăm 40% pe baza unei estimări.

## QA / Release

Înainte de acceptare: npm test, build, Playwright desktop + 390×844, accesibilitate 320 px/200%, 44px, focus, reduced motion, light/dark/system. Capturi înainte/după și review exact. Niciun backend sau API, rută, rol, validare, ciornă, geometrie sau calcul nu se schimbă. Nicio aprobare automată. Fără Pasul 5.

## Candidat de implementare

- Originalul și sertarul nativ `details` sunt în ordinea vizuală și DOM înaintea formularului. Navigatorul și butoanele «Din OCR» deschid sertarul înainte de focus; textul rămâne montat, fără pierdere a căutării sau a cozii. Originalul folosește proprietatea highlights deja disponibilă în DocumentViewer (aceeași normalizare documentGeometry, fără modificarea coordonatelor). Pentru sloturi manuale nu proiectăm casete din întregul document asupra bonului.
- Categorie și identificare furnizor sunt aceleași controale mutate înaintea sumelor numai în formularul OCR. Propunerile sunt afișate ca valori de verificat, nu injectate automat în câmpuri. Confirmarea explicită transmite aceeași linie și același index al valorii din textul serverului prin funcția apply existentă, cu parametrul câmpului explicit. Pentru valori ambigue sunt arătate sursele distincte, iar fără potrivire exactă nu apare buton de aplicare. CUI-ul companiei nu poate deveni CUI de furnizor. Corectarea manuală focalizează controlul existent; corecția provenienței OCR rămâne în sertar.
- Niciun handler de salvare, ciornă, clasificare, verificare TVA/FX, permisiuni sau geometrie schimbat; păstrăm coada și corpul select-text, filtrarea și protecția editărilor manuale mai noi. Aserțiunile funcționale ale testului PDF02 sunt păstrate; geometria veche cu trei coloane este înlocuită cu aserțiuni pentru layoutul nou și accesul real la panoul extensibil.
- Footer sticky doar în editorul OCR pe desktop suficient de înalt și fără feedback de validare; când feedback-ul este afișat sau viewportul este îngust/scund, normal flow este intenționat pentru a nu acoperi câmpuri/erori. Acest compromis necesită verificare 200% și aprobarea criteriului de accesibilitate. Editorul manual fără OCR nu este încă redesenat.
- Test unitar pentru surse/indexuri, ambiguitate, CUI și precizia textului; test separat pentru referința vizuală și scope. Teste integrate și dovezile celor cinci payload-uri finale, clickuri reale, axe/reflow rămân de completat. Nicio așteptare vizuală nu a fost actualizată; schimbările intenționate pot pica poarta cumulativă și cea independentă până la review per caz. Nicio acceptare în lipsa rezultatelor.

## QA — contract de transport înainte/după

Adăugăm un test browser independent pe cele două build-uri pentru trei ramuri ale aceluiași bon DEMO-001: RO fără CUI, RO cu CUI și TVA 21%, străin (opțiunea existentă ZZ). Nu sunt create conturi, documente sau date noi. Fiecare asociere folosește rândul și indexul exact din fixture; înainte/după se numără clickurile DOM și se compară metodă, URL și corpul brut al cererilor select-text și PATCH de salvare. Nicio cerere reală: salvarea este intenționat respinsă în contextul izolat, nu se simulează succesul backend. Aceasta este dovada contractului de transport, dacă testul trece, nu validarea rezultatului serverului sau a celor cinci scenarii complete. Raportul păstrează și jurnalele, valorile din controale și capturile. Procentul pentru asocierea câmpurilor nu se confundă cu reducerea clickurilor pentru întregul bon. Testele originale reale rămân intacte; multi-bon PDF și TVA mixt cu payload-uri înainte/după rămân de completat. Confirmarea rămâne accesibilă după asociere, pentru a nu pierde focusul prin dispariția butonului; reconfirmarea folosește același pipeline.
