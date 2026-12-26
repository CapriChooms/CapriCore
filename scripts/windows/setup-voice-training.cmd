@echo off
setlocal
set "CAPRI_HOME=%~dp0..\..\"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%CAPRI_HOME%scripts\setup-voice-training.ps1" %*
exit /b %errorlevel%
