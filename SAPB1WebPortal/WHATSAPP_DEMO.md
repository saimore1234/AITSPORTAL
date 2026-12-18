# AITS WhatsApp demonstration

Windows, .NET 8, Node 22+ with npm, Edge or Chrome, SQL Server LocalDB (MSSQLLocalDB). Run from the SAPB1WebPortal directory. Keep the services on loopback. Never publish the preview host, key, logs or browser profile.

```powershell
Set-Location C:\AITSPORTAL\SAPB1WebPortal
.\Start-WhatsAppDemo.ps1 -Build
```

The first start installs missing dependencies and builds the application. Later starts can omit -Build. Close existing builds before rebuilding. The script opens the private administrator session. The staff URL is http://127.0.0.1:5280/preview. The key is in %LOCALAPPDATA%\AITS-WhatsApp\host.log. Keep it private. Opening this URL grants administrator access only after key entry. The dedicated customer page is http://127.0.0.1:5281/my-service on the same laptop. It does not need a staff session. Use a separate browser window.

## Live rehearsal

1. Open Administration > WhatsApp. Scan from a dedicated authorized WhatsApp account using Linked devices. This unofficial integration can lose its connection or trigger account restrictions. Use a separate consenting test customer handset.
2. If started with no approved recipients, click Disconnect, wait for Disconnected, and run .\Set-DemoRecipient.ps1. It validates the phone and restarts the isolated demo. LocalAuth will try to reconnect. If needed scan again. Disconnect stops the client and retains the linked session. To revoke it use Linked devices on the phone.
3. Confirm the masked recipient and account. Send a single test and check the handset. Sent means the client accepted it. No delivery or read receipt is inferred. Turn Automatic notifications ON only before creating new test records. Every restart disables it. No historical campaigns run.
4. Customer 360 > New customer. Use the exact approved international WhatsApp number. Register equipment at that site, including order reference, serial, model and coverage. The dedicated LocalDB catalog has no production customer data.
5. On the local customer page request a sign-in code. Enter it there only. Pick an asset, complaint, date and description. The resulting SR number is the visit number. Staff can refresh the Control Tower, Assignment Board or Calls and use that same number.
6. Assign administrator-user for a single-operator demonstration. Use an approved public business contact distinct from the customer. Reschedule if needed. Confirm on the way only at actual dispatch. Check in, inspect and save each item. Use only customer-safe work notes. Check out to initiate verification. Never share a sign-in code. The customer may share the completion code after checking the work. Verify and close. Refresh My service and rate the visit.
7. Service > WhatsApp Notifications shows customer history. Visit detail shows the communication timeline. Failed or paused ordinary messages can be retried individually in the same run. Manual links require actual sending in WhatsApp. Never retry an uncertain send without checking the dedicated phone. Request fresh codes after reconnecting. Code lifetime defaults to five minutes, with 60-second cooldown and five guesses.
8. In the live demo, codes are excluded from staff history. WhatsApp itself can retain sent messages on linked devices. Keep the sender inaccessible to technicians.

## Other modes and tests

```powershell
# Before switching modes click Disconnect if linked.
.\Stop-WhatsAppDemo.ps1
.\Start-WhatsAppDemo.ps1 -Mode SIMULATED
# Simulation only, in the same terminal
$env:AITS_TEST_KEY=[regex]::Match((Get-Content "$env:LOCALAPPDATA\AITS-WhatsApp\host.log" -Raw),'Access key: (\w+)').Groups[1].Value
node e2e/whatsapp-demo.cjs
node --test messaging/server.test.cjs
```

Simulation uses a separate database and the Demo inbox in Service Calls for simulated codes. Manual mode uses -Mode MANUAL_WHATSAPP -ConsentingRecipients @($number) with an explicitly approved international number. It supports non-code links only. The optional -CompanyName, -ExpiryMinutes and -RenewalDays switches configure demo branding, code lifetime and AMC lead time. The default lab branding is AITS Portal. Reminders are limited to plans and equipment newly created during this host run. Keep the host running. No public tracking link, attachments, SAP posting or third-party SMS is configured. The live and simulation databases are AquilaServiceWhatsApp and AquilaServiceWhatsAppSimulation. Do not put production contacts here.
