param(
    [Parameter(Mandatory=$true)][string]$Source,
    [Parameter(Mandatory=$true)][string]$Destination,
    [Parameter(Mandatory=$true)][string]$Version,
    [string]$VoicePack,
    [string]$StagedCharacterFiles,
    [string]$JohnnyArchive,
    [string]$StagedJohnnyVoiceFiles,
    [string]$CameraPack,
    [string]$UvArchive,
    [string]$SignTool,
    [string]$SigningThumbprint,
    [uri]$TimestampUrl
)
# SPDX-License-Identifier: GPL-3.0-only
$ErrorActionPreference='Stop'
$sign = [bool]($SignTool -or $SigningThumbprint -or $TimestampUrl)
if ($sign) {
    if (-not $SignTool -or -not (Test-Path -LiteralPath $SignTool -PathType Leaf) -or
        $SigningThumbprint -notmatch '^[a-f0-9]{40}$' -or -not $TimestampUrl -or
        -not $TimestampUrl.IsAbsoluteUri -or $TimestampUrl.Scheme -notin @('http', 'https') -or
        $TimestampUrl.UserInfo) {
        throw 'A Windows SDK SignTool path, code-signing certificate thumbprint and RFC 3161 timestamp URL are required.'
    }
    $certificate = Get-Item -LiteralPath ('Cert:\CurrentUser\My\' + $SigningThumbprint) -ErrorAction SilentlyContinue
    if (-not $certificate -or -not $certificate.HasPrivateKey -or
        $certificate.NotBefore -gt (Get-Date) -or $certificate.NotAfter -le (Get-Date)) {
        throw 'The current user certificate store has no valid signing certificate with that thumbprint and a private key.'
    }
}
. (Join-Path $PSScriptRoot '../../packages/installer/windows/common.ps1')
$capriBuildRoot=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
if($Version -notmatch '^\d+\.\d+\.\d+$'){throw 'Invalid package version.'}
$releaseRoot=(Join-Path $capriBuildRoot 'release')+'\'
foreach($folder in @($Source,$Destination)){if(-not [IO.Path]::GetFullPath($folder).StartsWith($releaseRoot,[StringComparison]::OrdinalIgnoreCase)){throw 'Installer build inputs and outputs must stay in release.'}}
[IO.Directory]::CreateDirectory($Destination)|Out-Null
Add-Type -AssemblyName System.IO.Compression.FileSystem
$payload=Join-Path $Destination 'source.zip'
# build-installer.mjs writes the payload with portable entry names and Unix modes.
if(-not (Test-Path -LiteralPath $payload -PathType Leaf)){throw 'The source payload is missing. Run build-installer.mjs.'}
# Verify the bytes that will be embedded, including changes made after source export.
$archive=[IO.Compression.ZipFile]::OpenRead($payload)
try {
    $manifestEntry=$archive.GetEntry('SOURCE_MANIFEST.json')
    if(-not $manifestEntry -or $manifestEntry.Length -gt 2MB){throw 'Invalid source payload manifest. Export the source again before building Setup.'}
    $reader=[IO.StreamReader]::new($manifestEntry.Open())
    try{$manifest=$reader.ReadToEnd()|ConvertFrom-Json}finally{$reader.Dispose()}
    if($manifest.schemaVersion -notin @(1,2) -or -not $manifest.files){throw 'Invalid source payload manifest.'}
    $entries=[Collections.Generic.Dictionary[string,IO.Compression.ZipArchiveEntry]]::new([StringComparer]::Ordinal)
    foreach($entry in $archive.Entries){
        $name=$entry.FullName.Replace('\','/')
        if($entry -eq $manifestEntry -or $name.EndsWith('/')){continue}
        $entries.Add($name,$entry)
    }
    if($entries.Count -ne $manifest.files.Count){throw 'Source payload file list differs from its manifest. Export the source again before building Setup.'}
    $algorithm=[Security.Cryptography.SHA256]::Create()
    try {
        foreach($file in $manifest.files){
            $entry=$null
            if(-not $entries.TryGetValue([string]$file.path,[ref]$entry)){
                throw ('Source payload manifest lists a missing or duplicate file: '+$file.path)
            }
            $stream=$entry.Open()
            try{$hash=([BitConverter]::ToString($algorithm.ComputeHash($stream))).Replace('-','').ToLowerInvariant()}
            finally{$stream.Dispose()}
            if($entry.Length -ne $file.bytes -or $hash -cne $file.sha256){
                throw ('Source payload checksum mismatch: '+$file.path+'. Export the source again before building Setup.')
            }
            $null=$entries.Remove($file.path)
        }
    }finally{$algorithm.Dispose()}
}finally{$archive.Dispose()}
$checksum=(Get-CapriHash $payload)
$voiceChecksum=''
$voiceResource=@()
if($VoicePack){
    $VoicePack=[IO.Path]::GetFullPath($VoicePack)
    if(-not $VoicePack.StartsWith($releaseRoot,[StringComparison]::OrdinalIgnoreCase)){throw 'Voice build input must stay in release.'}
    Assert-CapriNoLinks $VoicePack
    $null=Assert-CapriVoicePack $VoicePack
    $voicePayload=Join-Path $Destination 'voice.zip'
    [IO.Compression.ZipFile]::CreateFromDirectory($VoicePack,$voicePayload,[IO.Compression.CompressionLevel]::Optimal,$false)
    $voiceChecksum=Get-CapriHash $voicePayload
    $voiceResource=@('/resource:'+$voicePayload+',CapriVoicePayload')
}
$cameraChecksum=''
$cameraResource=@()
if($CameraPack){
    $CameraPack=[IO.Path]::GetFullPath($CameraPack)
    if(-not $CameraPack.StartsWith($releaseRoot,[StringComparison]::OrdinalIgnoreCase)){throw 'Camera build input must stay in release.'}
    Assert-CapriNoLinks $CameraPack
    $expected=@('capri-camera-host.exe','capri-camera-x64.dll','capri-camera-x86.dll','THIRD-PARTY-LICENSES.txt')
    if(@(Get-ChildItem -LiteralPath $CameraPack -Force).Count -ne $expected.Count){throw 'Unexpected files in the camera payload.'}
    foreach($name in $expected){
        $file=Join-Path $CameraPack $name
        Assert-CapriNoLinks $file
        if(-not (Test-Path -LiteralPath $file -PathType Leaf)){throw 'The camera payload is incomplete.'}
        if($sign -and $name -match '\.(exe|dll)$'){
            & $SignTool sign /s My /sha1 $SigningThumbprint /fd SHA256 /tr $TimestampUrl.AbsoluteUri /td SHA256 $file
            if($LASTEXITCODE -ne 0){throw 'Camera component signing failed.'}
            & $SignTool verify /pa /all /tw $file
            if($LASTEXITCODE -ne 0){throw 'Camera component signature verification failed.'}
        }
    }
    $cameraPayload=Join-Path $Destination 'camera.zip'
    [IO.Compression.ZipFile]::CreateFromDirectory($CameraPack,$cameraPayload,[IO.Compression.CompressionLevel]::Optimal,$false)
    $cameraChecksum=(Get-CapriHash $cameraPayload)
    $cameraResource=@('/resource:'+$cameraPayload+',CapriCameraPayload')
}
$uvResource=@()
$uvChecksum=''
if($UvArchive){
    $UvArchive=[IO.Path]::GetFullPath($UvArchive)
    if(-not $UvArchive.StartsWith($releaseRoot,[StringComparison]::OrdinalIgnoreCase)){throw 'UV build input must stay in release.'}
    Assert-CapriNoLinks $UvArchive
    $uvSpec=(Read-CapriJson (Join-Path $Source 'config/installer.json')).artifacts.uv
    if((Get-Item -LiteralPath $UvArchive).Length -ne $uvSpec.bytes -or (Get-CapriHash $UvArchive) -cne $uvSpec.sha256){throw 'Bundled uv archive differs from its pinned manifest.'}
    $uvPayload=Join-Path $Destination 'uv-payload.zip'
    $zip=[IO.Compression.ZipFile]::Open($uvPayload,[IO.Compression.ZipArchiveMode]::Create)
    try{$null=[IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$UvArchive,'uv.zip',[IO.Compression.CompressionLevel]::NoCompression)}
    finally{$zip.Dispose()}
    $uvChecksum=Get-CapriHash $uvPayload
    $uvResource=@('/resource:'+$uvPayload+',CapriUvPayload')
}
$characterResource=@()
$characterChecksum=''
$characterArchives=@(
    if($StagedCharacterFiles){
        $catalog=Read-CapriJson (Join-Path $Source 'packages/characters/catalog.json')
        $entries=@($catalog.characters | Where-Object {$_.accessTier -eq 'free'} | ForEach-Object {$_.revisions; $_.voices})
        foreach($name in $StagedCharacterFiles.Split(',')){
            if($name -cnotmatch '^[a-z0-9][a-z0-9.-]*\.tar\.gz$'){throw 'Invalid staged character archive name.'}
            $spec=$entries | Where-Object {$_.artifact.file -ceq $name} | Select-Object -First 1
            @{path=(Join-Path $Destination $name); spec=$spec}
        }
    }
    if($JohnnyArchive){
        $local=Read-CapriJson (Join-Path $Source 'packages/characters/local-johnny.json')
        $name=[IO.Path]::GetFileName($JohnnyArchive)
        $spec=$local.revisions | Where-Object {$_.artifact.file -ceq $name} | Select-Object -First 1
        @{path=$JohnnyArchive; spec=$spec}
        if($StagedJohnnyVoiceFiles){
            foreach($name in $StagedJohnnyVoiceFiles.Split(',')){
                if($name -cnotmatch '^[a-z0-9][a-z0-9.-]*\.tar\.gz$'){throw 'Invalid staged voice archive name.'}
                $spec=$local.voices | Where-Object {$_.artifact.file -ceq $name} | Select-Object -First 1
                @{path=(Join-Path $Destination $name); spec=$spec}
            }
        }
    }
)
if($characterArchives.Count){
    $characterBytes=0L
    $names=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    foreach($archive in $characterArchives){
        $archive.path=[IO.Path]::GetFullPath($archive.path)
        $name=[IO.Path]::GetFileName($archive.path)
        if(-not $archive.path.StartsWith($releaseRoot,[StringComparison]::OrdinalIgnoreCase)){
            throw 'Character build input must stay in release.'
        }
        Assert-CapriNoLinks $archive.path
        if(-not $names.Add($name) -or -not $archive.spec -or
            -not (Test-Path -LiteralPath $archive.path -PathType Leaf) -or
            (Get-Item -LiteralPath $archive.path).Length -ne $archive.spec.artifact.bytes -or
            (Get-CapriHash $archive.path) -cne $archive.spec.artifact.sha256){
            throw ('Bundled character archive differs from its pinned manifest: '+$name)
        }
        $characterBytes+=[long]$archive.spec.artifact.bytes
    }
    if($characterBytes -gt 128MB){throw 'Bundled character archives exceed the launcher payload limit.'}
    $characterPayload=Join-Path $Destination 'characters.zip'
    $zip=[IO.Compression.ZipFile]::Open($characterPayload,[IO.Compression.ZipArchiveMode]::Create)
    try{
        foreach($archive in $characterArchives){
            $name=[IO.Path]::GetFileName($archive.path)
            $null=[IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$archive.path,$name,[IO.Compression.CompressionLevel]::NoCompression)
        }
    }
    finally{$zip.Dispose()}
    $characterChecksum=Get-CapriHash $characterPayload
    $characterResource=@('/resource:'+$characterPayload+',CapriCharactersPayload')
}
$generated=Join-Path $Destination 'PayloadInfo.cs'
$assemblyVersion=$Version+'.0'
[IO.File]::WriteAllText($generated,('[assembly:System.Reflection.AssemblyTitle("CapriCore Setup")]'+[Environment]::NewLine+'[assembly:System.Reflection.AssemblyVersion("'+$assemblyVersion+'")]'+[Environment]::NewLine+'internal static class CapriPayloadInfo { internal const string Sha256="'+$checksum+'"; internal const string VoiceSha256="'+$voiceChecksum+'"; internal const string CameraSha256="'+$cameraChecksum+'"; internal const string UvSha256="'+$uvChecksum+'"; internal const string CharactersSha256="'+$characterChecksum+'"; }'))
$icon=Join-Path $Destination 'setup.ico'
# Preserve every size from the reviewed application icon, including small taskbar
# and Explorer variants, instead of rasterizing the old fallback avatar.
Copy-Item -LiteralPath (Join-Path $Source 'assets/default/app.ico') -Destination $icon -Force
$csc=Join-Path $env:SystemRoot 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
if(-not(Test-Path -LiteralPath $csc)){throw 'The Windows .NET Framework compiler is unavailable.'}
$exe=Join-Path $Destination ('CapriSetup-'+$Version+'.exe')
$buildExe = $exe
if ($sign) {
    $staging = Join-Path $Destination '.signing'
    [IO.Directory]::CreateDirectory($staging) | Out-Null
    $buildExe = Join-Path $staging ([IO.Path]::GetFileName($exe))
}
& $csc /nologo /target:winexe /platform:x64 /optimize+ ('/out:'+$buildExe) ('/win32icon:'+$icon) ('/win32manifest:'+(Join-Path $capriBuildRoot 'packages/installer/windows/launcher.manifest')) ('/resource:'+$payload+',CapriPayload') ('/resource:'+(Join-Path $Source 'config/installer-text.json')+',CapriSetupTranslations') @voiceResource @cameraResource @uvResource @characterResource /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll (Join-Path $capriBuildRoot 'packages/installer/windows/launcher.cs') (Join-Path $capriBuildRoot 'packages/installer/windows/setup-localization.cs') $generated
if($LASTEXITCODE -ne 0){throw 'Installer launcher compilation failed.'}
if ($sign) {
    & $SignTool sign /s My /sha1 $SigningThumbprint /fd SHA256 /tr $TimestampUrl.AbsoluteUri /td SHA256 $buildExe
    if ($LASTEXITCODE -ne 0) { throw 'Authenticode signing or timestamping failed.' }
    & $SignTool verify /pa /all /tw $buildExe
    if ($LASTEXITCODE -ne 0) { throw 'SignTool could not verify the timestamped Authenticode signature.' }
    $signature = Get-AuthenticodeSignature -LiteralPath $buildExe
    if ($signature.Status -ne 'Valid' -or -not $signature.TimeStamperCertificate -or
        $signature.SignerCertificate.Thumbprint -ine $SigningThumbprint) {
        throw 'The installer signature is invalid, lacks a timestamp or uses a different certificate.'
    }
    Move-Item -LiteralPath $buildExe -Destination $exe -ErrorAction Stop
}
Write-Output $exe
