# SPDX-License-Identifier: GPL-3.0-only
# Called by the Setup worker under the installation lease. Never load code
# from the installed tree or stop processes by name. The engine independently
# checks for a still-running desktop or services before replacing the source.
function Stop-CapriPreviousDesktop([string]$Target,[int]$GraceMilliseconds=15000) {
    $record=Join-Path $Target 'data/run/desktop.json'
    $stop=Join-Path $Target 'data/run/desktop.stop'
    $executable=Join-Path $Target 'node_modules/electron/dist/Capri.exe'
    Assert-CapriNoLinks $record
    if(-not [IO.File]::Exists($record)){return}
    try{$owner=Read-CapriJson $record}
    catch{if(-not [IO.File]::Exists($record)){return};throw}
    if($owner.pid -isnot [int] -or $owner.pid -le 0 -or $owner.startedAt -cnotmatch '^\d{1,32}$'){return}
    if($owner.PSObject.Properties['projectRoot'] -and $owner.projectRoot -ine $Target){return}
    if(-not $owner.PSObject.Properties['executable'] -or $owner.executable -ine $executable){return}
    Assert-CapriNoLinks $executable
    Assert-CapriNoLinks $stop
    Assert-CapriArchiveSingleLink $stop
    $helper=Join-Path $PSScriptRoot '../../runtime/src/host/stop-windows-process.ps1'
    & $helper -ProcessId $owner.pid -StartedAt $owner.startedAt -ExpectedExecutable $executable `
        -StopFile $stop -WaitMilliseconds $GraceMilliseconds -Graceful -ForceAfterGrace
}
