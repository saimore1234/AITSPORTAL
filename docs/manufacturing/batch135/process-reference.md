# Batch 135 — process and system reference (reference quantities, NOT actuals)

Sources (C:\Users\mores\OneDrive\Desktop\Aquila): the Stb Aldehyde process-flow JPEG, SystemObjective.docx, ListOf SOP.docx, Production Plan - Target vs Actual - Jan 2026.xlsx, Production Planning & RM Req. for Jan 2026.xlsx (F-PR-35).
Nothing below is an approved specification. Every figure is a printed or planned reference value.

## Stb Aldehyde process flow (diagram)
| Step | Equipment | Reference in / out | Time cycle |
|---|---|---|---|
| EMCA + acetophenone mix | DT-02 (10 KL) | EMCA 3500 kg, acetophenone F/R-P 2500 kg (RMST 1/2/3, RMST 09) | 3–4 h |
| Reaction | GLR-03 (12.5 KL MSGL) | sodium ethoxide 1860 kg from silo | 20–21 h |
| Reducer recovery and washing | GLR-08 | soft water 3500, soda + salt water 2500; out: recovered reducer 1100 (ST-04), effluent 8000 (ST-02 to ETP) | 16–18 h |
| Batch storage | ST-17 (6 KL HDPE) | batch weight 4750 | |
| Moisture separator | MS-03 | in 4750; out H2O+LF 350 (ST-06, discard); bottom 4050 (Rec-11 / DS-8 feed) | |
| Distillation | DS-08 (5 KL) | residue 160 (barrel, discard), V.loss 80; to Rec-12 (DT-04 CII storage) 3810 | |
| CII pot | 1 KL | 40 to ST-06 as CI | |
| Column | CDC C-09 | RI 452 to ST-05 (recycle Rec-11 / DS-5) | |
| Column | CDC C-10 | Pure 2900 (Rec 9/10 to FGST 1/2), RII 350 (recycle Rec-11 / DS-5), V.loss 68 | |
| RI and RIII distillation | DS-05 (1.4 KL, 24 h) | in 842; residue 30, RI 50, RII 152 (recycle DS-5), pure 600 (local), V.loss 10 | |

Reconciliation notes (do not resolve by choosing a side):
- Diagram batch weight 4750 kg; F-PR-39 handwritten level calculation gives 4823 kg (174 cm x 27.72). The printed DT-7 factor is 33.8 kg/cm. All three stay as references; none is an actual.
- Pure 2900 kg on the diagram equals the 2900 kg reference quantity inherited by the demo work order and job cards.
- Sodium ethoxide 1860 kg (F-PR-39, F-PR-35 consumption plan, diagram) vs 1800 kg (Factory Report (Software)).
- Diagram recycle destinations (Rec-11 / DS-5) correspond to recycle rows in the mass balance, which must name a receiving work order.

## Planning formats
- Target vs Actual: items x (month target, month actual) plus four weekly pairs: W1 1–7, W2 8–15, W3 16–23, W4 24–month end. Implemented in GET /api/ppc/b135/reports/target and the Reports tab (weekly columns, CSV/Excel).
- F-PR-35 RM Requirement to Purchase and the consumption-plan sheets (opening, order in process, daily plan, closing, requirement; Stb Ald plans 1860 kg NaOEt on alternate days) belong to the existing PPC planning/MRP module and are not duplicated.

## SystemObjective / SOP coverage for Batch 135
| Requirement | Where it lives now | Gap |
|---|---|---|
| BMR control (SOP-11) | Batch135 tab, BMR section (materials, operations, readings, QC, balance, tank, audit, sign-off lines), print/PDF | Sign-off lines are blank, no electronic signatures |
| GIP register | ST-17 ledger and mass balance are the GIP view | Other intermediate tanks (Rec-09/10/11/12, ST-05/06) not modelled as tanks |
| Equipment utilisation (run, cleaning, idle) | PPC job-card time logs (Work/Downtime) feed costing and DPR | Cleaning/idle not distinguished |
| Downtime classes with RCA/CAPA | PPC downtime logs | Class list and RCA/CAPA fields not added |
| Deviation types (temperature, pressure, time, yield, sensory) | not implemented | Needs approved limits first; none exist |
| Olfactory evaluation / fraction freezing (SOP-21) | not implemented | Fraction readings exist in DS-FRACTION template; panel approval record missing |
| Yield norms, variance tolerance | mass-balance closure tolerance is a per-closure setting (default 2 %) | Tolerance policy not approved |
