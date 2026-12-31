<#
 Applies the Service migrations 043-054 to ONE named portal database and runs every validation file.
 Take a backup first (BACKUP DATABASE ... WITH COPY_ONLY) and try a restored copy before a live database. Never point this at a SAP company database.
 Usage: .\Apply-ServiceMigrations.ps1 -Database SapB1Portal_ServiceDemo [-Server localhost]
 Windows authentication. Stops at the first error. Safe to re-run (every script is idempotent).
#>
param([Parameter(Mandatory)][string]$Database,[string]$Server='localhost')
$ErrorActionPreference='Stop'
$dir=Join-Path $PSScriptRoot 'backend\SAPB1.Api\db'
if($Database -match '^(Aquila|Vipra|Bioaltus|B1AS|SBO-COMMON|SLDModel|B1LOGGING|master|msdb|model|tempdb)'){throw "Refusing: $Database looks like a SAP or system database."}
$q="SELECT IIF(OBJECT_ID('dbo.Users','U') IS NOT NULL AND OBJECT_ID('dbo.Roles','U') IS NOT NULL AND OBJECT_ID('dbo.Permissions','U') IS NOT NULL,1,0)"
$ok=sqlcmd -S $Server -E -C -d $Database -h -1 -W -Q "SET NOCOUNT ON; $q"
if($ok.Trim() -ne '1'){throw "$Database is not a portal database (Users/Roles/Permissions missing)."}
$files=@('043_Service','044_ServiceCustomers','045_ServiceGeography','046_ServiceFoundation','047_ServiceRegions','048_ServiceAttachments','049_ServiceItemsEquipment','050_ServiceTickets','051_ServiceRoles','052_ServiceCustomerAccess','053_ServiceInspections','054_ServiceWhatsAppRecipients','055_ServiceAmc','056_ServiceDispatchReschedule','057_ServiceAutomation','058_ServiceMobile','059_ServiceSpares','060_ServiceOrders','061_WorkspaceCore','062_Projects','063_Crm','064_CrmRecords','065_ProjectRecords','066_ServiceWorkflow','067_ServiceVisitTime','068_ServiceBilling','069_PortalDocuments','070_ServiceStandby')
foreach($f in $files){
  "== $f"
  sqlcmd -S $Server -E -C -d $Database -I -b -i (Join-Path $dir "$f.sql") | Out-Null
  if($LASTEXITCODE -ne 0){throw "$f failed"}
  $v=Join-Path $dir "${f}_Validation.sql"
  if(Test-Path $v){
    $rows=sqlcmd -S $Server -E -C -d $Database -I -b -h -1 -W -s '|' -i $v
    $bad=$rows | Where-Object { $_ -match '\|\s*0\s*\|' }
    if($bad){ $bad; throw "$f validation has failing rows" }
    "   validation ok"
  }
}
"All Service migrations applied and validated on $Database."
