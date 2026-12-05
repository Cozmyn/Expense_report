# CHANGELOG UI

## Pasul 1 — fundație (draft)
- Referință CSS fixată pe commitul `324d9630464676bdb8658b4df8ebe2be7c94ca51`.
- Matrice vizuală Playwright pentru cele șapte ecrane, 3 lățimi, 2 teme, RO/EN.
- Comparație de pixeli și jurnal API read-only, verificare statică a surselor și testelor existente.
- Nicio modificare de comportament, nicio eliminare de acțiuni și nicio schimbare backend intenționată. Validarea efectivă CI este în așteptare.

- Migrare candidat: 335 apariții de culori hex din CSS către tokeni de compatibilitate cu aceleași valori; 17 aliasuri legacy documentate, inventar JSON și punte Tailwind v4. Spațierea, razele, umbrele și motion folosesc tokeni comuni unde valorile coincid.
- Culorile speciale din componentele de desen și metadate rămân neschimbate și inventariate; nu se adaugă hex-uri în componente. Nu se elimină `!important` fără dovadă de echivalență a cascadei.

## Idei care necesită backend (doar inventar, neimplementate)
- Preferințe de densitate sincronizate între dispozitive (în acest proiect densitatea va fi locală, conform cerinței).
- Indicatori și sumarizări server-side pentru volume mari, dacă se dovedește necesar după măsurarea performanței.
- Extensii ale confirmării OCR sau modificări ale contractului de propuneri: în afara modernizării UI.
