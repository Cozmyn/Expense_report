# UI — ghid de întreținere

## Ce s-a schimbat
Starea de referință: main la 2f5d71b61b32fb68c723004ed20d645f5ce582df (8 decembrie 2026). Pașii 1–4 și 5A sunt integrați. Starea integrării 5B se verifică în PR #76; merge-ul este condiționat de CI complet verde.
- **1 — Fundație:** culorile sunt centralizate în tokeni CSS; teste vizuale și contracte de regresie.
- **2 — Layout:** spațiere și ierarhie mai clare, lățime de lectură limitată, densitate compactă opțională pentru tabele. Editorul păstrează lățimea necesară.
- **3 — Meniu:** navigare grupată în hub-uri Finance/Admin/Auditor, cu destinațiile și drepturile existente.
- **4 — Editor:** originalul bonului în stânga pe desktop, formularul în dreapta; propuneri OCR de verificat și aplicat explicit, panou de text extensibil. Calculele și salvarea rămân pe contractele existente.
- **5A — Paletă:** PR #75 a integrat 19 familii semantice și a eliminat 261 tokeni temporari și 17 aliasuri din runtime. CI verde la ded8d7b și acceptare explicită a proprietarului; merge a49ef4c.
- **5B — Modularizare:** PR #76 separă modelul bonului, sursa OCR și ciclul ciornei în cele trei fișiere din `src/features/receipts/`. Stop la modulul 3; fără alte extrageri. 5C nu este acceptat. Nu se adaugă funcții sau module în această închidere.

## Unde stă codul
Căile sunt relative la folderul ui/.
- Culori: `src/styles/tokens.css`; puntea Tailwind în `src/styles/tailwind.css`; tema în `src/components/theme/ThemeProvider.tsx`. Regulile de utilizare sunt în [DESIGN-TOKENS.md](DESIGN-TOKENS.md).
- Meniu: `src/components/layout/workspaceNavigation.mjs`, `Sidebar.tsx`, `WorkspaceDirectory.tsx` (în același folder); catalogul în `src/workspaceCatalog.mjs`, rutele și accesul în `src/routes.mjs`.
- Editor: `src/main.tsx`, `src/ReceiptModal.tsx`, `src/DocumentViewer.tsx`, `src/OcrTextPicker.tsx`, `src/ReceiptOcrProposals.tsx`; stilurile în `src/styles/receipt-workbench-v2.css` și `src/styles/receipt-ocr-refresh.css`.
- Traduceri: `src/i18n.mjs`, `src/UiLabels.ts`, `src/OcrLabels.ts`. Componente comune: `src/components/ui/`.

## Cum rulez testele
Din rădăcina repository-ului:
```sh
npm ci --prefix ui
npm test --prefix ui
npm run build --prefix ui
cd ui
npx playwright install chromium
cd ..
npm run test:e2e --prefix ui
```
Pentru E2E pornește mai întâi aplicația locală de test cu date sintetice, pe http://127.0.0.1:5080. Urmează configurarea serviciilor, bootstrap și pornire din [workflow-ul CI](../.github/workflows/verify.yml). Nu rula pe producție: testele pot modifica date. Raportul HTML este în `ui/playwright-report/`. CI complet include SQLite, PostgreSQL, Chromium desktop/mobil și verificări suplimentare. Nu relaxa pragurile vizuale sau testele scope; compară RO/EN și light/dark.

## Cum adaug o culoare sau o pagină (după freeze)
Pentru o culoare, refolosește întâi un rol semantic (text, surface, danger, warning, focus etc.). Dacă este necesar unul nou, definește-l în tokens.css pentru ambele teme și conectează-l la tailwind.css numai dacă ai nevoie de utilități Tailwind. Nu introduce hex-uri locale în componente. Verifică contrastul, focusul și stările de eroare.

Pentru o pagină, folosește componentele de layout existente, înregistrează ruta și drepturile în routes.mjs, catalogul și navigarea numai unde este necesar, adaugă etichete RO/EN și teste de acces direct și navigare. Nu trata ascunderea meniului drept autorizare backend. Aceste instrucțiuni sunt pentru întreținere viitoare, nu pentru implementare acum.

## Rollback
Tagul planificat este `pre-ui-refresh-final`; până la publicarea lui folosește SHA-ul de referință de mai sus. Acesta include pașii 1–4, nu este o revenire înainte de întregul refresh.
```sh
git fetch origin --tags
git switch -c rollback-ui-check 2f5d71b61b32fb68c723004ed20d645f5ce582df
```
Pentru revenire pe main, identifică și inversează numai commiturile de UI refresh de după snapshot, în ordine inversă; pentru un merge verifică părintele principal înainte de `git revert -m 1 SHA_MERGE`. Fă PR de rollback, rulează CI complet și obține aprobarea proprietarului. Nu folosi reset/force-push pe main și nu anula schimbări independente. Pentru revenire înainte de pasul 1 consultă [raportul pasului 1](UI-REFRESH-STEP1.md) și verifică separat impactul asupra modificărilor ulterioare.

Referințe: [pasul 2](UI-REFRESH-STEP2.md), [pasul 3](UI-REFRESH-STEP3.md), [pasul 4](UI-REFRESH-STEP4.md), [5A](https://github.com/Cozmyn/Expense_report/pull/75), [5B](https://github.com/Cozmyn/Expense_report/pull/76).
