$ErrorActionPreference='Stop'
$dir=Join-Path $env:LOCALAPPDATA AITS-WhatsApp
$ids=Get-Content "$dir\processes.txt"
foreach($processId in $ids){
 $p=Get-CimInstance Win32_Process -Filter "ProcessId=$processId"
 if(!$p){continue}
 if(($p.Name -eq 'node.exe' -and $p.CommandLine -match 'messaging/server.cjs') -or ($p.Name -eq 'dotnet.exe' -and $p.CommandLine -match 'SAPB1.PpcDemoHost.dll.+5280 demo')){
  Stop-Process -Id $processId
 }
}
