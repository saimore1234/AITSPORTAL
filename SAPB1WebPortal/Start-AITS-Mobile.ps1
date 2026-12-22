$ErrorActionPreference='Stop'
$ts=Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'
if(!(Test-Path $ts)){throw 'Install Tailscale for Windows first.'}
$state=& $ts status --json | ConvertFrom-Json
if($state.BackendState -ne 'Running'){
  Write-Host 'Sign in to your Tailscale network on this computer.'
  & $ts up
  $state=& $ts status --json | ConvertFrom-Json
}
if($state.BackendState -ne 'Running'){throw 'Tailscale is not connected.'}
$dns=$state.Self.DNSName.TrimEnd('.')
if(!$dns){throw 'Enable MagicDNS and HTTPS in the Tailscale admin console.'}
$web=Join-Path $PSScriptRoot 'frontend\sap-b1-web'
if(!(Test-Path "$web\dist\index.html")){
 Push-Location $web
 try { & npm.cmd run build; if($LASTEXITCODE){throw 'Portal build failed.'} } finally { Pop-Location }
}
curl.exe -fs --max-time 5 http://localhost:5122/api/health/ready | Out-Null
if($LASTEXITCODE){
 & "$PSScriptRoot\Run-Portal.cmd" --check
 if($LASTEXITCODE){throw 'Start the portal API before continuing.'}
}
$local='http://127.0.0.1:5394'
if((curl.exe -fs --max-time 2 "$local/mobile-ready") -ne 'AITS mobile'){
 Start-Process node -WindowStyle Hidden -WorkingDirectory $web -ArgumentList 'mobile-server.cjs'
 Start-Sleep -Seconds 3
}
if((curl.exe -fs --max-time 3 "$local/mobile-ready") -ne 'AITS mobile'){throw 'Mobile server did not start on port 5394.'}
$address="https://${dns}:8443"
$config=(& $ts serve status --json | Out-String)
if($config -match '8443'){
 $existing=($config|ConvertFrom-Json).Web."${dns}:8443".Handlers.'/'.Proxy
 if($existing -ne $local){throw 'Tailscale port 8443 is already in use. Existing configuration preserved.'}
}else{
 & $ts serve --bg --https=8443 $local
 if($LASTEXITCODE){throw 'Check that Tailscale Serve and HTTPS are enabled.'}
}
Write-Host "AITS phone address: $address" -ForegroundColor Cyan
Write-Host 'Use this address on the phone with Tailscale connected. Keep this PC on.'
curl.exe -fsS --retry 3 --max-time 15 "$address/api/health/ready"
if($LASTEXITCODE){throw 'The private URL is not responding yet. Check HTTPS and Tailscale access.'}
