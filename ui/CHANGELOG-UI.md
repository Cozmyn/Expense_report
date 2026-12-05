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
- Conținutul workspace este centrat, max 1440px; titlurile, spațierea etichetelor și separatoarele sunt coerente. Footerul juridic se reașază la lățimi mici.
- Densitate compactă opțională pentru Finance/Admin, memorată per utilizator în localStorage; rânduri desktop cu țintă 36px și extindere naturală pentru text, zone de scroll local accesibile, antet sticky. Touch și tabele stacked nu se compactează.
- Nicio modificare în permisiuni, rute, acțiuni, payload-uri, valori financiare sau OCR. Matricea vizuală și testele de reflow/densitate trebuie validate pe commitul exact; nu se aprobă praguri anticipate.

## Idei care necesită backend (doar inventar, neimplementate)
- Preferințe de densitate sincronizate între dispozitive (în acest proiect densitatea va fi locală, conform cerinței).
- Indicatori și sumarizări server-side pentru volume mari, dacă se dovedește necesar după măsurarea performanței.
- Extensii ale confirmării OCR sau modificări ale contractului de propuneri: în afara modernizării UI.

- Remediere QA Pasul 1: stabilizare independentă a capturilor după focus/tranziții; 0 pixeli rămâne pragul strict. Rulările 05d443d au 141/142 și 138/142 teste Playwright, cu diferențe de rasterizare de 3–13 pixeli în testele noi. Revalidare necesară.
