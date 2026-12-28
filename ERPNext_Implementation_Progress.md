# ERPNext integration: implementation progress

Last updated: 2026-12-24. Resume from this file. Nothing below is claimed done unless the "Evidence" column says how it was checked.

## Safety state (read first)
- The approved portal database `SapB1Portal_ServiceDemo` already holds a **live ERPNext connection** for company AOPL (`gubbi.m.erpnext.com`, ERPNext company "Tint Tech Coatings Private Limited", enabled). Treat it as production-adjacent:
  **no automated test, demo seed or bulk operation may write to it.** All write/sync tests use the in-process fake ERPNext in `ErpIntegrationTests.cs`.
- New module write switches default **OFF**. Only CRM create/update is ON for AOPL (migration preserved what CRM push already did). Submit is OFF everywhere.
- SAP posting is unchanged and stays disabled. Nothing here touches SAP.
- Running an extra API instance against the demo DB syncs the WhatsApp bridge (`/allow`, `/toggle`) unless `WhatsApp__BridgeEnabled=false` is set. Always set it for scratch instances.

## Phase 1: foundation (this session)

| Item | Where | Evidence |
|---|---|---|
| Migration: mode, module switches, sync map, sync log (idempotent, additive) | `backend/SAPB1.Api/db/ErpIntegration.sql` (+ `_Rollback.sql`) | Applied twice to `SapB1Portal_ServiceDemo` with no error. AOPL backfilled to ReadWrite + CRM R/C/U. Rollback script **not executed**. |
| Module whitelist + permission policy (DocType→module, mode×module×action) | `Services/Erp/ErpModel.cs` | `PolicyMatrix` test |
| ERPNext gateway (list, get, create, update, submit, cancel, metadata, health, version, marker search; safe error text; company boundary) | `Services/Erp/ErpNextGateway.cs` | Engine tests (fake ERPNext) |
| Metadata-driven payload builder (types, select options, mandatory, custom child columns preserved, restricted fields dropped) | `Services/Erp/ErpPayload.cs` | `MandatoryAndTypeErrors…`, `UpdateKeepsCustomFields…`, `CreatesDraftOnly…` |
| Durable sync engine (claim row, marker, reconcile, conflict, link, resolve, retry, history) | `Services/Erp/ErpSyncEngine.cs` | 13 engine tests |
| API `api/erp/*` (status, settings, health, meta, docs list/get, sync, reconcile, retry, link, resolve, history, summary) | `Controllers/ErpIntegrationController.cs` | Routes respond 401 unauthenticated (registered). **Authenticated calls not exercised over HTTP** (no dev login available); engine/gateway logic is covered by tests |
| CRM push now respects module switches | `Controllers/CrmBridge.cs` | `CrmBridgeTests` extended (off → saved locally, nothing sent) |
| Admin UI: mode, health, module matrix, sync tiles + log with Check ERPNext / Retry | `pages/administration/ErpModulesPanel.tsx`, `ErpNext.tsx`, `erp.css` | `tsc` clean, `vite build` OK. **Not viewed in a browser.** |

### Test run
`dotnet test --filter "ErpIntegrationTests|CrmBridgeTests|ErpConnectorTests"` with `AITS_ERP_TEST_DB` → **18 passed, 0 failed** (16 new). Test rows are removed afterwards (verified 0 leftovers).
The full backend suite was **not** re-run this session.

### What the tests prove (against a fake ERPNext, not a real one)
PortalOnly/ReadOnly/switch-off never reach ERPNext · Save creates a Draft only, forces the mapped company, never sends docstatus or permlevel>0 fields · mandatory/type errors blocked before any call · repeat Save and concurrent double-click create once · lost response → Unconfirmed → reconciled by marker (no second create) · timeout-before-create → reconcile says safe → retry creates once · ERPNext messages shown without traceback/HTML/secrets · conflict detected, portal/remote resolution, custom child columns preserved · submitted remote docs never edited · submit only when requested and permitted · two portal companies isolated · metadata report lists unsupported fields, cached, refreshable · list filters whitelisted.

## CRM audit (existing integration)
Works: encrypted token, test connection, metadata-driven form, push on Save (create/update, never submit), `Uncertain` blocks blind retry, attachments stored locally.
Gaps found:
1. No per-module/per-action control → **fixed** (module switches now gate it).
2. `Uncertain` can never be resolved (no search for the document that may exist) → shared engine has reconcile; **CRM not yet moved onto it**.
3. No read/import of ERPNext records into CRM; only push.
4. Generic error reasons only (status → fixed sentence); ERPNext's own message is not shown → shared gateway has `Explain`; CRM not yet using it.
5. No sync history, no conflict detection (PUT overwrites), no Submit/Cancel/Amend.
6. Mapping of portal CRM kinds → ERPNext DocTypes is hard-coded in `CrmBridge.Types` (no configurable mapping).
7. Field values all strings (no numeric/date coercion); `Customer` kind overlaps Sales.

## Phase 2 to 6 (authenticated browser session)

**Local test environment (mine, started by this session; WhatsApp bridge, email and ERPNext auto-sync OFF; SAP writes OFF)**
- API http://127.0.0.1:5131 (built from the working tree), frontend http://127.0.0.1:5441 (Vite dev, proxies to the API).
- Temporary dev account `erp.test` (Administrator role, demo database only, created with the portal's own PBKDF2 format; password only in the session scratchpad). Delete with: `DELETE FROM dbo.UserRoles WHERE UserId=(SELECT Id FROM dbo.Users WHERE Username='erp.test'); DELETE FROM dbo.Users WHERE Username='erp.test';`
- Port 5122 belongs to another session and was not touched.
- For read-only ERPNext verification, `PortalErpModule` rows with CanRead=1 (Create/Update/Submit stay 0) were added for AOPL: Sales, Purchasing, Inventory, Accounting, Manufacturing, FixedAssets. ERPNext writes are therefore still blocked everywhere except the pre-existing CRM create/update.

**Verified in a real browser (Edge via Playwright) against the real ERPNext (read-only) and the demo DB**
- tests/erp-documents.spec.ts: 8 of 8 pass (unified Sales Orders workspace with All/Portal/ERPNext/SAP B1 source filter and no duplicate menu entries; relationship map shows Quotation>Order>Delivery>Invoice>Payment; comments/tags/attachments persist after reload; edit and save a portal draft; Save & Sync blocked while ERPNext write is off; preview shows validation problems; real ERPNext record whose name contains slashes opens and its PDF downloads; ERPNext-unreachable state shows a message; every purchase workspace page loads).
- erp/responsive.mjs: 8 screens x 5 viewports (1920x1080, 1366x768, 1024x768, 390x844, 360x800) = 40 combinations, no horizontal overflow, no console errors, no 4xx/5xx (screenshots in docs/erp-screens).
- erp/modules-ui.mjs: list + first real record opens for Item, Warehouse, Stock Entry, Journal Entry, Payment Entry, Work Order, BOM, Job Card, Asset, Customer, Supplier, Lead, Opportunity: 13/13 clean (custom fields such as "PPC MRP Run" display).
- Real ERPNext, read-only (docs/erp-screens/erpnext-readonly-verification.txt, erpnext-modules-readonly-verification.txt): metadata, custom fields, required fields, link search, child tables, list and open for all 48 whitelisted DocTypes in all 7 modules. Native mapping methods (Quotation>Sales Order, Sales Invoice>Credit Note and Payment, PO>Receipt, Receipt>Return, Purchase Invoice>Debit Note and Payment) return documents; ERPNext correctly refuses to map drafts ("docstatus=1") so the Create menu is only enabled on submitted documents. Connections counts, relationship graph (up to 5 linked documents on real data) and PDF work.
- Bugs found only by running it and fixed: /api/docpanel 500 (reserved word "by"), names with "/" returned 400/404 from several endpoints, PDF failed on a broken letterhead image (now retried without letterhead), Sales menu disappeared on ERPNext pages, relationship-map cards unstyled, redundant "View my portal drafts" bar, date-only values showed a time, purchase draft highlighted the Sales menu, Purchase Request header showed supplier fields, new Purchase Request stayed on the empty form after saving.
- Purchase Request 404/500: could not reproduce in this build (list, SAP list, item picker, create and save all return 200). The earlier errors were most likely the stale API on :5122 lacking the new /api/erp and /api/docpanel endpoints. Not proven; needs a check on the owner's instance after it is rebuilt.

**One workspace per document (your UI requirement)**
Sales and Purchasing menu items (Quotations, Orders, Deliveries, A/R Invoices, Credit Memos, Incoming Payments, Purchase Requests, Quotations, Orders, GRPO, A/P Invoices, Credit Memos, Outgoing Payments) now open a single list with source chips [All][Portal][ERPNext][SAP B1]. Chips follow the integration mode and permissions (ERPNext chip hidden in Portal-only mode, disabled with a reason when Read is off; SAP chip shows the existing SAP list). New always uses the existing Create screens, which now open the saved draft in the shared document frame (/sales/draft/:id, /purchase/draft/:id) where Save & Sync, Create and Get Items From live. Only genuinely new screens were added to menus: Requests for Quotation, Quotation Comparison, and one "ERPNext ... Records" entry for Inventory, Manufacturing, Finance and Fixed Assets.

**Demo data (portal-only, TEST-AITS, repeatable)** - e2e/erp/seed-demo.mjs (run twice: no duplicates; 55 drafts, 70 portal-only master/payment documents).
10 customers, 10 suppliers, 30 items, 10 spare parts, 5 warehouses (portal-only ERPNext-shaped documents, kinds erp:Customer etc.), 10 quotations (drafts 106-115), 8 sales orders (116-123), 5 deliveries (124-128), 5 invoices (129-133), 1 credit note (134), 5 purchase requests (135-139), 5 supplier quotations (140-144, PR-01 has two competing quotes), 5 purchase orders (145-149), 5 receipts (150-154), 5 purchase invoices (155-159), 1 debit note / purchase return (160), 5 payments TEST-AITS-PAY-01..05.
Scenarios: complete sales cycle SO-01>DN-01>INV-01>PAY-01 (+CN-01); partially delivered SO-02 (3 of 10); partially invoiced SO-03 (INV-02 = 4 of 10); outstanding INV-03; part-paid INV-04 (50%); direct-invoiced SO-06 paid in full; complete purchase cycle PR-01>SQ-01>PO-01>GRN-01>PINV-01>PAY-04; PO-05 with no receipt (pending); PO-03 received in two partial receipts; PINV-02 part-paid; purchase return DEBIT-01. Relationship map for draft #132 shows the real five-document chain. Not synchronised to ERPNext (writes are off). The generator is idempotent through deterministic request keys.

### Final acceptance run (this session)
| Check | Result |
|---|---|
| Frontend `tsc --noEmit` | clean |
| Frontend `vite build` | passes |
| ERP backend unit tests (ErpSalesFlow, ErpIntegration, CrmBridge, ErpConnector) | 25 / 25 pass (fake ERPNext) |
| Full backend suite (with AITS_ERP_TEST_DB and PORTAL_TEST_SQL=tempdb scratch tables) | 1017 pass, 24 fail, 4 skipped of 1045 (first run without PORTAL_TEST_SQL: 720 fail because those fixtures could not start) |
| Browser spec erp-documents | 8 / 8 pass |
| 5-viewport sweep | 40 / 40 clean |
| Module record sweep (13 DocTypes, real ERPNext read) | 13 / 13 clean |
| Real ERPNext read-only verification | 48 DocTypes meta + list OK; mapping, connections, graph, PDF OK on real documents |

The full-suite run found a real defect in this work: my ERP endpoints did not refuse a user with no permissions (400/500/200 instead of 403). Fixed with a declarative `RequireErpAccess` filter on the three ERP controllers; the permission audit no longer lists any /api/erp route.
Still failing in that audit, **not caused by ERP routes**: colleagues' CRM/Project/service-payment routes (404s) and multipart upload routes returning 415 for an empty body (`/api/crm/1/file` and my `/api/docpanel/file`, same cause: multipart binding rejects before the auth filter).
Other 22 failures (NotificationDetection 13, SecurityTests sign-in 4, SalesOrderDetection 2, NotificationDelivery 2, WhatsApp 1) read as environment/config problems (SAP read login, admin sign-in accounts, notification polling) and touch no ERP code, but **no baseline run on the untouched code was made**, so "pre-existing" is an inference, not a proof.

### Module status
| Module | Screens | Real-ERPNext read | Write path | Tests | Status |
|---|---|---|---|---|---|
| Shared engine + admin | admin panel | n/a | create/update/submit engine (fake-server tested) | 16 unit | Done |
| Sales (Quotation, Order, Delivery, Invoice, Credit note, Payment) | unified list, draft + ERPNext document, map, Create menu, PDF | verified | portal draft > ERPNext mapping unit-tested against fake only | 8 browser + 7 unit | Built and browser-verified; **ERPNext write never run against a real ERPNext** |
| Customer / Supplier master | Send to ERPNext card on detail pages (find, create) | verified (find by code or name) | via engine, fake only | browser: card renders on real customer C00478 and supplier V00064, shows "not found" and the write-off reason | Read path browser-verified; sending untested |
| Purchasing (Request, RFQ, Supplier Quotation, Order, Receipt, Invoice, Debit note, Payment) | unified lists, RFQ list/new via generic form, Quotation Comparison | verified | as above | browser: pages load; comparison screenshot only | Built; RFQ create untested |
| Inventory, Accounting, Manufacturing, Fixed Assets, CRM doctypes | generic list + document screens, menu entries | verified (48 DocTypes) | generic engine | 13-record browser sweep | **Read-only module browser verified; no dedicated screens, dashboards or reports, no write tests** |
| Background sync | runner exists (off in my instance) | n/a | reconcile + transient retry only | unit | Built, not run live |
| CRM on shared engine, reports/dashboards, field-mapping config screen, sync monitoring dashboard | - | - | - | - | **Not done** |

## How to reproduce my checks
Start API (bridge/auto-sync off): ASPNETCORE_ENVIRONMENT=Development ASPNETCORE_URLS=http://127.0.0.1:5131 WhatsApp__BridgeEnabled=false ErpNext__AutoSyncRunner=false dotnet SAPB1.Api.dll. Frontend: VITE_API_TARGET=http://127.0.0.1:5131 npx vite --port 5441 --host 127.0.0.1 --strictPort. Then from e2e/: ERP_TEST_PW_FILE=<file with erp.test password> E2E_URL=http://127.0.0.1:5441 npx playwright test tests/erp-documents.spec.ts; node erp/seed-demo.mjs; node erp/verify-erpnext.mjs; node erp/verify-modules.mjs; node erp/responsive.mjs; node erp/modules-ui.mjs. Screenshots go to docs/erp-screens (git-excluded locally because they show real ERPNext business data).

## Known defects and gaps
- ERPNext writes have only been exercised against the in-process fake; the first real write needs a sandbox site or your explicit approval.
- Purchase Order > Purchase Invoice native mapping on one real PO returned an ERPNext server error (unsupported operand NoneType) - ERPNext-side, surfaced as a sanitised message.
- Portal-only masters (customers/items/warehouses) are stored as local ERPNext-shaped documents; transaction lines reference them by TEST-AITS code only.
- Payment Entry has no dedicated allocation UI (references are edited as a generic table).
- Left-panel sidebar has minor spacing issues (count wraps under the heading).
- Items / Work Order / BOM etc. still have both the existing portal screens and the generic ERPNext records screen; unifying them behind source chips is not done.

## How to run
- Apply migration (approved DB only): `sqlcmd -S localhost -C -E -I -b -d SapB1Portal_ServiceDemo -i backend/SAPB1.Api/db/ErpIntegration.sql`
- Tests: `set AITS_ERP_TEST_DB=Server=localhost;Database=SapB1Portal_ServiceDemo;Integrated Security=true;TrustServerCertificate=true` then `dotnet test --filter "FullyQualifiedName~ErpIntegrationTests"` from `backend/SAPB1.Api.Tests`.
- The running API must be rebuilt/restarted to expose `api/erp/*`. The instance currently on :5122 runs `artifacts/crm-bridge` (not started by this session), so it was **not** restarted.
- Admin screen: Administration → ERPNext (`/administration/erpnext`), panels appear once a connection is saved.

## Rollback
`db/ErpIntegration2_Rollback.sql` (drops PortalDocNote/PortalDocFile and draft revision columns) then `db/ErpIntegration_Rollback.sql` drops only the objects added here (review `PortalErpSync*` first: they are the record of what was sent to ERPNext). Code: revert the files listed above; CRM push returns to ungated behaviour.
