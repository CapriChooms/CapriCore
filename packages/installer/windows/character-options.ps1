# SPDX-License-Identifier: GPL-3.0-only
function Get-CapriSetupCharacterCatalog([string]$Source,[string]$ReleaseTag) {
    $catalog=Read-CapriJson (Join-Path $Source 'packages/characters/catalog.json')
    $parsed=$ReleaseTag.TrimStart('v') -split '-',2
    $version=[version]$parsed[0]
    $entries=@($catalog.characters)
    $local=Join-Path $Source 'packages/characters/local-johnny.json'
    if(Test-Path -LiteralPath $local -PathType Leaf){$entries+=Read-CapriJson $local}
    foreach($entry in $entries){
        if($entry.accessTier -ne 'free'){continue}
        $revisions=@(foreach($candidate in $entry.revisions){
            if($candidate.channel -eq 'experimental' -and $parsed.Count -eq 1){continue}
            $minimum=$candidate.minimumCore.TrimStart('v') -split '-',2
            $maximum=$candidate.beforeCore.TrimStart('v') -split '-',2
            if($version -lt [version]$minimum[0] -or $version -ge [version]$maximum[0]){continue}
            if($version -eq [version]$minimum[0] -and $parsed.Count -gt 1 -and ($minimum.Count -eq 1 -or
                [string]$parsed[1] -lt [string]$minimum[1])){continue}
            $candidate
        })
        $revision=$revisions | Sort-Object @{Expression={[version](($_.revision -split '-',2)[0])};Descending=$true},revision -Descending | Select-Object -First 1
        if($revision){@{
            id=$entry.id;directory=$entry.directory;name=$entry.name;
            demo=[bool]($entry.PSObject.Properties['demo'] -and $entry.demo);
            hidden=[bool]($entry.PSObject.Properties['hidden'] -and $entry.hidden);
            voiceModes=@(if($entry.PSObject.Properties['voiceModes']){$entry.voiceModes});
            revision=$revision.revision;artifact=$revision.artifact;
            voices=@($entry.voices | Where-Object {$_.channel -eq $revision.channel})
        }}
    }
}
function Get-CapriSetupCharacterArchive([string]$File,[string]$Target) {
    $paths=@((Join-Path $sourceRoot ('.bundled-characters/'+$File)))
    if($Target){$paths+=(Join-Path $Target ('.runtime/character-artifacts/'+$File))}
    if($env:CAPRI_SETUP_LAUNCHER -and [IO.Path]::IsPathRooted($env:CAPRI_SETUP_LAUNCHER)){
        $paths+=(Join-Path (Split-Path -Parent $env:CAPRI_SETUP_LAUNCHER) $File)
    }
    $paths | Where-Object {Test-Path -LiteralPath $_ -PathType Leaf} | Select-Object -First 1
}
function Get-CapriSetupStockVoice($Character,[string]$Mode){
    if(-not $Character -or $Mode -notin @('bundled','qwen','qwen-ru')){return $null}
    $id=switch($Character.id){
        'capri'{if($Mode -eq 'qwen-ru'){'capri-ru-v1'}else{'capri-en-v1'}}
        'johnny'{if($Mode -eq 'bundled'){'johnny-en-v1'}elseif($Mode -eq 'qwen-ru'){'johnny-ru-v1'}}
    }
    if(-not $id){return $null}
    $voice=$Character.voices | Where-Object {$_.id -eq $id} | Select-Object -First 1
    if($voice){@{id=$Character.id;voiceId=$id;name=$voice.name;revision=$voice.revision;artifact=$voice.artifact}}
}
function Get-CapriSetupRegistry([string]$Target) {
    try {
        if(-not $Target){return $null}
        $file=Join-Path $Target 'data/characters.json'
        Assert-CapriNoLinks $file
        if(-not (Test-Path -LiteralPath $file -PathType Leaf) -or (Get-Item -LiteralPath $file).Length -gt 1MB){return $null}
        $registry=Read-CapriJson $file
        if($registry.schemaVersion -eq 1 -and $registry.PSObject.Properties['active'] -and
            $registry.PSObject.Properties['initialized'] -and $registry.initialized -is [bool] -and
            $registry.PSObject.Properties['installed'] -and $registry.installed -is [array]){
            return $registry
        }
    } catch { return $null } # The worker will verify the actual installation.
}
function Get-CapriSetupCharacterEstimate($Entry,[string]$Target) {
    if(-not $Entry){return @{downloadBytes=0;requiredBytes=0}}
    $registry=Get-CapriSetupRegistry $Target
    $installed=$registry -and @($registry.installed|Where-Object {
        $voiceId=if($_.PSObject.Properties['voiceId']){$_.voiceId}else{$null}
        $_.characterId -eq $Entry.id -and $_.revision -eq $Entry.revision -and
        $voiceId -eq $Entry['voiceId'] -and $_.inventorySha256 -eq $Entry.artifact.inventorySha256
    }).Count -gt 0
    if($installed){return @{downloadBytes=0;requiredBytes=0}}
    $offline=Get-CapriSetupCharacterArchive $Entry.artifact.file $Target
    $download=if($offline){0}else{[long]$Entry.artifact.bytes}
    return @{
        downloadBytes=$download
        requiredBytes=$download+[long]$Entry.artifact.unpackedBytes+4MB
    }
}
function Get-CapriSetupBundledCharacterCacheBytes($Entries,[string]$Source,[string]$Target) {
    $total=0L
    foreach($entry in $Entries) {
        foreach($artifact in @($entry.artifact)+@($entry.voices|ForEach-Object {$_.artifact})) {
            $included=Join-Path $Source ('.bundled-characters/'+$artifact.file)
            if(-not (Test-Path -LiteralPath $included -PathType Leaf)){continue}
            if($Target){
                $cached=Join-Path $Target ('.runtime/character-artifacts/'+$artifact.file)
                if((Test-Path -LiteralPath $cached -PathType Leaf) -and
                    (Get-Item -LiteralPath $cached).Length -eq [long]$artifact.bytes){continue}
            }
            $total+=[long]$artifact.bytes
        }
    }
    return $total
}
