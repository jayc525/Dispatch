@echo off
setlocal
cd /d "%~dp0"
node -e "for(const name of Object.keys(require('./package.json').dependencies))require('fs').accessSync('node_modules/'+name+'/package.json')" 2>nul
if not errorlevel 1 exit /b 0
call npm.cmd install --no-save --no-audit --no-fund
exit /b %errorlevel%

