# TAVRO LABS S.R.L. — dosar juridic Decont

**Revizia propusă:** 2026-12-03.1. Aceste documente sunt propuneri tehnico-juridice, nu aviz de avocat și nu contract semnat. Modelul presupune o platformă profesională B2B, cu drept de utilizare și fără cesiunea codului sursă. Contractul efectiv trebuie aprobat de persoanele autorizate ale părților.

## Documentele din dosar

- [Contract de licență B2B](LICENSE-AGREEMENT-RO.md) — model negociabil, cu anexă comercială.
- [Acord art. 28 GDPR](DPA-RO.md) — se semnează dacă TAVRO prelucrează date pentru client.
- [SLA, măsuri tehnice și plan de ieșire](SERVICE-ANNEX-RO.md).
- [Inventarul și obligațiile componentelor terțe](THIRD-PARTY.md).
- [Poarta de lansare juridică și tehnică](RELEASE-GATE.md).

Site-ul afișează conținutul bilingv în `/legal`, `/legal/terms`, `/legal/privacy`, `/legal/cookies`, `/legal/license`, `/legal/exit`, `/legal/security`, `/legal/third-party`, `/legal/legislation`, înainte și după autentificare. Sursa unică este `server/Legal/legal-content.json`, încorporată în aplicația .NET. Endpointul public `/api/legal/public` expune numai profilul allowlistat și documentele. Descărcarea JSON reprezintă pachetul complet al reviziei; se poate tipări fiecare pagină în PDF din browser.

## Configurare fără publicarea secretelor

Pentru fiecare client/instanță, completează **numai date publicabile** în configurația `Legal:*` (în Docker local, variabilele `LEGAL_*` mapate din `.env`). Nu pune parole, nume de angajați, contracte, IP-uri private sau alte secrete în câmpurile juridice.

1. Completează e-mail și telefon direct ale TAVRO, contactul GDPR, retenția datelor comerciale TAVRO în RO/EN.
2. Completează denumirea, sediul și contactul operatorului client, DPO sau o mențiune explicită privind neaplicabilitatea; locația, modul de găzduire și rolul TAVRO. Valori pentru hosting: `client-managed`, `tavro-managed`, `third-party-managed`; pentru rol: `licensor-only`, `processor`. Dacă relația nu intră în aceste modele (de exemplu operatori asociați), extinde profilul după analiza juridică.
3. Completează în ambele limbi scopurile și temeiurile exacte, interesele legitime, destinatarii, retenția pe categorii, țările/garanțiile transferurilor și mijlocul de obținere a garanțiilor. Nu folosi texte generale drept substitut pentru profilul real.
4. Pornește aplicația **numai într-un mediu intern de verificare**, cu `LEGAL_APPROVED=false` și `LEGAL_REQUIRE_APPROVED_PROFILE=false`. Consultă `/legal` și `/legal/privacy`, descarcă pachetul și notează `version` și `digest` din `/api/legal/public`. Juristul, DPO/Privacy (unde este cazul), titularul drepturilor și responsabilul tehnic aprobă exact pachetul și configurația reală.
5. După semnarea documentelor și acceptanța internă, setează `LEGAL_APPROVED=true`, `LEGAL_APPROVED_VERSION`, `LEGAL_APPROVED_DIGEST` cu valorile exacte aprobate și `LEGAL_APPROVAL_REFERENCE` cu referința internă a avizului. Referința nu este expusă în API. Activează `LEGAL_REQUIRE_APPROVED_PROFILE=true` pentru instanța comercială. La pornire, profilul incomplet sau amprenta diferită oprește aplicația dacă această poartă este activată. Nu este verificare de fond a avizului: administratorul răspunde pentru adevărul configurației.
6. Repetă la modificări de conținut, client, contact, scopuri, transferuri sau retenție. Păstrează fiecare pachet exact aprobat, contractele și dovada publicării într-un registru controlat, nu în repository-ul public.

Confirmarea utilizatorului este opțională, autenticată, protejată CSRF, versionată prin SHA-256 și înregistrată în audit. Nu condiționează accesul, decontarea sau exercitarea drepturilor; nu reprezintă consimțământ GDPR sau încheierea contractului B2B. Nu sunt necesare coloane sau tabele noi.

## Surse verificate / referințe

- Identitate: https://listafirme.ro/tavro-labs-srl-55448819/ (link furnizat, inaccesibil la consultare); https://www.craiova.ro/firme/tavro-labs-s-r-l și https://www.bilantapi.ro/cui/55448819/tavro-labs-srl (surse secundare concordante); cere certificat ONRC actual și date de contact aprobate.
- Legea 8/1996, republicată, art. 73–79: https://legislatie.just.ro/Public/DetaliiDocumentAfis/259087 (consultă ultima formă consolidată; regula de la art. 75 privind programele create de angajați și cea de la art. 76 privind licența sunt esențiale).
- Legea 365/2002 art. 5: https://legislatie.just.ro/Public/DetaliiDocumentAfis/288595
- GDPR: https://eur-lex.europa.eu/eli/reg/2016/679/oj?locale=ro ; ANSPDCP https://www.dataprotection.ro/
- Legea 506/2004 art. 4: https://legislatie.just.ro/Public/DetaliiDocumentAfis/288598
- Legea contabilității 82/1991 art. 25: https://legislatie.just.ro/Public/DetaliiDocumentAfis/291549
- Data Act, inclusiv art. 23–31: https://eur-lex.europa.eu/eli/reg/2023/2854/oj?locale=ro
- AI Act (forma consolidată): https://eur-lex.europa.eu/eli/reg/2024/1689
- CRA: https://eur-lex.europa.eu/eli/reg/2024/2847/oj
- ApexCharts: https://apexcharts.com/license/ și https://apexcharts.com/license/oem/

Reverifică legislația consolidată la data semnării, jurisdicțiile clientului și aplicabilitatea sectorială. Nu publica afirmații de certificare fără dovezi.
