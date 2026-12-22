# AITS Portal on Tailscale

This app uses the existing portal API and company permissions. The Expo service-only app under mobile is a separate project.

## Start on Windows

1. Connect Windows and your phone to the same Tailscale network. Allow access only to the intended devices in the tailnet policy.
2. Run Start-AITS-Mobile.cmd on the portal PC. Keep the PC awake. The launcher uses the API on localhost port 5122 and the bundled portal on loopback port 5394.
3. Approve Tailscale Serve and HTTPS if prompted. Use the private HTTPS address printed by the launcher, including port 8443. Leave Funnel off.
4. On Android open that address followed by /AITS-Portal.apk in the phone browser. Install only your own verified test package. Android may require permission for the browser to install an APK. On iPhone open the private address in Safari and use Share → Add to Home Screen.
5. In the Android app choose Company login or Customer login. Company users sign in with portal credentials. Customer login needs the existing customer verification service.
6. Home lists permitted modules. Search for a page or select a module. More includes navigation, theme and logout. Version 1.3 uses the Tailscale address detected on the build PC. Rebuild if that address changes.

The test package uses the Android debug key and application ID com.aquila.portal.aitstest. Keep the same signing key for upgrades. This is a private testing build. A store release needs your own release signing configuration. The mobile web app and Android app require connectivity. Existing SAP and messaging configuration still applies.

## Build and operate

Run Build-AITS-Android.ps1 from PowerShell to refresh the web bundle and Android package. Requires Node, JDK 21, Android SDK platform 36, build tools 35.0.0 and the Gradle dependencies. The launcher uses the package under frontend/sap-b1-web/android/app/build/outputs/apk/debug. The mobile server exposes that APK to devices allowed to access this port on the tailnet. It never serves the source folder.

To remove only the private Serve endpoint, run the following command in PowerShell.

```powershell
& "$env:ProgramFiles\Tailscale\tailscale.exe" serve --https=8443 off
```

For a native iOS build use the existing Capacitor project on macOS with Xcode and Apple signing. See frontend/sap-b1-web/MOBILE_APP_SETUP.md.
