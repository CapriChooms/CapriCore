# SPDX-License-Identifier: GPL-3.0-only
function Get-CapriDefaultTarget {
    Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Programs/CapriCore'
}
function Select-CapriInitialInstallation($Installations,[version]$SetupVersion) {
    $Installations | Where-Object{[version]$_.version -le $SetupVersion} |
        Sort-Object @{Expression={[version]$_.version};Descending=$true},path | Select-Object -First 1
}
function Initialize-CapriProgramFilesTarget([string]$Target) {
    $programFiles=[Environment]::GetFolderPath('ProgramFiles')
    $folderName=if($Target -ieq (Join-Path $programFiles 'CapriCore')){'CapriCore'}
        elseif($Target -ieq (Join-Path $programFiles 'Capri')){'Capri'}
    if(-not $folderName){return}
    if(-not (Test-Path -LiteralPath $Target -PathType Container)){
        if($env:CAPRI_SETUP_LAUNCHER){
            $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
            try {
                $process=Start-Process -FilePath $env:CAPRI_SETUP_LAUNCHER -ArgumentList @('--provision-default-target',$sid,$folderName) -Verb RunAs -WindowStyle Hidden -Wait -PassThru
            } catch { throw (Text-Capri 'programFilesPermission') }
            try{if($process.ExitCode -ne 0){throw (Text-Capri 'programFilesPermission')}}
            finally{$process.Dispose()}
        } else {
            try{[IO.Directory]::CreateDirectory($Target)|Out-Null}catch{throw (Text-Capri 'programFilesPermission')}
        }
    }
    Assert-CapriNoLinks $Target
    try {
        $probe=Join-Path $Target ('.capri-write-'+[Guid]::NewGuid().ToString('N'))
        $stream=New-Object IO.FileStream($probe,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None,4096,[IO.FileOptions]::DeleteOnClose)
        $stream.Dispose()
    }catch{throw (Text-Capri 'programFilesPermission')}
}
function Get-CapriInstallations {
    param([string[]]$Candidates=@(),[switch]$NoRegistry)
    $paths=New-Object 'Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
    foreach($candidate in $Candidates){if($candidate){$null=$paths.Add($candidate)}}
    if(-not $NoRegistry){
        foreach($key in @(Get-ChildItem -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall' -ErrorAction SilentlyContinue|Where-Object{$_.PSChildName -like 'Capri.*'})){
            try{$entry=Get-ItemProperty -LiteralPath $key.PSPath -ErrorAction Stop;if($entry.InstallLocation){$null=$paths.Add([string]$entry.InstallLocation)}}catch{}
        }
        $null=$paths.Add((Get-CapriDefaultTarget))
        $null=$paths.Add((Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Programs/Capri'))
        $null=$paths.Add((Join-Path ([Environment]::GetFolderPath('ProgramFiles')) 'Capri'))
        $null=$paths.Add((Join-Path ([Environment]::GetFolderPath('ProgramFiles')) 'CapriCore'))
    }
    foreach($candidate in $paths){try{
        if(-not [IO.Path]::IsPathRooted($candidate) -or $candidate.StartsWith('\\')){continue}
        $folder=[IO.Path]::GetFullPath($candidate).TrimEnd('\');Assert-CapriNoLinks $folder
        $identity=Read-CapriJson (Join-Path $folder '.capri-install.json')
        if($identity.schemaVersion -eq 1 -and $identity.productId -eq 'capri.desktop' -and $identity.root -eq $folder -and $identity.installId -match '^[a-f0-9-]{36}$' -and $identity.version -match '^\d+\.\d+\.\d+$'){
            [PSCustomObject]@{path=$folder;version=$identity.version;installId=$identity.installId}
        }
    }catch{}}
}
function Get-CapriCompletedUpdateTarget([string]$Target,[string]$Source,[string]$Version) {
    if($Target -notmatch '^[A-Za-z]:[\\/]' -or $Target -match '[\x00-\x1f"<>|?*]'){return}
    $folder=[IO.Path]::GetFullPath($Target).TrimEnd('\')
    foreach($relative in @('.capri-install.json','.runtime/installer/state.json','config/core.local.json')){
        $file=Join-Path $folder $relative
        Assert-CapriNoLinks $file
        if(-not [IO.File]::Exists($file)){return}
    }
    $folder=Assert-CapriTarget $folder $Source $Version
    $journal=Read-CapriJson (Join-Path $folder '.runtime/installer/state.json')
    if($journal.schemaVersion -eq 1 -and $journal.status -eq 'complete' -and $journal.plan.target -eq $folder){
        return $folder
    }
}
function Save-CapriFirstLaunchChoice([string]$Target,[bool]$PreloadModels) {
    $file=Join-Path $Target 'data/desktop/first-start.json'
    Assert-CapriNoLinks $file
    Write-CapriJson $file @{schemaVersion=1;preloadModels=$PreloadModels}
}
function Wait-CapriInstalledWindow {
    param($Process,[string]$Receipt,[string]$Nonce,[int]$TimeoutSeconds,[scriptblock]$OnWaiting)
    $clock=[Diagnostics.Stopwatch]::StartNew()
    $deadlineMs=1000L*$TimeoutSeconds
    $lastSecond=-1
    $handedOff=$false
    while($true){
        if(Test-Path -LiteralPath $Receipt -PathType Leaf){
            Assert-CapriNoLinks $Receipt
            $value=Read-CapriJson $Receipt
            if($value.schemaVersion -eq 1 -and $value.nonce -ceq $Nonce -and $value.phase -ceq 'window-ready' -and ($value.pid -is [int] -or $value.pid -is [long]) -and $value.pid -gt 0){
                Remove-Item -LiteralPath $Receipt -Force
                return @{pid=$value.pid;phase='window-ready';elapsedMs=$clock.ElapsedMilliseconds}
            }
        }
        if(-not $handedOff -and $Process.HasExited){
            if($Process.ExitCode -ne 0){throw ('CapriCore launcher exited '+$Process.ExitCode)}
            # An existing desktop can consume desktop.show after the launcher exits.
            $handedOff=$true
            $deadlineMs=[Math]::Min($deadlineMs,$clock.ElapsedMilliseconds+25000L)
        }
        if($clock.ElapsedMilliseconds -ge $deadlineMs){
            throw [TimeoutException]::new(('No window-ready receipt after {0} ms (launcher exited: {1}).' -f $clock.ElapsedMilliseconds,$handedOff))
        }
        $seconds=[int][Math]::Floor($clock.Elapsed.TotalSeconds)
        if($OnWaiting -and $seconds -ne $lastSecond){
            $lastSecond=$seconds
            $null=& $OnWaiting $seconds
        }
        [Windows.Forms.Application]::DoEvents()
        Start-Sleep -Milliseconds 100
    }
}
function Start-CapriInstalledApp {
    # The first launch can spend up to 60 seconds preparing the desktop identity alone.
    param([string]$Target,[int]$TimeoutSeconds=90,[scriptblock]$OnWaiting)
    Assert-CapriNoLinks $Target
    $exe=Join-Path $Target 'Capri.exe'
    if(-not(Test-Path -LiteralPath $exe -PathType Leaf)){throw 'The installed CapriCore launcher is missing. Repair the installation.'}
    $nonce=[Guid]::NewGuid().ToString('N');$receipt=Join-Path $Target ('data/run/launch-'+$nonce+'.json')
    $start=New-Object Diagnostics.ProcessStartInfo
    $start.FileName=$exe;$start.WorkingDirectory=$Target;$start.UseShellExecute=$false;$start.CreateNoWindow=$true
    foreach($name in @($start.EnvironmentVariables.Keys|Where-Object{$_ -like 'CAPRI_*' -or $_ -in @('NODE_OPTIONS','NODE_PATH','PYTHONPATH','ELECTRON_RUN_AS_NODE','OPENCLAW_STATE_DIR','OPENCLAW_CONFIG_PATH','OPENCLAW_WORKSPACE_DIR')})){$start.EnvironmentVariables.Remove($name)}
    $start.EnvironmentVariables['CAPRI_LAUNCH_NONCE']=$nonce
    $process=[Diagnostics.Process]::Start($start)
    try{
        Wait-CapriInstalledWindow $process $receipt $nonce $TimeoutSeconds $OnWaiting
    }finally{$process.Dispose()}
}
