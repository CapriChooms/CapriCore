# SPDX-License-Identifier: GPL-3.0-only
# Voice output, speech recognition and optional Windows components share one
# page. Model downloads belong to the preceding model page.

function Save-AfterglowComponents {
    $script:voiceFallback=$false
    $options.voiceMode=Selected-Capri 'voiceMode'
    $options.voicePack=switch($options.voiceMode){
        'bundled'{if($options.characterId -eq 'capri'){$options.bundledVoicePack}else{''}}
        'custom'{$script:fields.voicePack.Text.Trim()}
        default{''}
    }
    $options.recognition=$script:fields.recognition.Checked
    $options.asrModel=Selected-Capri 'asrModel'
    $options.camera=$script:fields.camera.Checked
    $options.reuseDependencies=$options.repair -and -not $script:fields.rebuildDependencies.Checked
    $options.desktopShortcut=$script:fields.desktop.Checked
    $options.startMenuShortcut=$script:fields.startMenu.Checked
    $options.router=$true
}

function Update-AfterglowComponents {
    if($script:syncingPage -or $script:page -ne 'components'){return}
    Save-CapriPage
    Sync-AfterglowComponents
    Update-CapriMemoryBudgetView -DeferLayout
    Fit-CapriPage
}

function Select-AfterglowVoicePack {
    $dialog=New-Object Windows.Forms.OpenFileDialog
    $dialog.Title=Text-Capri 'voiceSelect'
    $dialog.Filter=(Text-Capri 'voiceFileFilter')+' (voice-profile.json)|voice-profile.json'
    $dialog.FileName='voice-profile.json'
    $dialog.CheckFileExists=$true
    $dialog.Multiselect=$false
    try {
        if($dialog.ShowDialog($form) -ne 'OK'){return}
        $script:fields.voicePack.Text=Assert-CapriVoicePack (Split-Path -Parent $dialog.FileName)
    }catch{
        [Windows.Forms.MessageBox]::Show($form,(Capri-SetupError $_.Exception.Message),(Text-Capri 'error'),'OK','Warning')|Out-Null
        return
    }finally{$dialog.Dispose()}
    Update-AfterglowComponents
}

function Add-AfterglowComponentCaption([string]$Key,[string]$Title,[string]$Detail=''){
    $caption=New-Object Capri.Setup.Cyberpunk.ComponentCaption
    $caption.IconName=$Key
    $caption.Text=$Title
    $caption.UseMnemonic=$false
    $caption.Detail=$Detail
    $caption.Font=New-CapriFont 12 'Bold' 'Bahnschrift'
    $caption.DetailFont=New-CapriFont 10.5 'Regular' 'Bahnschrift'
    $body.Controls.Add($caption)
    $script:fields[$Key+'Caption']=$caption
}

function Add-AfterglowComponentSwitch([string]$Key,[string]$Description){
    $caption=$script:fields[$Key+'Caption']
    $toggle=New-Object Capri.Setup.Cyberpunk.ComponentSwitch
    $toggle.Name=$Key
    $toggle.AccessibleName=$caption.Text
    $toggle.AccessibleDescription=$Description
    $script:infoTips.SetToolTip($toggle,$Description)
    $script:infoTips.SetToolTip($caption,$Description)
    $caption.Cursor=[Windows.Forms.Cursors]::Hand
    $caption.Add_Click({
        $toggle=$script:fields[$this.IconName]
        if($toggle.Enabled){$toggle.Checked=-not $toggle.Checked}
    })
    $body.Controls.Add($toggle)
    $script:fields[$Key]=$toggle
}

function Build-AfterglowComponents {
    $body.Padding=[Windows.Forms.Padding]::Empty
    foreach($key in @('voiceMode','recognition','camera','shortcuts')){
        $line=Add-CapriLabel '' 0 1
        $line.Anchor='Top,Left'
        $line.BackColor=[Drawing.Color]::FromArgb(36,47,56)
        $script:fields[$key+'Rule']=$line
    }
    Add-AfterglowComponentCaption 'voiceMode' (Text-Afterglow 'Spoken replies' 'Озвучка ответов' (Text-Capri 'voiceChoice'))
    $voice=Add-CapriCombo 'voiceMode' 0 @('off | '+(Text-Capri 'voiceOff')) 'off'
    $voice.AccessibleName=$script:fields.voiceModeCaption.Text
    [Capri.Setup.Cyberpunk.ComponentChoices]::FormatVoice($voice)
    $box=New-Object Capri.Setup.Cyberpunk.TextBox
    $box.ReadOnly=$true
    $box.RightToLeft='No'
    $box.AccessibleName=Text-Capri 'voiceCustom'
    $body.Controls.Add($box)
    $script:fields.voicePack=$box
    $browse=New-Object Capri.Setup.Cyberpunk.Button
    $browse.Text=Text-Capri 'browse'
    $browse.AccessibleDescription=Text-Capri 'voiceSelect'
    $browse.Add_Click({Select-AfterglowVoicePack})
    $body.Controls.Add($browse)
    $script:fields.voiceBrowse=$browse

    $compact=$installerLanguage -in @('en','ru')
    $micDetail=if($compact){Text-Afterglow 'On-device recognition' 'Распознавание на ПК'}
    Add-AfterglowComponentCaption 'recognition' (Text-Afterglow 'Voice input' 'Голосовой ввод' (Text-Capri 'recognition')) $micDetail
    Add-AfterglowComponentSwitch 'recognition' (Text-Capri 'info.recognition')
    $script:fields.asrCaption=Add-CapriLabel (Text-Afterglow 'Recognition' 'Распознавание' (Survey-Capri 'asrModel')) 0
    $script:fields.asrCaption.Anchor='Top,Left'
    $script:fields.asrCaption.TextAlign='MiddleLeft'
    $script:fields.asrCaption.Font=New-CapriFont 11 'Regular' 'Bahnschrift'
    $choices=@($script:asrChoiceIds | ForEach-Object {Get-CapriAsrModelLabel $_})
    $asr=Add-CapriCombo 'asrModel' 0 $choices (Get-CapriAsrModelLabel $options.asrModel)
    $asr.AccessibleName=Survey-Capri 'asrModel'
    $asr.AccessibleDescription=Survey-Capri 'asrHelp'
    $script:infoTips.SetToolTip($asr,$asr.AccessibleDescription)
    $script:infoTips.SetToolTip($script:fields.asrCaption,$asr.AccessibleDescription)
    foreach($picker in @($voice,$asr)){
        $picker.Font=New-CapriFont 11 'Regular' 'Bahnschrift'
        $picker.ItemHeight=D 36
    }
    $cameraDetail=if($compact){Text-Afterglow 'Show your companion in calls' 'Персонаж в видеозвонках'}
    Add-AfterglowComponentCaption 'camera' (Text-Afterglow 'Virtual camera' 'Виртуальная камера' (Survey-Capri 'cameraComponent')) $cameraDetail
    Add-AfterglowComponentSwitch 'camera' (Survey-Capri 'cameraComponent')

    # Other installer locales already include the word "shortcut" in each
    # translated action. Use those full labels without an English heading.
    $title=if($compact){Text-Afterglow 'Shortcuts' 'Ярлыки'}else{''}
    $script:fields.shortcutCaption=Add-CapriLabel $title 0
    $script:fields.shortcutCaption.Anchor='Top,Left'
    $script:fields.shortcutCaption.Font=New-CapriFont 12 'Bold' 'Bahnschrift'
    $script:fields.shortcutCaption.TextAlign='MiddleLeft'
    $script:fields.shortcutCaption.Visible=$compact
    $desktop=Add-CapriCheck 'desktop' 0 $false
    $desktop.Text=Text-Afterglow 'Desktop' 'Рабочий стол' (Text-Capri 'desktop')
    $startMenu=Add-CapriCheck 'startMenu' 0 $false
    $startMenu.Text=Text-Afterglow 'Start menu' 'Меню «Пуск»' (Text-Capri 'startMenu')
    foreach($key in @('desktop','startMenu')){
        $check=$script:fields[$key]
        $check.Font=New-CapriFont 11 'Regular' 'Bahnschrift'
        $check.AccessibleName=Text-Capri $key
        $script:infoTips.SetToolTip($check,(Text-Capri ('info.'+$key)))
    }
    $rebuild=Add-CapriCheck 'rebuildDependencies' 0 $false
    $rebuild.Text=Survey-Capri 'rebuildDependencies'
    foreach($check in @($script:fields.recognition,$script:fields.camera,$desktop,$startMenu,$rebuild)){
        $check.Add_CheckedChanged({Update-AfterglowComponents})
    }
    foreach($picker in @($voice,$asr)){
        $picker.Add_SelectedIndexChanged({Update-AfterglowComponents})
    }
}

function Sync-AfterglowComponents {
    $previousSync=$script:syncingPage
    $script:syncingPage=$true
    try {
        $f=$script:fields
        $items=@(Get-CapriVoiceChoices)
        Set-CapriPageCombo $f.voiceMode $options.voiceMode $items
        $f.voiceMode.Enabled=$items.Count -gt 1
        $language=$catalog | Where-Object id -EQ $options.conversationLanguage | Select-Object -First 1
        $languageLabel=if($language){$language.label}else{$script:customConversation}
        $f.voiceModeCaption.Detail=$languageLabel+' · '+(Get-CapriSetupCharacterLabel $options.characterId)
        if($items.Count -eq 1 -or $script:voiceFallback){
            $f.voiceModeCaption.Detail=Text-Afterglow 'Previous voice unavailable for these settings. Using text.' 'Для этих настроек голос недоступен. Выбран текст.' (Text-Capri 'voiceOff')
        }
        $f.voiceModeCaption.Invalidate()
        $f.voiceMode.AccessibleDescription=if(-not $voiceGpu -and ($items -match '^qwen(?:-ru)? \| ')){
            Survey-Capri 'voiceCpuHelp' 'voiceHuggingFace'
        }else{Survey-Capri 'voiceHelp' 'info.voiceMode'}
        $script:infoTips.SetToolTip($f.voiceModeCaption,$f.voiceMode.AccessibleDescription)
        $script:infoTips.SetToolTip($f.voiceMode,$f.voiceMode.AccessibleDescription)
        $custom=(Selected-Capri 'voiceMode') -eq 'custom'
        $f.voicePack.Text=if($custom){$options.voicePack}else{''}
        foreach($control in @($f.voicePack,$f.voiceBrowse)){
            $control.Enabled=$custom
            $control.Visible=$custom
        }
        $f.recognition.Checked=$options.recognition
        Set-CapriPageCombo $f.asrModel (Get-CapriAsrModelLabel $options.asrModel)
        $f.asrModel.Enabled=$options.recognition
        $f.asrModel.Visible=$options.recognition
        $f.asrCaption.Visible=$options.recognition
        $f.camera.Checked=$options.camera
        $f.desktop.Checked=$options.desktopShortcut
        $f.startMenu.Checked=$options.startMenuShortcut
        $f.rebuildDependencies.Checked=$options.repair -and -not $options.reuseDependencies
        $f.rebuildDependencies.Enabled=$options.repair
        $f.rebuildDependencies.Visible=$options.repair
    }finally{$script:syncingPage=$previousSync}
}

function Layout-AfterglowComponents {
    $f=$script:fields
    $origin=$body.AutoScrollPosition.Y
    # WinForms can auto-scroll to a focused switch while narrowing the page.
    # Reflow from the left edge, retaining the user's vertical position.
    if($body.AutoScrollPosition.X){$body.AutoScrollPosition=[Drawing.Point]::new(0,(-$origin))}
    $width=[Math]::Max(1,$body.ClientSize.Width)
    $y=$origin
    $indent=D 37
    $gap=D 15
    $flags=[Windows.Forms.TextFormatFlags]::WordBreak -bor [Windows.Forms.TextFormatFlags]::NoPrefix
    foreach($key in @('voiceMode','recognition','camera')){
        $f[$key+'Rule'].SetBounds(0,$y,$width,(D 1))
        $control=$f[$key]
        $caption=$f[$key+'Caption']
        $voice=$key -eq 'voiceMode'
        $stacked=$voice -and $width -lt (D 445)
        $controlWidth=if($stacked){$width-$indent}elseif($voice){[int]($width*0.48)}else{D 48}
        $controlHeight=if($voice){$control.Height}else{D 34}
        $labelWidth=if($stacked){$width}else{$width-$controlWidth-$gap}
        $height=[Math]::Max((D 48),$caption.MeasureHeight($labelWidth))
        $y+=D 19
        $caption.SetBounds(0,$y,$labelWidth,$height)
        if($stacked){$y+=$height+(D 10);$height=$controlHeight}
        $control.SetBounds(($width-$controlWidth),($y+[int](($height-$controlHeight)/2)),$controlWidth,$controlHeight)
        $y+=$height+(D 19)
        if($voice -and $f.voiceBrowse.Enabled){
            $buttonWidth=[Math]::Min([int]($width*0.48),[Math]::Max((D 110),[Windows.Forms.TextRenderer]::MeasureText($f.voiceBrowse.Text,$f.voiceBrowse.Font).Width+(D 26)))
            $f.voiceBrowse.SetBounds(($width-$buttonWidth),$y,$buttonWidth,(D 36))
            $f.voicePack.SetBounds($indent,($y+[int](((D 36)-$f.voicePack.Height)/2)),($width-$buttonWidth-$indent-$gap),$f.voicePack.Height)
            $y+=D 55
        }
        if($key -eq 'recognition' -and $control.Checked){
            $stacked=$width -lt (D 445)
            $pickerWidth=if($stacked){$width-$indent}else{[int]($width*0.565)}
            $labelWidth=if($stacked){$pickerWidth}else{$width-$indent-$pickerWidth-$gap}
            $needed=$f.asrCaption.GetPreferredSize([Drawing.Size]::new($labelWidth,0)).Height+(D 4)
            $height=if($stacked){$needed}else{[Math]::Max($needed,$f.asrModel.Height)}
            $f.asrCaption.SetBounds($indent,$y,$labelWidth,$height)
            if($stacked){$y+=$height+(D 5);$height=$f.asrModel.Height}
            $f.asrModel.SetBounds(($width-$pickerWidth),($y+[int](($height-$f.asrModel.Height)/2)),$pickerWidth,$f.asrModel.Height)
            $y+=$height+(D 19)
        }
    }
    foreach($picker in @($f.voiceMode,$f.asrModel)){
        [Capri.Setup.Cyberpunk.ComponentChoices]::FitDropDown($picker,$width)
    }
    $f.shortcutsRule.SetBounds(0,$y,$width,(D 1))
    $y+=D 12
    $title=$f.shortcutCaption
    $titleWidth=if($title.Text){$title.GetPreferredSize([Drawing.Size]::Empty).Width+$gap}else{0}
    $startWidth=[Windows.Forms.TextRenderer]::MeasureText($f.startMenu.Text,$f.startMenu.Font).Width+(D 33)
    $desktopWidth=[Windows.Forms.TextRenderer]::MeasureText($f.desktop.Text,$f.desktop.Font).Width+(D 33)
    $stacked=$startWidth+$desktopWidth+$titleWidth+$gap -gt $width
    $height=D 36
    if($titleWidth){
        $title.SetBounds(0,$y,$titleWidth,$height)
        if($stacked){$y+=$height}
    }
    if($stacked){
        foreach($check in @($f.desktop,$f.startMenu)){
            $needed=[Windows.Forms.TextRenderer]::MeasureText($check.Text,$check.Font,[Drawing.Size]::new(($width-(D 33)),10000),$flags).Height+(D 8)
            $height=[Math]::Max((D 32),$needed)
            $check.SetBounds(0,$y,$width,$height)
            $y+=$height
        }
    }else{
        $f.desktop.SetBounds(($width-$startWidth-$gap-$desktopWidth),$y,$desktopWidth,$height)
        $f.startMenu.SetBounds(($width-$startWidth),$y,$startWidth,$height)
        $y+=$height
    }
    if($options.repair){
        $check=$f.rebuildDependencies
        $height=[Windows.Forms.TextRenderer]::MeasureText($check.Text,$check.Font,[Drawing.Size]::new(($width-(D 33)),10000),$flags).Height+(D 14)
        $check.SetBounds(0,$y,$width,$height)
        $y+=$height
    }
    $body.AutoScrollMinSize=[Drawing.Size]::new(0,($y-$origin+(D 4)))
}
