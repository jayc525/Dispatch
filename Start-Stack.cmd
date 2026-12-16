@echo off
setlocal
cd /d "%~dp0"
set DISPATCH_DATABASE_URL=
set DISPATCH_ENGINE=
docker info >nul
if errorlevel 1 goto failed
call Ensure-Dependencies.cmd
if errorlevel 1 goto failed
docker compose up -d --wait --wait-timeout 180
if errorlevel 1 goto failed
node check-stack.js
if errorlevel 1 goto failed
set DISPATCH_STACK=1
call Start-Neon.cmd
exit /b
:failed
echo Startup stopped before connecting to Neon. Check the error above.
pause
exit /b 1

