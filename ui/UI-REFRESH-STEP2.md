# UI refresh — Pasul 2: layout, spațiu și densitate

**Stare:** implementare draft, fără acceptare anticipată. PR dependent de `ui-refresh`; nu se face merge în main.

## Product/UX Lead
- Problemă: pagini foarte late, ierarhie vizuală redusă, chenare și filtre imbricate, tabele cu densitate neuniformă.
- Soluție: workspace centrat cu max-width 1440px, titluri și text secundar coerente, spațiere pe tokenii existenți, filtre Admin cu separator fin, footer juridic cu reflow. Densitate compactă opțională pentru Finance/Admin, fără a muta acțiuni sau a redesena editorul de bon.
- Clickuri: fluxurile de decont, revizuire, căutare, export și administrare rămân neschimbate (0 clickuri adăugate/eliminate pentru acțiunile existente). Comutatorul de densitate este o acțiune nouă opțională, 1 click; preferința este locală.
- Riscuri: textul lung sau mărit poate necesita rânduri mai mari de 36px; lizibilitatea, conținutul și țintele tactile au prioritate. Breakpoint-urile 980–1150px pot declanșa formatul stacked existent.

## Design System / Frontend
- Shell: lățime maximă 1440px, centrare în spațiul disponibil după sidebar, padding adaptiv. Nu se modifică meniul, ruta sau arborele de acțiuni.
- Folosim tokeni existenți; zero hex-uri noi. Reducem doar chenarele/umbrele secțiunilor obișnuite de listă, nu bordurile semantice ale validării, stărilor, focusului sau confirmărilor.
- `useTableDensity` și `tableDensity.mjs`: opțiune comfort implicită, compact opt-in; cheia localStorage este separată pentru ID-ul utilizatorului. Nicio cerere API, stocare server sau modificare de drepturi. Etichetele folosesc i18n.mjs.
- Tabele native: rânduri compacte desktop cu țintă 36px (pot crește pentru text); zone locale scrollabile cu antet sticky, nume accesibil și focus. Nu se schimbă pragul stacked pentru utilizarea obișnuită; măsurarea pentru scroll folosește lățimea fără influența scrollbar-ului. Pe touch/stacked nu se compactează și țintele de acțiune rămân de 44px.
- Nu schimbăm logica de raport, editor, document, TVA/FX, ciorne, OCR sau validare.

## Regression Guardian
- Referință fixată: `8d4a722b6e00fa749a0fcfa2492feb2ac11e6bc5` (corecția de stabilizare a Pasului 1). PR-ul etapei 2 are base `ui-refresh`, astfel review-ul nu include modificările Pasului 1. Acceptarea finală a Pasului 2 este condiționată de CI verde și pentru această referință.
- Policy de etapă: allowlist de căi UI exacte, fără modificarea fișierelor protejate de API, rutare, sume, draft și geometrie; test scope separat.
- Matricea existentă de 180 perechi păstrează comparația exactă a metodelor, URL-urilor, corpurilor, multiplicității și rutelor. Fără toleranțe anticipate: fiecare schimbare vizuală intenționată va necesita review individual al capturii, dimensiuni observate și prag motivat. Aserțiunile vizuale soft colectează toate cazurile, dar orice diferență neaprobată rămâne eșec CI.
- Testele de densitate compară conținutul rândurilor și numărul acțiunilor, verifică lipsa cererilor la comutare, izolarea conturilor și neschimbarea URL-ului. Fixture browser-only repetă exclusiv exemplul demo existent pentru a umple tabelele Finance și Audit; nu există inserări în DB sau cereri reale.
- Confirmarea formală „payload-uri API identice, rute identice, permisiuni identice” va fi dată numai pe rezultatele efective, nu anticipat.

## QA — criterii măsurabile
- `ui/tests/table-density.test.mjs`: izolare localStorage, fallback, valori valide, folosirea canVisit doar pentru prezentare.
- `ui/e2e/ui-refresh-stage2.spec.ts`: desktop 1920/1440/1150/1024/980, mobil 390/320; Finance, Admin, audit; măsoară lățimea, centrarea, lipsa overflow-ului global, 200% text, 44px touch, antet sticky și +30% rânduri complet vizibile în tabelele lungi Finance/Admin (același viewport).
- Capturi compact Finance/Audit și reflow 200%; jurnal JSON cu dimensiunile, numărul de rânduri, conținutul și măsurătorile. Capturile before/after light/dark RO/EN rămân în matricea de regresie.
- Rândurile se extind dacă datele sau textul o cer; nu forțăm ellipsis suplimentar, înălțime fixă sau ascunderea acțiunilor pentru a obține un indicator.
- Testele preexistente nu sunt omise, dezactivate sau relaxate. Rezultatele efective npm test, build și Playwright desktop/mobil sunt încă necesare. Nicio afirmație de conformitate privind 30%, zero overflow, API sau accesibilitate înainte de măsurare.

## Release Manager
- PR draft separat: `ui-refresh-step2 → ui-refresh`. Alegerea unui branch derivat permite câte un PR per pas fără merge în main; nu reprezintă o integrare automată a etapelor.
- Blocaj curent: Pasul 1 are o remediere de stabilizare a capturilor după diferențele de 3–13 pixeli. Pragul de 0 nu a fost relaxat. CI pe SHA exact trebuie confirmat.
- Pasul 2 rămâne candidat până la rezultate verzi, review vizual per caz și aprobarea proprietarului. Nu se trece la Pasul 3 și nu se face merge automat.
