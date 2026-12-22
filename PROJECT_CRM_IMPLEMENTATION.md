# Project Management and CRM modules — implementation status

Built inside the existing AITS portal (same login, company switch, roles and navigation). **Nothing is committed, pushed or deployed.** `SapWrites:Enabled` was not touched. SAP is only read.

## What was added

| Area | Files |
|---|---|
| Database (portal only) | `backend/SAPB1.Api/db/061_WorkspaceCore.sql`, `062_Projects.sql`, `063_Crm.sql`, each with `_Rollback.sql` and `_Validation.sql` |
| Backend | `backend/SAPB1.Api/Controllers/Workspace/` (`WorkspaceBase`, `ProjectController`, `ProjectTasks`, `ProjectOps`, `ProjectViews`, `CrmController`, `CrmSales`, `CrmOps`, `CrmViews`) |
| Frontend | `frontend/sap-b1-web/src/features/workspace/` (`kit.tsx`, `project/`, `crm/`), routes in `App.tsx`, menus in `layouts/navigation.ts` and `layouts/shell/catalog.ts` |
| Tests | `backend/SAPB1.Api.Tests/WorkspaceTests.cs` (4 end-to-end tests through the real API) |

The old "CRM — coming soon" placeholder page and route are gone.

### Database
Migrations 061–063 were applied **only to the restored copy `SapB1Portal_ServiceDemo`**. They have *not* been run on `SapB1Portal` or any production database; that needs a separate approval. They are registered in `Apply-ServiceMigrations.ps1` and `LocalServiceStore.cs`.
- 061: shared tables (`WfCounters`, `WfSettings`, `WfApprovals`, `WfNotifications`, `WfActivity`, `WfComments`, `WfFiles`, `WfSavedFilters`) and the `Project` / `Crm` permission rows (12 actions each).
- 062: projects, members, boards, groups, statuses, milestones, tasks, assignees, dependencies, checklists, resources, timesheets, budget entries.
- 063: accounts, contacts, campaigns, leads, stages, opportunities (+history), activities, notes, quotations (+lines).
- Every table carries `Company`; the company always comes from the signed-in token.

### Permissions
Existing Roles & Permissions screen, no new role system. `Project` and `Crm` modules have View, Create, Edit, Delete, Assign, Submit, Approve, Reject, Close, Export, Print, Configure. Backend enforces them with `[RequirePermission]` on every write/export/config endpoint. Record scope: a person without Approve/Configure sees only projects they lead, own, created or belong to, and leads/opportunities/activities they own, are assigned or created. Records outside scope return 404, not 403. No existing role was changed — grant the new permissions to the roles you want in Administration > Roles.

### Approvals (configurable, off/on in Project Settings / CRM Settings)
Project creation, budget change, task completion, timesheets, CRM quotation discount above a limit. Timesheets cannot be approved by the person who logged them unless they have full access.

### SAP (read only)
CRM accounts can be linked to a SAP Business Partner (unique link per customer). Customer 360 shows SAP quotations, sales orders, invoices and balance read from SAP. Portal records and SAP records are labelled separately. A SAP quotation can be linked to a CRM opportunity; nothing is created or changed in SAP.

## Verified
- `dotnet build`: 0 errors.
- `WorkspaceTests`: **4/4 pass** (project/task/dependency-cycle/rollup/Gantt/timesheet/budget/archive flow; project visibility and permissions incl. another company; lead → account conversion without duplicates, pipeline stage, won reason, quotation approval, dashboard figures, activities; lead import, campaigns, reports, CSV export, stage rules).
- Frontend: `tsc --noEmit` clean; `npm run build` succeeds.
- Full backend suite: 765 passed, 4 skipped, **15 failed — all in `NotificationDeliveryTests` / `NotificationDetectionTests`** (SAP read-login / unreachable-server tests that depend on the machine; the same group failed before this work). The run reported 784 tests in total versus ~990 earlier, which I did not investigate.
- Unauthenticated calls to the new APIs return 401.

## NOT verified (be aware)
- **No browser check of the new screens.** I cannot sign in to the portal myself, so layout, drag-and-drop (Kanban, Gantt bars, calendar, pipeline), the PDF output and mobile responsiveness are untested by eye. Expect small visual fixes.
- No automated frontend tests exist in this project, so none were added.
- Screenshots were not taken for the same reason.

## Known limitations
- Department-level record scope is not implemented (the portal has no department on users). Own / Assigned / All are enforced.
- "Excel export" is CSV with a UTF-8 marker, which Excel opens directly. There is no native .xlsx writer in the project.
- People are portal Users; there is no separate employee master.
- Follow-ups are activities of type Follow-up (one table), shown on their own page.
- Notifications are in-portal only (a list on each dashboard); no email or WhatsApp is sent by these modules.
- Saved filters are stored by the API (`/filters`) but the screens do not yet offer a "save this filter" button.
- Gantt: drag to move or lengthen a bar, dependencies drawn, critical path highlighted; creating a dependency is done in the task window, not by drawing on the chart.
- Timesheets: daily list and a simple weekly grid; there is no editable weekly entry grid.

## Run locally
1. Apply 061–063 to your **non-production** portal database: `sqlcmd -S localhost -d <PortalDb> -E -C -I -b -i backend/SAPB1.Api/db/061_WorkspaceCore.sql` (then 062, 063). Roll back with the `_Rollback.sql` files in reverse order; check with `_Validation.sql`.
2. Start the API and the web app as usual, sign in as Administrator and hard-refresh. **Project Management** and **CRM** appear in the menu.
3. Grant `Project.*` / `Crm.*` to other roles in Administration > Roles.
4. Tests: `PORTAL_TEST_SQL="Server=localhost;Integrated Security=true;TrustServerCertificate=true" dotnet test --filter FullyQualifiedName~WorkspaceTests` from `backend/SAPB1.Api.Tests`.
