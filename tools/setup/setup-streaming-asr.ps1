param([switch]$ReusePackages)
$ErrorActionPreference = 'Stop'
$capriAsrRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
Set-Location -LiteralPath $capriAsrRoot
. (Join-Path $PSScriptRoot 'python-runtime.ps1')
$capriAsrRuntime = Get-CapriPythonRuntime -ProjectRoot $capriAsrRoot
$capriAsrUv = $capriAsrRuntime.Uv
$capriAsrBase = $capriAsrRuntime.Python
$capriAsrPython = Ensure-CapriVirtualEnvironment -ProjectRoot $capriAsrRoot -Name 'asr-venv' -Runtime $capriAsrRuntime -ReadOnly:$ReusePackages
if(-not $ReusePackages){
    & $capriAsrBase tools/setup/uv-retry.py --uv $capriAsrUv -- pip sync --require-hashes --no-config --default-index https://pypi.org/simple --index-strategy first-index --python $capriAsrPython 'config/asr-requirements.lock.txt'
    if ($LASTEXITCODE -ne 0) { throw 'Could not install speech recognition dependencies' }
}else{
    & $capriAsrPython -c 'import sherpa_onnx'
    if($LASTEXITCODE -ne 0){throw 'The existing speech recognition runtime failed verification. Select Rebuild dependencies in the Components step and retry Setup.'}
}
& $capriAsrPython tools/setup/provision-streaming-asr.py
if ($LASTEXITCODE -ne 0) { throw 'Could not provision Parakeet and the speech detector' }
