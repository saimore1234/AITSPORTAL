# Digital logsheet coverage against the seven scanned PDFs (30 pages)

Method: every page was viewed and its printed structure (headings, columns, header cells, checklist items, summary lines, signature cells) was compared with the active versioned templates (`GET /api/ppc/b135/templates`, seeded by `e2e/b135/seed-plant.mjs` and `seed-templates2.mjs`). This verifies **fields**, not handwritten values: all transcribed values stay Unverified in the source register and none is an actual. `e2e/b135/coverage.mjs` prints the page list and the active templates for re-checking.

| PDF (2026-12-23) | Page | Content | Digital template(s) |
|---|---|---|---|
| 18-06-44 | 1, 4 | F-PR-57 DS checklist (17 items, checked by, sign) | DS-CHECKLIST |
| 18-06-44 | 2 | F-PR-57 run header + fraction log, DS-04 | DS-RUN-HEADER, DS-FRACTION v2 |
| 18-06-44 | 3 | fraction log continuation, summary, mass balance | DS-FRACTION v2, DS-SUMMARY |
| 18-06-44 | 5 | run header + fractions, DS-05 | DS-RUN-HEADER, DS-FRACTION v2 |
| 18-06-44 | 6 | continuation, summary, balance | DS-FRACTION v2, DS-SUMMARY |
| 18-58-31 | 1 | DS checklist (unique Dist-01) | DS-CHECKLIST |
| 18-58-31 | 2-3 | Dist-01 DS-05 header, fractions, summary, balance | DS-RUN-HEADER, DS-FRACTION v2, DS-SUMMARY |
| 18-58-31 | 4-9 | second photographs of the 18-06-44 set | no new entries (flagged as repeats in the source register) |
| 18-52-36 | 1 | F-PR-39 header, 13-item checklist, raw materials, batch summary (incl. acid value) | BATCH39-HEADER, BATCH39-CHECKLIST, BATCH39-SUMMARY v2 |
| 18-52-36 | 2 | process steps with time, temperature, done by / checked by, sodium ethoxide charging rows | BATCHSHEET-39 |
| 18-52-36 | 3 | recovery, washing, batch weight, signatures | BATCH39-SUMMARY v2, BATCHSHEET-39 |
| 18-52-36 | 4, 5 | F-PR-08 in-process intimation, results | QC-INTIMATION (+ QC request workflow with attachment and approval) |
| 18-15-14 | 1-2 | FFE-03 hourly log, operators, material balance (batches 127/128, not 135) | FFE03-HOURLY, COLUMN-BALANCE |
| 19-00-19 | 1-2 | FFE-03 hourly log "134 + 135" | FFE03-HOURLY, COLUMN-BALANCE |
| 18-11-10 | 1-2 | C-09 / C-10 hourly log, operators, balance "135 + 136" | C0910-HOURLY, COLUMN-BALANCE |
| 18-11-10 | 3 | QC slip | QC-INTIMATION |
| 19-05-30 | 1-2 | repeats of 18-11-10 p1-2 | no new entries |
| 19-05-30 | 3 | different blurred QC slip | QC-INTIMATION |

Template changes made in this pass (new versions; older entries stay readable): DS-FRACTION v2 adds the fraction number printed on every row; BATCH39-SUMMARY v2 adds the printed Acid Value and a remarks line; new templates DS-RUN-HEADER, DS-SUMMARY, COLUMN-BALANCE, BATCH39-HEADER, BATCH39-CHECKLIST.

## Known remaining differences
- Printed proportional norms on F-PR-39 (for example 1860 +/- 10 kg, 25 +/- 10 C) are reference text; no approved specification has been entered, so nothing is range-checked or auto-flagged. Raising a deviation is manual.
- QC slips: shift of draw and the free-text context line are not separate fields; GC component lists are entered as result lines on the QC request.
- Sodium ethoxide charging rows record a "3+3+3+3 bags" breakdown that has no dedicated field (put it in the step remark).
- The F-PR-39 batch weight and the DT-07 / ST-17 level factor stay unresolved (handwritten 27.72 kg/cm vs printed 33.8 kg/cm); the template records the level span and how the weight was derived, but no factor.
- Interval reminders use the pilot mapping of operation sequence to template (6 FFE-03, 9-10 columns, 7/11/12 distillation); it must be replaced by BOM operation configuration for other products (Codex-owned area noted in the handoff).
- The scanned images themselves are not stored in the portal; only transcriptions with source file and page references.
