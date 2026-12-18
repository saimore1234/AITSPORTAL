$pidFile=Join-Path $env:LOCALAPPDATA 'AITS-WhatsApp\bridge.pid'
if(Test-Path $pidFile){ $id=[int](Get-Content $pidFile); $p=Get-Process -Id $id -ErrorAction SilentlyContinue; if($p -and $p.ProcessName -eq 'node'){ Stop-Process -Id $id; 'Bridge stopped.' } Remove-Item $pidFile } else { 'No bridge started by this script.' }
