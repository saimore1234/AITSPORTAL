# AITS Service — mobile app (Android & iOS)

One Expo (React Native, TypeScript) app for three kinds of people. It talks to the **same API, login, database and WhatsApp bridge as the AITS Portal** (`backend/SAPB1.Api`); there is no second backend.

| Who | How they sign in | What they get |
|---|---|---|
| Customer | company code + WhatsApp number → six-digit code sent by WhatsApp | dashboard, live ticket tracking, raise a request (wizard with photos), confirm / ask another date, rate once, PDFs, alerts |
| Technician | portal username + password | only the calls assigned to them: accept/decline, travel, check in (location), inspection per machine with before/after photos, spares, check out, request/verify the customer's code |
| Company staff / administrator | portal username + password | Control Tower, ticket queues + assign/reassign, reschedule approvals, AMC contracts + approvals, preventive calendar, technician workload, alerts |

What a staff person may do is decided **by the server** (their portal role); the app only chooses which layout to show. A technician cannot reach administrator data even by calling the API directly.

## Run it (development)

```powershell
cd SAPB1WebPortal\mobile
npm install --legacy-peer-deps        # first time
copy .env.example .env                # then edit EXPO_PUBLIC_API_URL
npx expo start                        # scan the QR code with Expo Go, or press a / i / w
npm run typecheck                     # tsc --noEmit
npm test                              # jest unit + component tests
```

### Reaching the API from a phone
The API normally listens on `localhost` only. For a real phone on the same Wi-Fi, start it on all interfaces and allow the port in Windows Firewall:

```powershell
cd SAPB1WebPortal\backend\SAPB1.Api
dotnet run --no-launch-profile --urls http://0.0.0.0:5122
```
Then set `EXPO_PUBLIC_API_URL=http://<your PC's LAN IP>:5122/api` (Android emulator: `http://10.0.2.2:5122/api`, iOS simulator: `http://localhost:5122/api`). Never expose SQL Server — only the API.

### Development builds (needed for push notifications and a production-like app)
```powershell
npm install -g eas-cli
eas login
eas init                                   # creates the EAS project; put its id in EXPO_PUBLIC_EAS_PROJECT_ID
$env:APP_VARIANT='development'
eas build --profile development --platform android     # installable .apk (works from Windows)
eas build --profile development --platform ios         # needs an Apple Developer account; build runs in Expo's cloud
```
`APP_VARIANT=development` switches on Android cleartext (`http://`) and gives the app id `com.aits.service.dev`. Preview and production builds **never** allow cleartext: they require an `https://` API.
Add an `eas.json` with `development`, `preview` and `production` profiles (`developmentClient: true` for development) when you run `eas init`.

## Configuration & security
- Config comes only from `EXPO_PUBLIC_*` environment values (see `.env.example`). They are **public**; never put a password, key or token in them.
- Staff token / customer session are stored with `expo-secure-store` (Keychain / Keystore), never in plain AsyncStorage. On the web build only (used for testing) they use `sessionStorage`.
- Signing out revokes the push device on the server, ends the server session, clears secure storage, the half-written ticket draft and the in-memory cache.
- A `401` anywhere signs the person out with a message. Writes are never replayed automatically; reads retry only on network/5xx errors.
- OTP codes, passwords and tokens are never logged; phone numbers are shown masked (`•••• 1234`).
- Photos/PDFs are fetched with the person's own credentials; the server checks ownership on every file.

## Push notifications (what works, what needs you)
- Server: migration `058_ServiceMobile.sql` (devices, inbox-read, push cursor/log), `MobilePush.cs` (`PushWorker`, every 20 s when enabled), endpoints `…/devices`, `…/devices/revoke`, `…/notifications`, `…/notifications/read` for staff (`/api/service`) and customers (`/api/customer-portal`).
- Off by default. Enable with API config `Push:Enabled=true` (uses Expo's push service; optional `Push:AccessToken`). Push bodies only carry the ticket number and a status label — never a code or a phone number. The in-app Alerts inbox always works, with or without push.
- **You must provide** for real delivery: an EAS project id, Firebase (FCM) credentials for Android and an APNs key for iOS (`eas credentials`). Push cannot be tested in Expo Go or on a simulator.
- WhatsApp messages still go **only through the backend and the WhatsApp bridge**, with consent, approved-numbers and automatic-send switches unchanged. The bridge reports "accepted"; it does not report "delivered", and the app never claims delivery from acceptance.

## Database
Run `backend/SAPB1.Api/db/058_ServiceMobile.sql` (rollback and validation scripts alongside) on the portal database before using devices/inbox endpoints. Use `sqlcmd -I` (quoted identifiers on). It is already applied to the restored copy `SapB1Portal_ServiceDemo`; **it has not been applied to any other database**.

## Tests
| Check | Command | Result when last run |
|---|---|---|
| TypeScript | `npm run typecheck` | clean |
| Unit & component (jest) | `npm test` | 20 passed (format, client/401/network, staff layout choice, OTP boxes, timeline honesty, buttons) |
| Native bundles | `npx expo export --platform android --platform ios` | both Hermes bundles build |
| Web build at phone size (stubbed API) | `e2e/tests/mobile-app.spec.ts` (Playwright, Edge) | 4 passed: welcome, customer OTP→dashboard→tracking, technician jobs/actions, administrator tower/tabs |
| Backend (real SQL Server, fake messaging) | `dotnet test --filter ServiceMastersTests` | 12 passed incl. inbox/devices/push dispatch and customer `work` endpoint isolation |

## Known limitations (honest list)
- **Not run on a physical phone, an Android emulator, an iOS simulator or an Apple account.** Layouts were checked through the web build at 390×844; native-only parts (camera, gallery, location prompts, secure store, share sheet, push, haptics) are type-checked and bundled but not exercised on a device.
- Push needs EAS project id + FCM/APNs credentials and a development/production build; untested end to end.
- Live updates are polling (8 s on a ticket, 20–30 s lists), not a socket. Cached data lives in memory only; an offline start shows the banner and empty states rather than the last session's data.
- No server-side idempotency key for ticket creation: the app prevents double submits (single-flight, and a created ticket is never re-created when only the photo upload failed), but a request that times out after the server created it could be sent twice by the person.
- Dates are chosen from the next 21 days (chips), not a calendar picker. Weekly-off/holiday refusals come from the server and are shown as its message.
- Checklist templates are not edited in the app (inspection saves result, observations, root cause, work performed, follow-up and photos).
- No dark-mode screenshots; dark palette is implemented and follows the phone setting.
