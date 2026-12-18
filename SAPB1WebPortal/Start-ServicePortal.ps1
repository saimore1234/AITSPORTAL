<#
 Starts the REAL main portal for the Service demonstration (no preview host, no LocalDB, no simulated messages):
   API  http://localhost:5120   (settings from user-secrets of SAPB1.Api: PortalDb:ConnectionString, Jwt:Key, companies, WhatsApp bridge)
   Web  http://localhost:5391   (Vite dev server proxying /api to the API)
   WhatsApp bridge on 127.0.0.1:5290 (optional, -Bridge): link the sender phone once in Service > Messaging
 Sign in with your existing portal company login. Automatic message sending stays OFF until switched on in Service > Messaging.
 Stop with Stop-ServicePortal.ps1. Ports can be changed with -ApiPort / -WebPort.
#>
param([int]$ApiPort=5120,[int]$WebPort=5391,[switch]$Bridge)
$ErrorActionPreference='Stop'
$root=$PSScriptRoot; $state=Join-Path $env:LOCALAPPDATA 'AITS\run'; New-Item -ItemType Directory -Force $state | Out-Null
foreach($p in $ApiPort,$WebPort){ if(Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue){ throw "Port $p is already in use. Pick another with -ApiPort / -WebPort." } }
Remove-Item Env:AQUILA_LOCAL_SERVICE -ErrorAction SilentlyContinue
$env:ASPNETCORE_ENVIRONMENT='Development'
$api=Start-Process dotnet -ArgumentList 'run','--no-launch-profile','--urls',"http://localhost:$ApiPort" -WorkingDirectory (Join-Path $root 'backend\SAPB1.Api') -WindowStyle Hidden -PassThru -RedirectStandardOutput "$state\api.log" -RedirectStandardError "$state\api.err"
$env:VITE_API_TARGET="http://localhost:$ApiPort"
$web=Start-Process node -ArgumentList 'node_modules/vite/bin/vite.js','--host','localhost','--port',"$WebPort",'--strictPort' -WorkingDirectory (Join-Path $root 'frontend\sap-b1-web') -WindowStyle Hidden -PassThru -RedirectStandardOutput "$state\web.log" -RedirectStandardError "$state\web.err"
"$ApiPort,$WebPort" | Set-Content "$state\ports.txt"
if($Bridge){ & (Join-Path $root 'Start-WhatsAppBridge.ps1') }
"Portal:   http://localhost:$WebPort"
"Customer: http://localhost:$WebPort/customer?company=AOPL"
"API:      http://localhost:$ApiPort   (first start takes about 40 seconds)"
