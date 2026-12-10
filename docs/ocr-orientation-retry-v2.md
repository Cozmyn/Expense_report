# PR B (draft): orientation retry start gate

Base: 6be517e031e9ba11ebe13c2f930db7513cce444d + PR A timing patch. This is a staged, unaccepted proposal. PR A is not yet CI-verified. No activation or merge before both gates pass.

## Hypothesis and scope

A single candidate without an invoice key can score at most 13, below the legacy 15 threshold. Avoid some redundant retries when strong, independent evidence already exists. The only changed selection decision is whether to start the existing retry. The sequence 90, 270, 180, ranking formula, winning-page selection, coordinate transform, cancellation, and temporary-file cleanup remain legacy. No fields, engine, UI, DB, Finance, ANAF, or learning changes.

Conservative initial policy: never create additional retries; preserve legacy early exits even if their rank includes ambiguous fields. In Single mode only, a legacy retry may be suppressed with exactly one non-overlapping candidate, a healthy ImageOcr page, one clear positive document heading and no auxiliary/conflicting marker, at least five useful text lines, ten useful words, at least 80% of useful words at confidence >= .80, and usable total/date/fiscal-ID/type fields with geometric evidence and confidence >= .85. The ID must pass the existing Romanian CUI checksum. These thresholds are experimental, not calibrated; lower coverage on foreign/uncertain/multiple pages deliberately preserves legacy. Null/ambiguous field keys are not evidence; a missing number alone is not a reason to rotate. No financial field is marked Verified. This heuristic is not the PR C classifier.

## Single flag

`Ocr__OrientationRetryV2=off|shadow|on` (configuration key `Ocr:OrientationRetryV2`). Missing/empty/off = legacy. Invalid values fall back to off with one fixed numeric/category diagnostic per process; no input echoed. Shadow computes the pure decision from the existing parse, then follows legacy, including all actual calls and output. On may skip only an otherwise-triggered legacy retry. Set off to roll back. Deployment remains untouched; use the approved environment override only after review.

`ocr_orientation_v2` schemaVersion 1 records finite mode/reason, legacyRetry, v2Retry, rotationAttempts, rotationRankWins, rotationSelected, shadowWouldAvoidAttempts, completed (all integer counts/booleans). A shadow record with `shadowWouldAvoidAttempts > 0` and `rotationSelected = 1` is a possible lost improvement; inspect privately. Rank wins are not correctness. Incomplete/cancelled observations are excluded from avoided-attempt estimates. Do not equate requests to model predictions in Multiple mode. PR A provides timing diagnostics independently. No raw fields, text, file paths, values, identifiers or exception messages in new logs.

## Tests and gate

New xUnit coverage uses synthetic OCR line geometry, a checksum-valid leading-zero synthetic ID, fake rotator, and loopback HTTP stub, never real documents. It exercises strong/weak/ambiguous evidence, auxiliary markers, Single/Multiple, off/shadow/on, invalid flag, legacy rotation ordering and coordinate restoration, shadow loss detection, HTTP 408 failure, cancellation, and cleanup. The successful rotation test simulates recognition at a requested angle; it is not an actual rotated-image Paddle inference benchmark. HTTP 408 is a simulated failure response, not a real elapsed client timeout. Existing ToOriginal tests must remain green.

No local .NET SDK; new xUnit tests are written but not run. Verify full CI and byte-for-byte result parity before review. Private A/B/negative sets: same originals, same model, same CPU, same mode and environment; compare actual predictionCalls/rotationAttempts, warm/cold median/p95 and per-field exact match/coverage/precision, including truly rotated documents. Review all suppressed-but-winning cases; any accuracy/coverage regression blocks activation. Metrics N/M until that benchmark. No claim of improvement and no auto-merge.
