@echo off
cd /d "%~dp0"
call Ensure-Dependencies.cmd
if errorlevel 1 (pause & exit /b 1)
powershell.exe -NoProfile -File "%~dp0Start-Neon.ps1"
if errorlevel 1 pause


