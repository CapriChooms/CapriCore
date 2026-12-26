@echo off
setlocal
set "CAPRI_HOME=%~dp0..\..\"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%CAPRI_HOME%scripts\setup-multilingual.ps1"
if errorlevel 1 pause
