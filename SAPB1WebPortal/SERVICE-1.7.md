# AITS service update 1.7

## Rollout

The React web client and Capacitor Android app share the same Service screens. Android build 8 is a test APK. Keep the portal PC online and both devices connected to the same permitted Tailscale network. The browser can use localhost on the PC. The APK uses the existing private HTTPS host on port 8443. An empty company selector can indicate that the API cannot be reached. Check /api/health/ready on the same host before changing a password.

Apply backend/SAPB1.Api/db/064_ServiceVisitTime.sql once to the existing portal database before running the updated API. It adds nullable dbo.SvcVisits.PreferredTime char(5) for HH:mm in the service site's local time. It is safe to run again. No SAP tables or legacy visits need conversion. Previous clients can omit time. Use the existing portal launcher after a restart and rebuild from this checkout if running from a published folder.

## Workflow and API

- Company users with Service.Create can register 1 to 50 machines per customer and site. POST /api/service/equipment/batch accepts an array of the existing equipment input and returns data.records with each id and code. The transaction rolls back all rows on a validation failure. The single equipment route is unchanged.
- Customer account data includes site addresses with shipping and billing fallbacks, and item codes. Ticket creation accepts preferredTime with preferredDate. The customer wizard requires both. If no active equipment exists, a general service ticket contacts the company. GPS failure never prevents manual address entry.
- GET /api/service adds technician profile, preferred date and time, equipment, rejection and activity fields. Tickets include the time and contact phone. The technician role can fetch /api/service/{id}/report.pdf for its own visits. Web print uses the browser PDF viewer. On Android use a PDF viewer or save via the system share sheet.
- The standard assignment action sends details to the registered technician. Acceptance queues a customer message under existing consent and channel rules. Admin alerts continue via the service inbox and configured push. Review the communication log for delivery status. A queued or provider-accepted message does not establish receipt. No messaging switches, recipient approvals or credentials were changed.
- Camera uses the Capacitor WebChromeClient file chooser, system camera intent and existing file provider. Grant location to the app or HTTPS site and turn on device location. Android uses the platform Geocoder. Web reverse geocoding requires VITE_REVERSE_GEOCODE_URL at build time, pointing to a trusted HTTPS endpoint accepting lat, lon and format=json and returning display_name. The endpoint must permit the site origin. Without a provider the web form retains coordinates and asks for a typed address. No public location service is configured automatically.

## Files changed in this update

- Apply-ServiceMigrations.ps1
- backend/SAPB1.Api/Controllers/CustomerPortalController.cs
- backend/SAPB1.Api/Controllers/FieldServiceController.cs
- backend/SAPB1.Api/Controllers/FieldServiceMasters.cs
- backend/SAPB1.Api/Controllers/FieldServiceTickets.cs
- backend/SAPB1.Api/Program.cs
- backend/SAPB1.Api/Services/Field/ServiceReportBuilder.cs
- backend/SAPB1.Api.Tests/PpcApiTests.cs
- backend/SAPB1.Api.Tests/ServiceMastersTests.cs

Under frontend/sap-b1-web

- android/app/build.gradle
- android/app/src/main/AndroidManifest.xml
- android/app/src/main/java/com/aquila/portal/MainActivity.java
- src/context/ToastContext.tsx
- src/features/customer/CustomerNavigation.tsx
- src/features/customer/Dashboard.tsx
- src/features/customer/ui.tsx
- src/features/service/kit/Attachments.tsx
- src/features/service/pages/Equipment.tsx
- src/features/service/pages/FieldService.tsx
- src/features/service/pages/RegionalTickets.tsx
- src/features/service/pages/report.ts
- src/layouts/MainLayout.tsx
- src/main.tsx
- src/pages/Login.tsx

## New files

- SERVICE-1.7.md
- backend/SAPB1.Api/db/064_ServiceVisitTime.sql
- frontend/sap-b1-web/android/app/src/main/java/com/aquila/portal/SiteAddressPlugin.java
- frontend/sap-b1-web/src/features/service/visits.css
- frontend/sap-b1-web/src/native/location.ts

## Device acceptance checklist

1. Open customer navigation on a small phone, scroll, and close by backdrop and close button. Verify Profile, Help and Back to Portal.
2. Choose a site and machine, review the saved address, then try a site without an address with GPS allowed and denied. Confirm the editable address, +91 contact, date and time. Add and remove photos from gallery and camera.
3. Assign a permitted technician. Confirm the correct details on the phone and in the message history. Decline once, reassign and accept. Verify admin inbox and customer receipt.
4. Take before and after photos per machine. Capture GPS at check-in and check-out. Verify coordinates, remarks, OTP closure, and open and save the final PDF twice. Print from a PDF viewer.

## Verification results

- TypeScript, Vite production build, Capacitor sync and Gradle debug build passed. APK v2 signature verified. The private HTTPS download matched the local build with SHA-256 3D61511C573E579B5C178E98355C0978B1660006ACFBB4DD34D3579161F5B7CB.
- SQL Server verified the copy-only backup Portal_before_064_20261223114423.bak before migration. The existing portal database is reachable. No database was recreated.
- Service and WhatsApp copy tests passed across two runs. The original run passed 18/19. A test incorrectly supplied time for an undated request. The corrected customer tracking test passed separately, including a stored-time assertion. Batch rollback, customer isolation, assignment, accept/decline, attachment checks, inspections, closure, messaging retry and inbox checks are covered by the suite.
- Headless Edge reached the existing technician dashboard, opened the completed test visit, fetched the PDF twice (HTTP 200, 1,604,660 bytes each), and returned to portal selection. Width checks passed at 390 and 1366 pixels.
- Private HTTPS sign-in checks passed at 360 and 1366 pixels. The separate internal 127.0.0.1 port 5394 run timed out waiting for the default company. The localhost port 5393 sequence also timed out on navigation, but direct customer page checks loaded AITS at both widths. Use the private HTTPS URL for mobile.
- Isolated checks passed for status ordering, priority, India phone formatting, insecure origin, missing location API, permission denial, unavailable GPS and timeout. No connected Android device or emulator was available. No new live OTPs, WhatsApp or SMS messages were deliberately triggered. Actual device capture, delivery, print output and the full signed-in customer and administrator UI journeys remain unverified.
