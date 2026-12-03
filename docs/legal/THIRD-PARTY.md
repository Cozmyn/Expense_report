# Componente terțe — control licențiere pentru distribuție

## Decizie în această revizie

Anterior `ui/package-lock.json` declara ApexCharts 5.3.6 și react-apexcharts 1.8.0 cu `SEE LICENSE IN LICENSE`, nu MIT general. Termenii actuali ApexCharts disting licența comercială, OEM/redistribuirea și excepția SaaS cu grafice predefinite. Distribuirea unei aplicații licențiate către clienți (mai ales on-premises/multiple customers) poate necesita licență OEM sau termeni particulari; nu presupuneți că utilizarea internă este suficientă. Surse: https://apexcharts.com/license/ și https://apexcharts.com/license/oem/ ; verificați exact termenii versiunii contractate.

În această revizie, dashboard-ul folosește SVG propriu. Pachetele și dependențele exclusive au fost eliminate din manifest/lockfile și runtime, iar interacțiunile/testele au fost migrate. Nu se modifică drepturile asociate distribuțiilor istorice. Revizuiți dacă există obligații/licențe pentru versiunile livrate anterior.

## Inventar preliminar și obligații

Nu există o licență unică asupra întregii imagini. Includeți inventarul complet al versiunilor și textelor efectiv distribuite (dependențe tranzitive, pachete build/runtime, imagini de bază, fonturi, modele, date, binare, asset-uri copiate). Generarea la build a `/legal-assets/frontend-notices.txt` și `frontend-inventory.json` conservă textele găsite în pachetele npm instalate. Un pachet fără fișier local de licență este semnalat; nu se presupune autorizarea. Inventarul nu acoperă toate componentele server, OS, OCR și modele.

| Zonă | Componente de verificat |
|---|---|
| Interfață | React/ReactDOM, Radix UI, Iconify, Tabler assets locale, Lucide, Tailwind, clsx/CVA, tranzitive și CSS generate |
| .NET | ASP.NET Core/Identity/EF Core, Npgsql, SQLitePCLRaw și SQLite, ClosedXML, AWS SDK, MailKit, PDFsharp și tranzitive |
| Containere | Node, .NET, Debian/Ubuntu, PostgreSQL, ClamAV, dependențe de sistem, Tesseract, Poppler, ImageMagick, libheif, fonturi DejaVu și modele lingvistice |
| OCR | PaddleOCR 3.7.0, PaddlePaddle 3.2.0, Pillow, numpy, tranzitive și **modelele/ponderile efectiv descărcate**, sursa Hugging Face și cache-ul instalării |
| Conținut | Iconuri copiate, logo/client, design, fonturi, date de test, documentație și eventuale contribuții externe |

Verificați licențele permisive (atribuire și text), copyleft (GPL/LGPL/AGPL și condiții de linking, modificare, oferire de cod-sursă corespunzător și utilizare prin rețea dacă e aplicabil), licențe comerciale, licențele modelelor și mărcile. O imagine Docker distribuită clientului nu este echivalentă juridic cu rularea internă: Poppler/ClamAV și pachetele OS pot avea obligații distincte de distribuire. Nu deduceți licența modelului din licența codului Paddle. Verificați dacă datele procesate au drept de utilizare; nu publicați exemple reale.

## Procedură de release

1. Stabiliți exact modelul SaaS/on-prem/hibrid, titularii, digesturile OCI, lista pachetelor și modelelor. Salvați inventarul frontend generat și lockfile-ul.
2. Rulați `dotnet list server/Decont.Api.csproj package --include-transitive --format json` și extrageți licențele, NOTICE și metadata din pachetele NuGet restaurate. Nu presupuneți că SPDX din metadata este textul complet.
3. Pentru fiecare imagine livrată, colectați `dpkg-query -W`, inventarul pachetelor, `/usr/share/doc/*/copyright`, textele runtime și o SBOM verificată la digest (de exemplu Syft). OCR: `pip list --format=json`, metadate/fișiere LICENSE, cardurile modelelor, hash-uri și termeni de la sursele efective; fixați versiunile înainte de release. Verificați fonturile separat. Arhivați toate textele și ofertele de sursă cerute.
4. Clasificați și avizați fiecare componentă: permisă cu condiții / licență comercială obținută / înlocuire / blocată. Pentru copyleft, asigurați modalitatea legală de distribuire și documentarea sursei corespunzătoare. Nu modificați licențele terților.
5. Publicați la pachet inventarul și textele/NOTICE, după necesitate sursa sau oferta de sursă. Menționați contactul și condițiile. Înregistrare aprobare [referință, release, responsabil, dată]. Generarea automată de fișiere nu este aviz juridic și nu certifică toate licențele.

Repository-ul este public la data auditului. `LICENSE.md` rezervă numai drepturile deținute legal de TAVRO, nu retrage drepturi deja acordate și nu împiedică singur copierea. Pentru protecția codului, confirmați drepturile, inventariați fork-urile și istoricul, decideți accesul privat cu titularul, folosiți distribuții licențiate; nu presupuneți că schimbarea vizibilității șterge copiile existente.
