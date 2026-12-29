# Run only for the authorized connected manufacturing test site.
# Stop the existing API on this port before starting this instance.
param([int]$Port = 5122)
$ErrorActionPreference = 'Stop'
$env:ERP_MANUFACTURING_STAGING_ORIGIN = 'https://gubbi.m.erpnext.com'
$env:ERP_MANUFACTURING_STAGING_COMPANY = 'Tint Tech Coatings Private Limited'
$env:ERP_MANUFACTURING_STAGING_PORTAL_COMPANY = 'AOPL'
$env:ERP_MANUFACTURING_CONNECTED_TEST_WRITES = '1'
$env:ASPNETCORE_ENVIRONMENT = 'Development'
Push-Location (Join-Path $PSScriptRoot 'backend/SAPB1.Api')
try { dotnet run --no-launch-profile --urls "http://localhost:$Port" }
finally { Pop-Location }