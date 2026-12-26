@echo off
setlocal
set "CAPRI_HOME=%~dp0..\..\"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%CAPRI_HOME%scripts\run-node.ps1" setup-spotify %*
exit /b %errorlevel%
