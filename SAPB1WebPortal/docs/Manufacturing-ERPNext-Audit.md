# Manufacturing + ERPNext audit (Phase 1)

Scope: what exists today, what is missing for the ITEM -> BOM -> PRODUCTION PLAN -> WORK ORDER -> JOB CARD -> MATERIAL -> QUALITY -> FG -> REPORTS workflow with ERPNext. Read from source on 2026-12-28; nothing was changed to produce this document.

## 1. Architecture today
- Backend: ASP.NET Core 8, Dapper, SQL Server. Frontend: React/TS/Vite/Tailwind (`frontend/sap-b1-web`). Portal DB `SapB1Portal_ServiceDemo`; SAP B1 data is read from the company database (AOPL = `Aquila`), SAP writes disabled (`SapWrites:Enabled=false`).
- Manufacturing is the PPC module: 24 `Ppc*Controller`/Batch135 controllers, `Services/Ppc/**` (about 12,600 lines in `Execution/` alone), 100+ `Ppc*` tables, 44 pages under `features/ppc`.
- Manufacturing in PPC is portal-only. Stock, items, warehouses and BOMs (SAP-sourced) are read from SAP (OITW, OWHS, OITT/ITT1). Material transfer and consumption are recorded as portal movements and are not posted anywhere.

## 2. Existing manufacturing functionality (PPC, SAP-based, portal-only)
BOM (portal and SAP-sourced), production plan, MRP, work orders (draft/release/finish/close), job cards with time logs and sequence, material transfer and consumption, store returns, scrap and rework, quality inspections and templates, FG receipts, costing, capacity and scheduling, dashboards and reports, Batch 135 process records. Release guard blocks the TEST-AITS-135 demo order by design.

## 3. Existing ERPNext integration
- `Services/Erp/*`: gateway (`Create`, `Update`, `Submit`, `Cancel`, `List`, `Get`), per-company site config with encrypted credentials, per-module access (`PortalErpModule` CanRead/Create/Update/Submit), sync engine and auto-sync service, draft mapper, graph (relationship map), local-document adoption, sync by doctype.
- Manufacturing doctypes known to the model: BOM, Work Order, Job Card, Production Plan, Workstation, Operation, Routing, Workstation Type (generic list/document screens under `features/erpmod`, area "manufacturing"; Item, Warehouse, Batch, Serial No, Stock Entry under Inventory).
- **Gap: PPC never talks to ERPNext.** The ERP integration covers sales, purchase, CRM and generic document views. No PPC table has an ERPNext name, sync status or sync log. The integration notes list unifying portal manufacturing screens with the ERPNext records screen as not done.
- Live state: the only connection is AOPL -> `gubbi.m.erpnext.com`, Enabled, Mode ReadWrite. It has never been written to by this project. The ERPNext in the user's screenshots (company Tint Tech Coatings, work order CGT-003) is a different site.

## 4. Missing against the requested scope
1. ERPNext push/sync for Item, BOM, Production Plan, Work Order, Job Card, Stock Entry (transfer, consume, manufacture), Material Request, Quality Inspection. Local-to-ERPNext name mapping, idempotency keys, retry, sync log, failed-sync dashboard for these.
2. Work order lifecycle in ERPNext terms (submit generates job cards, Stock Entry types Material Transfer for Manufacture / Manufacture, backflush, partial manufacture).
3. Batch and serial handling aligned with ERPNext; alternative items; multi-level BOM explosion parity.
4. New Work Order screen structure (header, overview cards, 8 tabs, lifecycle strip) - the existing page has Overview, Batch 135, BOM Components, Operations & Routing, Job Cards, Material Transfer, Material Consumption, Production Entries, Quality Inspection, Scrap & Rework, Costing, Connections, Distillation Sheet, Batch Sheet, Audit History.
5. Reports 1-16 as specified (some exist in `ReportService`; not checked one by one against the list).

## 5. Risks and blockers
- **No ERPNext test environment.** The brief requires real integration tests, but the only configured ERPNext is the live AOPL site and project rules forbid writing to it. Without a throwaway ERPNext (separate site, or a bench), no write path can be honestly marked done.
- **Stock source mismatch.** PPC reads stock from SAP; ERPNext has its own stock ledger. The brief says stock must move through ERPNext Stock Entries. Choosing which system is the stock authority for manufacturing is a business decision, not a coding one.
- Uncommitted work by other agents touches shared files; known 8 failing ERP tests and about 24 older failures have no baseline.
- Scope is multi-week; a single pass cannot deliver nine phases with real integration tests.

## 6. Proposed architecture
- Add a `PpcErpLink` table (Company, LocalKind, LocalId, ErpDoctype, ErpName, ExternalRef unique, Status, LastSyncedAt, LastError, Attempts) and `PpcErpSyncLog`. Reuse `ErpNextGateway` and `ErpAccess`; do not create a second client.
- A `PpcErpSync` service per doctype using Create then Submit through the gateway, idempotent by `ExternalRef` marker (`FindByMarker`), run from the existing auto-sync runner.
- Mode gate: sync only when the company ERP mode is ReadWrite and a per-module flag for Manufacturing allows it; default off for manufacturing.
- Work order screen redesign built on the existing `PpcWorkOrderDetail` data, not a rewrite.

## 7. Plan
1. Decide the test ERPNext and stock authority (blockers above).
2. Item and BOM sync (create/update/submit/cancel) with mapping and sync log, tested against the test ERPNext.
3. Work order and job card sync; submit generates cards.
4. Stock Entries (transfer, consume, manufacture); partial production.
5. Quality, costing, reports, dashboard; then Work Order screen redesign in parallel with 2-4.
6. End-to-end test of the 22 scenarios, then regression.
