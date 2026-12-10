# Implementare / Deployment

## Local / DEV

`compose.yaml` is a local evaluation setup bound to loopback. It uses PostgreSQL, private local files and ClamAV. It sets Development mode to allow local HTTP. Do not expose this Compose configuration publicly or use its local generated admin email/password in production. Docker image build executes tests and stops on failure.

Node 22 builds the frontend. .NET 10 builds/publishes the backend. Runtime image uses the official `10.0-noble` Ubuntu variant and installs Poppler and DejaVu Unicode fonts. Scanned images use the internal PaddleOCR PP-OCRv6 service; legacy Tesseract packages may remain for compatibility but do not participate in active recognition. Image tags are mutable: pin approved digests in the release pipeline. Development setup uses reviewed versioned migrations; Production uses a separate privileged --migrate job. Do not point `--init` at an existing unrelated database.

## Control de schemă / Schema integrity gate — P0 DB-01

**Release 14:** schema nouă și actualizările legacy sunt bazate pe SQL **explicit și versionat** (fișierele `server/Migrations/`), cu SHA-256 fixat, tranzacție și lock advisory PostgreSQL. Nu se extrage DDL cu regex și nu se rulează `EnsureCreated` în migrator. VerifyModel controlează structura fizică; baza cu release 13 nu este modificată în tăcere.

**Release 15:** migrare aditivă, tranzacțională, cu trei coloane nullable pentru aprobatorul implicit Finance, aprobatorul fiecărui bon și identitatea aprobării. Păstrează deciziile și deconturile istorice; aprobările anterioare cu un singur manager rămân valabile conform planului vechi. Verificarea read-only a startup-ului impune release 15. Faceți backup înainte de migrare; nu porniți imaginea release 14 pe o bază release 15.

**Development:** `--init` / `--bootstrap` pot aplica schema locală, pentru compatibilitatea Docker Compose. **Production:** rulați separat `--migrate` într-un job one-shot, cu identitate PostgreSQL de migrare și backup înainte, apoi `--bootstrap` cu contul runtime numai după succes; startup-ul aplicației face doar verificarea read-only a release-ului 15. `--init` este refuzat în Production.

Rehearsal-ul trebuie executat pe **copii restaurate ale tuturor versiunilor istorice efectiv folosite**, inclusiv baza release 13, cu dovezi de păstrare a rândurilor financiare, checks, FK, indecși și triggere. Scriptul de upgrade 013 este aditiv și nu reprezintă o permisiune pentru downgrade-uri distructive.

Procedura completă, exemplele de `docker run --migrate`, rolurile DB și gate-ul auditabil: [P0 release runbook](P0_RELEASE_RUNBOOK.md).

## Actualizarea unei instalări existente / Existing installation upgrade

### Windows: verificarea scripturilor Docker

Dacă instalarea dependențelor OCR se oprește imediat cu exit code 2, verifică mai întâi liniile anterioare din log. Git for Windows poate converti scripturile Bash în CRLF în checkout-uri vechi; Bash poate raporta `set: pipefail: invalid option name`. Repository-ul fixează LF pentru scripturile `.sh` și Dockerfile-uri; build-ul elimină și eventualele CR de la sfârșitul liniilor din copia temporară a installerului. Nu schimbă lista de pachete sau verificarea semnăturilor.

```powershell
git ls-files --eol -- deploy/install-image-dependencies.sh
docker compose --progress plain --profile setup build ocr
```

Dacă există altă eroare, păstrează logul complet al etapei de build. Nu șterge volumele Docker și nu reseta baza de date pentru o eroare de instalare a dependențelor.


Pentru Development local se menține comanda `docker compose --profile setup run --rm init`; **NU** o utilizați pentru Production. În Production realizați întâi snapshot coordonat DB+S3+chei, izolați/descărcați workerii, testați migratorul pe copia restaurată, apoi aplicați aceeași imagine OCI prin digest și execuția explicită `--migrate`.

Nu ștergeți volume/tabele pentru a forța instalarea și nu rulați downgrade SQL distructiv. Pentru rollback, promovați digestul anterior al aplicației pe schema compatibilă sau urmați recuperarea coordonată aprobată din runbook.

## Configurație PROD / Production configuration

Separate environment, database and bucket for DEV, UAT and PROD. Production source refuses SQLite and refuses unconfigured private S3 storage. Configure:

- `ASPNETCORE_ENVIRONMENT=Production`
- `Database__Provider=Postgres`, `ConnectionStrings__Database` with PostgreSQL TLS required and a dedicated restricted application role.
- `Data__Directory` durable shared directory for data-protection keys; protect and encrypt keys with an approved key-management provider. Current source only persists them to disk.
- `Storage__Provider=S3`, `Storage__Endpoint`, `Storage__Bucket`, `Storage__AccessKey`, `Storage__SecretKey`; bucket must be private, encrypted, versioned and subject to retention policy. Prefer workload identity and change the source registration if eliminating long-lived access keys.
- `Scanner__Host`, `Scanner__Port=3310` on a private service network; upload limits must also be configured at the ingress. Defaults are 25 MB/file and 200 MB/report; dated upload policy may lower/raise them up to the server cap of 100 MB/file and 1,000 MB/report.
- `Ocr__Enabled=true`, `Ocr__ServiceUrl=http://ocr:8750` (replace with the actual private service origin), `Ocr__Languages=ro+en`, `Ocr__MaxPages=50`; `Ocr__PdfInfo`, `Ocr__PdfRenderer`, `Ocr__HeicConverter` may override conversion executable paths. Poppler and libheif are installed in the image. Never publish the OCR port or its `/ocr` and `/health` endpoints to the public internet. The offline production preflight rejects missing, public, loopback and credential-bearing OCR origins; its private-name/IP check is not proof of actual DNS or network isolation. Verify routing and model warm-up in isolated UAT. See [OCR setup and acceptance](../ocr/README.md).
- SMTP TLS configuration via `Smtp__Host`, `Smtp__Port=587`, `Smtp__From`, `Smtp__Username`, `Smtp__Password`.
- `Session__Minutes=30` controls idle timeout; activity refreshes the server session. `Application__BaseUrl` must use the real HTTPS origin for recovery links.
- `ReverseProxy__KnownProxies` is **required** in Production: a comma-separated list of literal IP addresses of the ingress reverse proxies immediately in front of the app (for example `10.2.3.4,10.2.3.5`). Only those peers may supply `X-Forwarded-For` and `X-Forwarded-Proto`; the application accepts one forwarded hop. Configure the actual ingress to strip untrusted client-supplied forwarded headers and test HTTPS redirection and true client IP. Never use `*` or arbitrary public ranges.
- `DECONT_FONT_DIRECTORY` if the DejaVu font folder differs from `/usr/share/fonts/truetype/dejavu`.

Use a managed HTTPS ingress terminating TLS, enforce HSTS and trusted forwarded headers, serve frontend and API on the same origin, and restrict egress/ingress. There is no included production ingress or certificate setup. Do not enable cross-origin cookie access as a shortcut.

## Legal publication (before commercial use)

See [legal deployment and approval](legal/README.md) and [commercial release gate](legal/RELEASE-GATE.md). Configure and approve the installation-specific public legal profile, archive the exact version and SHA-256, and set `Legal__RequireApprovedProfile=true` for a commercial installation. It is intentionally opt-in to avoid blocking existing development installations; enabling it rejects startup with an incomplete or changed profile. Never use public legal fields for credentials or private data. Acknowledgment is notice-only, not contract signature or GDPR consent.

## Release gates

1. Restore/compile source and pass all .NET tests; remediate package/security issues using approved versions.
2. Run the reviewed numbered SQL migration through --migrate using a separate DDL identity; rehearse historical upgrades and application-image rollback on restored databases.
3. Exercise login/password change/reset/disable/logout, CSRF and cross-user authorization through the browser and real HTTP endpoints.
4. Test scanner unavailable/infected/clean flows, OCR and PDF generation with actual documents including diacritics, long content and multiple pages.
5. Finance approves dated account, tax, FX and ERP settings; compare XLSX values against company-approved expected files. Audit all overrides.
6. Test partial/multiple card allocations, settlement rounding, mismatch resolution and reapproval after a personal reimbursement increase.
7. Verify server logs, job failures, metrics, traces and alerts. `/health/live` and `/health/ready` exist; readiness currently checks the database only, not scanner/storage/SMTP.
8. Configure PostgreSQL WAL archiving/PITR, private versioned object backups and protected Data Protection key-ring backups. Run deploy/restore_drill.py --verify-existing on isolated recovered infrastructure with business-approved RPO/RTO and JSON evidence.
9. Verify scoped reporting/audit exports, accessibility, browser/mobile compatibility, performance and recovery.
10. Execute the P0 runbook on isolated HTTPS Production-mode UAT, including trusted-proxy spoof tests, common ingress rate limits, real scanner/OCR/SMTP, restarts, same-image-digest promotion and rollback; obtain separate Finance/Security/Operations sign-off.

## Retention and integrity

New posting records the advisory minimum of 1 July in the sixth year after the posting calendar year, preserving any later deadline, in line with the default calendar-year interpretation of Article 25 of Law 82/1991. The actual financial year-end, special rules and historical deadlines must be reviewed by Finance/Privacy; historical rows are not rewritten. No business endpoint physically deletes originals. Archived lines/documents remain in the database and report packs include clean original files plus their SHA-256 manifest. Legal hold can be recorded by Finance with a reason. There is no automatic deletion job.

Audit/snapshots/decisions/reviews are protected from updates/deletes through EF SaveChanges; there are no business endpoints to modify them. Bootstrap also installs database triggers for immutable audit, snapshots, decisions, reviews and comments. Keep migration/trigger-owner privileges separate from the production runtime DB role. Export rows and the actual generated XLSX are retained with distinct hashes. Voiding an unposted export requires Finance + FinanceReopen and a reason; a posted batch can be marked Reversed only with Finance + FinanceReopen, reason and an external ERP reversal reference. Its original file/rows/reference remain retained; the report requires fresh approval before a new export. The ERP reversal itself is performed externally.

## Verificare CI / CI verification

See STATUS.md for the verified run, commit, test counts and browser evidence. Every release must rerun the SQLite/PostgreSQL suite, browser workflows and container startup. Include company ERP golden files and actual-document acceptance in UAT.

## Serviciul extern CUI / External supplier service

Set `SupplierValidation__Provider=ANAF` to enable the official synchronous ANAF v9 service (the local Development compose defaults to this provider; production must explicitly enable it). `Disabled` disables the lookup. The official endpoint is `https://webservicesp.anaf.ro/api/PlatitorTvaRest/v9/tva`. The user must click the optional external check; only the numeric tax ID and receipt date are sent in the documented JSON array, without receipt images, amounts, or API keys. The service reports identity, VAT registration, cash accounting, inactivity, split VAT and RO e-Factura independently. Missing flags remain unknown. Not found, timeout, malformed responses and rate limits are not treated as invalid local IDs and do not block receipt entry. A result is audited and tied to the requested date; no automatic change to printed evidence or posting policy. ANAF permits 100 IDs per call and one request per second per client ([official v9 documentation](https://static.anaf.ro/static/10/Anaf/Informatii_R/Servicii_web/doc_WS_V9.txt)). This application sends one ID per click and limits calls per server process, with no automatic retries. Before enabling on multiple replicas sharing an egress IP, enforce the same aggregate limit at the egress gateway or use a single registry client.

For compatibility, an explicitly configured `SupplierValidation__Endpoint` matching the official URL selects native ANAF when the provider is unset. Other approved HTTPS endpoints still use the previous adapter contract with `SupplierValidation__Provider=Adapter` (or provider unset): POST `{country:"RO", cui, date:"yyyy-MM-dd"}`, boolean `valid`, optional `name`, and optional `SupplierValidation__ApiKey` as X-API-Key. The ANAF path never sends this key. No external service is contacted in CI; tests use synthetic responses. Finance can record manual verification with a reason.

#### ANAF v9 response compatibility

The request uses the official HTTPS POST endpoint and a buffered UTF-8 JSON array with `Content-Type: application/json`, `Accept: application/json`, and a known content length. Never replace the receipt date with today's date to get a positive result. Real v9 responses may omit the documented `cod`/`message` envelope. HTTP 404 can also accompany a structured registry `notFound` answer. Only a response containing empty `found` and exactly the requested numeric CUI in `notFound` is treated as a negative registry answer; an HTML 404, empty body, other ID, explicit incompatible error code, or contradictory data means unavailable, not invalid CUI. An HTTP 200 result must correlate with the requested ID and date. No redirect, fallback to unofficial providers, or automatic retry is performed. See the [official instructions](https://static.anaf.ro/static/10/Anaf/Informatii_R/Servicii_web/doc_WS_V9.txt) and [observed v9 response differences](https://anafpy.readthedocs.io/en/latest/anaf-reference/public/api/).
