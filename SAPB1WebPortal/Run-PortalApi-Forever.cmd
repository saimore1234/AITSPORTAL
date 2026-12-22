@echo off
rem Keeps the AITS API running: if it stops or crashes, it is started again after 3 seconds.
rem Usage: double-click, or run from a terminal. Close this window to stop it for good.
rem Optional: to start at Windows sign-in, put a shortcut to this file in  shell:startup
cd /d "%~dp0backend\SAPB1.Api"
set ASPNETCORE_ENVIRONMENT=Development
set ASPNETCORE_URLS=http://0.0.0.0:5122
:again
echo [%date% %time%] starting API on port 5122
dotnet run --no-launch-profile
echo [%date% %time%] API stopped, restarting in 3 seconds...
timeout /t 3 /nobreak >nul
goto again
