# Restart just the isolated demo with one consented recipient. No messages are sent here.
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$number=(Read-Host 'Enter the consenting test customer WhatsApp number including + and country code').Trim()
if($number -notmatch '^\+[1-9]\d{7,14}$'){throw 'Use the full international number'}
$env:AITS_CHECK_NUMBER=$number
try {
 node -e "const s=process.env.AITS_CHECK_NUMBER,n=require('./messaging/node_modules/libphonenumber-js/max').parsePhoneNumberFromString(s);process.exit(n?.isValid() && n.number===s?0:1)"
 if($LASTEXITCODE){throw 'Invalid international phone number'}
} finally {Remove-Item Env:AITS_CHECK_NUMBER}
if((Read-Host 'Confirm this is an authorized demo recipient and you clicked Disconnect on the portal. Type YES') -cne 'YES'){return}
& .\Stop-WhatsAppDemo.ps1
Start-Sleep -Seconds 2
& .\Start-WhatsAppDemo.ps1 -Mode WHATSAPP_WEB -ConsentingRecipients @($number)

