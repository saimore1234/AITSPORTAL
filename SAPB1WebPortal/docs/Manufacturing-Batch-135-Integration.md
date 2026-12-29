# Manufacturing sheets and Batch 135

## Current implementation

PPC Job Cards now have a Manufacturing Sheets tab with Batch Sheet and Distillation Sheet views. These reuse the existing work-order sheet editors, revisions, permissions and approval workflow. Sheets are shared by the work order and its operations. They should not be recreated for each operation.

Connected Job Cards now open Manufacturing Sheets using a separate portal-owned, company-scoped store keyed to the verified connected Work Order. Batch and distillation forms are shared with PPC. Multiple sheets and immutable version history are supported. Sheet saves do not post stock or release production.

## Sunil's requirements

| Requirement | Existing implementation and verification |
| --- | --- |
| 1. Sign-offs | Batch135Quality has operator, supervisor and QA signatures, password re-entry and snapshot checks. Verify roles and stale-signature handling. |
| 2. Deviations and CAPA | Batch135Quality contains deviation decisions, root cause and CAPA. Test approval and closure permissions. |
| 3. Olfactory | Batch135Quality includes evaluation and panel approval. Validate reference sample and approval rules. |
| 4. Tanks | Batch135Plant includes tanks, movement and balance records. Test concurrent transfers and capacity. |
| 5. Downtime | Batch135Quality includes classification, root cause and CAPA. Verify closure evidence. |
| 6. Handover | Batch135Quality and Plant include handover and interval alerts. Test shift boundaries and overdue readings. |
| 7. Seven PDFs | Plant has a source-page register. A qualified reviewer must compare every field and revision with the original seven PDFs. Verification remains outstanding. |
| 8. Costing | Plant calculates an estimate from PPC usage and rates, with manual utilities and credits. Reconcile against actual approved rates and missing inputs. |
| 9. Reports | Plant exposes BMR, DPR, Factory and Target vs Actual views and exports. Reconcile with source records. |
| 10. Release | The demonstration release endpoint always returns releaseAllowed false. Production release integration and authorization need implementation and validation. |
| 11. Portal flow | Existing PPC BOM, work order and job card services support a portal flow. Run the complete flow in a test company. |
| 12. Browser tests | Authenticated desktop and mobile testing remains required. |
| 13. Fixes | Track findings and rerun affected scenarios before acceptance. |

## Connecting the default manufacturing list

1. Define a durable company-scoped mapping between connected Work Order and Job Card names and portal records. Never cast a connected name to a PPC ID.
2. Extend the sheet service with a validated connected-work-order reference or an explicit mapping to a portal work order. Verify company ownership and permissions on every request.
3. Reuse the sheet forms and approval controls. Preserve revisions and audit records, enforce concurrency and separate approvers, and prevent duplicate sheets.
4. Link Job Cards to the shared work-order sheet. Keep operation readings linked to the specific Job Card and include the sheet and reading snapshots in release checks.
5. Validate source PDFs, inventory movements, signed records, costing and release blockers in an isolated test company before enabling production writes.

Batch 135 plant features are currently a portal demonstration. The historical example is gated by TEST-AITS-135. It does not release production or post external stock entries.

## Connected sheet deployment

Apply `backend/SAPB1.Api/db/ConnectedManufacturingSheets.sql` to the **portal database** after backup and review. Restart the API with the updated build. Configure the connection company and Manufacturing read permission. Users need PPC work-order Create/Edit permissions for sheet creation and editing, and Approve for approval. A different user must approve. Verify on a test Work Order before use.
