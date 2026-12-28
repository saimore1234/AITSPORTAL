# ERP portal verification

## Changes

- Customer and Supplier creation opens the ERPNext metadata-driven form in the portal theme when ERPNext is readable and the user has portal create permission. Portal drafts remain available with ERPNext writes disabled.
- Customer and Supplier lists include locally saved master drafts. The ERPNext checkbox adds read-only remote records.
- Link suggestions use a permission-scoped lookup. Company-linked targets are restricted to the configured ERPNext company.
- Portal Create-menu copies retrieve the source draft by ID and validate its area and type.
- Stock Reconciliation can refresh current quantities and valuation rates from read-only stock bins for the configured company. This is a current snapshot and cannot establish historical stock at a posting date.
- Report requests cannot override the configured company. Payment allocation discards stale party results and rejects incompatible currency allocations.
- Child rows retain their identities when reordered and omit identities when duplicated.

## Checks performed

From `frontend/sap-b1-web`, run `npx tsc --noEmit --incremental false`, `node --test relationshipMap.test.mjs src/features/erpdoc/fieldVisibility.test.mjs` and `npx vite build`.

From the repository root, the isolated browser fixtures are `node e2e/erp/verify-source-ui.cjs`, `node e2e/erp/verify-payment-ui.cjs`, `node e2e/erp/verify-link-ui.cjs`, `node e2e/erp/verify-master-draft.cjs`, `node e2e/erp/verify-create-chain.cjs` and `node e2e/erp/verify-document-drafts.cjs`. These use mocked API responses and do not write to ERPNext or SAP.

The selected backend tests cover child-row identity, policy and error handling. Compilation reports existing warnings.

## Remaining verification

- No live ERPNext or SAP writes were performed. A separate authorized ERPNext test site and isolated portal company are needed to verify posting, submission, accounting entries and inventory reconciliation end to end.
- The reported Accounts Payable HTTP 502 still needs a connectivity check against the configured ERPNext site. The portal does not substitute a calculated report for the ERPNext report.
- The browser fixtures verify copied rows and local draft editing. They do not establish that live posting or a complete accounting cycle succeeds.
- Restart the scratch API and frontend from the updated working tree before testing. Preserve the existing write restrictions and disable background integrations in any scratch API.
