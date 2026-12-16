@echo off
setlocal
set DISPATCH_ENGINE=sqlite
set DISPATCH_STACK=0
set DISPATCH_DATABASE_URL=
cd /d "%~dp0"
call Ensure-Dependencies.cmd
if errorlevel 1 (pause & exit /b 1)
node build.js
if errorlevel 1 goto failed
node server.js --open
:failed
pause


