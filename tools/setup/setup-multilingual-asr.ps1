# SPDX-License-Identifier: GPL-3.0-only
param([switch]$ReusePackages)
$ErrorActionPreference='Stop'
$capriMultilingualRoot=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
Set-Location -LiteralPath $capriMultilingualRoot
& (Join-Path $PSScriptRoot 'setup-streaming-asr.ps1') -ReusePackages:$ReusePackages
if($LASTEXITCODE -ne 0){throw 'Could not install speech recognition dependencies.'}
& '.runtime/asr-venv/Scripts/python.exe' 'tools/setup/provision-multilingual-candidates.py' --component asr
if($LASTEXITCODE -ne 0){throw 'Could not install multilingual Parakeet.'}
& '.runtime/asr-venv/Scripts/python.exe' 'tools/setup/provision-multilingual.py' --component whisper
if($LASTEXITCODE -ne 0){throw 'Could not install multilingual Whisper.'}
