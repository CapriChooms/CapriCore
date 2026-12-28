# Loaded by wizard.ps1, which owns DPI initialization, diagnostics and the recovery lease.
# SPDX-License-Identifier: GPL-3.0-only
. (Join-Path $PSScriptRoot 'common.ps1')
. (Join-Path $PSScriptRoot 'install-discovery.ps1')
. (Join-Path $PSScriptRoot 'settings-recovery.ps1')
. (Join-Path $PSScriptRoot 'installed-models.ps1')
. (Join-Path $PSScriptRoot 'localization.ps1')
. (Join-Path $PSScriptRoot 'memory-budget.ps1')
. (Join-Path $PSScriptRoot 'model-language-recommendations.ps1')
. (Join-Path $PSScriptRoot 'model-comparison-ui.ps1')
. (Join-Path $PSScriptRoot 'character-options.ps1')
. (Join-Path $PSScriptRoot 'storage-estimate.ps1')
. (Join-Path $PSScriptRoot 'install-progress.ps1')
. (Join-Path $PSScriptRoot 'install-progress-ui.ps1')
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$capriSetupAfterglow=$true
. (Join-Path $PSScriptRoot 'cyberpunk-theme.ps1')
[Capri.Setup.Cyberpunk.Theme]::UseSetupPalette()
[Capri.Setup.Cyberpunk.AfterglowArt]::Directory=Join-Path $PSScriptRoot 'afterglow'
$sourceRoot=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../..')).Path
if(-not $VerificationDirectory -or $VerificationFault -eq 'page-cache'){
    $culture=if($Language){$Language}else{[Globalization.CultureInfo]::CurrentUICulture.Name}
    $scaleDpi=if($VerificationDirectory -and $VerificationDpi){$VerificationDpi}else{[Capri.Setup.Display]::Dpi([IntPtr]::Zero)}
    $loadingImage=if($VerificationDirectory){Join-Path $VerificationDirectory 'loading.png'}else{''}
    $script:setupLoading=[Capri.Setup.Cyberpunk.SetupLoading]::new($sourceRoot,$culture,$scaleDpi,$loadingImage)
}
$manifest=Read-CapriJson (Join-Path $sourceRoot 'config/installer.json')
$script:catalogProfiles=@($manifest.profiles)
$script:currentModelProfile=$null
$script:installedModelNames=New-Object 'Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
$storageCatalog=Read-CapriStorageCatalog $sourceRoot
$script:asrChoiceIds=@('auto','parakeet-tdt-0.6b-v2')+@($storageCatalog.asrModels | ForEach-Object {$_.id})
$memoryEstimates=Read-CapriJson (Join-Path $sourceRoot 'config/memory-estimates.json')
$modelComparison=Read-CapriJson (Join-Path $sourceRoot 'config/installer-model-comparison.json')
$modelBenchmark=$null
$modelBenchmarkPath=Join-Path $sourceRoot 'packages/runtime/src/hardware/model-language-benchmark.json'
try{
    if(Test-Path -LiteralPath $modelBenchmarkPath){$modelBenchmark=Read-CapriJson $modelBenchmarkPath}
}catch{
    $script:uiDiagnostics.Record('model-benchmark-unavailable',$_.Exception.GetType().Name)
}
$catalog=Read-CapriJson (Join-Path $sourceRoot 'apps/shared/languages.json')
$locales=Read-CapriJson (Join-Path $sourceRoot 'config/installer-languages.json')
$interfaceLocales=Read-CapriJson (Join-Path $sourceRoot 'config/interface-locales.json')
$translations=Read-CapriJson (Join-Path $sourceRoot 'config/installer-text.json')
$surveyTranslations=Read-CapriJson (Join-Path $sourceRoot 'config/installer-survey-text.json')
$characterTranslations=Read-CapriJson (Join-Path $sourceRoot 'config/installer-character-text.json')
$progressTranslations=Read-CapriJson (Join-Path $sourceRoot 'config/installer-progress-text.json')
$script:uiDiagnostics.Record('ui-build',((Read-CapriJson (Join-Path $sourceRoot 'config/release.json')).tag))
$installerLanguage=Get-CapriInstallerCulture $(if($Language){$Language}else{[Globalization.CultureInfo]::CurrentUICulture.Name}) $locales
$hardware=@{ramGiB=0;
    threads=[Environment]::ProcessorCount;
    gpu='';
    vramGiB=0;availableRamGiB=$null;availableVramGiB=$null}
try{$hardware.ramGiB=[Math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory/1GB,1);
    $hardware.gpu=((Get-CimInstance Win32_VideoController|ForEach-Object{$_.Name}) -join ', ')}catch{}
Update-CapriMemorySnapshot $hardware
if($hardware.ramGiB -eq 0){try{Add-Type -AssemblyName Microsoft.VisualBasic;
        $memory=New-Object Microsoft.VisualBasic.Devices.ComputerInfo;
        $hardware.ramGiB=[Math]::Round($memory.TotalPhysicalMemory/1GB,1)}catch{}}
$amdVoice=(Read-CapriJson (Join-Path $sourceRoot 'config/voice-runtime.json')).amdWindows
$rocmVoice=($hardware.gpu -notmatch 'NVIDIA') -and (Test-CapriRocmVoiceGpu ($hardware.gpu -split ',\s*') $amdVoice ([Environment]::OSVersion.Version.Build))
$voiceGpu=($hardware.gpu -match 'NVIDIA') -or $rocmVoice
if(-not $BundledVoicePack -and (Test-Path -LiteralPath (Join-Path $sourceRoot '.bundled-voice/voice-profile.json'))){$BundledVoicePack=Join-Path $sourceRoot '.bundled-voice'}
if($BundledVoicePack){$BundledVoicePack=Assert-CapriVoicePack $BundledVoicePack}
$voiceCatalog=(Read-CapriJson (Join-Path $sourceRoot 'config/tts-catalog.json')).models
$qwenVoice=@($voiceCatalog|Where-Object{$_.id -eq 'qwen3-tts-0.6b-base'})[0]
$russianVoice=@($voiceCatalog|Where-Object{$_.id -eq 'qwen3-tts-1.7b-capri-ru'})[0]
$russianPack=(Read-CapriJson (Join-Path $sourceRoot 'config/qwen-ru-voice.json')).pack
$russianVoiceLabel=$russianVoice.name+' / CPU / NVIDIA CUDA'
function Test-CapriRussianVoicePack([string]$Folder) {
    if(-not $Folder){return $false}
    try{
        foreach($entry in $russianPack.files){
            $file=Join-Path $Folder $entry.file
            Assert-CapriNoLinks $file
            if(-not(Test-Path -LiteralPath $file -PathType Leaf) -or
               (Get-Item -LiteralPath $file -Force).Length -ne $entry.bytes -or
               (Get-CapriHash $file) -ne $entry.sha256){return $false}
        }
        return $true
    }catch{return $false}
}
$script:bundledRussianVoiceAvailable=$BundledVoicePack -and (Test-CapriRussianVoicePack (Join-Path $BundledVoicePack 'russian'))
$script:russianVoiceAvailable=$script:bundledRussianVoiceAvailable
$recommendation='minimal'
foreach($candidate in @($manifest.profiles|Where-Object{$_.id -in @('balanced','desktop','quality')})){
    $ram=Get-CapriRequiredRam $candidate $hardware $memoryEstimates
    if((Test-CapriProfileRam $hardware.ramGiB $ram) -and (Test-CapriAvailableModelRam $candidate $hardware $memoryEstimates 'auto') -and ($candidate.id -eq 'balanced' -or $hardware.vramGiB -ge ($candidate.recommendedVramGiB-0.125))){$recommendation=$candidate.id}
}
$version=(Read-CapriJson (Join-Path $sourceRoot 'package.json')).version
$releaseTag=(Read-CapriJson (Join-Path $sourceRoot 'config/release.json')).tag
$setupCharacterCatalog=@(Get-CapriSetupCharacterCatalog $sourceRoot $releaseTag)
$displayVersion=$version
if($releaseTag -cmatch '^v(\d+\.\d+\.\d+)-experimental\.(\d+)$' -and $Matches[1] -eq $version){$displayVersion=$version+'E'+$Matches[2]}
$script:installations=@(if(-not $VerificationDirectory){Get-CapriInstallations|Sort-Object @{Expression={[version]$_.version};Descending=$true},path})
$options=@{schemaVersion=2;
    characterId='capri';
    characterRevision='';
    characterSha256='';
    target=(Get-CapriDefaultTarget);
    profile=$recommendation;
    languageDevice='';
    inferenceMode='local';
    modelSource='catalog';
    repair=$false;
    reuseDependencies=$false;
    camera=$true;
    interfaceLanguage=$installerLanguage;
    conversationLanguage='en';
    recognition=$true;
    asrModel='auto';
    router=$true;
    downloadModels=$true;
    desktopShortcut=$true;
    startMenuShortcut=$true;
    voiceMode='off';voicePack='';
    bundledVoicePack=$(if($BundledVoicePack){$BundledVoicePack}else{''});
    acceptLicense=$false;
    acceptDownloads=$false}
$initialInstallation=Select-CapriInitialInstallation $script:installations ([version]$version)
if($initialInstallation){$options.target=$initialInstallation.path}
$script:questionPages=@('character','model','components','review')
$script:surveyPages=$script:questionPages+@('progress','finish')
$script:page='character'
$script:budgetPages=@('model','components','review')
$script:interfaceLanguageChosen=$false
$script:characterChosen=$false
$script:characterVoiceChoices=@{}
$script:voiceFallback=$false
$script:modelSelectionExplicit=$false
$script:modelComparisonVariants=@{}
$script:currentLanguageDevice='auto'
$script:settingsTarget=$null
$script:customConversation=''
$script:fields=@{};
$script:worker=$null;
$script:session=$null;
$script:result=$null;
$script:completionSession=$null
$script:completionNoticeCount=0
$script:launchOnFinish=$true
$script:launchFailure=''
$script:preloadOnFirstLaunch=$false
$script:failure='';
$script:networkAdviceShown=$false
$script:cancelRequested=$false
$script:editAfterStop=$false
$script:recovered=$false;$script:superseded=$false;$script:progressView=$null;$script:lastPollError=''
$script:shownProgress=$null
$options['updating']=$false
$script:installProgress=New-CapriInstallProgress
$script:lastHeartbeat=[DateTime]::MinValue
$script:displayDpi=if($VerificationDirectory -and $VerificationDpi){$VerificationDpi}else{[Capri.Setup.Display]::Dpi([IntPtr]::Zero)}
if($script:displayDpi -lt 96 -or $script:displayDpi -gt 384){throw 'Unsupported display DPI.'}
$script:displayScale=$script:displayDpi/96.0
$script:questionView=''
function D([double]$Value){return [int][Math]::Round($Value*$script:displayScale)}
function New-CapriFont([double]$Points,[Drawing.FontStyle]$Style='Regular',[string]$Family='Segoe UI'){
    return New-Object Drawing.Font($Family,[single]($Points*96.0/72*$script:displayScale),$Style,[Drawing.GraphicsUnit]::Pixel)
}
function Set-CapriBounds($Control,[double]$X,[double]$Y,[double]$Width,[double]$Height){$Control.SetBounds((D $X),(D $Y),(D $Width),(D $Height))}
$form=New-Object Capri.Setup.WizardForm;
$setupIcon=[Drawing.Icon]::new((Join-Path $sourceRoot 'assets/default/app.ico'))
[Capri.Setup.Cyberpunk.TaskbarIcon]::Attach($form,$setupIcon)
$form.Add_Disposed({$setupIcon.Dispose()})
$form.ClientSize=New-Object Drawing.Size((D 1088),(D 728));
$form.MinimumSize=New-Object Drawing.Size((D 700),(D 520));
$form.StartPosition='CenterScreen';
$form.Font=New-CapriFont 10;
$form.BackColor=[Drawing.Color]::FromArgb(247,249,252);
$form.AutoScaleMode='None'
$sidebar=New-Object Capri.Setup.Cyberpunk.Panel;
$sidebar.Dock='None';
$sidebar.Width=205;
$sidebar.BackColor=[Drawing.Color]::FromArgb(14,24,39);
$form.Controls.Add($sidebar)
$brand=New-Object Capri.Setup.Cyberpunk.Label;
$brand.AccessibleName='CapriCore'
$brand.AccessibleRole='Graphic'
$brand.BackgroundImage=[Drawing.Image]::FromFile((Join-Path $sourceRoot 'assets/default/brand/capricore-wordmark.png'))
$brand.BackgroundImageLayout='Zoom'
$brand.Add_Disposed({$this.BackgroundImage.Dispose()})
$brand.Font=New-CapriFont 17 'Bold';
$brand.ForeColor=[Drawing.Color]::FromArgb(67,225,225);
$sidebar.Controls.Add($brand)
$releaseLabel=New-Object Capri.Setup.Cyberpunk.Label
$releaseLabel.Text='v'+$displayVersion
$releaseLabel.Font=New-CapriFont 13 'Bold'
$releaseLabel.UseMnemonic=$false
$releaseLabel.RightToLeft='No'
$releaseLabel.ForeColor=$brand.ForeColor
$sidebar.Controls.Add($releaseLabel)
$footer=New-Object Capri.Setup.Cyberpunk.Panel;
$footer.Dock='None';
$footer.Height=70;
$form.Controls.Add($footer)
$back=New-Object Capri.Setup.Cyberpunk.Button;
Set-CapriBounds $back (365) (19) (110) (33);
$back.Anchor='Bottom,Right';
$footer.Controls.Add($back)
$next=New-Object Capri.Setup.Cyberpunk.Button;
Set-CapriBounds $next (485) (19) (110) (33);
$next.Anchor='Bottom,Right';
$next.BackColor=[Drawing.Color]::FromArgb(0,108,119);
$next.ForeColor=[Drawing.Color]::White;
$next.FlatStyle='Flat';
$footer.Controls.Add($next)
$cancel=New-Object Capri.Setup.Cyberpunk.Button;
Set-CapriBounds $cancel (605) (19) (95) (33);
$cancel.Anchor='Bottom,Right';
$footer.Controls.Add($cancel)
$pause=New-Object Capri.Setup.Cyberpunk.Button
Set-CapriBounds $pause (20) (19) (145) (33)
$pause.Visible=$false
$footer.Controls.Add($pause)
function Request-SetupStop([switch]$Edit){
    if($script:page -ne 'progress' -or -not $script:uiLease -or $script:cancelRequested){return}
    if($Edit -and -not (Test-Path -LiteralPath (Join-Path $script:session 'pause'))){return}
    $script:uiLease.Control('cancel')
    $script:cancelRequested=$true
    $script:editAfterStop=[bool]$Edit
    Sync-SetupProgressActions $false
    $script:fields.stage.Text=Text-Capri 'cancelWait'
}
function Return-ToSetupReview {
    # Release the session only after the worker and its event stream have finished.
    if($script:worker -or $script:result){return}
    Clear-CapriSession
    $script:cancelRequested=$script:editAfterStop=$false
    $options.acceptDownloads=$false
    $script:page='review'
    Render-CapriPage
}
$pause.Add_Click({
    if(-not $script:session -or -not $script:uiLease){return}
    $pausePath=Join-Path $script:session 'pause'
    if(Test-Path -LiteralPath $pausePath){
        $script:uiLease.Control('resume')
        $pause.Text=Text-Capri 'pause'
    }else{
        $script:uiLease.Control('pause')
        $pause.Text=Text-Capri 'resume'
    }
    $paused=Test-Path -LiteralPath $pausePath
    Set-CapriProgressPaused $script:installProgress $paused
    Sync-SetupProgressActions $paused
    $script:fields.progressText.Text=Format-CapriInstallProgress
    Update-SetupScene
    Fit-CapriPage
})
function New-CapriPageBody {
    $panel=New-Object Capri.Setup.Cyberpunk.Panel
    $panel.PreviewRole='body'
    $panel.Padding=New-Object Windows.Forms.Padding(0)
    $panel.AutoScroll=$true
    return $panel
}
$body=New-CapriPageBody
$form.Controls.Add($body);
$body.BringToFront();
$sidebar.BringToFront()
$script:activePageView=@{key='';body=$body;fields=$script:fields}
$script:pageCache=@{}
$script:pageCacheKey=''
$script:pageWarmQueue=[Collections.Generic.Queue[string]]::new()
$script:pageWarmClock=$null
$script:firstInteractiveAt=$null
$script:syncingPage=$false
$script:setupTextCache=@{}
function Text-Capri([string]$Key){
    $cacheKey=$installerLanguage+'/'+$Key
    if($script:setupTextCache.ContainsKey($cacheKey)){return $script:setupTextCache[$cacheKey]}
    $text=Get-CapriInstallerText $translations $installerLanguage $Key
    if($text -ceq $Key){$text=Get-CapriInstallerText $progressTranslations $installerLanguage $Key}
    $script:setupTextCache[$cacheKey]=$text
    return $text
}
function Survey-Capri([string]$Key,[string]$Fallback=''){
    $locale=$surveyTranslations.PSObject.Properties[$installerLanguage]
    if($locale -and $locale.Value.PSObject.Properties[$Key]){return $locale.Value.$Key}
    if($Fallback){return (Text-Capri $Fallback)}
    return $surveyTranslations.en.$Key
}
function Character-Capri([string]$Key){
    return Get-CapriInstallerText $characterTranslations $installerLanguage $Key
}
function Find-CapriSetupCharacter([string]$Id){
    $setupCharacterCatalog | Where-Object {$_.id -eq $Id} | Select-Object -First 1
}
function Set-CapriSetupCharacter([string]$Id){
    $character=Find-CapriSetupCharacter $Id
    if(-not $character -or $character.hidden){$character=Find-CapriSetupCharacter 'capri'}
    if(-not $character){throw 'The setup catalog has no default character.'}
    $nextCharacter=$character.id
    if($options.characterId -ne $nextCharacter){
        $script:characterVoiceChoices[$options.characterId]=@{mode=$options.voiceMode;pack=$options.voicePack}
        $saved=$script:characterVoiceChoices[$nextCharacter]
        $options.voiceMode=if($saved){$saved.mode}else{'off'}
        $options.voicePack=if($saved){$saved.pack}else{''}
    }
    $options.characterId=$nextCharacter
    $options.characterRevision=$character.revision
    $options.characterSha256=$character.artifact.sha256
    if($character.voiceModes -contains $options.voiceMode){return}
    $options.voiceMode='off'
    $options.voicePack=''
}
function Get-CapriSetupCharacterLabel([string]$Id){
    $character=Find-CapriSetupCharacter $Id
    if(-not $character){$character=Find-CapriSetupCharacter 'capri'}
    if($character.demo){return $character.name+' · '+(Character-Capri 'mannequin')}
    return $character.name
}
$initialCharacterRegistry=Get-CapriSetupRegistry $options.target
$initialCharacter=if($initialCharacterRegistry -and $initialCharacterRegistry.initialized -and $initialCharacterRegistry.active){
    $initialCharacterRegistry.active.characterId
}else{'capri'}
Set-CapriSetupCharacter $initialCharacter
function Get-CapriDeviceChoiceLabel([string]$Device){
    switch($Device){
        'cpu'{Survey-Capri 'deviceCpu'}
        'auto'{Survey-Capri 'deviceAuto'}
        default{Survey-Capri 'deviceKeep'}
    }
}
function Get-CapriEffectiveLanguageDevice {
    if($options.languageDevice){return $options.languageDevice}
    return $script:currentLanguageDevice
}
$script:infoTips=New-Object Windows.Forms.ToolTip
$script:infoTips.AutoPopDelay=16000
$script:memoryBudget=$null
function New-CapriInfoButton([string]$Topic,[string]$Description) {
    $button=New-Object Capri.Setup.Cyberpunk.Button
    $button.Name='info-'+$Topic
    $button.Text=[string][char]0x24D8
    $button.FlatStyle='Flat'
    $button.FlatAppearance.BorderSize=0
    $button.ForeColor=[Drawing.Color]::FromArgb(0,89,103)
    $button.Font=New-CapriFont 12 'Bold'
    $button.AccessibleName=Text-Capri 'info.title'
    $button.AccessibleDescription=$Description
    $script:infoTips.SetToolTip($button,(Text-Capri 'info.title'))
    $button.Add_Click({
        [Windows.Forms.MessageBox]::Show($form,$this.AccessibleDescription,(Text-Capri 'info.title'),'OK','Information')|Out-Null
    })
    return $button
}
. (Join-Path $PSScriptRoot 'memory-budget-ui.ps1')
foreach($module in @('shell','character','model','components','review','scene')){
    . (Join-Path $PSScriptRoot ('afterglow-'+$module+'.ps1'))
}
$form.Add_SizeChanged({
    if($script:syncingPage -or $form.WindowState -eq 'Minimized'){return}
    if($script:fields.Count -gt 0){Fit-CapriPage}else{Layout-CapriWizard}
})
Layout-CapriWizard
function Capri-SetupError([string]$Message,[string]$Code='') {
    return (Get-CapriSetupError $translations $installerLanguage $Message $Code)
}
function Fit-CapriPage {
    $script:fields.layoutKey=$null
    $scrollTop=-$body.AutoScrollPosition.Y
    $body.BeginPageUpdate()
    try{
        $body.FinishQuestionReveal()
        $body.CloseDropDowns()
        Layout-CapriWizard
        # A newly visible scrollbar narrows anchored labels. Settle their wrapped
        # height in the same update rather than waiting for the next event.
        for($pass=0;$pass -lt 3;$pass++){
            $width=$body.ClientSize.Width
            $body.SuspendLayout()
            try{Fit-CapriPageRows}finally{$body.ResumeLayout($true)}
            if($width -eq $body.ClientSize.Width){break}
        }
        if($scrollTop -gt 0){$body.AutoScrollPosition=[Drawing.Point]::new(0,$scrollTop)}
    }finally{
        $body.EndPageUpdate()
    }
}
function Add-CapriLabel([string]$Text,[int]$Y,[int]$Height=50){$c=New-Object Capri.Setup.Cyberpunk.Label;
    $c.Text=$Text;
    Set-CapriBounds $c (28) ($Y) (620) ($Height);
    $c.Anchor='Top,Left,Right';
    $body.Controls.Add($c);
    return $c}
function Add-CapriInfo([string]$Topic,[int]$Y,[int]$X=622,[string]$Description) {
    if(-not $Description){$Description=Text-Capri ('info.'+$Topic)}
    $button=New-CapriInfoButton $Topic $Description
    Set-CapriBounds $button $X $Y 26 26
    $button.Anchor='Top,Left'
    $body.Controls.Add($button)
    return $button
}
function Add-CapriCheck([string]$Key,[int]$Y,[bool]$Checked){$c=New-Object Capri.Setup.Cyberpunk.CheckBox;
    $c.Text=Text-Capri $Key;
    $c.Checked=$Checked;
    Set-CapriBounds $c (28) ($Y) (588) (29);
    $body.Controls.Add($c);
    $script:fields[$Key]=$c;
    return $c}
function Add-CapriCombo([string]$Key,[int]$Y,$Items,[string]$Selected){$c=New-Object Capri.Setup.Cyberpunk.ComboBox;
    $c.DropDownStyle='DropDownList';
    $c.MaxDropDownItems=16
    $c.IntegralHeight=$false
    Set-CapriBounds $c (28) ($Y) (588) (29);
    foreach($item in $Items){$null=$c.Items.Add($item)};
    $body.Controls.Add($c)
    Set-CapriPageCombo $c $Selected
    $script:fields[$Key]=$c;
    return $c}
function Selected-Capri([string]$Key){
    if($Key -eq 'profile'){return $options.profile}
    if($Key -eq 'asrModel'){
        $index=$script:fields.asrModel.SelectedIndex
        if($index -ge 0 -and $index -lt $script:asrChoiceIds.Count){return $script:asrChoiceIds[$index]}
        return 'auto'
    }
    return ($script:fields[$Key].SelectedItem -split '\|')[0].Trim()
}
function Get-CapriAsrModelLabel([string]$Id){
    if($Id -eq 'parakeet-tdt-0.6b-v2'){return 'Parakeet v2'}
    $model=$storageCatalog.asrModels | Where-Object id -CEQ $Id | Select-Object -First 1
    if($model){return $model.name}
    return (Survey-Capri 'asrAutomatic')
}
function Get-CapriConversationChoices {
    $catalog|ForEach-Object{$_.id+' | '+$_.label}
    if($script:customConversation){'custom | '+$script:customConversation}
}
function Format-CapriModelChoice($Profile,[bool]$Recommended) {
    $beta=if($Profile.PSObject.Properties['experimental'] -and $Profile.experimental){' (BETA)'}else{''}
    $estimate=$memoryEstimates.models.PSObject.Properties[$Profile.id]
    $vram=if((Get-CapriEffectiveLanguageDevice) -eq 'cpu'){'0'}elseif($estimate){$estimate.Value.vram -join '-'}else{'?'}
    $ram=if($estimate){[string](Get-CapriRequiredRam $Profile $hardware $memoryEstimates (Get-CapriEffectiveLanguageDevice))+'+'}else{'?'}
    $badge=if($Recommended){' | '+[char]0x2605+' '+(Text-Capri 'modelRecommended')}else{''}
    $status=@(Get-CapriComparisonModelState $Profile | ForEach-Object {$_+' | '}) -join ''
    return $Profile.id+' | '+$status+$Profile.model+$beta+' | VRAM ~'+$vram+' GiB | RAM '+$ram+' GiB'+$badge
}
function Update-CapriHardwareLabel {
    if(-not $script:fields.ContainsKey('modelHardware')){return}
    $gpuName=if($hardware.selectedGpu){$hardware.selectedGpu.name}elseif($hardware.gpu){$hardware.gpu}else{Text-Capri 'unknown'}
    $vram=if($hardware.vramGiB){[Math]::Round($hardware.vramGiB,1).ToString()+' GiB'}else{Text-Capri 'unknown'}
    $script:fields.modelHardware.Text=(Text-Capri 'ramLabel')+': '+$hardware.ramGiB+' GiB'+"`nGPU: "+$gpuName+"`n"+(Text-Capri 'vramLabel')+': '+$vram
}
function Format-CapriGiB([long]$Bytes){return ($Bytes/1GB).ToString('0.00')+' GiB'}
$script:navigationStorageEstimate=$null
function Get-CapriNavigationStorageEstimate($Selection){
    $key=@($Selection.target,$Selection.conversationLanguage,$Selection.recognition,$Selection.asrModel,
        $Selection.voiceMode,[bool]$Selection.voicePack,$Selection.characterId,$Selection.repair,$Selection.reuseDependencies) -join '|'
    if(-not $script:navigationStorageEstimate -or $script:navigationStorageEstimate.key -cne $key){
        $base=Get-CapriComponentStorageEstimate $Selection $manifest $storageCatalog $rocmVoice $hardware
        $script:navigationStorageEstimate=@{key=$key;base=$base;models=@{}}
    }
    $cache=$script:navigationStorageEstimate
    $id=if($Selection.inferenceMode -eq 'api' -or $Selection.modelSource -eq 'huggingface' -or -not $Selection.downloadModels){'deferred'}else{$Selection.profile}
    if(-not $cache.models.ContainsKey($id)){
        $cache.models[$id]=Get-CapriStorageWithModel $cache.base $Selection $manifest $storageCatalog
    }
    return $cache.models[$id]
}
function Format-CapriStorageEstimate($Estimate){
    return (Text-Capri 'storage')+': '+(Format-CapriGiB $Estimate.requiredBytes)+"`n"+(Text-Capri 'download')+': ~'+(Format-CapriGiB $Estimate.downloadBytes)
}
function Format-CapriAvailableDisk([string]$Target,$Available){
    $drive=[IO.Path]::GetPathRoot($Target)
    $value=if($null -eq $Available){Text-Capri 'unknown'}else{Format-CapriGiB $Available}
    return (Text-Capri 'budgetFree')+" ($drive): "+$value
}
function Update-CapriDiskReview($Available) {
    if($script:page -ne 'review' -or -not $script:fields.ContainsKey('reviewSummary')){return}
    $body.FinishQuestionReveal()
    if(-not $PSBoundParameters.ContainsKey('Available')){$available=Get-CapriAvailableDiskBytes $options.target}
    $fits=$null -ne $available -and $available -ge $script:reviewStorage.requiredBytes
    $freeText=Format-CapriAvailableDisk $options.target $available
    $script:diskReviewBlocked=-not $fits
    $script:fields.diskWarning.Visible=$script:diskReviewBlocked
    $storage=Format-CapriStorageEstimate $script:reviewStorage
    if($fits){
        $storage+="`n"+$freeText
    }else{
        $storage=(Text-Capri 'download')+': ~'+(Format-CapriGiB $script:reviewStorage.downloadBytes)
        $required=(Text-Capri 'storage')+': '+(Format-CapriGiB $script:reviewStorage.requiredBytes)
        $title=if($null -eq $available){$freeText}else{Text-Capri 'diskSpaceError'}
        $script:fields.diskWarning.Text=if($null -eq $available){"$title`n$required"}else{"$title`n$required`n$freeText"}
    }
    $script:fields.reviewSummary.Text=$script:reviewSummary+"`n`n"+$storage+"`n"+(Text-Capri 'dataLabel')+': '+(Join-Path $options.target 'data')
    $script:fields.free.Text=$freeText
    Sync-SetupInstallAction
}
function Save-CapriPage{
    switch($script:page){
        'character'{
            $priorVoice=$options.voiceMode
            $chosenId=$script:characterChoiceIds[$script:fields.characterId.SelectedIndex]
            if($chosenId -ne $options.characterId){Set-CapriSetupCharacter $chosenId}
            $options.interfaceLanguage=Selected-Capri 'interfaceLanguage'
            $options.conversationLanguage=Selected-Capri 'conversationLanguage'
            if($options.voiceMode -ne 'off' -and -not (@(Get-CapriVoiceChoices) -match ('^'+[regex]::Escape($options.voiceMode)+' \| '))){
                $options.voiceMode='off'
                $options.voicePack=''
            }
            if($priorVoice -ne 'off'){$script:voiceFallback=$options.voiceMode -eq 'off'}
            if($options.voiceMode -ne 'off'){$script:voiceFallback=$false}
        }
        'model'{Save-AfterglowModel}
        'components'{Save-AfterglowComponents}
        'review'{
            $options.acceptLicense=$script:fields.accept.Checked
        }
        'finish'{if($script:result){
            $script:launchOnFinish=$script:fields.launch.Checked
            $script:preloadOnFirstLaunch=$options.inferenceMode -eq 'local' -and $options.modelSource -ne 'huggingface' -and $script:fields.preloadOnFirstLaunch.Checked
        }}
    }
}
function Find-CapriInstalledVoicePack([string]$Target) {
    foreach($relative in @('data/speech/bundled-voice','.runtime/installer/bundled-voice','data/voices/capri/en/exports/capri-en-v1')){
        try{
            $folder=Assert-CapriVoicePack (Join-Path $Target $relative)
            $profile=Read-CapriJson (Join-Path $folder 'voice-profile.json')
            if($profile.id -eq 'capri-en-v1'){return $folder}
        }catch{
            # An incomplete older pack cannot be offered as the bundled voice.
        }
    }
    return ''
}
function Load-CapriRepairSettings([switch]$ExactModel) {
    if($script:settingsTarget -ieq $options.target){return}
    $script:settingsTarget=$options.target
    $installed=Test-Path -LiteralPath (Join-Path $options.target '.capri-install.json')
    $registry=if($installed -and -not $script:characterChosen){Get-CapriSetupRegistry $options.target}
    $characterId=if($registry -and $registry.initialized){
        if($registry.active){$registry.active.characterId}else{'capri'}
    }else{$options.characterId}
    Set-CapriSetupCharacter $characterId
    $script:characterVoiceChoices=@{}
    $options['repair']=$false
    $options.reuseDependencies=$false
    $options.recognition=$true
    $options.asrModel='auto'
    $options.camera=$true
    $options.downloadModels=$true
    $options.desktopShortcut=$true
    $options.startMenuShortcut=$true
    $options.modelSource='catalog'
    $options.inferenceMode='local'
    $options.profile=$recommendation
    $options.languageDevice=''
    $script:currentLanguageDevice='auto'
    $script:modelSelectionExplicit=$false
    $script:modelComparisonVariants=@{}
    if(-not $script:interfaceLanguageChosen){$options.interfaceLanguage=$installerLanguage}
    $script:currentModelProfile=$null
    $manifest.profiles=@(Get-CapriSetupModels $options.target $script:catalogProfiles $storageCatalog.registry)
    $options.conversationLanguage='en'
    $script:customConversation=''
    $options.bundledVoicePack=[string]$BundledVoicePack
    $options.voiceMode='off'
    $options.voicePack=if($options.voiceMode -eq 'bundled'){$BundledVoicePack}else{''}
    $script:russianVoiceAvailable=($BundledVoicePack -and $script:bundledRussianVoiceAvailable) -or
        (Test-CapriRussianVoicePack (Join-Path $options.target $russianPack.directory))
    if(-not $installed){return}
    $script:currentLanguageDevice=Get-CapriSavedLanguageDevice $options.target
    if(-not $options.bundledVoicePack){$options.bundledVoicePack=Find-CapriInstalledVoicePack $options.target}
    $local=Join-Path $options.target 'config/core.local.json'
    $options['repair']=Test-Path -LiteralPath $local
    $journal=Join-Path $options.target '.runtime/installer/state.json'
    if(-not $options.repair -and (Test-Path -LiteralPath $journal)){
        Assert-CapriNoLinks $journal
        $previous=Read-CapriJson $journal
        $options.profile=$previous.plan.profile
        if($previous.plan.PSObject.Properties['modelSource']){$options.modelSource=$previous.plan.modelSource}
        if(-not $script:interfaceLanguageChosen){$options.interfaceLanguage=$previous.plan.languages.interface}
        $options.conversationLanguage=$previous.plan.languages.conversation
        if($previous.plan.PSObject.Properties['asrModel'] -and $previous.plan.asrModel -cin $script:asrChoiceIds){
            $options.asrModel=$previous.plan.asrModel
        }
        if($previous.plan.PSObject.Properties['languageDevice']){$options.languageDevice=[string]$previous.plan.languageDevice}
    }
    if(Test-Path -LiteralPath $local){Assert-CapriNoLinks $local;
        $config=Read-CapriJson $local;
        $selected=Get-CapriSetupProfileForConfig $config $manifest.profiles -Exact:$ExactModel
        if($selected){$options.profile=$selected;$script:currentModelProfile=$selected}
        if($config.PSObject.Properties['modelSetupRequired'] -and $config.modelSetupRequired){$options.modelSource='huggingface'}}
    $inference=Join-Path $options.target 'data/desktop/inference-api.json'
    if(Test-Path -LiteralPath $inference){
        Assert-CapriNoLinks $inference
        try{
            $savedInference=Read-CapriJson $inference
            if(($savedInference.PSObject.Properties['enabled'] -and $savedInference.enabled) -or
               ($savedInference.PSObject.Properties['setupRequired'] -and $savedInference.setupRequired)){$options.inferenceMode='api'}
        }catch{}
    }
    $languages=Join-Path $options.target 'data/desktop/languages.json'
    if(Test-Path -LiteralPath $languages){Assert-CapriNoLinks $languages;
        $saved=Read-CapriJson $languages;
        if(-not $script:interfaceLanguageChosen){$options.interfaceLanguage=$saved.settings.interface}
        $options.conversationLanguage=$saved.settings.conversation
        if($options.conversationLanguage -eq 'custom' -and $saved.settings.PSObject.Properties['customConversation']){
            $script:customConversation=[string]$saved.settings.customConversation
        }
        $speech=if($saved.settings.PSObject.Properties['speech']){$saved.settings.speech}else{''}
        if($speech -eq 'off'){
            $options.voiceMode='off'
            $options.voicePack=''
        }elseif($options.characterId -eq 'capri' -and $speech -and $options.bundledVoicePack -and $voiceGpu){
            $options.voiceMode='bundled'
            $options.voicePack=$options.bundledVoicePack
        }}
    $asrSelection=Join-Path $options.target 'data/desktop/asr-model.json'
    try{
        Assert-CapriNoLinks $asrSelection
        if(Test-Path -LiteralPath $asrSelection -PathType Leaf){
            $savedAsr=Read-CapriJson $asrSelection
            if($savedAsr.schemaVersion -eq 1 -and $savedAsr.modelId -cin $script:asrChoiceIds){
                $options.asrModel=$savedAsr.modelId
            }
        }
    }catch{}
    $voiceSelections=Join-Path $options.target 'data/speech/voice-selections.json'
    if($options.characterId -eq 'capri' -and (Test-Path -LiteralPath $voiceSelections)){
        Assert-CapriNoLinks $voiceSelections
        try{
            $voices=Read-CapriJson $voiceSelections
            $savedVoice=$voices.languages.PSObject.Properties[$options.conversationLanguage]
            if($savedVoice -and $savedVoice.Value -eq $qwenVoice.id){
                $options.voiceMode='qwen'
                $options.voicePack=''
            }elseif($savedVoice -and $savedVoice.Value -eq $russianVoice.id -and
                ($script:russianVoiceAvailable -or (Get-CapriSetupStockVoice (Find-CapriSetupCharacter 'capri') 'qwen-ru'))){
                $options.voiceMode='qwen-ru'
                $options.voicePack=''
            }
        }catch{}
    }
    if($options.repair){
        $options.reuseDependencies=$true
        $options.recognition=Test-Path -LiteralPath (Join-Path $options.target '.runtime/asr-venv/Scripts/python.exe') -PathType Leaf
        $options.camera=(Test-Path -LiteralPath (Join-Path $options.target '.runtime/capri-camera/active.json') -PathType Leaf) -or
            (Test-Path -LiteralPath (Join-Path $options.target '.runtime/capri-camera/capri-camera-host.exe') -PathType Leaf)
        $selected=@($manifest.profiles|Where-Object{$_.id -eq $options.profile}) | Select-Object -First 1
        $options.downloadModels=$selected -and ($script:installedModelNames.Contains($selected.model) -or $script:installedModelNames.Contains('capri-'+$selected.model))
        $installId=(Read-CapriJson (Join-Path $options.target '.capri-install.json')).installId
        if($installId){
            $shortId=$installId.Substring(0,8)
            $options.desktopShortcut=@(@(foreach($name in @('CapriCore','Capri')){
                Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) ($name+' - '+$shortId+'.lnk')
            }) | Where-Object {Test-Path -LiteralPath $_ -PathType Leaf}).Count -gt 0
            $options.startMenuShortcut=@(@(foreach($name in @('CapriCore','Capri')){
                Join-Path ([Environment]::GetFolderPath('Programs')) ($name+'/'+$name+' - '+$shortId+'.lnk')
            }) | Where-Object {Test-Path -LiteralPath $_ -PathType Leaf}).Count -gt 0
        }
    }
}
$repairStateKeys=@('settingsTarget','characterVoiceChoices','installedModelNames','currentLanguageDevice',
    'modelSelectionExplicit','modelComparisonVariants','currentModelProfile','customConversation','russianVoiceAvailable')
function Initialize-CapriUpdateOptions([string]$Target) {
    $previousOptions=$options.Clone()
    $previousProfiles=$manifest.profiles
    $savedState=@{}
    foreach($name in $repairStateKeys){
        $savedState[$name]=Get-Variable -Name $name -Scope Script -ValueOnly
    }
    try {
        $folder=Get-CapriCompletedUpdateTarget $Target $sourceRoot $version
        if(-not $folder){
            $script:uiDiagnostics.Record('update-options','installation-incomplete')
            return
        }
        $options.target=$folder
        Load-CapriRepairSettings -ExactModel
        if(-not $options.repair -or
            ($options.inferenceMode -eq 'local' -and $options.modelSource -eq 'catalog' -and -not $script:currentModelProfile)){
            throw 'The installed choices could not be restored.'
        }
        # Keeping an installed voice in repair mode does not stage a new voice.
        $options.voiceMode='off'
        $options.voicePack=''
        $script:uiDiagnostics.Record('update-options','prefilled')
    }catch{
        $options.Clear()
        foreach($key in $previousOptions.Keys){$options[$key]=$previousOptions[$key]}
        $manifest.profiles=$previousProfiles
        foreach($name in $savedState.Keys){Set-Variable -Name $name -Scope Script -Value $savedState[$name]}
        $script:uiDiagnostics.Record('update-options','settings-unavailable')
    }
}
function Get-CapriVoiceChoices {
    $language=$options.conversationLanguage
    $offLabel=if($options.repair){Survey-Capri 'voiceOffRepair' 'voiceOff'}else{Text-Capri 'voiceOff'}
    'off | '+$offLabel
    $character=Find-CapriSetupCharacter $options.characterId
    if(-not $character){return}
    if($character.id -eq 'johnny'){
        $mode=if($language -eq 'en' -and $voiceGpu){'bundled'}elseif($language -eq 'ru'){'qwen-ru'}
        if($mode -and $character.voiceModes -contains $mode){
            $voice=Get-CapriSetupStockVoice $character $mode
            if($voice -and (Get-CapriSetupCharacterEstimate $voice $options.target).downloadBytes -eq 0){
                $compute=if($mode -eq 'qwen-ru'){' / CPU / NVIDIA CUDA'}else{''}
                "$mode | $($voice.name)$compute"
            }
        }
        return
    }
    if($voiceGpu -and @($catalog|Where-Object{$_.id -eq $language -and $_.speech}).Count){
        if($character.voiceModes -contains 'bundled' -and ($options.bundledVoicePack -or (Get-CapriSetupStockVoice $character 'bundled'))){'bundled | Chatterbox / Capri / '+(Text-Capri 'conversationLanguage')}
        if($character.voiceModes -contains 'custom'){'custom | '+(Text-Capri 'voiceCustom')}
    }
    if($character.voiceModes -contains 'qwen' -and $language -in $qwenVoice.languages){'qwen | '+(Text-Capri 'voiceHuggingFace')}
    if($character.voiceModes -contains 'qwen-ru' -and
        ($script:russianVoiceAvailable -or (Get-CapriSetupStockVoice $character 'qwen-ru')) -and
        $language -in $russianVoice.languages){'qwen-ru | '+$russianVoiceLabel}
}
function Get-CapriAdjacentPage([int]$Direction){
    $order=$script:surveyPages
    $index=[Array]::IndexOf($order,$script:page)+$Direction
    if($index -ge 0 -and $index -lt $order.Count){return $order[$index]}
    return $script:page
}
function Assert-SetupModelSelection {
    if($options.inferenceMode -ne 'local' -or $options.modelSource -ne 'catalog'){return}
    $selected=$manifest.profiles | Where-Object {$_.id -eq $options.profile} | Select-Object -First 1
    if(-not $selected){throw 'Unknown model profile.'}
    if($memoryEstimates.models.PSObject.Properties[$selected.id] -and
       -not (Test-CapriProfileRam $hardware.ramGiB (Get-CapriRequiredRam $selected $hardware $memoryEstimates (Get-CapriEffectiveLanguageDevice)))){
        throw 'This profile requires more RAM.'
    }
}
function Move-CapriSetupStep([string]$Destination) {
    $steps=$script:questionPages
    if($script:syncingPage -or $Destination -notin $steps -or $script:page -notin $steps -or $Destination -eq $script:page){return}
    $invalidStep=''
    try{
        Save-CapriPage
        $options.acceptDownloads=$false
        # A jump can skip the model and voice pages. Apply the same defaults
        # and validation as sequential navigation, without rendering them.
        if($Destination -in @('components','review') -and $script:page -in @('character','model')){
            if($script:page -eq 'character'){Sync-CapriRecommendedProfile}
            $invalidStep='model'
            Assert-SetupModelSelection
        }
        if($Destination -eq 'review' -and $options.voiceMode -eq 'custom'){
            $invalidStep='components'
            $options.voicePack=Assert-CapriVoicePack $options.voicePack
        }
    }catch{
        if($VerificationDirectory){throw}
        $message=Capri-SetupError $_.Exception.Message
        if($invalidStep -and $invalidStep -ne $script:page){
            $script:page=$invalidStep
            Render-CapriPage
        }
        [Windows.Forms.MessageBox]::Show($form,$message,(Text-Capri 'error'),'OK','Warning')|Out-Null
        return
    }
    $script:page=$Destination
    Render-CapriPage
}
function Start-CapriQuestionReveal {
    if($VerificationDirectory -or -not $form.Visible){return}
    $view=if($script:page -in $script:questionPages -or ($script:page -eq 'finish' -and $script:result)){
        [string]$script:page+'/'+$installerLanguage
    }else{''}
    if($view -eq $script:questionView){return}
    $script:questionView=$view
    if($view){$pageTitle.Reveal()}
}
function Set-CapriPageDirection {
    $rtl=@($interfaceLocales.locales|Where-Object{$_.id -eq $installerLanguage})[0].direction -eq 'rtl'
    $form.RightToLeft=if($rtl){'Yes'}else{'No'}
    $form.RightToLeftLayout=$rtl
}
function Prepare-SetupView {
    # Dimension keys are per native page. Re-measure wrapped labels whenever
    # their contents change, or the monitor/viewport changes.
    $f=$script:fields
    $key=($form.ClientSize.ToString()+'|'+$script:displayDpi)
    switch($script:page){
        'model'{$key+='|'+(@($f.modelCaption.Text,$f.modelPurpose.Text,$f.modelSpecs.Text,$f.modelCompanyTabs.Count,$f.languageDevice.Enabled) -join '|')}
        'components'{$key+='|'+(@($f.voiceModeCaption.Detail,$f.voiceBrowse.Enabled,$f.recognition.Checked,$options.repair) -join '|')}
        'character'{}
        default{Fit-CapriPage;return}
    }
    if($key -ceq $f['layoutKey']){
        Layout-CapriWizard
        return
    }
    Fit-CapriPage
    $f.layoutKey=$key
}

function Add-CapriCachedPage([string]$PageKey) {
    if($script:pageCache.ContainsKey($PageKey)){return}
    $savedBody=$body
    $savedFields=$script:fields
    $savedPage=$script:page
    $savedSync=$script:syncingPage
    $candidate=$null
    try {
        $script:syncingPage=$true
        $script:page=($PageKey -split '-')[0]
        $candidate=New-CapriPageBody
        $script:body=$candidate
        $body.Name='wizard-page-'+$PageKey
        $body.Visible=$false
        $body.Bounds=$savedBody.Bounds
        $script:fields=@{}
        Build-CapriPageControls $PageKey
        # The company tabs depend on the catalog and must have native handles
        # before the first visit. Never alter a running/recovered install plan.
        if($savedPage -in $script:questionPages){
            if($PageKey -eq 'model'){
                Sync-AfterglowModel
                Update-CapriMemoryBudgetView -DeferLayout
            }elseif($PageKey -eq 'components'){Sync-AfterglowComponents}
        }
        foreach($control in $body.Controls){
            if(-not $control.Tag){$control.Tag=@{top=$control.Top;height=$control.Height;width=$control.Width}}
        }
        $form.Controls.Add($body)
        if($savedPage -in $script:questionPages -and $PageKey -in @('model','components')){
            Prepare-SetupView
        }
        $body.PrepareNativeControls()
        Update-CapriCyberpunkTheme $body
        $script:pageCache[$PageKey]=@{key=$PageKey;body=$body;fields=$script:fields}
    }catch{
        if($candidate){$candidate.Dispose()}
        throw
    }finally{
        $script:body=$savedBody
        $script:fields=$savedFields
        $script:page=$savedPage
        $script:syncingPage=$savedSync
    }
}
function Initialize-CapriPageCache {
    $key=$installerLanguage+'/'+$script:displayDpi
    if($script:pageCacheKey -eq $key){return}
    $script:retiredPageViews=@($script:pageCache.Values)+@($script:activePageView)
    $script:pageCache=@{}
    $script:pageCacheKey=$key
    Set-CapriPageDirection
    $script:pageWarmClock=[Diagnostics.Stopwatch]::StartNew()
    $script:pageWarmQueue.Clear()
    foreach($pageKey in @($script:surveyPages)+@('progress-johnny','finish-success')){
        $script:pageWarmQueue.Enqueue($pageKey)
    }
    # Never hand out a half-built cache. All native controls are created on
    # their owning UI thread before the first page can receive a click.
    $count=$script:pageWarmQueue.Count
    while($script:pageWarmQueue.Count){
        if($script:setupLoading){$script:setupLoading.Advance(($count-$script:pageWarmQueue.Count),$count)}
        Add-CapriCachedPage ($script:pageWarmQueue.Dequeue())
    }
    if($script:setupLoading){$script:setupLoading.Advance($count,$count)}
    $script:uiDiagnostics.Record('page-cache-ready',('{0} views / {1} ms' -f $script:pageCache.Count,$script:pageWarmClock.ElapsedMilliseconds))
}
function Render-CapriPage{
    if($script:activePageView.key -like 'progress*' -and $script:page -eq 'progress' -and
        $script:shownProgress -eq $script:installProgress){
        $script:progressView=@{stage=$script:fields.stage.Text;style=$script:fields.progress.Style;value=$script:fields.progress.Value;text=$script:fields.progressText.Text;log=$script:fields.log.Text}
    }
    $form.SuspendLayout()
    $script:syncingPage=$true
    try {
        Initialize-CapriPageCache
        $previous=$script:activePageView
        $pageKey=if($script:page -eq 'finish' -and $script:result){'finish-success'}
            elseif($script:page -eq 'progress' -and $options.characterId -eq 'johnny'){'progress-johnny'}
            else{$script:page}
        $view=$script:pageCache[$pageKey]
        $script:body=$view.body
        $script:fields=$view.fields
        $body.BeginPageUpdate()
        try {
            $body.FinishQuestionReveal()
            $body.CancelSmoothScroll()
            $body.CloseDropDowns()
            $body.AutoScrollPosition=[Drawing.Point]::Empty
            Update-CapriWizardChrome
            Sync-CapriPageControls
            Update-CapriMemoryBudgetView -DeferLayout
            Prepare-SetupView
            if($previous.body -ne $body){
                $previous.body.CloseDropDowns()
                $previous.body.Visible=$false
                $previous.body.FinishQuestionReveal()
                $previous.body.CancelSmoothScroll()
                $body.BringToFront()
                $body.Visible=$true
                # A hidden WinForms panel may reserve its vertical scrollbar
                # only when shown. Settle the reduced width before painting.
                if($body.HorizontalScroll.Visible){Fit-CapriPage}
                if($budgetPanel.Visible -and $budgetPanel.HorizontalScroll.Visible){Layout-CapriMemoryBudget}
            }
            $script:activePageView=$view
        }finally{$body.EndPageUpdate()}
        foreach($old in $script:retiredPageViews){
            if($old.body.IsDisposed){continue}
            foreach($control in $old.body.Controls){$script:infoTips.SetToolTip($control,$null)}
            $old.body.Dispose()
        }
        $script:retiredPageViews=@()
    }finally{
        $script:syncingPage=$false
        $form.ResumeLayout($true)
    }
    $body.Invalidate($true)
    Start-CapriQuestionReveal
    if($script:uiLease -and $script:uiLease.IsOwner()){$script:uiLease.Window($form.Handle.ToInt64())}
}
function Set-CapriPageCombo($Control,[string]$Selected,[string[]]$Items){
    if($PSBoundParameters.ContainsKey('Items') -and ($Items -join "`n") -cne (@($Control.Items) -join "`n")){
        $Control.BeginUpdate()
        try{$Control.Items.Clear();$Control.Items.AddRange($Items)}finally{$Control.EndUpdate()}
    }
    $index=if($Control.Items.Count){0}else{-1}
    for($i=0;$i -lt $Control.Items.Count;$i++){
        if((([string]$Control.Items[$i] -split '\|',2)[0]).Trim() -eq $Selected){$index=$i;break}
    }
    $Control.SelectedIndex=$index
}
function Set-CapriPageRowVisible($Control,[bool]$Visible){
    $Control.Tag['skipLayout']=-not $Visible
    $Control.Visible=$Visible
}
function Sync-CapriCharacterCarousel {
    $choice=$script:fields.characterId
    if($script:fields['characterTarget'] -ine $options.target){
        $registry=Get-CapriSetupRegistry $options.target
        $ids=@(foreach($entry in $setupCharacterCatalog){
            if($entry.hidden){continue}
            if(-not $entry.artifact.PSObject.Properties['localOnly'] -or -not $entry.artifact.localOnly -or
                (Get-CapriSetupCharacterArchive $entry.artifact.file $options.target) -or
                ($registry -and @($registry.installed | Where-Object {$_.characterId -eq $entry.id -and $_.revision -eq $entry.revision}).Count)){
                $entry.id
            }
        })
        $ids=@($ids | Select-Object -Unique)
        if(($script:fields['characterIds'] -join '|') -cne ($ids -join '|')){
            $items=[string[]]@($ids | ForEach-Object {Get-CapriSetupCharacterLabel $_})
            $paths=[string[]]@(foreach($id in $ids){
                $file=Join-Path $sourceRoot ('packages/characters/previews/'+$id+'.png')
                if(Test-Path -LiteralPath $file -PathType Leaf){$file}else{''}
            })
            $choice.Initialize($items,$paths,[Array]::IndexOf($ids,$options.characterId))
            $script:fields.characterIds=$ids
        }
        $script:fields.characterTarget=$options.target
    }
}
function Get-CapriDeviceChoices {
    if($options.repair){'keep | '+(Get-CapriDeviceChoiceLabel 'keep')}
    'auto | '+(Get-CapriDeviceChoiceLabel 'auto')
    'cpu | '+(Get-CapriDeviceChoiceLabel 'cpu')
}
function Start-CapriInstall{
    Assert-SetupModelSelection
    $script:launchFailure=''
    $workerPath=Get-CapriSetupWorkerPath $PSScriptRoot
    if($options.voicePack){$options.voicePack=Assert-CapriVoicePack $options.voicePack}
    if($options.bundledVoicePack){$options.bundledVoicePack=Assert-CapriVoicePack $options.bundledVoicePack}
    $options.target=Assert-CapriTarget $options.target $sourceRoot (Read-CapriJson (Join-Path $sourceRoot 'package.json')).version
    if(-not $options.acceptLicense -or -not $options.acceptDownloads){throw 'License acceptance and download consent are required.'}
    $estimate=Get-CapriStorageEstimate $options $manifest $storageCatalog $rocmVoice $hardware
    $script:navigationStorageEstimate=$null
    $script:reviewStorage=$estimate
    $free=Get-CapriAvailableDiskBytes $options.target
    if($null -eq $free -or $free -lt $estimate.requiredBytes){
        Update-CapriDiskReview -Available $free
        Fit-CapriPage
        $details=(Text-Capri 'diskSpaceError')+"`n`n"+(Format-CapriStorageEstimate $estimate)+"`n"+(Format-CapriAvailableDisk $options.target $free)
        [Windows.Forms.MessageBox]::Show($details,(Text-Capri 'error'),'OK','Warning')|Out-Null
        return
    }
    Initialize-CapriProgramFilesTarget $options.target
    if($script:session){Clear-CapriSession}
    $options.updating=Test-CapriUpdateTarget $options.target $version
    $newSession=New-CapriSession
    Open-CapriSession $newSession
    $script:recovered=$false;$script:progressView=$null
    $script:installProgress=New-CapriInstallProgress
    $request=Join-Path $script:session 'request.json';
    $events=Join-Path $script:session 'events.jsonl';
    $arguments=@('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',$workerPath,'-RequestFile',$request,'-EventsFile',$events,'-CancelFile',(Join-Path $script:session 'cancel'),'-SessionDirectory',$script:session)|ForEach-Object{Quote-CapriArgument $_}
    $script:worker=Start-Process -FilePath 'powershell.exe' -ArgumentList ($arguments -join ' ') -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $script:session 'worker.log') -RedirectStandardError (Join-Path $script:session 'worker.error.log')
    $script:uiDiagnostics.AttachWorker()
    Show-CapriNewProgress
}
function Show-CapriNewProgress {
    $script:result=$null;
    $script:failure='';
    $script:networkAdviceShown=$false
    $script:cancelRequested=$script:editAfterStop=$false
    $script:page='progress';
    # Pause replaces Install/Retry under the pointer. Start the double-click
    # interval after layout, so queued clicks cannot pause a new worker.
    $clickGuard=New-Object Diagnostics.Stopwatch
    $script:installProgress.pauseGuard=$clickGuard
    Render-CapriPage
    $clickGuard.Start()
}
function Show-CapriCompletionNotice {
    if(-not $script:result -or $script:failure -or -not $script:session -or $script:completionSession -eq $script:session){return}
    $script:completionSession=$script:session
    $script:completionNoticeCount++
    $script:uiDiagnostics.Record('installation-complete-notification','success')
    try{
        [Capri.Setup.Display]::PresentCompletion($form.Handle,(-not $VerificationDirectory))
        if(-not $VerificationDirectory){[Media.SystemSounds]::Asterisk.Play()}
    }catch{
        $script:uiDiagnostics.Record('completion-notification-unavailable',$_.Exception.GetType().Name)
    }
}
function Poll-CapriInstall{
    if(-not $script:session){return}
    try{
        if($script:uiLease.Superseded){$script:superseded=$true;$script:uiDiagnostics.ExitReason('superseded');$form.Close();return}
        if(([DateTime]::UtcNow-$script:lastHeartbeat).TotalSeconds -ge 1){$null=$script:uiLease.Heartbeat($form.Visible);$script:lastHeartbeat=[DateTime]::UtcNow}
        if($script:page -ne 'progress'){return}
        $paused=Test-Path -LiteralPath (Join-Path $script:session 'pause')
        Read-CapriInstallProgress $paused
        Sync-SetupProgressActions $paused
        if($script:cancelRequested){$script:fields.stage.Text=Text-Capri 'cancelWait'}
        Update-SetupScene
        if($paused){
            $pause.Text=Text-Capri 'resume'
            if(Test-Path -LiteralPath (Join-Path $script:session 'ui-loss.json')){
                $hint=Text-Capri 'ownerLostPause'
                if($script:fields.recovery.Text -ne $hint){$script:fields.recovery.Text=$hint;Fit-CapriPage}
            }
        }else{
            $pause.Text=Text-Capri 'pause'
            if($script:fields.recovery.Text){$script:fields.recovery.Text='';Fit-CapriPage}
        }
        $exited=if($script:worker){$script:worker.HasExited}else{-not(Test-CapriWorker $script:session)}
        if($exited -and $script:eventsCursor.AtEnd){
            $exitCode=$null
            if($script:worker){$exitCode=$script:worker.ExitCode}
            else{
                $done=Join-Path $script:session 'worker.done.json'
                if(Test-Path -LiteralPath $done -PathType Leaf){Assert-CapriNoLinks $done;$exitCode=(Read-CapriJson $done).exitCode}
            }
            if($null -ne $exitCode -and $exitCode -ne 0){$script:result=$null}
            if(-not $script:result -and -not $script:failure){
                try{
                    $null=Get-CapriSetupWorkerPath $PSScriptRoot
                    $script:failure=Text-Capri 'workerStopped'
                }catch{
                    $script:failure=Capri-SetupError $_.Exception.Message
                    $script:uiDiagnostics.Record('worker-launch-error',$_.Exception.Message)
                }
            }
            if($script:worker){$script:worker.Dispose()}
            $script:worker=$null;
            if($script:editAfterStop -and -not $script:result){
                Return-ToSetupReview
                return
            }
            $script:page='finish';
            Render-CapriPage
            if($null -ne $exitCode -and $exitCode -eq 0){Show-CapriCompletionNotice}
        }
    }catch{
        $message=($_|Out-String)
        if($message -ne $script:lastPollError){$script:uiDiagnostics.Record('ui-poll-error',$message);$script:lastPollError=$message}
        if($script:uiLease -and $script:uiLease.IsOwner()){$script:uiLease.Control('pause')}
        if($script:fields.ContainsKey('recovery')){$script:fields.recovery.Text=Text-Capri 'uiError'}
    }
}
function Open-CapriSetupLogs {
    $form.UseWaitCursor=$true
    try {
        . (Join-Path $PSScriptRoot 'diagnostics.ps1')
        $logSession=if($script:session){$script:session}else{$script:lastDiagnosticSession}
        $logTarget=if($VerificationDirectory){Join-Path $VerificationDirectory 'fixture-install'}else{$options.target}
        $script:lastSetupLog=Save-CapriSetupLog -RegistryRoot $script:sessionsRoot -SessionDirectory $logSession -UiLogPath $UiLogPath -Target $logTarget -Failure $(if($script:launchFailure){$script:launchFailure}else{$script:failure})
        if(-not $VerificationDirectory){Start-Process -FilePath 'notepad.exe' -ArgumentList (Quote-CapriArgument $script:lastSetupLog)|Out-Null}
    }catch{
        $script:uiDiagnostics.Record('setup-log-open-failed',($_|Out-String))
        if($VerificationDirectory){throw}
        [Windows.Forms.MessageBox]::Show((Capri-SetupError $_.Exception.Message),(Text-Capri 'error'),'OK','Error')|Out-Null
    }finally{$form.UseWaitCursor=$false}
}
function Save-CapriReportFromWizard {
    $script:fields.reportButton.Enabled=$false;$form.UseWaitCursor=$true
    try {
        . (Join-Path $PSScriptRoot 'diagnostics.ps1')
        $reportSession=if($script:session){$script:session}else{$script:lastDiagnosticSession}
        $reportTarget=if($VerificationDirectory){Join-Path $VerificationDirectory 'fixture-install'}else{$options.target}
        $reportOutput=if($VerificationDirectory){Join-Path $VerificationDirectory 'reports'}else{''}
        $saved=Save-CapriSetupDiagnostics -RegistryRoot $script:sessionsRoot -SessionDirectory $reportSession -UiLogPath $UiLogPath -Target $reportTarget -Failure $(if($script:launchFailure){$script:launchFailure}else{$script:failure}) -OutputDirectory $reportOutput
        $script:lastDiagnosticReport=$saved
        $script:fields.reportStatus.Text=(Text-Capri 'diagnosticsSaved')+"`n"+$saved
        Fit-CapriPage
        $script:uiDiagnostics.Record('report-saved',[IO.Path]::GetFileName($saved))
        if(-not $VerificationDirectory){Start-Process -FilePath explorer.exe -ArgumentList ('/select,'+(Quote-CapriArgument $saved))|Out-Null}
    }catch{
        $script:uiDiagnostics.Record('report-export-failed',($_|Out-String))
        if($VerificationDirectory){throw}
        [Windows.Forms.MessageBox]::Show(((Text-Capri 'diagnosticsFailed')+"`n"+$_.Exception.Message),(Text-Capri 'error'),'OK','Error')|Out-Null
    }finally{$form.UseWaitCursor=$false;$script:fields.reportButton.Enabled=$true}
}
$timer=New-Object Windows.Forms.Timer;
$timer.Interval=250;
$timer.Add_Tick({Poll-CapriInstall});
$timer.Start()
$back.Add_Click({
    if($script:page -eq 'finish' -and -not $script:result){
        Return-ToSetupReview
        return
    }
    Move-CapriSetupStep (Get-CapriAdjacentPage -1)
})
$next.Add_Click({try{
        if($script:page -in $script:questionPages -and $script:page -ne 'review'){
            Move-CapriSetupStep (Get-CapriAdjacentPage 1)
            return
        }
        Save-CapriPage
        if($script:page -eq 'review' -and -not (Confirm-SetupInstall)){return}
        if($script:page -eq 'review' -or ($script:page -eq 'finish' -and -not $script:result)){Start-CapriInstall;
            return}
        if($script:page -eq 'finish'){
            Save-CapriFirstLaunchChoice $options.target $script:preloadOnFirstLaunch
            if($script:launchOnFinish){
                $next.Enabled=$false;$cancel.Enabled=$false;$form.UseWaitCursor=$true
                $script:launchFailure=''
                $finishMessage=$script:fields.finishMessage.Text
                $script:fields.launch.Enabled=$false
                try{
                    $script:uiDiagnostics.Record('launch-requested',$options.target)
                    $opened=Start-CapriInstalledApp $options.target -OnWaiting {
                        param([int]$seconds)
                        if($form.IsDisposed){throw [OperationCanceledException]::new()}
                        $script:fields.finishMessage.Text=(Text-Capri 'launchWaiting') -f (Format-CapriProgressTime $seconds)
                    }
                    $script:uiDiagnostics.Record('launch-ready',('pid={0} elapsedMs={1}' -f $opened.pid,$opened.elapsedMs))
                }catch{
                    if($form.IsDisposed){return}
                    $script:launchFailure=$_.Exception.Message
                    $script:uiDiagnostics.Record('launch-failed',$script:launchFailure)
                    $script:launchOnFinish=$true;$script:fields.launch.Checked=$true
                    if($_.Exception -is [TimeoutException]){
                        $notice=Text-Capri 'launchTimeout'
                    }elseif(Test-CapriAppControlBlock $script:launchFailure $_.Exception){
                        $script:uiDiagnostics.Record('launch-policy-blocked','CAPRI_APP_CONTROL_BLOCKED')
                        $notice=Capri-SetupError $script:launchFailure 'CAPRI_APP_CONTROL_BLOCKED'
                    }else{
                        $notice=Capri-SetupError $script:launchFailure
                    }
                    $next.Text=Text-Capri 'retry'
                    [Windows.Forms.MessageBox]::Show($notice,(Text-Capri 'complete'),'OK','Warning')|Out-Null
                    return
                }finally{
                    if(-not $form.IsDisposed){
                        $script:fields.finishMessage.Text=$finishMessage
                        $script:fields.launch.Enabled=$true
                        $next.Enabled=$true;$cancel.Enabled=$true;$form.UseWaitCursor=$false
                    }
                }
            };
            Clear-CapriSession
            $form.Close();
            return}
    }catch{if($VerificationDirectory){throw};[Windows.Forms.MessageBox]::Show((Capri-SetupError $_.Exception.Message),(Text-Capri 'error'),'OK','Warning')|Out-Null}})
$cancel.Add_Click({
    if($script:session -and $script:page -eq 'progress'){
        if([Windows.Forms.MessageBox]::Show((Text-Capri 'cancelQuestion'),(Text-Capri 'title'),'YesNo','Question') -eq 'Yes'){Request-SetupStop}
    }else{$form.Close()}
})
$form.Add_FormClosing({param($sender,$eventArgs)
    $script:uiDiagnostics.Record('form-closing',[string]$eventArgs.CloseReason)
    if($script:superseded){return}
    if($script:session -and $script:page -eq 'progress'){
        if(-not $VerificationDirectory -and $eventArgs.CloseReason -eq 'UserClosing' -and [Windows.Forms.MessageBox]::Show((Text-Capri 'closeInstallQuestion'),(Text-Capri 'title'),'YesNo','Question') -ne 'Yes'){$eventArgs.Cancel=$true;return}
        $script:uiLease.Control('pause')
        $script:uiLease.Dispose()
        $script:uiDiagnostics.ExitReason('paused-and-window-closed')
    }elseif($script:session){Clear-CapriSession}
})
function Update-CapriDisplay {
    $nextDpi=if($VerificationDirectory -and $VerificationDpi){$VerificationDpi}else{[Capri.Setup.Display]::Dpi($form.Handle)}
    if($nextDpi -eq $script:displayDpi){return}
    Save-CapriPage
    $script:displayDpi=$nextDpi;$script:displayScale=$nextDpi/96.0
    Set-SetupFonts
    $form.MinimumSize=New-Object Drawing.Size((D 700),(D 520))
    if(-not $VerificationDirectory){
        $area=[Windows.Forms.Screen]::FromControl($form).WorkingArea
        $form.MinimumSize=New-Object Drawing.Size(([Math]::Min((D 700),$area.Width)),([Math]::Min((D 520),$area.Height)))
        $form.Size=New-Object Drawing.Size(([Math]::Min($form.Width,$area.Width)),([Math]::Min($form.Height,$area.Height)))
    }
    Layout-CapriWizard;Render-CapriPage
    $script:uiDiagnostics.Record('dpi-change',('DPI='+$nextDpi))
}
$form.Add_MonitorDpiChanged({Update-CapriDisplay})
$form.Add_Shown({
    Update-CapriDisplay
    Start-CapriQuestionReveal
    if($script:setupLoading){
        $script:setupLoading.Dispose()
        if($script:setupLoading.Error){$script:uiDiagnostics.Record('loading-error',$script:setupLoading.Error)}
        $script:setupLoading=$null
    }
    if(-not $script:firstInteractiveAt){$script:firstInteractiveAt=[DateTime]::UtcNow}
})
$form.Add_VisibleChanged({
    $script:uiDiagnostics.Record('ui-visibility',([string]$form.Visible))
    if($script:session -and $script:uiLease -and $script:uiLease.IsOwner()){
        $null=$script:uiLease.Heartbeat($form.Visible)
        if(-not $form.Visible -and (Test-CapriWorker $script:session)){[Capri.Setup.SessionIO]::Pause($script:session,'ui-window-hidden')}
    }
})
$form.Add_Activated({[Capri.Setup.Display]::CompletionAttention($form.Handle,$false)})
$form.Add_FormClosed({param($sender,$eventArgs)$script:uiDiagnostics.Record('form-closed',[string]$eventArgs.CloseReason)})
if(-not $VerificationDirectory){
    $area=[Windows.Forms.Screen]::FromPoint([Windows.Forms.Cursor]::Position).WorkingArea
    $form.MinimumSize=New-Object Drawing.Size(([Math]::Min((D 700),$area.Width)),([Math]::Min((D 520),$area.Height)))
    $form.Size=New-Object Drawing.Size(([Math]::Min($form.Width,$area.Width)),([Math]::Min($form.Height,$area.Height)))
}
$sidebar.PreviewRole='header'
$footer.PreviewRole='footer'
$budgetPanel.PreviewRole='budget'
$next.PreviewRole='primary'
$back.PreviewRole=$cancel.PreviewRole='link'
[Capri.Setup.Cyberpunk.Theme]::AttachWindow($form)
$existingSession=Get-CapriCurrentSession
if($ReconnectSession -and (-not $existingSession -or (Split-Path $existingSession -Leaf) -ne $ReconnectSession)){
    $script:uiDiagnostics.ExitReason('recovery-session-no-longer-active')
    $timer.Dispose();$form.Dispose();return
}
if($existingSession){
    try{Open-CapriSession $existingSession}
    catch{
        if($_.Exception.ToString() -match 'INSTALLER_UI_ALREADY_OPEN'){
            $script:uiDiagnostics.Record('duplicate-ui',($_|Out-String))
            if($ReconnectSession){$timer.Dispose();$form.Dispose();return}
            $owner=Read-CapriJson (Join-Path $existingSession 'ui-owner.json')
            $focused=[Capri.Setup.Display]::Focus([int]$owner.pid,[string]$owner.stamp,[long]$owner.windowHandle)
            if(-not $focused -and -not $VerificationDirectory){[Windows.Forms.MessageBox]::Show((Text-Capri 'windowAlreadyOpen'),(Text-Capri 'title'))|Out-Null}
            $timer.Dispose();$form.Dispose();return
        }
        throw
    }
}
if($setupUpdateTarget -and -not $existingSession -and -not $ReconnectSession -and -not $VerificationDirectory){
    Initialize-CapriUpdateOptions $setupUpdateTarget
}
if(-not $existingSession -and $initialInstallation -and -not $setupUpdateTarget){
    try{Load-CapriRepairSettings}
    catch{$script:uiDiagnostics.Record('prefill-failed',$_.Exception.GetType().Name)}
}
if($script:setupLoading -and $script:setupLoading.Cancelled){$timer.Dispose();$form.Dispose();return}
Render-CapriPage
if($script:setupLoading -and $script:setupLoading.Cancelled){$timer.Dispose();$form.Dispose();return}
if($VerificationDirectory -and $VerificationFault -eq 'after-attach'){throw 'Injected UI failure after attaching to installation.'}
if($VerificationDirectory){
    $check=[IO.Path]::GetFullPath($VerificationDirectory);
    if(-not $check.StartsWith((Join-Path $sourceRoot '.runtime')+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Verification output must stay inside the project cache.'};
    [IO.Directory]::CreateDirectory($check)|Out-Null
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class CapriSetupScrollVerification {
    [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr window, int message, IntPtr wParam, IntPtr lParam);
}
'@
    $form.Show();
    [Windows.Forms.Application]::DoEvents()
    if([Capri.Setup.Display]::AppId() -ne 'Capri.Setup'){throw 'The installer taskbar identity is not Capri.Setup.'}
    function Wait-CapriVerificationEvents([int]$Milliseconds){
        $clock=[Diagnostics.Stopwatch]::StartNew()
        do{[Windows.Forms.Application]::DoEvents();Start-Sleep -Milliseconds 8}while($clock.ElapsedMilliseconds -lt $Milliseconds)
        [Windows.Forms.Application]::DoEvents()
    }
    if($VerificationFault -eq 'page-cache'){
        . (Join-Path $PSScriptRoot 'verify-page-transitions.ps1')
        $form.Close();$timer.Dispose();return
    }
    if($VerificationFault -in @('johnny-voice-selection','russian-voice-selection','update-voice-scroll')){
        . (Join-Path $PSScriptRoot 'verify-afterglow-voice.ps1')
        return
    }
    . (Join-Path $PSScriptRoot 'verify-afterglow.ps1')
    $form.Close();
    $timer.Dispose();
    Write-Output 'Wizard pages rendered; no installation or user data access performed.'
}else{[Windows.Forms.Application]::Run($form);
    $timer.Dispose()}
