# AITS Service demonstration

Use the same three sign-in options in the portal and the Android app. Keep the portal PC awake. The test APK needs a phone connected to the same Tailscale network.

## Before the first live visit

1. Sign in as an administrator. In **Administration → Users**, create a unique employee login for the technician and select **Service Technician**. Keep this account separate from the administrator account. Follow the portal's password setup process.
2. In **Service → Technicians**, select that employee ID. Add a name, country, mobile, WhatsApp, email, address, optional photo, skills and covering regions. Mark the profile active and available. A regional ticket needs a technician covering its region.
3. In **Service → Customers**, verify the customer has an active site. Register the customer's own WhatsApp number once with its country code. Use a different number for the technician. Existing test customers with fictional numbers cannot receive codes.
4. In **Service → Messaging**, verify the sender is connected. Only approve phone numbers with the recipients' permission. Enable sign-in and closure codes. Enable ticket and assignment notifications for live updates. Verify both recipients are approved during restricted testing.
5. Use separate browser profiles or devices for admin, customer and technician. Use HTTPS on a phone for location access. Grant location permission when asked or use the manual address and visit reason options.

## Walk through a call

| Workspace | Action | Expected result |
| --- | --- | --- |
| Customer | Choose India or another country and enter the registered number. Verify the WhatsApp code. | Only that customer's service records appear. |
| Customer | Raise a ticket, choose a site, optionally select equipment, enter the problem, priority and address. Review and submit. | Record the confirmation number. Check that the location and photos are correct. |
| Admin | Open Service → Tickets and find that number. Open the call and assign an available technician. | The technician sees the assignment. |
| Technician | Decline with a reason to test reassignment, then have the admin assign again. Accept the new assignment. | Admin sees the response. The technician can now add before photos. |
| Technician | Upload before photos for each item or for the call if there is no item. Check in with GPS or a reason. | The visit enters In progress. |
| Technician | Complete the equipment inspection where applicable. Return to the call, upload after photos, and enter remarks. Resolve outstanding parts and inspections. | Checkout queues a completion code to the registered customer. |
| Customer and technician | Review the completed work together. The customer shares only the completion code with the assigned technician once satisfied. | A wrong code leaves the visit open. A valid code closes the call and records the verification time. |

Never share a login code. If a completion message fails, review Messaging, the sender connection and recipient approval before using Resend OTP.

## Maintenance notes

- The existing login, customer session, service call, history, attachment, notification and WhatsApp services remain in use. Accepted and declined are represented through response and history fields on existing visits. A declined call returns to the unassigned queue.
- Database changes are in `backend/SAPB1.Api/db/066_ServiceWorkflow.sql`. They extend `SvcVisits` and `SvcTechnicians`. The technician ID remains the employee username. The role uses only Service.View and Service.Edit from migration 051. Do not apply portal migrations to SAP.
- The shared React application is in `frontend/sap-b1-web/src`. See pages/Login, pages/LoginChoice, context/AuthContext, api/auth, layouts/MainLayout, features/customer and features/service/pages. Local presentation mode is controlled by `VITE_PRESENTATION_MODE=true` in the frontend's .env.local. Remove this setting and restart Vite or rebuild to restore the technical banner.
- API changes are in Program.cs, AuthController, CustomerPortalController, FieldServiceController, FieldServiceAttachments, FieldServiceTickets and Services/Field/MobilePush. The customer request telephone is contact information only. The customer session supplies the checkout recipient for self-service requests.
- Backend tests are in `backend/SAPB1.Api.Tests/ServiceMastersTests.cs` with temporary SQL fixtures in PpcApiTests.cs. The browser check is `node e2e/service-login-smoke.cjs`. It uses the messaging project's Puppeteer dependency and a separate headless Edge profile. It does not sign in or send messages.
- Run Build-AITS-Android.ps1 after changes to refresh the web distribution and generate the signed debug APK. This is a private test build, not a store release.
