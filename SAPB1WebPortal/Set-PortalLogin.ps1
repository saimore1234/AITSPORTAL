<#
 Sets the portal's own administrator sign-in (user-secrets of SAPB1.Api, outside the repository, never committed):
   Auth:PortalUsername and Auth:PortalPasswordHash (PBKDF2, the same format the portal verifies).
 Without these the portal refuses every sign-in. Run once per computer:  .\Set-PortalLogin.ps1 -Username admin
 Portal users created in Administration (for example the seven Service roles) sign in with their own passwords as usual.
#>
param([Parameter(Mandatory)][string]$Username)
$ErrorActionPreference='Stop'
$s1=Read-Host 'New password (min 10 characters)' -AsSecureString
$s2=Read-Host 'Repeat password' -AsSecureString
$b=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($s1); $pw=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($b)
$c=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($s2); $pw2=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($c)
if($pw -ne $pw2 -or $pw.Length -lt 10){ throw 'Passwords differ or are shorter than 10 characters.' }
$salt=New-Object byte[] 16; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($salt)
$kdf=New-Object Security.Cryptography.Rfc2898DeriveBytes($pw,$salt,600000,[Security.Cryptography.HashAlgorithmName]::SHA256)
$hash="600000.$([Convert]::ToBase64String($salt)).$([Convert]::ToBase64String($kdf.GetBytes(32)))"
$proj=Join-Path $PSScriptRoot 'backend\SAPB1.Api'
dotnet user-secrets set 'Auth:PortalUsername' $Username --project $proj | Out-Null
dotnet user-secrets set 'Auth:PortalPasswordHash' $hash --project $proj | Out-Null
'Done. Restart the portal (Stop-ServicePortal.ps1, then Start-ServicePortal.ps1) and sign in as ' + $Username
