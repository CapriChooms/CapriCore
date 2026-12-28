# SPDX-License-Identifier: GPL-3.0-only
param(
    [Parameter(Mandatory=$true)][int]$ProcessId,
    [Parameter(Mandatory=$true)][string]$StartedAt,
    [Parameter(Mandatory=$true)][string]$StopFile,
    [Parameter(Mandatory=$true)][int]$WaitMilliseconds,
    [string]$ExpectedExecutable,
    [switch]$Graceful,
    [switch]$ForceAfterGrace
)
$ErrorActionPreference = 'Stop'
function Request-CapriDesktopExit {
    # Never follow a redirected installation or truncate an existing stop signal.
    $dist = [IO.Path]::GetDirectoryName($ExpectedExecutable)
    $root = [IO.Path]::GetFullPath([IO.Path]::Combine($dist, '..\..\..'))
    $paths = [StringComparer]::OrdinalIgnoreCase
    if (-not $paths.Equals($ExpectedExecutable, [IO.Path]::Combine($root, 'node_modules\electron\dist\Capri.exe')) -or
        -not $paths.Equals($StopFile, [IO.Path]::Combine($root, 'data\run\desktop.stop'))) {
        throw 'Unexpected desktop installation path.'
    }
    foreach ($file in @($ExpectedExecutable, $StopFile)) {
        for ($directory = [IO.Path]::GetDirectoryName($file); $directory; $directory = [IO.Path]::GetDirectoryName($directory)) {
            if ([IO.File]::GetAttributes($directory) -band [IO.FileAttributes]::ReparsePoint) {
                throw 'The desktop installation contains a linked directory.'
            }
        }
        if ([IO.File]::Exists($file)) {
            $item = Get-Item -Force -LiteralPath $file
            if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.LinkType -eq 'HardLink') {
                if ($item.LinkType -eq 'HardLink' -and $paths.Equals($file, $ExpectedExecutable)) {
                    throw 'node_modules\electron\dist\Capri.exe has another hard link. Quit CapriCore from the tray, then retry Setup.'
                }
                throw 'The desktop installation contains a linked file.'
            }
        }
    }
    if ([IO.File]::Exists($StopFile)) { return }
    $signal = [IO.File]::Open($StopFile, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::Read)
    try {
        $bytes = [Text.Encoding]::ASCII.GetBytes("stop`n")
        $signal.Write($bytes, 0, $bytes.Length)
    } finally { $signal.Dispose() }
}
# One process handle and one wait replace repeated PowerShell launches. The
# creation timestamp must match before either writing a lifeline or terminating.
$capriTarget = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
if ($null -eq $capriTarget) { exit 0 }
try {
    # Opening the handle pins the process identity throughout the wait.
    $null = $capriTarget.Handle
    if ($capriTarget.StartTime.ToUniversalTime().Ticks.ToString() -ne $StartedAt) { exit 0 }
    if ($ExpectedExecutable) {
        if (-not $Graceful -or -not [StringComparer]::OrdinalIgnoreCase.Equals($capriTarget.MainModule.FileName, $ExpectedExecutable)) {
            throw 'The running desktop does not match this installation.'
        }
        Request-CapriDesktopExit
    } elseif ($Graceful) {
        [System.IO.File]::WriteAllText($StopFile, "stop`n")
    } else {
        Stop-Process -InputObject $capriTarget -ErrorAction Stop
    }
    if (-not $capriTarget.WaitForExit($WaitMilliseconds)) {
        if ($Graceful -and $ForceAfterGrace) {
            try { $capriTarget.Kill() } catch { if (-not $capriTarget.HasExited) { throw } }
            if ($capriTarget.WaitForExit(5000)) { exit 0 }
        }
        throw 'The managed service did not finish its shutdown. Its process marker was preserved.'
    }
} finally {
    $capriTarget.Dispose()
}
