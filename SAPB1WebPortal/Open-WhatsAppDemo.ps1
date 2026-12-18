$ErrorActionPreference='Stop'
$key=[regex]::Match((Get-Content "$env:LOCALAPPDATA\AITS-WhatsApp\host.log" -Raw),'Access key: (\w+)').Groups[1].Value
if(!$key){throw 'Start the WhatsApp demo first.'}
Start-Process "http://127.0.0.1:5280/preview?key=$key"
