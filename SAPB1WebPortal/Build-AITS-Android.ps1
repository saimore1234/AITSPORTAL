# Pin the Android test build to this PC's private Tailscale Serve address.
$ErrorActionPreference='Stop'
$web=Join-Path $PSScriptRoot 'frontend\sap-b1-web'
if(Test-Path "$env:LOCALAPPDATA\AITS\jdk21\bin\java.exe"){$env:JAVA_HOME="$env:LOCALAPPDATA\AITS\jdk21"}
if(Test-Path "$env:LOCALAPPDATA\AITS\android-sdk\platforms\android-36\android.jar"){$env:ANDROID_HOME="$env:LOCALAPPDATA\AITS\android-sdk"}
if(!$env:JAVA_HOME -or !$env:ANDROID_HOME){throw 'Set JAVA_HOME and ANDROID_HOME for JDK 21 and Android SDK 36.'}
$env:ANDROID_SDK_ROOT=$env:ANDROID_HOME
$env:PATH="$env:JAVA_HOME\bin;$env:PATH"
Push-Location $web
try {
 if(!(Test-Path node_modules\.bin\cap.cmd)){npm.cmd ci; if($LASTEXITCODE){throw 'npm ci failed.'}}
 $ts=Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'
 $state=& $ts status --json | ConvertFrom-Json
 if($state.BackendState -ne 'Running'){throw 'Connect Tailscale before building the app.'}
 $dns=$state.Self.DNSName.TrimEnd('.')
 if($dns -notmatch '^[a-z0-9.-]+\.ts\.net$'){throw 'Missing Tailscale DNS name.'}
 $env:VITE_API_BASE_URL="https://${dns}:8443/api"
 $companies=Invoke-RestMethod "$env:VITE_API_BASE_URL/auth/companies" -TimeoutSec 25
 if(!$companies.success -or !$companies.data){throw 'Check the private portal connection before building.'}
 & node_modules\.bin\tsc.cmd --noEmit
 if($LASTEXITCODE){throw 'Type check failed.'}
 & node_modules\.bin\vite.cmd build
 if($LASTEXITCODE){throw 'Web build failed.'}
 & node_modules\.bin\cap.cmd sync android
 if($LASTEXITCODE){throw 'Android sync failed.'}
 & android\gradlew.bat -p android --max-workers=2 :app:assembleDebug
 if($LASTEXITCODE){throw 'Android build failed.'}
 $apk=Join-Path $web 'android\app\build\outputs\apk\debug\app-debug.apk'
 & "$env:ANDROID_HOME\build-tools\35.0.0\apksigner.bat" verify --verbose $apk
 if($LASTEXITCODE){throw 'Signature verification failed.'}
 Write-Host "APK ready at $apk"
} finally {Pop-Location}
