# Starts the loopback whatsapp-web.js bridge for the main portal. Nothing is sent until an administrator approves recipients and switches messaging on.
# The shared secret is created once under %LOCALAPPDATA%\AITS-WhatsApp (outside the repository). The WhatsApp login session is stored there too.
# Start the portal / preview with WhatsApp__BridgeEnabled=true so it talks to this bridge. Stop with Stop-WhatsAppBridge.ps1 or close the node process.
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$dir=Join-Path $env:LOCALAPPDATA 'AITS-WhatsApp'; New-Item -ItemType Directory -Force $dir | Out-Null
$file=Join-Path $dir 'bridge.secret'
if(!(Test-Path $file)){ $b=New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [IO.File]::WriteAllText($file,([BitConverter]::ToString($b) -replace '-','')) }
$env:AITS_WA_SECRET=(Get-Content $file -Raw).Trim()
$env:AITS_WA_MODE='WHATSAPP_WEB'
$env:AITS_WA_SESSION=Join-Path $dir 'portal-session-b'   # separate from the older WhatsApp demo's session so the two never fight over one browser profile
$env:AITS_WA_PORT=if($env:AITS_WA_PORT){$env:AITS_WA_PORT}else{'5290'}
$env:AITS_BROWSER='C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
if(!(Test-Path $env:AITS_BROWSER)){$env:AITS_BROWSER='C:\Program Files\Google\Chrome\Application\chrome.exe'}
if(!(Test-Path $env:AITS_BROWSER)){throw 'Install Edge or Chrome.'}
if(!(Test-Path 'messaging\node_modules')){ Push-Location messaging; npm ci; Pop-Location }
$p=Start-Process node -ArgumentList 'messaging/server.cjs' -WindowStyle Hidden -RedirectStandardOutput "$dir\bridge.log" -RedirectStandardError "$dir\bridge.err" -PassThru
Set-Content (Join-Path $dir 'bridge.pid') $p.Id
"WhatsApp bridge started (process $($p.Id)) on 127.0.0.1:$env:AITS_WA_PORT. Open Service > Messaging in the portal to connect."


