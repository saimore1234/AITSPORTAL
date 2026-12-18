param(
 [ValidateSet('WHATSAPP_WEB','SIMULATED','MANUAL_WHATSAPP')][string]$Mode='WHATSAPP_WEB',
 [string[]]$ConsentingRecipients=@(),
 [string]$CompanyName='AITS Portal',
 [ValidateRange(1,15)][int]$ExpiryMinutes=5,
 [ValidateRange(1,120)][int]$RenewalDays=30,
 [switch]$Build,[switch]$NoBrowser
)
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
foreach($phone in $ConsentingRecipients){if($phone -notmatch '^\+[1-9]\d{7,14}$'){throw 'Use international numbers including + and country code.'}}
foreach($port in @(5279,5280,5281)){if(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue){throw "Port $port already in use. Stop the earlier demo first."}}
$env:AITS_BROWSER="C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
if(!(Test-Path $env:AITS_BROWSER)){$env:AITS_BROWSER="C:\Program Files\Google\Chrome\Application\chrome.exe"}
if(!(Test-Path $env:AITS_BROWSER)){throw 'Install Edge or Chrome.'}
$env:PUPPETEER_SKIP_DOWNLOAD='true'
$env:VITE_API_BASE_URL='/api'
$dir=Join-Path $env:LOCALAPPDATA AITS-WhatsApp
New-Item -ItemType Directory -Force $dir | Out-Null
$web=[IO.Path]::GetFullPath("$PSScriptRoot\..\artifacts\wa-web")
$dll="$PSScriptRoot\backend\SAPB1.PpcDemoHost\bin\WhatsApp\net8.0\SAPB1.PpcDemoHost.dll"
if(!(Test-Path messaging/node_modules/whatsapp-web.js)){npm.cmd ci --prefix messaging; if($LASTEXITCODE){throw 'Messaging dependency install failed'}}
if($Build -or !(Test-Path "$web\index.html")){
 Push-Location frontend/sap-b1-web
 try{
  if(!(Test-Path node_modules)){npm.cmd ci; if($LASTEXITCODE){throw 'Frontend dependency install failed'}}
  npm.cmd run build -- --outDir $web
  if($LASTEXITCODE){throw 'UI build failed'}
 }finally{Pop-Location}
}
if($Build -or !(Test-Path $dll)){dotnet build backend/SAPB1.PpcDemoHost -c WhatsApp; if($LASTEXITCODE){throw 'Host build failed'}}
$env:LOCAL_SERVICE_MODE='WhatsApp'
$env:DEMO_SQL='Server=(localdb)\MSSQLLocalDB;Database=tempdb;Integrated Security=true;TrustServerCertificate=true'
$env:AITS_WA_MODE=$Mode
$env:AITS_WA_ALLOW=$ConsentingRecipients -join ','
$env:AITS_WA_COMPANY=$CompanyName
$env:AITS_AMC_DAYS="$RenewalDays"
$env:AITS_WA_MINUTES="$ExpiryMinutes"
$env:ServiceMessages__Enabled='false'
$env:ServiceMessages__SandboxEnabled='false'
$bytes=New-Object byte[] 32
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$env:AITS_WA_SECRET=[Convert]::ToBase64String($bytes)
$bridge=Start-Process node -ArgumentList 'messaging/server.cjs' -WindowStyle Hidden -RedirectStandardOutput "$dir\bridge.log" -RedirectStandardError "$dir\bridge.err" -PassThru
$hostProc=Start-Process dotnet -ArgumentList ('"'+$dll+'" "'+$web+'" 5280 demo') -WindowStyle Hidden -RedirectStandardOutput "$dir\host.log" -RedirectStandardError "$dir\host.err" -PassThru
Remove-Item Env:AITS_WA_SECRET
@($bridge.Id,$hostProc.Id) | Set-Content "$dir\processes.txt"
for($i=0;$i -lt 100;$i++){
 if($bridge.HasExited -or $hostProc.HasExited){throw "Startup failed. Check errors in $dir"}
 $key=[regex]::Match((Get-Content "$dir\host.log" -Raw)+'' ,'Access key: (\w+)').Groups[1].Value
 if($key){break}
 Start-Sleep -Milliseconds 500
}
if(!$key){throw 'Check the demo host log.'}
if(!$NoBrowser){Start-Process "http://127.0.0.1:5280/preview?key=$key"}
Write-Output "Isolated $Mode demo. Staff http://127.0.0.1:5280/preview | Customer http://127.0.0.1:5281/my-service"
Write-Output "Private access key in $dir\host.log. Do not share or publish this file."
