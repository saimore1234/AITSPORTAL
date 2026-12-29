# Manufacturing portal implementation

The shared ERP document form renders fields from the connected ERPNext metadata. Existing PPC screens and SAP workflows remain in place.

## Draft previews

Open a submitted BOM, Work Order or Job Card from the ERP document list. Select Manufacturing actions, choose a conversion and open the draft. BOM creates a Work Order; Work Orders create transfer, consumption or manufacture Stock Entries; Job Cards create Material Requests or Stock Entries. Review the generated fields before saving. ERPNext permissions, module read flags and portal permissions apply.

## Staging writes

Manufacturing writes are blocked by default. Configure the API process environment with all three values only for an isolated test environment.

- `ERP_MANUFACTURING_STAGING_ORIGIN` — exact HTTPS ERPNext site origin
- `ERP_MANUFACTURING_STAGING_COMPANY` — exact ERPNext test company
- `ERP_MANUFACTURING_STAGING_PORTAL_COMPANY` — exact portal test company code

The normal ERPNext connection and module write switches must also permit the action. AOPL and the known live site are blocked. Stock Entry and Quality Inspection writes are restricted for all purposes by this safeguard. Linked manufacturing Material Requests are also restricted. Never configure a production site as staging.

## Verification

Backend compilation, frontend TypeScript and Vite builds, and isolated policy tests are the initial checks. No ERPNext business documents were written during implementation.

An isolated ERPNext test site is still needed for end-to-end checks of document creation, submission, stock and GL effects, permissions, retries and cancellation. Verify company defaults and custom fields against the target site.

## Remaining work

Production Plan bulk generation and submission, Job Card time logs and stop/resume actions, manufacturing cancellation/amendment, dedicated quality workflows, and full ERPNext report/dashboard parity remain to be implemented and tested. Native Production Plan create methods insert documents, so they are deliberately not exposed as read-only previews.
