# Design tokens — Decont UI

**Pasul 1 / istoric.** Referință: `324d9630464676bdb8658b4df8ebe2be7c94ca51`. Nicio paletă vizuală nouă. Validarea CI și review-ul vizual sunt obligatorii.

## Sursa unică
- `src/styles/tokens.css`: paleta de brand, rolurile semantice light/dark, culorile de stare, valorile compatibile, spațierea, razele, umbrele și motion.
- `src/styles/tailwind.css`: punte Tailwind v4 `@theme inline` cu prefix `tw:`. Folosiți utilități semantice (background, foreground, card, primary, border, input, ring, success, warning, info, review, destructive). Nu adăugați culori hex în componente.
- Tipografie: `--font-secondary` 1rem, `--font-ui` 1.0625rem, `--font-body` 1.125rem, `--font-h4` 1.125rem, `--font-h3` 1.25rem, `--font-h2` 1.5rem, `--font-h1` 2rem; aliasuri `--lm-font-*` și utilități Tailwind semantice. Declarațiile istorice din style.css rămân intacte la acest pas pentru compatibilitate cu testele existente.
- Spațiere Tailwind: `--lm-spacing-unit: 0.25rem` (4px la 16px); scalele existente `--lm-ui-space-1/2/3/4/6` sunt centralizate în tokens.css, 4/8/12/16/24px fără schimbare de dimensiune.
- Raze: small 6px, control 9px, panel 14px, large 16px. Umbre: panel, action și pressed, cu adaptările dark existente. Reduced motion și forced colors rămân active.
- Culori de stare: `--lm-success/-surface`, `--lm-warning/-surface`, `--lm-info/-surface`, `--lm-review/-surface`, `--lm-danger/-surface`. Nu schimbați semnificația statusurilor.

## Puntea legacy
Aliasurile sunt definite **doar** în dark mode. În light mode se păstrează fallback-ul distinct al fiecărei declarații. Nu înlocuiți global aceste aliasuri cu roluri semantice fără verificare vizuală: ar schimba culorile light.

| Alias | Dark semantic |
|---|---|
| `--lm-legacy-border` | `--lm-border` |
| `--lm-legacy-danger-bg` | `--lm-danger-surface` |
| `--lm-legacy-danger-ink` | `--lm-danger` |
| `--lm-legacy-focus` | `--lm-focus` |
| `--lm-legacy-info-bg` | `--lm-info-surface` |
| `--lm-legacy-info-ink` | `--lm-info` |
| `--lm-legacy-ink` | `--lm-text` |
| `--lm-legacy-muted` | `--lm-muted` |
| `--lm-legacy-review-bg` | `--lm-review-surface` |
| `--lm-legacy-review-ink` | `--lm-review` |
| `--lm-legacy-strong-border` | `--lm-control-border` |
| `--lm-legacy-subtle` | `--lm-surface-subtle` |
| `--lm-legacy-success-bg` | `--lm-success-surface` |
| `--lm-legacy-success-ink` | `--lm-success` |
| `--lm-legacy-surface` | `--lm-surface` |
| `--lm-legacy-warning-bg` | `--lm-warning-surface` |
| `--lm-legacy-warning-ink` | `--lm-warning` |

## Inventarul culorilor
`design-token-inventory.json` mapează fiecare hex din CSS migrat și componentele scanate la valoarea fixă echivalentă. Include și declarațiile paletei originale, cu temă. Culorile scurte sunt normalizate la 6/8 cifre; nu se modifică valoarea RGBA.
- 335 ocurențe CSS convertite în referințe la tokeni, fără schimbare intenționată de culoare.
- 261 tokeni de compatibilitate necesari pentru culori fixe istorice; valorile deja disponibile în paleta de brand folosesc tokenul constant existent. Acești tokeni nu sunt culori noi de design și nu sunt recomandați pentru componente noi.
- `DocumentViewer.tsx` (contururi document), `ChartCard.tsx` (fallback de culoare pentru grafic) și `ThemeProvider.tsx` (meta theme-color): culorile literale sunt mapate, dar consumatorii rămân nemodificați în etapa 1. SVG-ul favicon și meta tag-urile statice sunt inventariate, nu recolorate. Geometria, OCR și originalele nu sunt atinse.
- `!important`: păstrăm declarațiile existente pentru reflow, document, print, cascade responsive și reduced motion până la dovada vizuală că pot fi eliminate. Nu eliminăm forțat reguli și nu schimbăm ordinea importurilor.

## Eliminarea punții de compatibilitate — criteriu final pentru pasul 5

Cei 261 tokeni `--lm-compat-color-*` sunt **o punte temporară, nu sistemul de design final**. La Pasul 5, ca sub-etapă distinctă de mutările pure de cod, se consolidează în aproximativ 15–20 de roluri cromatice semantice (canvas, surface, elevated/subtle, text, muted, border, control-border, focus, primary, primary-foreground, accent, success, warning, info, review, danger și variantele de suprafață asociate). Paletele de brand, seriile grafice și contururile de document cu semnificație specifică rămân categorii separate; nu se comprimă forțat semantica statusurilor sau contrastul.

Criterii obligatorii de închidere:
1. Zero utilizări și declarații `--lm-compat-color-*` și zero aliasuri `--lm-legacy-*` în CSS runtime. Fiecare consumator trece la un rol semantic, nu la alt hex redenumit.
2. Schimbările vizuale intenționate necesită aprobarea Product/UX și dovezi înainte/după; nu se amestecă cu mutările pure. Pragurile sunt individuale, motivate, nu relaxări globale; accesibilitatea are prioritate.
3. Revalidare completă light/dark/system, RO/EN, accesibilitate, rute, payload-uri și funcționalitate. Dacă o cerință semantică intră în conflict cu o regulă absolută, se raportează conflictul înainte de implementare.
4. După acceptarea Pasului 5, se șterge `design-token-inventory.json` (istoricul Git păstrează traseul migrării). Până atunci rămâne un inventar compact, fără pierdere de informație, câte o înregistrare pe linie.

## Validare
Matricea Playwright compară originalul înghețat și candidatul în același browser, cu exact zero pixeli RGBA diferiți și dimensiuni identice și jurnale API identice. `UI-REFRESH-STEP1.md` descrie protocolul. Testele existente rămân neschimbate; raportarea finală a rezultatelor se face numai după CI pe commitul exact.

## Pasul 2 — densitate și ținte de interacțiune

- **Comfort**: densitatea rândurilor și derularea paginii rămân cele existente; nu introducem un plafon vertical, scroll în scroll sau tab stop nou. Comutatorul este disponibil utilizatorilor Finance, Admin și Auditor exclusiv pe paginile operaționale deja permise de `canVisit`.
- **Compact desktop cu mouse**: rând nominal de 36 px (înălțime minimă, nu limită). Acțiunile icon-only au 32 × 32 px și focus vizibil; 32 px este o alegere explicită pentru pointer fin, peste minimul de 24 CSS px din WCAG 2.2 AA SC 2.5.8. Nu revendicăm conformitate până la QA. Textul și controalele cresc natural când conținutul se împachetează, inclusiv la 200%; nu tăiem textul ca să atingem densitatea.
- **Touch/coarse și stacked**: păstrăm țintele de minimum 44 × 44 px și aspectul normal, inclusiv la lățimi mici. Comutatorul însuși are minimum 44 px în toate modurile. Nu schimbăm focus-visible, reduced motion sau culorile de stare.
- Tabelele compacte lungi folosesc scroll-ul paginii și antet sticky la viewport; fallback de scroll orizontal focusabil numai când există overflow real, fără plafon vertical. Dacă un tabel necesită fallback orizontal, antetul poate fi limitat la containerul de scroll: se preferă reflow-ul stacked deja existent.
- Conținutul de lectură are max-width 1440 px, dar editorul activ de bon și workspace-ul manual/OCR păstrează lățimea disponibilă pentru document. Nicio schimbare de geometrie.


## Pasul 5A — paleta semantică consolidată (candidat pentru review)

Sursa runtime este `src/styles/tokens.css`. Candidatul 5A elimină puntea temporară din runtime, nu din dovezile istorice: 261 mapări păstrate, 17 aliasuri inventariate, lista exactă per selector/proprietate și declarațiile retrase în `design-token-map-step5a.json`. Inventarul original rămâne până la acceptare. Cele 19 familii semantice sunt canvas, surface, text, muted, border, control, brand, primary, focus, accent, success, warning, info, review, danger, effects, print, evidence și chart. Variantele light/dark sunt definite la rădăcină; brand/chart/document evidence și culorile fixe de autentificare/print au semnificație proprie. Nu introduceți nuanțe de compatibilitate sub nume noi.

Folosiți text pentru conținut și label, muted pentru text secundar, brand-ink pentru acțiuni/navigare; success numai pentru confirmat/valid/complet. Background neutru: surface/surface-subtle, selecție: accent-surface, feedback: perechea status/surface; border pentru separatoare, control-border pentru contururi interactive, focus pentru indicator. Nu folosiți culoarea singură pentru semnificația stării.

92 verificări calculate ale contrastului pe perechi de tokeni, prin testul `ui-refresh-step5a-tokens.test.mjs`; nu substituie verificarea DOM și QA manual. Pentru o culoare nouă, identificați rolul și contrastul în ambele teme; nu adăugați un hex local. Pentru o componentă nouă, folosiți tokenii și primitivele existente. Pentru un test vizual, capturați buildurile exacte în aceeași matrice RO/EN light/dark, cu interacțiuni și API deterministe. Zero pixeli pentru refactorurile pure; modificări cromatice intenționate necesită review exact pe capturi reale. Candidatul este încă neacceptat, fără excepții vizuale automate.


### Review 5A (08.12.2026)

Paleta capturată a fost aprobată individual pentru toate cele 336 de cazuri (254 modificări de culoare, 82 identice), cu dovezi exacte în `e2e/ui-refresh-reviewed-stage5a-palette.txt` și raportul `UI-REFRESH-STEP5.md`. Așteptările includ SHA256, dimensiuni și count exact; nu sunt praguri aproximative. Pentru 5B/5C refactorurile pure trebuie să rămână cu zero diferențe față de paleta acceptată. Folosiți info pe info-surface, brand-ink pentru selecție și focus pentru focus-visible; primary este fundal de acțiune, nu text dark. Maparea completă/inventarul rămân până la acceptarea CI și cleanup fără pierderea testelor. QA axe/manual și stările neacoperite rămân deschise.
