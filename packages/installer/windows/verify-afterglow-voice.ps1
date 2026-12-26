# SPDX-License-Identifier: GPL-3.0-only
# Runs inside the native wizard, only against the isolated verification target.
# Friendly labels are formatted for the screen. Match the underlying stable ID.
function Get-AfterglowFixtureIndex($Picker,[string]$Id){
    for($i=0;$i -lt $Picker.Items.Count;$i++){
        if((([string]$Picker.Items[$i] -split '\|',2)[0]).Trim() -ceq $Id){return $i}
    }
    return -1
}
function Select-CapriFixtureConversation([string]$Id){
    $script:page='character';Render-CapriPage
    $choice=$script:fields.conversationLanguage
    $index=Get-AfterglowFixtureIndex $choice $Id
    if($index -lt 0){throw ('Conversation language is missing: '+$Id)}
    $choice.SelectedIndex=$index
    Save-CapriPage
}
if($VerificationFault -eq 'johnny-voice-selection'){
    $johnny=Find-CapriSetupCharacter 'johnny'
    if(-not ($johnny -and (Get-CapriSetupCharacterArchive $johnny.artifact.file $options.target))){
        throw 'Verification needs the bundled Johnny character.'
    }
    $voiceGpu=$true
    $options.target=Join-Path $check 'fresh-install'
    Set-CapriSetupCharacter 'johnny'
    Load-CapriRepairSettings
    $script:page='components';Render-CapriPage
    $picker=$script:fields.voiceMode
    $index=(Get-AfterglowFixtureIndex $picker 'bundled')
    if(-not $picker.Enabled -or $picker.Items.Count -ne 2 -or $index -lt 0 -or
        $picker.Items[$index] -notlike '*Johnny*Chatterbox Turbo*'){
        throw 'An English Johnny installation must offer his Chatterbox voice.'
    }
    $picker.SelectedIndex=$index
    Save-CapriPage
    if($options.voiceMode -ne 'bundled' -or $options.voicePack){throw 'Johnny selected a legacy Capri voice pack.'}
    $script:page='review';Render-CapriPage
    if($script:reviewSummary -notlike '*Johnny*Chatterbox Turbo*'){throw 'Review did not show the selected Johnny voice.'}

    $upgrade=Join-Path $check 'existing-install'
    Write-CapriJson (Join-Path $upgrade '.capri-install.json') @{schemaVersion=1;productId='capri.desktop';root=$upgrade;version='1.3.2';installId=[Guid]::NewGuid().ToString()}
    Write-CapriJson (Join-Path $upgrade 'config/core.local.json') @{model='gemma4:e2b';upstreamModel='gemma4:e2b';resourceProfile='balanced'}
    Write-CapriJson (Join-Path $upgrade 'data/characters.json') @{schemaVersion=1;initialized=$true;active=@{characterId='johnny';revision=$johnny.revision};installed=@()}
    Write-CapriJson (Join-Path $upgrade 'data/desktop/languages.json') @{schemaVersion=1;settings=@{interface='ru';conversation='ru';speech='off'}}
    Write-CapriJson (Join-Path $upgrade 'data/speech/voice-selections.json') @{schemaVersion=1;languages=@{ru=$russianVoice.id}}
    $voiceGpu=$false
    $options.target=$upgrade
    Load-CapriRepairSettings
    $script:page='components';Render-CapriPage
    $picker=$script:fields.voiceMode
    $index=(Get-AfterglowFixtureIndex $picker 'qwen-ru')
    if(-not ($options.repair -and $picker.Enabled) -or $picker.Items.Count -ne 2 -or $index -lt 0 -or
        (Selected-Capri 'voiceMode') -ne 'off' -or $picker.Items[$index] -notlike '*Johnny*Qwen3-TTS*'){
        throw 'An upgrade must keep the existing choice by default and offer Johnny Russian on CPU.'
    }
    $picker.SelectedIndex=$index
    Save-CapriPage
    $script:page='review';Render-CapriPage
    if($options.voiceMode -ne 'qwen-ru' -or $options.voicePack -or $script:reviewSummary -notlike '*Johnny*Qwen3-TTS*'){
        throw 'Review or the install request lost the Johnny Russian selection.'
    }
    Select-CapriFixtureConversation 'en'
    $script:page='components';Render-CapriPage
    if($script:fields.voiceMode.Enabled -or (Selected-Capri 'voiceMode') -ne 'off'){
        throw 'An unsupported English Chatterbox runtime or Russian voice remained selectable.'
    }
    Set-CapriSetupCharacter 'capri'
    $script:page='components';Render-CapriPage
    if(-not $script:fields.voiceMode.Enabled -or (Get-AfterglowFixtureIndex $script:fields.voiceMode 'qwen') -lt 0){
        throw 'Capri must still offer its CPU voice.'
    }
    Write-CapriJson (Join-Path $check 'johnny-voice.json') @{passed=$true;checks=@('fresh-english','upgrade-russian-cpu','review','language-and-hardware-filter','capri-cpu')}
    $timer.Dispose();$form.Dispose();return
}
if($VerificationFault -eq 'russian-voice-selection'){
    if(-not $script:bundledRussianVoiceAvailable){throw 'Verification needs the Russian LoRA pack.'}
    $voiceGpu=$false
    $options.target=Join-Path $check 'fresh Capri'
    Load-CapriRepairSettings
    $script:page='components';Render-CapriPage
    $voice=$script:fields.voiceMode
    if((Get-AfterglowFixtureIndex $voice 'qwen-ru') -ge 0){throw 'Russian LoRA was offered for English.'}
    Select-CapriFixtureConversation 'ru'
    $script:page='components';Render-CapriPage
    $voice=$script:fields.voiceMode
    $russianIndex=(Get-AfterglowFixtureIndex $voice 'qwen-ru')
    if($russianIndex -lt 0 -or (Get-AfterglowFixtureIndex $voice 'qwen') -lt 0){throw 'Russian LoRA or the multilingual Qwen choice is missing.'}
    if(-not ([string]$voice.Items[$russianIndex]).EndsWith(' / CPU / NVIDIA CUDA')){throw 'Russian LoRA does not show both supported compute options.'}
    $voice.SelectedIndex=(Get-AfterglowFixtureIndex $voice 'qwen')
    $baseDisk=$totals.Text
    $baseMemory=$script:memoryBudget
    $voice.SelectedIndex=$russianIndex
    Save-CapriPage
    if($options.voiceMode -ne 'qwen-ru' -or $options.voicePack -or $options.conversationLanguage -ne 'ru' -or
       $totals.Text -eq $baseDisk -or $script:memoryBudget.ram.estimate[1] -le $baseMemory.ram.estimate[1] -or
       $script:memoryBudget.vram.estimate[1] -ne $baseMemory.vram.estimate[1]){throw 'The Russian voice choice was not saved or its budgets are incorrect.'}
    $script:page='review';Render-CapriPage
    if(-not $script:reviewSummary.Contains($russianVoiceLabel)){throw 'The Russian voice is missing from the review.'}
    $upgrade=Join-Path $check 'existing Capri'
    $cached=Join-Path $upgrade 'data/speech/bundled-voice'
    [IO.Directory]::CreateDirectory((Split-Path -Parent $cached))|Out-Null
    Copy-Item -LiteralPath $BundledVoicePack -Destination $cached -Recurse
    Write-CapriJson (Join-Path $upgrade '.capri-install.json') @{schemaVersion=1;productId='capri.desktop';root=$upgrade;version='1.1.0';installId=[Guid]::NewGuid().ToString()}
    Write-CapriJson (Join-Path $upgrade 'data/desktop/languages.json') @{schemaVersion=1;settings=@{interface='en';conversation='ru';speech='follow'}}
    Write-CapriJson (Join-Path $upgrade 'data/speech/voice-selections.json') @{schemaVersion=1;languages=@{ru=$russianVoice.id}}
    $BundledVoicePack='';$options.target=$upgrade;Load-CapriRepairSettings
    $script:page='components';Render-CapriPage
    if((Selected-Capri 'voiceMode') -ne 'qwen-ru'){throw 'An update did not restore the installed Russian LoRA choice.'}
    Select-CapriFixtureConversation 'en'
    $script:page='components';Render-CapriPage
    if((Selected-Capri 'voiceMode') -ne 'off' -or (Get-AfterglowFixtureIndex $script:fields.voiceMode 'qwen-ru') -ge 0){throw 'Switching languages left the Russian voice enabled.'}
    Write-CapriJson (Join-Path $check 'russian-voice.json') @{passed=$true;checks=@('language-filter','cpu-compatible','cuda-label','storage-and-memory','review','restore-on-upgrade')}
    $timer.Dispose();$form.Dispose();return
}
if($VerificationFault -eq 'update-voice-scroll'){
    if(-not $BundledVoicePack){throw 'Verification needs a compatible Capri voice pack.'}
    $voiceGpu=$true
    $upgrade=Join-Path $check 'voice-upgrade'
    $cached=Join-Path $upgrade 'data/speech/bundled-voice'
    [IO.Directory]::CreateDirectory((Split-Path -Parent $cached))|Out-Null
    Copy-Item -LiteralPath $BundledVoicePack -Destination $cached -Recurse
    Write-CapriJson (Join-Path $upgrade '.capri-install.json') @{schemaVersion=1;productId='capri.desktop';root=$upgrade;version='1.0.4';installId=[Guid]::NewGuid().ToString()}
    Write-CapriJson (Join-Path $upgrade 'config/core.local.json') @{model='gemma4:e2b';upstreamModel='gemma4:e2b';resourceProfile='balanced'}
    $languages=Join-Path $upgrade 'data/desktop/languages.json'
    $options.target=$upgrade
    foreach($scenario in @('embedded','cached','text-only')){
        if($scenario -eq 'cached'){$BundledVoicePack=''}
        $speech=if($scenario -eq 'text-only'){'off'}else{'follow'}
        Write-CapriJson $languages @{schemaVersion=1;settings=@{interface='en';conversation='en';speech=$speech}}
        $script:settingsTarget=$null
        Load-CapriRepairSettings
        $script:page='components';Render-CapriPage
        $expected=if($speech -eq 'off'){'off'}else{'bundled'}
        if((Selected-Capri 'voiceMode') -ne $expected -or
           -not @($script:fields.voiceMode.Items|Where-Object{$_ -like 'bundled | Chatterbox*'}).Count){throw ('Chatterbox selection failed during update: '+$scenario)}
        if($scenario -eq 'text-only'){$script:fields.voiceMode.SelectedIndex=1}
        Save-CapriPage
        $pack=if($scenario -eq 'embedded'){$BundledVoicePack}else{$cached}
        if($options.voiceMode -ne 'bundled' -or $options.voicePack -ne $pack){throw ('Update request used the wrong voice pack: '+$scenario)}
    }
    $script:page='model';Render-CapriPage
    $script:fields.local.Checked=$true
    $script:fields.modelCompanyTabs[0].Checked=$true
    $combo=$script:fields.modelPicker
    if(-not $combo.Visible -or $combo.Items.Count -lt 2){throw 'The company tab did not expose a selectable list of models.'}
    $combo.SelectedIndex=0
    $combo.Focus()|Out-Null
    $body.AutoScrollMinSize=[Drawing.Size]::new(0,$body.Height+300)
    $body.AutoScrollPosition=[Drawing.Point]::Empty
    $index=$combo.SelectedIndex
    $wheelDown=[IntPtr](-120 -shl 16)
    [CapriSetupScrollVerification]::SendMessage($combo.Handle,0x020A,$wheelDown,[IntPtr]::Zero)|Out-Null
    Wait-CapriVerificationEvents 240
    if($combo.SelectedIndex -ne $index -or $body.AutoScrollPosition.Y -ge 0){throw 'Wheel over a model picker must scroll the page without changing the model.'}
    $fullOffset=$body.AutoScrollPosition.Y
    $wheelPartial=[IntPtr](-20 -shl 16)
    for($notch=0;$notch -lt 3;$notch++){
        [CapriSetupScrollVerification]::SendMessage($body.Handle,0x020A,$wheelPartial,[IntPtr]::Zero)|Out-Null
    }
    Wait-CapriVerificationEvents 240
    $partialOffset=$body.AutoScrollPosition.Y-$fullOffset
    if([Math]::Abs(2*$partialOffset-$fullOffset) -gt 2){throw 'The smooth wheel path did not accumulate fine mouse-wheel deltas.'}
    $body.CancelSmoothScroll()
    $body.AutoScrollPosition=[Drawing.Point]::Empty
    $combo.DroppedDown=$true
    if(-not $combo.DroppedDown){throw 'The model list did not open for scroll verification.'}
    [CapriSetupScrollVerification]::SendMessage($body.Handle,0x020A,$wheelDown,[IntPtr]::Zero)|Out-Null
    Wait-CapriVerificationEvents 240
    if($combo.DroppedDown -or $combo.SelectedIndex -ne $index -or $body.AutoScrollPosition.Y -ge 0){throw 'Wheel scrolling left the model popup open or changed the model.'}
    $body.AutoScrollPosition=[Drawing.Point]::Empty
    $combo.DroppedDown=$true
    [CapriSetupScrollVerification]::SendMessage($body.Handle,0x0115,[IntPtr]1,[IntPtr]::Zero)|Out-Null
    if($combo.DroppedDown -or $combo.SelectedIndex -ne $index -or $body.AutoScrollPosition.Y -ge 0){throw 'Scrollbar scrolling left the model popup open or changed the model.'}
    [CapriSetupScrollVerification]::SendMessage($combo.Handle,0x0100,[IntPtr]0x28,[IntPtr]1)|Out-Null
    if($combo.SelectedIndex -ne $index+1){throw 'Keyboard model selection no longer works.'}
    Write-CapriJson (Join-Path $check 'update-voice-scroll.json') @{passed=$true;voice=@('embedded','cached','text-only');scroll=@('wheel over model','high-resolution deltas','wheel with popup open','scrollbar with popup open','keyboard selection');installationStarted=$false}
    $form.Close();$timer.Dispose();return
}
