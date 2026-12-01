# Date demonstrative locale / Local demonstration data

Datele sunt fictive, exclusiv pentru Development. Nu folosi codurile GL/ERP, CUI-urile sintetice sau cursurile de mai jos pentru contabilitate reală.

## Instalare Windows

Din PowerShell, în repository, execută:

    git pull --ff-only origin main
    docker compose --profile setup build web init
    Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
    .\Start-Local.ps1 -Demo

Parametrul `-Demo` activează explicit inițializarea fictivă pentru această pornire, inclusiv într-o instalare existentă cu `DEMO_DATA=false` în .env. Nu șterge datele și nu suprascrie setarea din .env. La final, inițializarea afișează numărul de tipuri, centre și furnizori demo activi.

Scriptul creează datele demo la bootstrap, inclusiv dacă administratorul există deja, fără să reseteze parole și fără să suprascrie configurația existentă. Nu șterge volumele (altfel se pierd și asocierile OCR învățate).

Pentru a vedea parola inițială locală, fără a o trimite nimănui:

    Get-Content .env | Where-Object { $_ -match '^DEMO_PASSWORD=' }

Conturi: demo_employee (Employee), demo_manager (Manager), demo_finance (Finance), demo_auditor (Auditor). Folosesc aceeași parolă inițială generată local; fiecare trebuie să o schimbe la prima autentificare. Parolele existente nu sunt resetate la relansare.

## Scenariu de test

1. Autentifică-te ca demo_employee. Creează un decont cu scop „Test decont local”, plată personală, centru DEMO-OPS.
2. Alege DEMO-GENERAL, proiect DEMO-PROJECT, țară RO, monedă RON.
3. Pentru bonul fictiv cu CUI companie 9000000046, furnizorul DEMO Market are CUI sintetic RO9000000011; număr DEMO-001; total 121,00; TVA 21% = 21,00, TVA 11% = 0. Baza 21% devine 100,00.
4. Încarcă un document de test (nu o dovadă fiscală reală). Așteaptă ClamAV și verifică grupul OCR. Selectează câmpul, rândul și valoarea din text; verifică manual toate propunerile.
5. Salvează și trimite către demo_manager. Centrele DEMO au proprietar demo_manager. Apoi autentifică-te ca demo_finance pentru verificarea calculului, acceptare Finance și test export ERP. Acțiunile de aprobare/postare rămân explicite.
6. Pentru plăți cu cardul companiei există DEMO-CARD-001 și tranzacția fictivă DEMO-TXN-121; verifică sensul tranzacției, valoarea și data înainte de reconciliere.
7. Testează și un bon fără CUI, un bon în EUR (curs demonstrativ 5 RON/EUR), și un bon mixt de 232,00 RON cu TVA 11,00 la 11% și 21,00 la 21%.

Dacă există nomenclatoare reale sau mapări TVA valabile la data bonului, acestea au prioritate. Pentru TVA 0%, 11% și 21%, inițializarea demo completează automat numai intervalele neacoperite începând cu 01.08.2025, inclusiv după expirarea unei mapări; nu creează cote suprapuse și nu modifică înregistrările existente. Codurile DEMO sunt fictive și nu reprezintă mapări ERP aprobate. În cazul unei date lipsă, completează mai întâi data bonului; nu este necesară o mapare manuală. Pentru a opri încărcarea ulterioară, setează DEMO_DATA=false în .env. Aceasta nu șterge datele deja create. Nu activa în producție.


Bazele TVA și diferența față de total se afișează imediat din sumele TVA introduse, chiar și când data sau maparea contabilă lipsește. Previzualizarea folosește aritmetică zecimală exactă și două zecimale; serverul rămâne autoritatea pentru rotunjire, validarea finală și maparea ERP. Cota de 0% primește diferența numai dacă utilizatorul confirmă poziții la 0% pe bon.

Editorul OCR are un singur formular cu câmpuri editabile, acțiuni Din OCR lângă câmpurile compatibile, text extras și original în paralel pe desktop. Un angajat poate asocia sau reasocia în propriul decont editabil, inclusiv într-un bon deja salvat; după trimiterea la aprobare, drepturile de modificare rămân neschimbate. Descrierea și alocarea contabilă sunt completate în același formular, nu într-o a doua etapă duplicată.

La încărcarea unui document nou fără excepții de grupare, editorul bonului se deschide automat după OCR. Pentru un document cu mai multe bonuri, Salvează și următorul deschide următorul grup; confirmările de acoperire rămân obligatorii când sunt cerute. Verificarea avansată păstrează separarea, unirea, paginile neatribuite și istoricul. După închiderea editorului, bonurile nefinalizate se pot redeschide din lista compactă.

Navigare: /dashboard, /reports, /approvals, /finance, /profile etc. Un decont are adresa /reports/{id}, iar filele folosesc /financials, /history și /erp (în funcție de rol). Reîncărcarea, istoricul browserului și autentificarea păstrează destinația; API-ul verifică în continuare accesul. Pentru trimiterea linkurilor altor persoane, folosește adresa comună a instanței, nu localhost, care indică propriul calculator al destinatarului.

Rolul Finance nu schimbă modul de completare a propriului decont editabil. Motivul corecției este cerut o singură dată în antet, doar la intervenția în review Finance. Câmpurile de bază sunt asociabile înainte de confirmarea CUI; solicitările OCR succesive sunt serializate pe versiunea serverului fără blocarea formularului. Un rând cu o singură valoare compatibilă se aplică direct, iar un rând ambiguu afișează valorile selectabile imediat. Datele numerice cu zi/lună fără zero, spații de OCR și an scurt (2000–2099) sunt acceptate; datele calendaristice imposibile nu sunt inventate. Validarea finală și protecția împotriva modificărilor concurente rămân active.

În editorul angajatului, cota TVA tipărită și baza calculată pot fi salvate fără o mapare contabilă activă; Finance rezolvă maparea înainte de acceptarea financiară și exportul ERP. Nu se inventează coduri ERP. Lista „Următorul pas” arată câmpurile obligatorii lipsă și permite navigarea directă la ele. Salvează bonul pentru a reveni la decont, salvează și continuă cu următorul bon sau salvează ciorna incompletă. Anularea/închiderea păstrează recuperarea sigură a ciornei. Salvarea bonului confirmă grupul sursă și valorile; verificarea avansată a acoperirii paginilor rămâne obligatorie când există excepții. Maparea contabilă, motivul corecției și bifa de verificare finală sunt rezervate Finance Review.

### Completarea directă în pagina decontului

Antetul, totalurile, documentele și bonurile salvate rămân vizibile. După extragerea OCR, primul bon disponibil se deschide direct în secțiunea Documente și bonuri, fără etapa «Revizuiește și creează bonul». Selectează un bon extras din listă pentru a continua o ciornă sau completa un alt bon. Pentru un document cu pagini neatribuite, dubluri, erori OCR sau grupare ambiguă, rezolvă excepția în instrumentele avansate din aceeași pagină. Salvarea, ciorna, anularea și validările Finance existente sunt păstrate.

CUI-ul tipărit poate conține prefixul RO cu sau fără spațiu, urmat de oricâte cifre, sau poate conține numai cifre. Verificarea de format nu impune o lungime sau o cifră de control. Lipsa din baza internă nu blochează dacă utilizatorul confirmă codul. Codul fără RO necesită confirmarea explicită că furnizorul nu este înregistrat în scopuri de TVA și originalul nu conține TVA; atunci nu se introduc sau salvează cote/baze/valori TVA. Statutul TVA istoric al bonurilor deja salvate se păstrează la redeschidere, deoarece versiunile anterioare eliminau prefixul.

Butoanele «Salvează bonul» și «Salvează și următorul» sunt apăsabile și când lipsesc informații. Apăsarea verifică formularul, aduce în vedere lista erorilor și nu trimite cheltuiala la server cât timp datele nu sunt valide. În timpul unei salvări efective, butoanele sunt dezactivate pentru a împiedica dublarea. După corectarea câmpurilor, apasă din nou pentru salvare. Nu este necesară maparea contabilă TVA la introducerea bonului de către angajat.

## Nomenclatoare și furnizori pentru test

Tipuri: DEMO-GENERAL (cheltuieli generale), DEMO-FUEL (combustibil), DEMO-PARKING, DEMO-REPAIR, DEMO-MEALS, DEMO-HOTEL, DEMO-TRANSPORT, DEMO-OFFICE. Centre: DEMO-OPS, DEMO-SALES, DEMO-ADMIN. Furnizori fictivi: RO9000000011 (Market), RO9000000020 (Fuel), RO9000000038 (Hotel), 9000000054 (Atelier fără TVA, necesită confirmarea explicită că bonul nu conține TVA). Folosește aceste CUI-uri numai pe documente sintetice; pentru un bon real păstrează CUI-ul tipărit, chiar dacă furnizorul lipsește din baza internă, și confirmă conform formularului.

Tipurile de cheltuieli, centrele, proiectele, mapările de categorie și furnizorii demo sunt disponibile începând cu 01.01.2000. Pentru fixture-uri vechi identice și active, bootstrap-ul adaugă numai versiunea istorică lipsă, fără să schimbe ID-uri, perioade existente sau înregistrări dezactivate/personalizate. Perioadele TVA rămân neschimbate; nu se inventează cote istorice. Dacă o listă este goală, formularul explică explicit lipsa nomenclatorului activ la data documentului.

### Verificare externă ANAF (opțională)

Serviciul ANAF v9 este configurat implicit pentru compose local. În detaliile furnizorului, apasă «Verifică prin serviciul extern (opțional)» după completarea CUI-ului și datei bonului. Interogarea trimite doar codul numeric și data. Nu interoga CUI-urile fictive DEMO în registrul real. Setează `SUPPLIER_VALIDATION_PROVIDER=Disabled` în .env pentru a dezactiva serviciul. Un răspuns lipsă sau negativ nu blochează salvarea; prefixul și datele de pe bon nu se modifică automat.

Dacă OCR citește `R0` (zero) în loc de `RO` (litera O), selecția unui CUI complet corectează automat doar prefixul și păstrează cifrele și textul OCR original. Mesajul de asociere confirmă corecția. Nu se corectează automat literele din secvența numerică. Tipurile de cheltuieli și centrele de cost active în ziua curentă pot fi selectate chiar înainte de completarea datei bonului; după completarea datei, disponibilitatea se verifică la data reală a documentului. Nu se presupune un tip de cheltuială arbitrar.

### Diagnostic ANAF HTTP 404

Un răspuns JSON cu `found: []` și CUI-ul interogat în `notFound` înseamnă că registrul nu a găsit codul. Un 404 HTML sau un răspuns fără rezultatul corespunzător înseamnă că verificarea nu a putut fi efectuată. Data bonului nu se înlocuiește automat cu data curentă. Ambele situații permit continuarea completării bonului.

Pentru a verifica accesul de pe Windows, separat de Docker și de aplicație, rulează o singură interogare POST către adresa oficială, folosind un cod public de exemplu și data istorică:

```powershell
$payload = '[{"cui":5022670,"data":"2017-01-14"}]'
$payload | curl.exe --silent --show-error --max-time 15 -H 'Content-Type: application/json' -H 'Accept: application/json' --data-binary '@-' --write-out '\nHTTP %{http_code}\n' 'https://webservicesp.anaf.ro/api/PlatitorTvaRest/v9/tva'
```

Nu trimite capturi cu coduri fiscale sau date personale ale furnizorilor dacă nu sunt necesare diagnosticului. Raportează doar codul HTTP și dacă există lista `found` sau `notFound` ori o pagină HTML. Nu executa interogări repetate automat; ANAF permite cel mult una pe secundă.
