# SPDX-License-Identifier: GPL-3.0-only
# Native presentation only; installation choices and lifecycle stay in wizard-ui.ps1.
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
if(-not ('Capri.Setup.Cyberpunk.Theme' -as [type])){
    $capriThemeSources=@(Join-Path $PSScriptRoot 'cyberpunk-theme.cs')
    $capriComparisonControl=Join-Path $PSScriptRoot 'model-comparison.cs'
    if(Test-Path -LiteralPath $capriComparisonControl){
        $capriThemeSources+=$capriComparisonControl
        $capriBrands=Join-Path $PSScriptRoot 'afterglow-brands.cs'
        if(Test-Path -LiteralPath $capriBrands){$capriThemeSources+=$capriBrands}
    }
    if(Get-Variable capriSetupAfterglow -ValueOnly -ErrorAction SilentlyContinue){
        foreach($file in @('afterglow-shell.cs','afterglow-loading.cs','afterglow-art.cs','afterglow-components.cs','afterglow-model.cs')){
            $path=Join-Path $PSScriptRoot $file
            if(Test-Path -LiteralPath $path){$capriThemeSources+=$path}
        }
    }
    # The source updater can load the theme without going through Setup.
    $capriThemeLibraryPath=$env:LIB
    try {
        $env:LIB=$null
        Add-Type -Path $capriThemeSources -ReferencedAssemblies 'System.Windows.Forms','System.Drawing'
    } finally { $env:LIB=$capriThemeLibraryPath }
}
function Initialize-CapriCyberpunkTheme($Form,$Sidebar,$Body,$Footer,$Brand,$ReleaseLabel,$Steps,$Back,$Next,$Cancel,$Pause){
    [Capri.Setup.Cyberpunk.Theme]::Attach($Form,$Sidebar,$Body,$Footer,$Brand,$ReleaseLabel,[Windows.Forms.Label[]]$Steps,$Back,$Next,$Cancel,$Pause,$false)
}
function Update-CapriCyberpunkTheme($Form){
    [Capri.Setup.Cyberpunk.Theme]::Refresh($Form)
}
