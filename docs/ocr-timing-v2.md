# OCR timing v2 (draft, partial PR A)
Baseline: 6be517e031e9ba11ebe13c2f930db7513cce444d.

One existing flag, OCR_TIMING_LOGS, is off by default. off/0/unset disable new timing events; shadow/on/1 enable numeric diagnostics without changing recognition or review. Invalid input falls back to off and emits a fixed diagnostic once per process. Existing ocr_timing fields retain their meaning. The existing Compose file passes the flag only to the OCR process. For backend timing, the operator must pass the same flag to the web process using a private deployment override. Rollback: unset or set off in both processes, recreate as needed.

New schemaVersion 2 events:
- ocr_timing_v2: bodyReadMs, decodeMs, lockWaitProxyMs (lock only, NOT application or HTTP queue), preprocessMs (crop, resize, padding and pixel conversion), predictionCalls, predictionMs, recognitionMs, requestMs (after header validation through response), fixed outcome. Missing stages were not reached/completed. Legacy ocr_timing remains unchanged.
- ocr_health_timing: Python health response duration.
- ocr_stage_timing: finite stage and elapsedMs, calls. ClientRecognize includes HTTP and conversion; Parser includes ranking parses; SupplierGeometry includes history selection and application. RotationAttempt includes temporary-file cleanup. Durations overlap; do not sum them.
- ocr_orientation_timing: rotationAttempts, rotationRankWins (strict improvements), rotationSelected (0/1), elapsedMs.
- ocr_timing_configuration: fixed invalid-mode diagnostic.

Only numeric metrics and fixed categories in new events; no document content, identifiers, financial values or paths. No changes to API, OCR selection, Finance, ANAF, UI or storage.

Added synthetic Python and .NET parity tests. Full execution, overhead, cold/warm latency, accuracy, CPU and peak memory: N/M until CI/private benchmark. No production improvement claim. Full textual-learning, app queue and extractor-level instrumentation require owner approval to extend the explicitly permitted code scope (OcrTextLearning is read-filter only; LocalDocumentExtractor and deployment config are excluded). Keep draft, no merge, no activation or PR B until instrumentation is approved and validated.
