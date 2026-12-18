$f=Join-Path $env:LOCALAPPDATA 'AITS\run\ports.txt'
if(!(Test-Path $f)){ 'Nothing started by Start-ServicePortal.ps1.'; return }
foreach($port in ((Get-Content $f) -split ',')){
  Get-NetTCPConnection -LocalPort ([int]$port) -State Listen -ErrorAction SilentlyContinue | ForEach-Object {
    $p=Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue
    if($p -and $p.ProcessName -in 'dotnet','node','SAPB1.Api'){ Stop-Process -Id $p.Id -Force; "Stopped $($p.ProcessName) on port $port" } }
}
Remove-Item $f; 'Portal stopped.'
