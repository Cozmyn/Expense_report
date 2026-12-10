# MODEL — Anexă SLA, securitate, acceptanță și plan de ieșire

**De completat și aprobat pentru fiecare instalare.** Nu promite SLA ori certificare în absența măsurătorilor.

## 1. Serviciu, responsabilități și acceptanță

| Control / serviciu | Furnizor | Client | Dovadă / valoare convenită |
|---|---|---|---|
| Găzduire, izolarea instanței și regiuni | [ ] | [ ] | [ ] |
| TLS, acces DB/stocare privată, chei criptografice | [ ] | [ ] | [ ] |
| Acces individual, MFA/SSO dacă se cere, revocare și roluri | [ ] | [ ] | [ ] |
| Scanare, OCR, fluxuri de documente și permisiuni | [ ] | [ ] | [ ] |
| Patch-uri, vulnerabilități, SBOM, notificări | [ ] | [ ] | [ ] |
| Loguri, monitorizare, alertare, retenție | [ ] | [ ] | [ ] |
| Backup DB+obiecte+chei, restaurare și testare | [ ] | [ ] | RPO [ ], RTO [ ], dovadă [ ] |
| Configurare contabilă, ERP golden files și acceptanță | [ ] | [ ] | [ ] |
| Securitate operațională, incidente GDPR/CRA/NIS2 dacă se aplică | [ ] | [ ] | canale și termene [ ] |
| Cereri GDPR și ștergere controlată | [ ] | [ ] | [ ] |

Codul are RBAC și acces la obiect, CSRF, audit, scanare ClamAV, verificări versiuni, chei și backup runbook. Local Development este numai pentru test. Producția necesită TLS, stocare privată, DB cu TLS verificat, ingress validat, secret management, control egress, securitate chei, criptare la stocare și restaurare efectivă. Nu afirma criptare a tuturor datelor la stocare fără confirmarea infrastructurii. OCR și ANAF au disponibilități/depășiri distincte. Nu se folosește modul demo cu date de producție.

SLA: interval serviciu [ ], disponibilitate și formulă [ ], ferestre mentenanță și notificare [ ], timpi de reacție/remediere pe severități P1–P4 [ ], canale de suport [ ], excluderi precise și proporționale [ ], remediu/credite [ ]. Incident: responsabil, canale 24/7 unde se cere, escaladare, cronologie, izolare, dovezi, comunicare și RCA. Procedură release/rollback și notificare modificări [ ]. Criterii UAT și teste pe date aprobate [ ]. Validați UX accesibil și obligațiile aplicabile.

## 2. Export, recuperare și încetare

Inventar minim al datelor exportabile: utilizatori/roluri/atribuiri (fără parole/chei secrete), nomenclatoare și configurații client, deconturi, bonuri și taxe, documente originale și legături, aprobări, istoric, audit relevant, notificări, referințe ERP și fișiere contabile, tranzacții și reconciliere, date OCR ale clientului și metadate permise. Formate recomandate JSON/CSV/XLSX, PDF/originale, manifest și hash-uri, schemă și dicționar. Decideți explicit datele/activele digitale exportabile și excluderile justificate de drepturi terțe, secrete/riscuri reale; nu excludeți arbitrar datele clientului. Pachetele existente la nivel de decont nu sunt un export complet; planificați export administrativ controlat sau snapshot/restaurare, testate. Nu copiați credențiale, chei private sau date din alte instanțe.

Etape: cerere scrisă → inventar și plan → export criptat și control acces → verificare integritate/număr înregistrări și import/restore → remediere diferențe → confirmare predare → revocare acces → retenție obligatorie/ștergere și dovadă. Responsabili, formate, termene, asistență, costuri permise [ ]. Dacă furnizorul nu are acces la datele on-premises, clientul execută exportul/backup-ul, Furnizorul oferă asistența convenită.

### Anexă Data Act (numai dacă serviciul intră în domeniul cap. VI)

Pentru serviciile de prelucrare de date acoperite, contractul scris trebuie pus la dispoziție înainte de semnare, stocabil și reproductibil. Art. 25: drept de schimbare către alt furnizor sau infrastructură locală, preaviz maxim 2 luni, tranziție maximă 30 zile calendaristice după preaviz, cu mecanismul de prelungire justificată permis (maximum 7 luni în cazurile de imposibilitate tehnică documentată; clientul poate cere prelungirea conform regulamentului). Asistență, continuitate, securitate și informarea riscurilor; inventar exhaustiv al datelor/activelor exportabile și excluderilor; minimum 30 zile calendaristice de recuperare după tranziție, ștergere după perioada de recuperare sau alta convenită și transfer finalizat, încetare conform art. 25. Furnizați formate, proceduri și informații tehnice prevăzute de art. 26 și transparența art. 28, compatibilitate/interfețe conform art. 30, după caz.

Art. 29: până la 12 ianuarie 2027, numai costurile directe de schimbare permise, transparente; de la acea dată fără taxe de schimbare, unde articolul se aplică. Distingeți taxele normale de serviciu și penalitățile de încetare admisibile. Verificați excepțiile art. 31 pentru servicii particularizate/test, fără a presupune că exceptează toate obligațiile. Nu impuneți blocaje tehnice sau contractuale. Înregistrarea operațională completă, regiunile/transferurile, formatele și termenele efective se validează înainte de semnare. Această anexă este un model, nu dovadă de conformitate Data Act.

## 3. Retenție, cereri și incidente

Matrice pe categorii: date cont/rapoarte/ciorne/acte justificative/loguri/audit/backup/OCR/confirmări legale [perioadă, temei, owner, moment de start, metodă de eliminare, excepție legal hold]. Pentru art. 25 Legea 82/1991: 5 ani de la 1 iulie a anului următor celui încheierii exercițiului financiar, dacă se aplică. Aplicația setează pentru postări noi un reper implicit din anul calendaristic de postare, fără a scurta un termen existent; exercițiul financiar real și excepțiile trebuie validate. Datele istorice nu sunt rescrise. Nu există ștergere automată; operațiunile se fac autorizat după backup/export, revizuirea retenției și legal hold-urilor, cu jurnal de dovadă.

Procedură de exercitare drepturi: canal, verificare identitate proporțională, registru cerere, căutare/export/rectificare, limitare sau refuz motivat, termen legal, verificare și răspuns. Auditul imuabil nu elimină obligațiile GDPR; revizuiește tehnic și juridic păstrarea logurilor, inclusiv ștergerea/anonymizarea când este legal necesară. La incident, păstrează dovezile în siguranță, informează operatorul fără întârziere și aplică termenele legale relevante.
