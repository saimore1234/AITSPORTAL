# Batch 135 — quality and plant records: progress, evidence, gaps

Owner of this document: Claude (quality/plant area). Codex owns cross-order traceability (`Batch135TraceController`, `Batch135Trace.tsx`, `Batch135Tests`/`Batch135TraceTests`), `Batch135.tsx`, and `B135Ledger.cs`; none of those were edited in this pass.
Scope: SapB1Portal_ServiceDemo only. SAP posting, ERPNext posting, production release, WhatsApp and email are off. Nothing is committed or pushed. Existing QC records and all Unverified handwritten values were left as they are.

## What is implemented (files I own)
| Requirement | Implementation |
|---|---|
| 1 e-sign-off | `Batch135QualityController` signoffs: operator, then a different supervisor per job card, then QA for the order. Password re-entered each time (lockout reused from login). SHA-256 snapshot of covered records; signature shows Stale after later changes. Only the signer revokes; revoking an operator cascades to that card's supervisor and QA. |
| 2 deviations and CAPA | type, severity, optional limit and limit source (no limits are approved, none invented), QA decision by a different person, root cause + CAPA mandatory for Major/Critical, closure by a person other than the raiser, SOP-revision flag. |
| 3 olfactory | evaluation, panel approval by a different person, Fail/Hold cannot be approved, freeze only when panel-approved, linked QC approved and no open/rejected deviation. |
| 4 intermediate tanks | add tank (kind, optional capacity), capacity enforced, switch off only at zero book balance, tank selector in the UI. ST-17 ledger/mixing logic (Codex `B135Ledger`) unchanged. |
| 5 downtime | classifies existing job card downtime logs; root cause + CAPA for mechanical, process, RM quality, utility, manpower; closure with an effectiveness note by a different person. |
| 6 shift handover and missed intervals | `handover` (A/B/C/General): server captures cards, missed intervals, open deviations, unclassified downtime, open CAPA, pending QC and tank balances; incoming person must differ and acknowledge; one open handover at a time. `intervals/{order}` now carries card status and an `alert` flag: only a running (InProgress) card alerts, when its current-version reading is overdue or none exists since it started. `GET alerts` lists company-wide missed intervals, deviations awaiting QA and unacknowledged handovers. The Plant tab shows an in-app banner (refreshes every 60 s and on tab change). Nothing is sent externally. |
| 7 logsheets vs PDFs | page-to-field table in `docs/manufacturing/batch135/logsheet-coverage.md`. New templates: DS-RUN-HEADER, DS-SUMMARY, COLUMN-BALANCE, BATCH39-HEADER, BATCH39-CHECKLIST (13 items); new versions: DS-FRACTION v2 (fraction no), BATCH39-SUMMARY v2 (acid value, remarks). `e2e/b135/seed-templates2.mjs` (idempotent). |
| 8 costing | uses the existing PPC `MaterialService`/`CostEngine`; adds manual materials/labour/equipment/overhead allocation only when PPC has no actual, utilities and credits as manual lines, released kg, hours by class, recorded loss kg, missing-rate list, no per-kg until everything is present. Verified end to end (below). |
| 9 reports | DPR (breakdowns now with class, root cause, CAPA), Factory report (downtime by equipment and class; last day of the range now included), Target vs Actual with weekly columns. Verified with seeded data (below). Excel/CSV export is Codex's `Batch135Excel`/CSV in the Reports tab. |
| 10 release blockers and permissions | release stays blocked in the demo; the list now covers QC, unverified scan pages, mass balance, open deviations, e-signatures, QA signature, olfactory approval, downtime classification/CAPA, unacknowledged handover, missed intervals. A reflection test asserts every POST in both controllers carries `RequirePermission("PPC.Edit")` and the base requires `PPC.View` + `[Authorize]`. |
| 11 portal-only BOM -> new Work Order -> Job Card | tested with Codex's `demo-orders` endpoint from API and browser (below). |
| 12 browser tests | authenticated Edge runs at 1366, 1024, 390 and 360 wide. |

Database: `db/Batch135Quality.sql` (+ rollback): PpcB135Signoff, PpcB135Deviation, PpcB135Olfactory, PpcB135DowntimeClass, PpcB135Handover, tank Kind/CapacityKg/Active.

## Test evidence (this pass)
- xUnit, targeted: 21/21 (`Batch135QualityTests` 2, `Batch135PlantTests`, `B135LedgerTests`, Codex `Batch135Tests`/permission/trace tests, both `CompanyDraftReadIsIsolated`). Two-person paths use usernames QUnitA/B/C with a stub admin service; rows are removed afterwards. Set `AITS_BATCH135_TEST` to the demo-DB connection string only.
- `e2e/b135/quality.mjs`: 63/63 on a disposable order from the portal-only workflow: sign-off refusals and password check, deviation/olfactory/downtime/handover rules, tank capacity/duplicate/negative/proportional mixing, missed-interval alert logic (draft no, running 3 h without reading yes, paused no), all release blockers present, costing with utilities 2 x 100, credit 1 x 50, materials 10 x 10 -> total 250, perKg null while equipment/labour/overhead rates are missing, released kg 100.
- `e2e/b135/reports.mjs`: 13/13 on tagged rows: target 10000 vs 7700 actual (reversed receipt excluded), 77 %, weekly split [4000/3000, 0/0, 6000/4000, 0/700], unplanned item listed, factory production and loss, last-day inclusion, DPR breakdowns with class/root cause, DPR new/completed batch with received kg, 92-day limit.
- `e2e/b135/plant.mjs` 38/38. `ui2.mjs` all tabs at four widths (no overflow, no console issues). `ui3.mjs`: Preview BOM -> create draft + 12 cards -> sign-off lists 12 cards -> raise deviation -> hand over -> banner shows waiting handover -> tank selector, desktop and mobile, all PASS. `ui.mjs` QC with attachment and download PASS. `tsc -b` and `vite build` clean.
- Disposable orders and tagged rows created by the scripts were removed by guarded SQL (only erp.test-created drafts); two original work orders and the QC log rows remain.
- Servers: my API port 5131 (scratchpad build), my Vite port 5441; Codex's 5445/5135 untouched.

## Fixes made while testing
- Sign-off transaction used the connection outside its transaction (fixed); several handover/alert SQL literals lost their quotes (fixed, covered by the tests).
- DPR note wrongly called the layout F-PR-08 (that is the in-process intimation book); corrected. Factory movement date range excluded the final day (fixed).
- Missed-interval status flagged cards that were not running; now only running cards alert.
- Alert banner did not refresh after an action; now refreshes on tab change and every 60 s.

## Remaining gaps
- Positive two-person flows (supervisor, QA, panel, acknowledgement) are exercised by xUnit but not in the browser: only one test login exists and a second account was refused earlier.
- No approved process limits, calibration chart (ST-17/DT-07 kg per cm), or interval policy exist, so deviations are manual, level-to-mass is never derived, and intervals use the configured template minutes only.
- Interval templates map to cards by the pilot operation sequence (6, 9-10, 7/11/12); other products need BOM operation configuration (Codex-owned note).
- Costing excludes downtime and idle time (engine counts closed work time only); utilities are manual allocations; no cost policy for cleaning/idle.
- Material movement parts of the Factory report depend on posted PPC movements and were not seeded in the test; opening/closing balances and purchases (SAP in the source workbook) are not recomputed.
- Handwriting transcription still needs a human verifier; production acceptance not done.
