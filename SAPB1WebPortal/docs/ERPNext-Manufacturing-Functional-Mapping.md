# ERPNext Manufacturing Functional Mapping

## Review status

**Development bench source located and inspected.** Repository field and method inventory is in [Installed DocType Inventory](Installed-DocType-Inventory.md). Effective development-site custom fields are in [Dev Site Custom Fields](Dev-Site-Custom-Fields.md). The detailed field-by-field behavioral equivalence and staging tests remain open. No manufacturing application code or business records were changed.

## Environment and evidence

- WSL Ubuntu-22.04 bench `/home/frappe/frappe-bench`. Windows view `\\wsl.localhost\Ubuntu-22.04\home\frappe\frappe-bench`.
- ERPNext **15.78.1**, commit `ceb17b6b614d64ad3369dec9f24e9747176b620a`.
- Frappe **15.81.0**, commit `1c9ae01384762d809e5a05662d999eda2adc6cb8`.
- Bench Python **3.10.12**, dev.local database server **10.6.23-MariaDB-0ubuntu0.22.04.1**. Read using bench version, Python --version and SELECT VERSION().
- The ERPNext checkout reported no changes. Frappe reported untracked frappe/.gitignore, frappe/license.txt and frappe/pyproject.toml. Preserve and inspect local changes when reproducing the environment.
- dev.local has `ppc_production_control` 1.7.0, India Compliance 15.22.0 and other apps. Custom hooks affect effective behavior.
- **Client site remains unverified.** The screenshot mentions 15.121.2 / 15.121.1 as possible client versions. These are not the observed development versions. Obtain authorized client version and source evidence before asserting parity with that site.
- Portal source inspected at `C:\AITSPORTAL\SAPB1WebPortal`. Backend uses ASP.NET Core, Dapper and SQL Server. Frontend uses React/TypeScript. The historical `docs/Manufacturing-ERPNext-Audit.md` predates the existing PPC mapper.

## Portal implementation inventory

Paths below are relative to `backend/SAPB1.Api/Services/Ppc` unless stated otherwise. Frontend pages live under `frontend/sap-b1-web/src/features/ppc/pages`. All ERPNext source columns remain pending until the installed checkout is reviewed.

| DocType | Portal counterpart / evidence | Status and next comparison |
|---|---|---|
| Item | SAP item reads in PpcSapData; PpcItems and master settings | Partial. Compare item defaults, UOM, tracking and company defaults. |
| BOM | Bom/BomService.CreateAsync, UpdateAsync, NewVersionAsync, SetDefaultAsync, CostAsync, ExplodeAsync; PpcBomEditor | Partial. Portal versions and costing exist. PpcErpMapper maps a subset; company and effective metadata require verification. |
| BOM Item | BomService line inputs, Scale and ExplodeAsync | Partial. Compare quantity basis, conversion, alternatives and scrap. |
| BOM Operation | BomService operation inputs and OperationMinutes | Partial. Compare time, rate, sequencing and operation child fields. |
| Operation | Masters/MasterDefinitions and MasterStore, routing services | Partial. Confirm ERPNext identity, defaults and routing mapping. |
| Workstation | PPC master and capacity/scheduling services | Partial. Compare calendars, rates, availability and ERPNext links. |
| Production Plan | ProductionPlanning.SaveAsync, SubmitAsync, ApproveAsync, HandOffAsync; PpcProductionPlan | Partial. Local planning and handoff exist. No verified ERPNext plan integration. |
| Production Plan Item | ProductionPlanning finished goods and subassembly calculations; PpcPlanStore | Partial. Compare sales-order references, planned quantities and generated order linkage. |
| Work Order | Execution/ExecutionService.PreviewAsync, CreateAsync, MoveAsync, GenerateCardsAsync; PpcWorkOrderDetail | Partial. Mapper pushes header and requires a mapped portal BOM. SAP BOMs are blocked. Compare submission, cancellation and actual transitions. |
| Work Order Item | ExecutionService material snapshots, amendments and readiness | Partial. Compare required/transferred/consumed quantity and warehouse semantics. |
| Work Order Operation | ExecutionService operation rows and readiness, scheduling services | Partial. Compare operation sequence, time and progress updates. |
| Job Card | ExecutionService.CreateCardAsync, MoveCardAsync, ReportCardAsync; JobCardCompletion.CompleteCardAsync | Partial. Local execution exists. No verified ERPNext Job Card sync. |
| Job Card Time Log | ExecutionService.TimeLogsAsync; JobCardExecution | Partial. Compare pause/resume, overlap, employee and completed quantities. |
| Stock Entry | Execution/MaterialTransfers, MaterialService, ManufacturingMethods and WorkOrderFinish | Partial. Portal movements are not proof of an ERPNext stock posting. Compare each purpose and reversal. |
| Stock Entry Detail | TransferLineInput and material movement lines | Partial. Compare batch/serial bundles, quantity, valuation and warehouse validation. |
| Material Request | JobCardExecution.CreateRequestAsync, SubmitRequestAsync, ApproveRequestAsync; PpcMaterialRequests | Partial. Local requests exist; compare ERPNext request type and source links. |
| Pick List | No confirmed matching PPC workflow in inspected inventory | Unverified. Check existing generic ERP module and installed source before adding anything. |
| Quality Inspection | Execution/QualityService.InspectAsync and template methods; PpcQualityPages | Partial. Compare reference document, readings, acceptance and submit rules. |
| Batch | Execution/BatchSelection, BatchGenealogy, B135Ledger | Partial. Compare ERPNext batch creation, expiry, and bundle handling. |
| Serial No | MaterialTransfers transfer input includes serial numbers | Partial. Verify serial master and transaction lifecycle. |
| Warehouse | PpcSapData, warehouse picker, ExecutionService.SetWarehousesAsync | Partial. SAP-backed reads exist. Compare company hierarchy and ERPNext warehouse links. |

## Integration findings

`PpcErpMapper.PushBom` and `PushWorkOrder` use `ErpSyncEngine`. The BOM mapping includes item, quantity, UOM, active/default flags, components and operations. It does not establish complete field parity. Work Order mapping sends production item, quantity, mapped BOM, warehouses, transfer settings and dates. It blocks SAP-sourced BOMs and cancelled orders. The mapper's source code delegates further behavior to ERPNext. These paths have not been tested against staging during this review.

The gateway, permissions and sync engine are in `Services/Erp`. Company mode and module flags gate operations. The existing PPC endpoints are `POST /api/ppc/erp/bom/{id}` and `POST /api/ppc/erp/work-orders/{id}`. Do not enable writes for AOPL. Reuse existing sync records, logs, retry and marker mechanisms. Verify company mapping and duplicate handling before enabling staging writes.

## Installed-source behavior

All 21 repository definitions, field flags, child links, permissions, adjacent controller methods and form-script references are indexed in [Installed DocType Inventory](Installed-DocType-Inventory.md). Source paths are relative to the bench. The effective custom fields from dev.local are indexed separately. Repository JSON alone cannot establish site behavior.

| Workflow | Installed source and observed behavior | Portal implication |
|---|---|---|
| BOM validation and cost | `manufacturing/doctype/bom/bom.py` L254 validate checks company, main item, currency, UOM, materials, operations and scrap, updates exploded items and stock quantities. L716 calculates operating + raw material − scrap cost. L305 manages default on submit. L309 clears active/default and checks links on cancel. | Portal costing and explosion exist. Compare quantity basis, currency, scrap and default behavior before treating results as equal. |
| Work Order | `manufacturing/doctype/work_order/work_order.py` L148 validates item/BOM, sales order, warehouse company, quantity and operation sequence. L1141 builds required items using BOM quantities and multi-level setting. L495 submit checks warehouses, updates linked quantities and creates Job Cards. L514 cancel validates cancellation and reverses linked status effects. | Use ERPNext's document lifecycle and generated rows. A portal release alone does not create a submitted Work Order. |
| Work Order actions | `work_order.js` L650 onward shows status actions on submitted orders. Start opens a Material Transfer for Manufacture Stock Entry when transfer is pending and applicable. Finish opens Manufacture when eligible. Material Consumption depends on manufacturing settings and quantities. | Gate actions on actual remote status and settings. A Start click is not a stock posting. |
| Job Card | `manufacturing/doctype/job_card/job_card.py` L140 validates logs, operation and sequence. L676 validates transfer and updates the Work Order on submit. L682 updates linked quantities on cancel. L768 computes operation progress and validates production quantity. | Preserve remote time logs and quantity updates. Avoid independently incrementing Work Order totals. |
| Job Card actions | `job_card.js` L280–360 provides Start Job, Resume Job, Pause Job and Complete Job based on timer/status; completion may prompt for quantity. Calls create time logs. | Compare existing PPC timer and completion behavior against these conditions. |
| Stock Entry | `stock/doctype/stock_entry/stock_entry.py` L195 validates purpose, item, UOM, warehouses, work order, BOM, batches, inspection and quantities. L244 submit updates stock ledger, linked orders and GL entries. L267 cancel reverses through stock-ledger and GL processing. | Use standard Stock Entry APIs and submit/cancel. Never write balances or ledger rows directly. |
| Production Plan | `manufacturing/doctype/production_plan/production_plan.py` L111 validates references, planned quantities, UOM and sales orders. L552 submit updates bin quantities and sales orders. L556 cancel deletes draft Work Orders and updates linked quantities. `production_plan.js` L88 onward gates Create Work Order / Subcontract PO and Material Request on submitted plan, status and eligible rows. | Match plan state and link semantics; existing portal handoff is a separate workflow. |
| Framework | `frappe/model/document.py` L376–380 save, L684 workflow validation, L847 concurrency check, L1095 submit, L1100 cancel, L1120 pre-save methods, L1168 post-save methods. `frappe/model/docstatus.py` and `workflow.py` L99, L166 govern status and configured transitions. | Use supported document operations and permissions. Do not simulate successful submission locally. |

### Custom manufacturing hooks

The installed `ppc_production_control/hooks.py` adds Production Plan and Sales Order client scripts and document events for Item, Sales Order, Production Plan, Work Order and Job Card. Its `events.py` L16 queues draft Work Order creation when enabled, L37 copies machine preferences, L68 guards duplicate plan Work Orders and applies machine preferences, L94 tags Job Cards with their plan, and L103–137 captures or protects scheduling baselines and queues refreshes. Review these hooks alongside standard controllers. Other installed apps can add further hooks.

## Workflow comparison and acceptance

| Capability | Portal evidence | Verification required |
|---|---|---|
| BOM create, version, activate, default | BomService methods | Compare actual required fields, status transitions and default uniqueness. |
| Multi-level explosion | ExplodeAsync and Scale | Test nested BOMs, quantity factors, circular references and disabled BOMs. Compare results with staging. |
| Costing | CostAsync and ManufacturingMethods | Compare rate sources, operation time, scrap, rounding and actual cost. |
| Plan from sales orders | ProductionPlanning.SalesOrdersAsync, FinishedGoodsAsync | Compare open demand, reservations, subassemblies and projected stock. |
| Material requirements | ProductionPlanning.RawMaterialsAsync, SubAssembliesAsync | Compare multi-level quantities, warehouse and available/projected quantity. |
| Work Order submission | ExecutionService.MoveAsync, GenerateCardsAsync | Verify ERPNext submit side effects, operation cards and restrictions. |
| Job Card time and completion | MoveCardAsync, CompleteCardAsync, TimeLogsAsync | Check time logs, partial completion, loss and related order totals. |
| Material transfer | MaterialTransfers.TransferAsync, ReverseTransferAsync | Verify staging Stock Entry, source/target, serial/batch, partials and reversal. |
| Consumption and manufacture | MaterialService, ManufacturingMethods, WorkOrderFinish | Compare backflush, process loss, scrap, FG receipt and ledger effects. |
| Quality | QualityService.InspectAsync | Verify inspection references, acceptance and blocked transitions. |
| Finish and cancel | WorkOrderFinish and WorkOrderClosure | Compare allowed actions by docstatus, linked entries, cancellation and amendment. |
| Duplicate and retry | ErpSyncEngine and PpcErpMapper | Test timeout, reconcile, retry and duplicate prevention without duplicate postings. |
| UI and links | Shared ERP document form and PPC pages | Compare installed tabs, actions, child columns and connections. |

## Phased implementation plan

1. Review the development source inventory and remaining behavioral differences. Confirm the intended client version and staging site identity before implementation. Complete any custom workflow and property-setter comparison.
2. Validate company and master mappings in staging. Decide stock authority and prevent simultaneous SAP and ERPNext posting for the same transaction.
3. Complete BOM mapping and lifecycle using standard ERPNext APIs. Compare multi-level and cost fixtures. Keep portal versions and SAP BOM reads intact.
4. Complete Production Plan and Work Order mapping, preserving links and using ERPNext-generated child rows where supported. Add status reconciliation and staging tests.
5. Integrate Job Cards and time logs. Verify partial completion and source Work Order progress.
6. Integrate manufacturing Stock Entries and Material Requests through ERPNext methods. Test batches, serials, partial transfers, consumption, loss, cancellation and retries. Never update stock ledger tables directly.
7. Complete Quality Inspection, relationships and shared forms. Compare actual installed buttons and status visibility.
8. Run automated tests plus isolated staging end-to-end and SAP regression tests. Record observed outcomes and unresolved differences before enabling any production configuration.

## Guardrails

No live AOPL writes, direct ERPNext database writes, stock balance edits, or fabricated success states. Preserve existing PPC functionality, SAP integration, sync history and document mappings. Treat an uncertain remote outcome as requiring reconciliation. Respect upstream licenses and retain notices when reusing source.

## Portal source index

Public method declarations found in the inspected files. These are portal methods, not ERPNext equivalents.

### `Bom/BomService.cs`

`GetAsync` (L312), `GetByIdAsync` (L321), `VersionsAsync` (L327), `ListAsync` (L333), `ForItemAsync` (L389), `ResolveAsync` (L413), `ExplodeAsync` (L453), `OperationMinutes` (L509), `OperationTimeFormula` (L517), `CostAsync` (L526), `CreateAsync` (L656), `UpdateAsync` (L679), `NewVersionAsync` (L694), `DuplicateAsync` (L710), `SetStatusAsync` (L749), `SetDefaultAsync` (L774), `DeleteAsync` (L785).

### `ProductionPlanning.cs`

`SalesLinesByOrderAsync` (L21), `SalesOrdersAsync` (L243), `FinishedGoodsAsync` (L296), `SubAssembliesAsync` (L475), `RawMaterialsAsync` (L573), `GetAsync` (L674), `SaveAsync` (L680), `SubmitAsync` (L694), `ApproveAsync` (L705), `HandOffAsync` (L722).

### `PpcPlanStore.cs`

`ListAsync` (L224), `CountByStatusAsync` (L235), `GetAsync` (L239), `CoverageAsync` (L319), `InsertAsync` (L322), `UpdateAsync` (L343), `SetStatusAsync` (L355), `DeleteDraftAsync` (L373), `RescheduleAsync` (L381), `PlannedBySalesLineAsync` (L392), `BarsAsync` (L403).

### `PpcErpMapper.cs`

.

### `Execution/ExecutionService.cs`

`GetAsync` (L419), `ListAsync` (L421), `ListAsync` (L424), `JobCardsAsync` (L446), `PlanLinesAsync` (L463), `RoutingOptionsAsync` (L497), `PreviewAsync` (L695), `BomOfAsync` (L736), `ReverseAsync` (L878), `CreateAsync` (L910), `UpdateAsync` (L912), `AssignWorkstationAsync` (L943), `MoveAsync` (L969), `DeleteAsync` (L1045), `JobCardAsync` (L1112), `CreateCardAsync` (L1114), `UpdateCardAsync` (L1117), `MoveCardAsync` (L1138), `GenerateCardsAsync` (L1185), `SetWarehousesAsync` (L1229), `DuplicateAsync` (L1256), `AmendMaterialAsync` (L1269), `AmendmentsAsync` (L1315), `ReadinessAsync` (L1322), `TimeLogsAsync` (L1363), `ReportCardAsync` (L1407), `ReportDirectAsync` (L1435).

### `Execution/JobCardExecution.cs`

`RequestsAsync` (L225), `RequestAsync` (L234), `RequirementsAsync` (L237), `CreateRequestAsync` (L298), `SubmitRequestAsync` (L364), `ApproveRequestAsync` (L373), `RejectRequestAsync` (L394), `CancelRequestAsync` (L405), `IsOwnAsync` (L416), `TransferAsync` (L425), `TransfersAsync` (L431), `MovementsAsync` (L433), `ReportsAsync` (L435), `DashboardAsync` (L442).

### `Execution/JobCardCompletion.cs`

`CompleteCardAsync` (L15).

### `Execution/MaterialTransfers.cs`

`TransferPlanAsync` (L93), `TransferAsync` (L122), `TransferAsync` (L278), `TransfersAsync` (L290), `ReverseTransferAsync` (L304), `SendToSapAsync` (L408), `CardTransfersAsync` (L441), `CardMovementsAsync` (L450).

### `Execution/MaterialService.cs`

`PostAsync` (L29), `ProgressAsync` (L220), `ViewAsync` (L250), `ListAsync` (L261), `AvailabilityAsync` (L276), `ReadinessAsync` (L307), `CostingAsync` (L345), `MoveAsync` (L412), `CardBalanceAsync` (L586), `ReverseAsync` (L600), `OutstandingAsync` (L623), `ReceiptsAsync` (L631), `ReceiptListAsync` (L634), `ReceiveAsync` (L650), `ReverseReceiptAsync` (L726).

### `Execution/ManufacturingMethods.cs`

`SaveSettingsAsync` (L41), `SemiFinishedAsync` (L105).

### `Execution/WorkOrderFinish.cs`

`FinishCheckAsync` (L42), `FinishAsync` (L49), `ConfigAsync` (L57), `SaveConfigAsync` (L60).

### `Execution/WorkOrderClosure.cs`

`ClosureReviewAsync` (L194), `ClosureReadinessAsync` (L196), `ClosureHistoryAsync` (L203), `ClosureSnapshotAsync` (L209), `ClosureApprovalsAsync` (L221), `RequestClosureAsync` (L522), `DecideClosureAsync` (L574), `CloseAsync` (L636), `ReopenAsync` (L707).

### `Execution/QualityService.cs`

`TemplatesAsync` (L137), `TemplateAsync` (L158), `CreateTemplateAsync` (L190), `UpdateTemplateAsync` (L204), `SetTemplateStatusAsync` (L216), `InspectionAsync` (L239), `InspectionsAsync` (L241), `InspectAsync` (L252), `LatestForOperationAsync` (L354).

## Existing mapper field review

| Portal input | Current outgoing field | Review needed |
|---|---|---|
| BOM item / quantity / UOM | item / quantity / uom | Verify item identity, UOM and company defaults in staging. |
| BOM status / default | is_active / is_default | Check submitted state and default uniqueness. |
| BOM lines | items with item_code, qty, uom, rate, source_warehouse | Check conversion factors, nested BOM links, alternatives and scrap. |
| BOM operations | operations with operation, workstation, time_in_mins, sequence_id, batch_size, hour_rate | Compare setup/run time basis and integer batch rounding. |
| Work order header | production_item, qty, bom_no | Requires mapped portal BOM name. Confirm company and source references. |
| Work order warehouses | fg_warehouse, wip_warehouse, source_warehouse | Verify company and warehouse identity. |
| Work order settings | use_multi_level_bom, skip_transfer, transfer_material_against | Verify installed field names and allowed values. |
| Work order dates | planned_start_date, expected_delivery_date | Verify installed fields and timezone handling. |

The mapper does not explicitly send a company field in these payloads. Verify how the installed site resolves company before enabling staging writes. A successful portal status is not proof of a submitted ERPNext document.

## Staging test cases to complete after source review

- BOM with one component, nested BOM, invalid cycle, disabled child, alternative component and scrap.
- Quantity scaling, UOM conversion, operation time and cost rounding against ERPNext.
- Plan with open and partially fulfilled sales orders, existing stock and multiple warehouses.
- Work Order draft, submit, partial transfer, partial manufacture, stop/resume and cancellation with linked documents.
- Job Card start, pause, resume, multiple employees, partial completion, loss and rejection.
- Transfer, consumption, manufacture, receipt and issue with batch/serial tracking where enabled.
- Failed quality inspection, permitted corrective actions and blocked completion.
- Network timeout after create, reconciliation, retry and duplicate prevention.
- Verify ERPNext stock ledger and source document totals through supported read APIs; verify SAP receives no duplicate posting.
- Compare desktop and mobile field visibility, child tables, actions, permissions and links for each installed DocType.
