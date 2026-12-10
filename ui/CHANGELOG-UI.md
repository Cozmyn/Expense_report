# CHANGELOG UI

## Pasul 1 — fundație (draft)
- Referință UI integrală, construită prin git archive din commitul `324d9630464676bdb8658b4df8ebe2be7c94ca51`.
- Matrice vizuală Playwright pentru 15 scenarii, 180 perechi, 3 lățimi, 2 teme, RO/EN; OCR cu original, notificări, confirmare Manager, gol/eroare, preview Finance, focus și hover/tap.
- Zero pixeli diferiți pentru refactorul pur; jurnal API exact și test separat de scope Git, cu allowlist specific etapei. Copiile CSS și manifestul de hash-uri au fost eliminate.
- Nicio modificare de comportament, nicio eliminare de acțiuni și nicio schimbare backend intenționată. Validarea efectivă CI este în așteptare.

- Migrare candidat: 335 apariții de culori hex din CSS către tokeni de compatibilitate cu aceleași valori; 17 aliasuri legacy documentate, inventar JSON și punte Tailwind v4. Spațierea, razele, umbrele și motion folosesc tokeni comuni unde valorile coincid.
- Culorile speciale din componentele de desen și metadate rămân neschimbate și inventariate; nu se adaugă hex-uri în componente. Nu se elimină `!important` fără dovadă de echivalență a cascadei.

- Inventarul este compactat fără pierdere de informație. În Pasul 5 se elimină puntea temporară prin consolidare semantică în 15–20 de roluri, cu review vizual explicit, apoi se șterge inventarul.

## Pasul 2 — layout, spațiu și densitate (draft)
- Conținutul de lectură este centrat, max 1440px; editorul activ manual/OCR folosește lățimea disponibilă. Dashboard, listă și detaliu au suprafețe mai simple și ierarhie tipografică îmbunătățită. Footerul juridic se reașază la lățimi mici.
- Densitate compactă opțională pentru Finance/Admin/Auditor, per utilizator în localStorage; rânduri desktop cu țintă 36px și extindere naturală, acțiuni icon-only 32px cu pointer fin și minimum 44px pe touch/stacked. Comfort și Compact păstrează scroll-ul paginii, fără plafon vertical; sticky în Compact, scroll orizontal local numai pentru overflow real.
- Nicio modificare în permisiuni, rute, acțiuni, payload-uri, valori financiare sau OCR. Matricea vizuală extinsă la 256 perechi incluzând 1920×1080 și Auditor, raport HTML pe loturi cu PNG-uri verificate SHA256. Măsurăm +30% în viewport-ul paginii, nu într-o căsuță plafonată. Testele trebuie validate pe commitul exact; nu se aprobă praguri anticipate.

- Corecție layout: doar editorul activ elimină plafonul de 1440px; panoul de documente manuale fără editare nu îl mai elimină. Revalidare CI obligatorie.

## Pasul 3A — pregătirea contractului de navigare (draft)
- Extragere mecanică buildNavigation(roles) fără schimbări de meniu, ordine, etichete, pictograme sau scurtături. data-nav-id stabil pe linkurile de destinație.
- Separare contracte de acces / aspect în cele patru teste aprobate; aserțiunile de securitate, rutele directe și fluxurile funcționale rămân intacte. Test nou pentru 31 de rute, 128 combinații de roluri și acces prin maximum două clickuri de la meniul deschis; jurnal browser per profil.
- PR de pregătire separat; porțile Pasului 1 și 2 rămân active. Hub-urile nu sunt implementate și nu există aprobare vizuală anticipată.

## Pasul 3B — hub-uri de navigare (draft)
- Rail redus: Finance, Administrare și Status/audit pe rutele existente. Toate destinațiile, scurtăturile, căutarea și permisiunile rămân în catalogul complet. Breadcrumb semantic, etichete noi RO/EN prin i18n, fără intrări ascunse artificiale.
- Modelul pur: 42 → 24 intrări cumulate pentru cinci profiluri (42,86% reducere); Finance + Admin 21 → 6. 31 rute statice, 128 combinații de roluri; verificare browser obligatorie. Manager păstrează Aprobări, singura destinație exclusivă existentă.
- 80 perechi vizuale suplimentare (inclusiv roluri combinate) de la referința fixă #72, cu jurnale API exacte și scope separat; toate testele pregătitoare rămân neschimbate. Candidatul nu este acceptat până la CI verde pe meniul vechi și pașii anteriori, plus review vizual.

## Idei care necesită backend (doar inventar, neimplementate)
- Preferințe de densitate sincronizate între dispozitive (în acest proiect densitatea va fi locală, conform cerinței).
- Indicatori și sumarizări server-side pentru volume mari, dacă se dovedește necesar după măsurarea performanței.
- Extensii ale confirmării OCR sau modificări ale contractului de propuneri: în afara modernizării UI.

- Remediere QA Pasul 1: stabilizare independentă a capturilor după focus/tranziții; 0 pixeli rămâne pragul strict. Rulările 05d443d au 141/142 și 138/142 teste Playwright, cu diferențe de rasterizare de 3–13 pixeli în testele noi. Revalidare necesară.


## Step 4 — candidat OCR (draft)
- Original în stânga, formular unic în dreapta, clasificare/categorie înaintea sumelor; text extras extensibil, propuneri confirmate explicit prin asocierea OCR existentă. Porțile de regresie și revalidarea dependențelor rămân obligatorii. Fără merge automat.

- Revizuire Step 4: confirmare în lot a surselor unice, egalitate exactă tolerantă, propuneri lângă câmp, panouri sursă alternative și acces mobil persistent, layout manual; rezultatele reale rămân de validat.

## Pasul 5A — consolidare semantică (candidat, 07.12.2026)
- Finalizat codul candidatului cromatic: 281 expresii migrate, zero utilizări și declarații compat/legacy în runtime; toate 261 mapările, declarațiile istorice și inventarul păstrate până la review. Reclasificate etichete și text neutru separat de succes; statusurile și focusul au roluri specifice.
- Corectată instabilitatea pointerului în captura Finance preview mobil, cu două randări independente de control și aserțiuni exacte.
- Adăugate verificări de inventar/runtime și 92 perechi de contrast light/dark. Nicio modificare de logică, layout, API ori date; culorile intenționate necesită review, CI complet și baseline acceptat înaintea 5B.

- 5A — compactare post-test a capturilor prin deduplicare SHA256 și WebP lossless verificat RGBA; index complet și galerie de review, fără modificarea testelor, pragurilor sau baseline-urilor. Candidat, CI în așteptare.

- 5A: remediere contrast pentru iconuri/status informațional și selecții; poarta de review cromatică exactă pregătită, zero aprobări până la capturi noi. CI în așteptare.

- 5A: review cromatic pentru 336 cazuri, 696 recalculări exacte și 4 manifeste noi pinned; păstrate toate referințele/testele istorice. CI integral de acceptare în curs; fast PNG dedup după suite verzi.

- 5A: corecție deterministă a hover-ului Report pack în captura independentă de bon manual mobil; 7.968 pixeli doar în referința intermitentă, candidat identic. Manifeste neschimbate; control A/A și B/B strict pentru cazul dark EN. Revalidare CI.

- 5B (draft paralel): extragere textuală newReceipt/receiptWithSource în features/receipts/receiptModel.ts, cu test de reconstrucție exactă a bloburilor sursă; CI neconfirmat.

- 5B modul 2: extras textual panoul original/text OCR în ReceiptSourcePanel, fără logică mutată sau wrapper DOM nou; test de identitate a markup-ului și prop-urilor, CI în curs.

- 5B modul 3: extrase textual persistența, restaurarea, autosave-ul și protecția la închidere/anulare în receiptDraftLifecycle; ordine hook-uri neschimbată, test de identitate a blocurilor; CI în curs.

- Închidere: 5A acceptat și integrat; candidat 5B sincronizat cu main, numai cele trei module existente și testele lor. Exact aceleași culori/manifeste 5A; CI complet nou obligatoriu. Fără modulul 4 sau 5C.
