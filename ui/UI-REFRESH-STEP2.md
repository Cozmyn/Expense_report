# UI refresh — Pasul 2: layout, spațiu și densitate

**Stare:** implementare draft, fără acceptare anticipată. PR dependent de `ui-refresh`; nu se face merge în main.

## Product/UX Lead
- Problemă: pagini foarte late, ierarhie vizuală redusă, chenare și filtre imbricate, tabele cu densitate neuniformă.
- Soluție: workspace de lectură centrat cu max-width 1440px (editorul activ folosește toată lățimea), titluri și text secundar coerente, spațiere pe tokenii existenți, filtre Admin cu separator fin, suprafețe de listă Dashboard/Deconturi fără cutie dublă, metadate decont cu separatoare și tipografie mai clară, footer juridic cu reflow. Densitate compactă opțională pentru Finance/Admin/Auditor, fără a muta acțiuni sau a redesena editorul de bon.
- Clickuri: fluxurile de decont, revizuire, căutare, export și administrare rămân neschimbate (0 clickuri adăugate/eliminate pentru acțiunile existente). Comutatorul de densitate este o acțiune nouă opțională, 1 click; preferința este locală.
- Riscuri: textul lung sau mărit poate necesita rânduri mai mari de 36px; lizibilitatea, conținutul și țintele tactile au prioritate. Breakpoint-urile 980–1150px pot declanșa formatul stacked existent.

## Design System / Frontend
- Shell: lățime maximă 1440px pentru lectură, centrare în spațiul disponibil după sidebar, padding adaptiv. Editorul activ de bon și workspace-ul manual/OCR sunt exceptate, fără modificarea layout-ului intern/coordonațelor. Nu se modifică meniul, ruta sau arborele de acțiuni.
- Folosim tokeni existenți; zero hex-uri noi. Reducem doar chenarele/umbrele secțiunilor obișnuite de listă, nu bordurile semantice ale validării, stărilor, focusului sau confirmărilor.
- `useTableDensity` și `tableDensity.mjs`: opțiune comfort implicită, compact opt-in; cheia localStorage este separată pentru ID-ul utilizatorului. Nicio cerere API, stocare server sau modificare de drepturi. Etichetele folosesc i18n.mjs.
- Tabele native: Comfort păstrează densitatea și scroll-ul paginii, fără plafon vertical sau tab stop nou. Compact păstrează același scroll al paginii, cu antet sticky la viewport; fallback orizontal local focusabil numai dacă există overflow real, fără plafon vertical. Dacă un tabel necesită fallback orizontal, antetul poate fi limitat la containerul de scroll. Rânduri cu țintă nominală de 36px, nu înălțime maximă; conținutul poate crește. Acțiunile icon-only au 32px numai pentru pointer fin, peste minimul 24px al WCAG 2.2 AA SC 2.5.8; pe touch/stacked rămân 44px. Decizia este documentată în DESIGN-TOKENS.md. Auditorul are comutator pe audit și finance-overview numai când canVisit permite accesul.
- Nu schimbăm logica de raport, editor, document, TVA/FX, ciorne, OCR sau validare.

## Regression Guardian
- Referință fixată: `8d4a722b6e00fa749a0fcfa2492feb2ac11e6bc5` (corecția de stabilizare a Pasului 1). PR-ul etapei 2 are base `ui-refresh`, astfel review-ul nu include modificările Pasului 1. Acceptarea finală a Pasului 2 este condiționată de CI verde și pentru această referință.
- Policy de etapă: allowlist de căi UI exacte, fără modificarea fișierelor protejate de API, rutare, sume, draft și geometrie; test scope separat.
- Matricea extinsă la 256 perechi (16 scenarii × 4 viewport-uri × 2 teme × 2 limbi) păstrează comparația exactă a metodelor, URL-urilor, corpurilor, multiplicității și rutelor. Fără toleranțe anticipate: fiecare schimbare vizuală intenționată va necesita review individual al capturii, dimensiuni observate și prag motivat. Aserțiunile vizuale soft colectează toate cazurile, dar orice diferență neaprobată rămâne eșec CI.
- Testele de densitate compară conținutul rândurilor și numărul acțiunilor, verifică lipsa cererilor la comutare, izolarea conturilor și neschimbarea URL-ului. Fixture browser-only repetă exclusiv exemplul demo existent pentru a umple tabelele Finance și Audit; nu există inserări în DB sau cereri reale.
- Confirmarea formală „payload-uri API identice, rute identice, permisiuni identice” va fi dată numai pe rezultatele efective, nu anticipat.

## QA — criterii măsurabile
- `ui/tests/table-density.test.mjs`: izolare localStorage, fallback, valori valide, folosirea canVisit doar pentru prezentare.
- `ui/e2e/ui-refresh-stage2.spec.ts`: desktop 1920×1080/1440/1150/1024/980, mobil 390/320; Finance, Admin, Auditor/audit; măsoară lățimea, centrarea, lipsa overflow-ului global, 200% text, 44px touch, antet sticky în Compact. Compară Comfort cu referința pentru semantica wrapper-ului, overflow, conținut, acțiuni; verifică lipsa plafonului și a scroll-ului vertical intern în ambele moduri. +30% rânduri complet vizibile se măsoară la viewport-ul paginii real, aliniat la același antet în ambele moduri; se raportează separat și numărul inițial de rânduri vizibile la partea de sus a paginii. Fără a trunchia textul sau a impune artificial 36px tuturor rândurilor.
- Capturi Comfort/Compact în viewport-ul real Finance/Audit și reflow 200%; jurnal JSON cu dimensiunile, toate înălțimile rândurilor, numărul vizibil, conținutul și măsurătorile. Matricea include 1920×1080 pentru toate ecranele, inclusiv editorul manual și OCR cu document; testul verifică lățimea efectivă a editorului peste 1440px și max-width none, respectiv limita și centrarea ecranelor de lectură. Capturile light/dark RO/EN au SHA256 în raport.
- Rândurile se extind dacă datele sau textul o cer; nu forțăm ellipsis suplimentar, înălțime fixă sau ascunderea acțiunilor pentru a obține un indicator.
- Testele preexistente nu sunt omise, dezactivate sau relaxate. Rezultatele efective npm test, build și Playwright desktop/mobil sunt încă necesare. Nicio afirmație de conformitate privind 30%, zero overflow, API sau accesibilitate înainte de măsurare.

## Review vizual pe loturi (observația 7)

După rularea CI pe head exact, descarcă artefactul `browser-results`, extrage-l într-un director local și rulează:

```sh
node ui/e2e/ui-refresh-review.mjs /cale/catre/browser-results
```

Scriptul verifică toate cele 256 perechi, unicitatea cazurilor, SHA256 al ambelor PNG-uri și unicitatea SHA-urilor referință/candidat. Generează `ui-refresh-review.html` și `ui-refresh-review-manifest.json` în directorul artefactului, fără să modifice policy sau să aprobe automat. Lipsește o captură/raport? Lotul rămâne incomplet, scriptul iese cu eroare. Deschide HTML-ul local: fiecare caz are dimensiuni, procent, număr de pixeli și capturi alăturate cu link spre PNG original.

Ordinea propusă a review-ului (16 cazuri per ecran):
1. Shell, login și focus — 48 perechi.
2. Dashboard, listă, gol/eroare, notificări — 80 perechi.
3. Detaliu decont și modal aprobare — 32 perechi.
4. Editor bon, editor OCR cu original și preview Finance — 48 perechi.
5. Finance, Admin și Auditor — 48 perechi.

Product/UX aprobă fiecare caz schimbat din lot după examinarea imaginilor; se poate folosi același motiv pentru cazuri cu aceeași schimbare, dar fiecare cheie și dimensiune înainte/după rămân explicite. Regression Guardian verifică transcripturile API și rezultatele testelor. Cazurile neschimbate păstrează pragul 0; pentru cazurile aprobate se introduce în `approvedVisualChanges` doar limita motivată și dimensiunile observate, cu revizuirea separată a commitului. Nu se aprobă praguri generale și nu se acceptă CI roșu. Manifestul este dovadă de review, nu aprobare automată. Până la capturile reale, policy rămâne gol.

## Release Manager
- PR draft separat: `ui-refresh-step2 → ui-refresh`. Alegerea unui branch derivat permite câte un PR per pas fără merge în main; nu reprezintă o integrare automată a etapelor.
- Blocaj curent: Pasul 1 are o remediere de stabilizare a capturilor după diferențele de 3–13 pixeli. Pragul de 0 nu a fost relaxat. CI pe SHA exact trebuie confirmat.
- Pasul 2 rămâne candidat până la rezultate verzi, review vizual per caz și aprobarea proprietarului. Nu se trece la Pasul 3 și nu se face merge automat.

## Stabilizare: limita de lățime în detaliul decontului

- CI [47569083370](https://github.com/Cozmyn/Expense_report/actions/runs/47569083370): 116/148 Playwright; 32 teste vizuale eșuate. Eșec funcțional de layout: `detail-1920-light-ro` are 1650 px, peste 1440.5 px. Celelalte diferențe de aspect neaprobate rămân blocante. SQLite/PostgreSQL și container-launch au trecut pe SHA-ul anterior.
- Cauză identificată în sursă: `CapturePanel.tsx` montează `.manual-entry-workspace` pentru documente Manual existente și fără `editing`; selectorul CSS anterior trata acest panou ca editor activ. `main.tsx` adaugă `.report-detail.has-receipt-editor` exclusiv atunci când există starea `editing`; editorul manual și OCR sunt randate prin aceeași stare.
- Remediere punctuală: excepția max-width:none se aplică numai pentru `.report-detail.has-receipt-editor`, inclusiv în media query mobil. Detaliul fără editare revine la regula centrată de 1440 px; editorul activ păstrează lățimea completă. Nicio schimbare React, de date, de logică, de selector Playwright sau de prag vizual. Matricea existentă testează ambele stări.
- Rezultatul integrat trebuie confirmat de CI pe noul head. Referința vizuală rămâne fixată la SHA-ul anterior; nu se propagă și nu se schimbă referințele până la acceptarea #70. Pasul 2 rămâne draft, fără merge și fără aprobare automată a capturilor.

## Stabilizare: fundație verde și sincronizarea stivei (06.12.2026)
- #70 la `bc49c9cc5f099079933da616763747a6ee46ee6b`: [PR 47573616575](https://github.com/Cozmyn/Expense_report/actions/runs/47573616575) și [push 47573612396](https://github.com/Cozmyn/Expense_report/actions/runs/47573612396), ambele integral verzi, 142/142 Playwright fiecare. Verificarea independentă a artefactului 15955104528: 180/180 perechi unice, dimensiuni identice, zero pixeli RGBA diferiți, patru controale A/A și B/B fără diferențe; jurnale metodă/URL/corp/multiplicitate, rute, pageErrors și unexpected fără diferențe sau erori. Nu presupunem validarea automată a etapelor următoare.
- #71 la 1194db9: push 47573028260 116/148 Playwright; PR 47573032339 114/148, două eșecuri scope din cauza documentului Pasului 1 adăugat în merge-ul sintetic și 32 teste de comparație vizuală. Nicio aserțiune de max-width/centrare nu a mai eșuat. Joburile SQLite/PostgreSQL și container-launch au trecut. Nicio aprobare vizuală.
- Integrare non-destructivă a head-ului verde al fundației în branch-ul draft Step 2 (doi părinți, fără merge în main, fără rescrierea istoricului). Referința activă fixată la SHA verde; allowlist-ul de etapă și comparatorul strict rămân. Se păstrează măsurătorile de layout, toate aserțiunile, SHA256, diagnosticele de pixeli și stiluri, plus calea de randare software validată.
- Artefactele vechi Step 2 au 1,83–1,85 GB, peste limita conectorului de 512 MiB. Numai suita nouă de capturi vizuale nu mai reține trace.zip duplicat cu PNG-uri base64; PNG-urile integrale înainte/după, transcripturile JSON API, diagnosticele de stil, dimensiuni, SHA256 și raportul Playwright rămân. Tracing-ul tuturor testelor funcționale rămâne neschimbat. Nu este omitere de test sau relaxare de criteriu. Dimensiunea noului artefact trebuie măsurată în CI.
- Revalidare obligatorie pe noul SHA; policy.approvedVisualChanges rămâne gol. Review-ul uman al capturilor Step 2 și acceptarea sa rămân deschise; nicio trecere la Step 4.

## Review exact al capturilor — 06.12.2026
- Head verificat `550885b7ffd34000ab45401e03520897142bdaa7`: [push CI 47613929791](https://github.com/Cozmyn/Expense_report/actions/runs/47613929791), artefact [15973188200](https://github.com/Cozmyn/Expense_report/actions/runs/47613929791/artifacts/15973188200), 116/148 Playwright; cele 32 teste roșii sunt exclusiv comparațiile vizuale neaprobate. [PR CI 47613934104](https://github.com/Cozmyn/Expense_report/actions/runs/47613934104) are același rezultat. 256/256 perechi au aceleași hash-uri în cele două rulări. SQLite/PostgreSQL, build, container, scope, layout/reflow și densitate verzi.
- Product/UX: review pe familii și toate combinațiile viewport/temă/limbă în planșe comparative; capturile originale rămân în artefact. Login: footerul nu mai rupe cuvintele în coloana îngustă; reașezarea cardului și fotografiei este intenționată. Footerul rămâne mai înalt pe desktop; compactarea suplimentară este o idee UX, nu o schimbare inclusă în această stabilizare. Dashboard/listă: suprafețe simplificate. Detaliu/editor: separatoare, padding, plafon doar în lectura decontului. Finance/Admin/Auditor: controlul de densitate și filtrele mai simple. Focus, modal, notificări, stări gol/eroare și originalul documentului rămân prezente. Editorul OCR nu este redesenat în această etapă.
- Regression Guardian: toate cele 512 PNG-uri ale matricei push au hash-uri SHA256 și dimensiuni conforme cu raportul; 256/256 jurnale înainte/după au metodă, URL, corp, multiplicitate și rută identice, fără pageErrors, unexpected sau overflow global. La 1920 px, detaliu=1440 px, eroare de centrare 0, editor manual/OCR=1650 px. Densitate: Finance +140% rânduri complet vizibile, Admin/Audit +77,78%; înălțimi mediane desktop Comfort/Compact 100,875/43,78125 px, respectiv 113,53125/62,390625 px. 36 px este țintă nominală, conținutul rămâne lizibil; pe mobil înălțimile rămân identice.
- Aprobăm doar imaginile exacte observate, nu un prag generic. Manifestul textual fixează per scenariu/viewport cele patru cazuri în ordinea light RO, light EN, dark RO, dark EN: înălțime înainte, înălțime după, număr pixeli modificați. Lățimea este exact viewport-ul din rând. SHA256 autentifică în ordine cheile individuale, ambele hash-uri PNG, ambele dimensiuni și numărul de pixeli. Raportul CI păstrează hash-urile individuale, motivul per caz și jurnalele. Testul verifică exact dimensiunile, numărul de pixeli, limita calculată exclusiv din manifestul fix și amprenta celor patru perechi; o captură diferită cu același număr de pixeli, o cheie lipsă sau un pixel nou eșuează. Nicio aprobare automată din rularea curentă, nicio toleranță de rasterizare, nicio modificare a fixture-urilor. Test nou pentru acoperire, validare manifest și respingerea unei imagini schimbate. Review-ul proprietarului rămâne separat; CI nou obligatoriu. Fără merge în main.
