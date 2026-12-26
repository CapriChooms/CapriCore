# SPDX-License-Identifier: GPL-3.0-only
function Build-SetupReview {
    $f=$script:fields
    $f.rows=@()
    $pages=@('character','model','components','components','location')
    $icons=@(0xE77B,0xE950,0xE767,0xE720,0xE8B7)
    $captions=@(
        (Text-Afterglow 'Character' 'Персонаж' (Character-Capri 'choose'))
        (Text-Afterglow 'Model' 'Модель' (Survey-Capri 'modelLabel'))
        (Text-Afterglow 'Voice' 'Озвучка' (Text-Capri 'voiceChoice'))
        (Text-Afterglow 'Input & options' 'Ввод и опции' $translations.$installerLanguage.pages[4])
        (Text-Afterglow 'Folder' 'Папка' $translations.$installerLanguage.pages[2])
    )
    for($i=0;$i -lt $pages.Count;$i++){
        $row=New-Object Capri.Setup.Cyberpunk.SummaryRow
        $row.Caption=$captions[$i]
        $row.Glyph=[char]$icons[$i]
        $row.Name=$pages[$i]
        $row.Cursor=[Windows.Forms.Cursors]::Hand
        $row.Add_Click({
            if($this.Name -eq 'location'){Edit-SetupLocation;return}
            Move-CapriSetupStep $this.Name
        })
        $body.Controls.Add($row)
        $f.rows+=@($row)
    }
    $f.reviewSummary=New-SetupCaption $body
    $f.reviewSummary.Visible=$false
    $f.free=New-SetupCaption $body
    $f.free.ForeColor=[Drawing.Color]::FromArgb(154,173,190)
    $f.free.AutoEllipsis=$true
    $f.detail=New-SetupAction $body ((Text-Afterglow 'All settings' 'Все параметры' $translations.$installerLanguage.pages[5])+'  ›') {
        Show-SetupText $pageTitle.Text $script:fields.reviewSummary.Text
    }
    $warning=New-Object Capri.Setup.Cyberpunk.BlockingWarning
    $warning.Name='disk-space-warning'
    $warning.Padding=[Windows.Forms.Padding]::new((D 14),(D 9),(D 12),(D 9))
    $warning.TextAlign='MiddleLeft'
    $warning.Font=New-CapriFont 10 'Bold'
    $warning.Visible=$false
    $body.Controls.Add($warning)
    $f.diskWarning=$warning
    $f.license=New-SetupAction $body 'GPL-3.0  ↗' {Show-SetupDocument 'LICENSE'}
    $f.privacy=New-SetupAction $body ((Text-Capri 'privacyPolicy')+'  ↗') {Show-SetupDocument 'docs/privacy.md'}
    $f.notices=New-SetupAction $body (Text-Afterglow 'Third-party notices  ↗' 'Сторонние компоненты  ↗') {Show-SetupDocument 'THIRD_PARTY_NOTICES.md'}
    $f.accept=New-Object Capri.Setup.Cyberpunk.LicenseChoice
    $f.accept.Name='license-accept'
    $f.accept.Text=Text-Capri 'accept'
    $body.Controls.Add($f.accept)
    $f.accept.Add_CheckedChanged({
        if($script:syncingPage -or $script:page -ne 'review'){return}
        Sync-SetupInstallAction
    })
}
function Sync-SetupInstallAction {
    $pending=-not $script:fields.accept.Checked
    # A pending Install is actionable via pointer, Enter and Space. It can
    # only reveal the license until the user actually accepts it.
    $next.PreviewRole=if($pending){'pending'}else{'primary'}
    $next.Enabled=$pending -or -not $script:diskReviewBlocked
    $next.AccessibleDescription=if($pending){$script:fields.accept.Text}else{Text-Capri 'info.consent'}
    $script:infoTips.SetToolTip($next,$next.AccessibleDescription)
    $next.Invalidate()
}
function Confirm-SetupInstall {
    if(-not $script:fields.accept.Checked){
        $body.ScrollControlIntoView($script:fields.accept)
        $script:fields.accept.Highlight()
        return $false
    }
    if($script:diskReviewBlocked){return $false}
    # The explicit Install click authorizes exactly the reviewed downloads.
    # Visiting Review, accepting the license or changing pages never does.
    $options.acceptDownloads=$true
    return $true
}
function Layout-SetupReview {
    $f=$script:fields
    $width=$body.ClientSize.Width
    $height=$body.ClientSize.Height
    $h=[Math]::Max((D 34),[Math]::Min((D 48),[int](($height-(D 130))/5)))
    $y=0
    foreach($row in $f.rows){$row.SetBounds(0,$y,$width,$h);$y+=$h}
    $f.free.SetBounds(0,$y,($width-(D 163)),(D 37))
    $f.detail.SetBounds(($width-(D 163)),$y,(D 163),(D 37))
    $y+=D 39
    if($script:diskReviewBlocked){
        $warningHeight=[Windows.Forms.TextRenderer]::MeasureText($f.diskWarning.Text,$f.diskWarning.Font,[Drawing.Size]::new(($width-(D 36)),1000),'WordBreak,NoPrefix').Height+(D 30)
        $f.diskWarning.SetBounds(0,$y,$width,$warningHeight)
        $y+=$warningHeight
    }
    $rh=[Windows.Forms.TextRenderer]::MeasureText($f.accept.Text,$f.accept.Font,[Drawing.Size]::new([Math]::Max(1,($width-(D 56))),1000),'WordBreak,NoPrefix').Height+(D 14)
    $rh=[Math]::Max($rh,(D 40))
    $x=0
    $rowTop=0
    $links=@($f.license,$f.privacy,$f.notices)
    foreach($link in $links){
        $linkWidth=[Math]::Min($width,([Windows.Forms.TextRenderer]::MeasureText($link.Text,$link.Font).Width+(D 32)))
        if($x -gt 0 -and $x+$linkWidth -gt $width){$x=0;$rowTop+=D 34}
        $link.SetBounds($x,$rowTop,$linkWidth,(D 32))
        $x+=$linkWidth+(D 4)
    }
    $y=[Math]::Max($y,($height-$rh-$rowTop-(D 40)))
    foreach($link in $links){$link.Top+=$y}
    $y+=$rowTop+(D 34)
    $f.accept.SetBounds(0,$y,$width,$rh)
    $y+=$rh
    $body.AutoScrollMinSize=[Drawing.Size]::new(0,$y)
}
function Sync-SetupReview {
    $f=$script:fields
    $selected=$manifest.profiles | Where-Object {$_.id -eq $options.profile} | Select-Object -First 1
    $modelSummary=if($options.inferenceMode -eq 'api'){Text-Capri 'inferenceApi'}elseif($options.modelSource -eq 'huggingface'){Text-Capri 'inferenceHuggingFace'}else{$selected.model}
    if($options.inferenceMode -eq 'local' -and $options.modelSource -ne 'huggingface' -and -not $options.downloadModels){
        $modelSummary+="`n"+(Text-Capri 'models')+': '+(Text-Capri 'off')
    }
    if($options.inferenceMode -eq 'local'){
        $modelSummary+="`n"+(Survey-Capri 'deviceLabel' 'modelCompare.deviceStage')+': '+(Get-CapriDeviceChoiceLabel $options.languageDevice)
    }
    $script:reviewStorage=Get-CapriNavigationStorageEstimate $options
    $voiceSummary=if($options.voiceMode -eq 'qwen-ru'){$russianVoiceLabel}elseif($options.voiceMode -eq 'qwen'){Text-Capri 'voiceHuggingFace'}elseif($options.voiceMode -in @('bundled','custom')){'Chatterbox / Capri / '+$options.conversationLanguage+' / '+(Text-Capri 'on')}elseif($options.repair){Survey-Capri 'voiceOffRepair' 'voiceOff'}else{Text-Capri 'voiceOff'}
    if($options.characterId -eq 'johnny' -and $options.voiceMode -ne 'off'){
        $choice=Get-CapriVoiceChoices | Where-Object {$_.StartsWith($options.voiceMode+' | ')} | Select-Object -First 1
        if($choice){$voiceSummary=($choice -split ' \| ',2)[1]}
    }
    $asrSummary=if($options.recognition){Get-CapriAsrModelLabel $options.asrModel}else{Text-Capri 'off'}
    $summary=$options.target+"`n"+(Get-CapriSetupCharacterLabel $options.characterId)+"`n"+$modelSummary+"`n"+(Text-Capri 'uiLanguage')+': '+$options.interfaceLanguage+'  |  '+(Text-Capri 'conversationLanguage')+': '+$options.conversationLanguage+"`n"+(Survey-Capri 'asrModel')+': '+$asrSummary+'  |  '+(Text-Capri 'classifierIncluded')+"`n"+(Text-Capri 'voiceChoice')+': '+$voiceSummary
    $shortcuts=@(
        if($options.desktopShortcut){Text-Capri 'desktop'}
        if($options.startMenuShortcut){Text-Capri 'startMenu'}
    )
    if($shortcuts.Count){$summary+="`n"+($shortcuts -join '  |  ')}
    if($options.camera){$summary+="`n"+(Survey-Capri 'cameraComponent')}
    if($options.repair -and -not $options.reuseDependencies){$summary+="`n"+(Survey-Capri 'rebuildDependencies')}
    $script:reviewSummary=$summary
    $values=@(
        ((Get-CapriSetupCharacterLabel $options.characterId)+'  ·  '+$options.interfaceLanguage.ToUpperInvariant()+' / '+$options.conversationLanguage.ToUpperInvariant())
        ($modelSummary -replace '[\r\n]+','  ·  ')
        $voiceSummary
        ((@($asrSummary)+$shortcuts+$(if($options.camera){@(Survey-Capri 'cameraComponent')}else{@()})) | Where-Object {$_}) -join ', '
        $options.target
    )
    for($i=0;$i -lt $f.rows.Count;$i++){
        $row=$f.rows[$i]
        $row.Text=$values[$i]
        $row.AccessibleName=$row.Caption+' · '+$row.Text
        $script:infoTips.SetToolTip($row,$row.AccessibleName)
    }
    $f.accept.Checked=$options.acceptLicense
    Update-CapriDiskReview
    $next.Text=Text-Capri 'install'
}
