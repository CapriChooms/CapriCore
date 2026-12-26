# SPDX-License-Identifier: GPL-3.0-only
# Same immutable owner records as runtime/src/host/installation-lease.mjs.
function Get-CapriInstallLease([string]$Directory) {
    Assert-CapriNoLinks $Directory
    if(-not [IO.Directory]::Exists($Directory)){return}
    try { $files=@([IO.Directory]::EnumerateFileSystemEntries($Directory)) }
    catch [IO.DirectoryNotFoundException] {return}
    if(-not $files.Count){return}
    if($files.Count -ne 1 -or [IO.Path]::GetFileName($files[0]) -cnotmatch '^owner-[a-f0-9-]{36}\.json$'){
        throw 'Invalid installer lease directory.'
    }
    Assert-CapriNoLinks $files[0]
    if(-not [IO.File]::Exists($files[0])){return}
    $owner=Read-CapriJson $files[0]
    if($owner.schemaVersion -ne 1 -or $owner.id -cnotmatch '^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$' -or
        [IO.Path]::GetFileName($files[0]) -cne ('owner-'+$owner.id+'.json') -or
        $owner.pid -isnot [int] -or $owner.pid -le 0 -or $owner.startedAt -cnotmatch '^\d{1,32}$'){
        throw 'Invalid installer lease owner.'
    }
    return $owner
}

function Test-CapriInstallLeaseOwner($Owner) {
    if(-not $Owner){return $false}
    $process=Get-Process -Id $Owner.pid -ErrorAction SilentlyContinue
    if(-not $process){return $false}
    return [string]$process.StartTime.ToUniversalTime().Ticks -ceq $Owner.startedAt
}

function Remove-CapriInstallLease([string]$Directory,$Owner) {
    if($Owner){
        $file=Join-Path $Directory ('owner-'+$Owner.id+'.json')
        Assert-CapriNoLinks $file
        try { [IO.File]::Delete($file) }
        catch [IO.DirectoryNotFoundException] {}
    }
    try { [IO.Directory]::Delete($Directory) }
    catch {
        # A nonempty successor directory belongs to another contender.
        if([IO.Directory]::Exists($Directory) -and -not @([IO.Directory]::EnumerateFileSystemEntries($Directory)).Count){throw}
    }
}

function Enter-CapriInstallLease([string]$Cache) {
    Assert-CapriNoLinks $Cache
    [IO.Directory]::CreateDirectory($Cache) | Out-Null
    $id=[Guid]::NewGuid().ToString()
    $owner=@{schemaVersion=1; id=$id; pid=$PID; startedAt=[string](Get-Process -Id $PID).StartTime.ToUniversalTime().Ticks}
    $directory=Join-Path $Cache 'install.lock.json'
    Assert-CapriNoLinks $directory
    if([IO.File]::Exists($directory)){throw 'Another installation process is working on this folder.'}
    $prepared=Join-Path $Cache ('lease-'+$id)
    [IO.Directory]::CreateDirectory($prepared) | Out-Null
    try {
        $record=Join-Path $prepared ('owner-'+$id+'.json')
        $bytes=[Text.Encoding]::UTF8.GetBytes(($owner | ConvertTo-Json -Compress))
        $stream=[IO.File]::Open($record,'CreateNew','Write','None')
        try{$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)} finally{$stream.Dispose()}
        for($attempt=0;$attempt -lt 4;$attempt++){
            if([IO.File]::Exists($directory)){throw 'Another installation process is working on this folder.'}
            $current=Get-CapriInstallLease $directory
            if(Test-CapriInstallLeaseOwner $current){throw 'Another installation process is working on this folder.'}
            Remove-CapriInstallLease $directory $current
            try{[IO.Directory]::Move($prepared,$directory)}
            catch{if([IO.Directory]::Exists($directory)){continue};throw}
            return @{directory=$directory;owner=$owner}
        }
        throw 'Another installation process is working on this folder.'
    } finally { Remove-CapriInstallLease $prepared $owner }
}
