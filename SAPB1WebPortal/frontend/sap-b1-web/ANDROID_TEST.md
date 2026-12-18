## AITS Android test APK

Use JDK 21, Android SDK 36 and Node 22 or newer. Start the authorized Portal Service Test API at https://localhost:7010 with a trusted development certificate. Only the Service module has local test storage. Other modules can access configured company systems.

In PowerShell from the frontend directory, use the following steps to rebuild the Android test variant. Only the public localhost certificate goes into the debug APK. Regenerate it if the development certificate changes.

```powershell
$tcp=[Net.Sockets.TcpClient]::new('localhost',7010)
$ssl=[Net.Security.SslStream]::new($tcp.GetStream())
$ssl.AuthenticateAsClient('localhost')
New-Item -ItemType Directory -Force android/app/src/debug/res/raw | Out-Null
[IO.File]::WriteAllBytes((Join-Path $PWD 'android/app/src/debug/res/raw/local_api.cer'),$ssl.RemoteCertificate.Export([Security.Cryptography.X509Certificates.X509ContentType]::Cert))
$ssl.Dispose()
$tcp.Dispose()
$env:VITE_ALLOW_TEMP_API='true'
$env:VITE_API_BASE_URL='/api'
npm.cmd ci
npm.cmd run build
.\node_modules\.bin\cap.cmd sync android
Set-Location android
.\gradlew.bat :app:assembleDebug
```

Install app/build/outputs/apk/debug/app-debug.apk. For USB, connect a trusted phone and run adb -d reverse tcp:7010 tcp:7010 after connecting. Choose Use laptop via USB and Continue. For HTTPS, enter only an administrator-verified portal origin. Changing the server requires a separate sign-in. This test variant accepts temporary addresses and must stay out of production releases.
