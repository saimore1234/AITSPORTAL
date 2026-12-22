@echo off
setlocal
cd /d "%~dp0"
if exist "%LOCALAPPDATA%\AITS\dotnet8\dotnet.exe" (
  set "DOTNET_ROOT=%LOCALAPPDATA%\AITS\dotnet8"
  set "PATH=%LOCALAPPDATA%\AITS\dotnet8;%PATH%"
)
curl.exe -fs --max-time 4 http://localhost:5393/api/health/ready >nul && goto ready
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0Start-ServicePortal.ps1" -ApiPort 5122 -WebPort 5393
if errorlevel 1 (
  pause
  exit /b 1
)
echo Waiting for the portal and database...
for /l %%i in (1,1,360) do (
  curl.exe -fs --max-time 3 http://localhost:5393/api/health/ready >nul && goto ready
  timeout /t 2 /nobreak >nul
)
echo Portal startup timed out. Check the logs in "%LOCALAPPDATA%\AITS\run".
pause
exit /b 1
:ready
if /i "%~1"=="--check" exit /b 0
start "" "http://localhost:5393/customer"
