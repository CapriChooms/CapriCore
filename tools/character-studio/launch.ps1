# SPDX-License-Identifier: GPL-3.0-only
param([Parameter(Position=0)][string]$Model)
$ErrorActionPreference = 'Stop'

function Find-Blender {
    if ($env:CAPRI_BLENDER) {
        return (Get-Item -LiteralPath $env:CAPRI_BLENDER -ErrorAction Stop).FullName
    }
    $command = Get-Command blender.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($command) { return $command.Source }
    $installDir = Join-Path $env:ProgramFiles 'Blender Foundation'
    if (Test-Path -LiteralPath $installDir) {
        $installed = Get-ChildItem -Path "$installDir\Blender *\blender.exe" -File |
            Sort-Object { $_.VersionInfo.FileMajorPart },{ $_.VersionInfo.FileMinorPart } -Descending | Select-Object -First 1
        if ($installed) { return $installed.FullName }
    }
    $steam = (Get-ItemProperty -LiteralPath 'HKCU:\Software\Valve\Steam' -ErrorAction SilentlyContinue).SteamPath
    if ($steam) {
        $libraries = @($steam)
        $vdf = Join-Path $steam 'steamapps/libraryfolders.vdf'
        if (Test-Path -LiteralPath $vdf) {
            $libraries += foreach ($line in Get-Content -LiteralPath $vdf) {
                if ($line -match '"path"\s+"([^"]+)"') { $Matches[1].Replace('\\','\') }
            }
        }
        foreach ($library in $libraries) {
            $candidate = Join-Path $library 'steamapps/common/Blender/blender.exe'
            if (Test-Path -LiteralPath $candidate -PathType Leaf) { return $candidate }
        }
    }
    throw 'Blender 5.x is required. Set CAPRI_BLENDER to the full path to blender.exe.'
}

$binary = Find-Blender
$projects = if ($env:CAPRI_STUDIO_HOME) { $env:CAPRI_STUDIO_HOME } else {
    Join-Path $PSScriptRoot '../../data/character-studio'
}
$env:BLENDER_USER_CONFIG = [IO.Path]::GetFullPath((Join-Path $projects '.config-blender-5'))
if (!(Test-Path -LiteralPath (Join-Path $env:BLENDER_USER_CONFIG 'userpref.blend'))) {
    New-Item -ItemType Directory -Force -Path $env:BLENDER_USER_CONFIG | Out-Null
    & $binary --background --factory-startup --disable-autoexec --python-exit-code 1 --python-expr "import bpy; bpy.context.preferences.view.show_splash=False; bpy.ops.wm.save_userpref()"
    if ($LASTEXITCODE -ne 0) { throw 'Could not initialize the 3D studio configuration.' }
}
$script = Join-Path $PSScriptRoot 'studio.py'
$arguments = @('--factory-startup','--disable-autoexec','--python',('"{0}"' -f $script),'--')
if ($Model) {
    $item = Get-Item -LiteralPath $Model
    if ($item.PSIsContainer -or $item.Extension -notin '.blend','.glb','.gltf') { throw 'Select a .blend, .glb or .gltf file.' }
    $arguments += ('"{0}"' -f $item.FullName)
}
Start-Process -FilePath $binary -ArgumentList $arguments
