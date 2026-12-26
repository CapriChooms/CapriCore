# SPDX-License-Identifier: GPL-3.0-only
function Build-SetupCharacter {
    $intro=Text-Afterglow 'Choose your desktop companion. You can switch characters in Settings later.' 'Выберите персонажа для рабочего стола. Позже его можно сменить в настройках.' (Character-Capri 'help')
    $f=$script:fields
    $f.introText=$intro
    $f.intro=New-SetupCaption $body $intro
    $f.intro.ForeColor=[Drawing.Color]::FromArgb(154,173,190)
    $f.intro.Font=New-CapriFont 11
    $choice=New-Object Capri.Setup.Cyberpunk.CharacterCards
    $choice.AccessibleName=Character-Capri 'choose'
    $choice.Font=New-CapriFont 12 'Bold'
    $choice.SpriteCaption=Text-Afterglow '2D SPRITE' '2D-СПРАЙТ' '2D'
    $choice.ModelCaption=Text-Afterglow '3D MODEL' '3D-МОДЕЛЬ' '3D'
    $body.Controls.Add($choice)
    $f.characterId=$choice
    $choice.Add_SelectedIndexChanged({
        if($script:syncingPage){return}
        $script:characterChosen=$true
        Save-CapriPage
    })
    $f.interfaceTitle=New-SetupCaption $body (Text-Afterglow 'App language' 'Язык приложения' (Text-Capri 'uiLanguage'))
    $f.conversationTitle=New-SetupCaption $body (Text-Capri 'conversationLanguage')
    $items=@($locales|ForEach-Object{$_.id+' | '+$_.nativeName})
    $ui=Add-CapriCombo 'interfaceLanguage' 0 $items $options.interfaceLanguage
    $chat=Add-CapriCombo 'conversationLanguage' 0 @(Get-CapriConversationChoices) $options.conversationLanguage
    $ui.AccessibleName=$f.interfaceTitle.Text
    $chat.AccessibleName=$f.conversationTitle.Text
    $ui.Add_SelectionChangeCommitted({$script:interfaceLanguageChosen=$true})
    foreach($picker in @($ui,$chat)){
        $picker.FormattingEnabled=$true
        $picker.Add_Format({param($sender,$eventArgs) $eventArgs.Value=([string]$eventArgs.ListItem -split ' \| ',2)[-1]})
    }
}
function Sync-SetupCharacter {
    if($options.repair){
        $script:fields.intro.Text=(Text-Afterglow 'Update in place. Your data and settings will be kept.' 'Обновление с сохранением данных и настроек.' (Text-Capri 'existingInstallations'))+'  '+$options.target
        $script:fields.intro.AutoEllipsis=$true
    }else{
        $script:fields.intro.Text=$script:fields.introText
    }
    Sync-CapriCharacterCarousel
    $script:characterChoiceIds=$script:fields.characterIds
    if($script:characterChoiceIds -notcontains $options.characterId){Set-CapriSetupCharacter 'capri'}
    $script:fields.characterId.SelectedIndex=[Array]::IndexOf($script:characterChoiceIds,$options.characterId)
    Set-CapriPageCombo $script:fields.interfaceLanguage $options.interfaceLanguage
    Set-CapriPageCombo $script:fields.conversationLanguage $options.conversationLanguage @(Get-CapriConversationChoices)
}
function Layout-SetupCharacter {
    $f=$script:fields
    $width=$body.ClientSize.Width/$script:displayScale
    $height=$body.ClientSize.Height/$script:displayScale
    $stack=$width -lt 835
    $bottom=if($stack){88}else{65}
    $h=[Math]::Max(152.0,$height-40-$bottom)
    Set-CapriBounds $f.intro 0 0 $width 31
    Set-CapriBounds $f.characterId 0 40 $width $h
    $half=($width-18)/2
    $labelWidth=if($stack){0}else{160}
    $y=$h+54
    Set-CapriBounds $f.interfaceTitle 0 $y $half 30
    Set-CapriBounds $f.conversationTitle ($half+18) $y $half 30
    if($stack){$y+=30}
    Set-CapriBounds $f.interfaceLanguage $labelWidth $y ($half-$labelWidth) 37
    Set-CapriBounds $f.conversationLanguage ($half+18+$labelWidth) $y ($half-$labelWidth) 37
    $body.AutoScrollMinSize=[Drawing.Size]::new(0,(D ($y+38)))
}
function Set-SetupLocation([string]$Folder){
    $path=Assert-CapriTarget $Folder.Trim() $sourceRoot $version
    if($path -ieq $options.target){return}
    $saved=$options.Clone()
    $previous=$manifest.profiles
    $oldSettings=@{}
    foreach($key in $repairStateKeys){$oldSettings[$key]=Get-Variable -Name $key -Scope Script -ValueOnly}
    try{
        $options.target=$path
        $installed=Test-Path -LiteralPath (Join-Path $path '.capri-install.json')
        if($installed -or $saved.repair){
            Load-CapriRepairSettings
        }else{
            $script:settingsTarget=$path
            $script:russianVoiceAvailable=$script:bundledRussianVoiceAvailable -or (Test-CapriRussianVoicePack (Join-Path $path $russianPack.directory))
        }
        $options.acceptDownloads=$false
        $script:navigationStorageEstimate=$null
    }catch{
        $options.Clear()
        foreach($key in $saved.Keys){$options[$key]=$saved[$key]}
        $manifest.profiles=$previous
        foreach($key in $oldSettings.Keys){Set-Variable -Name $key -Scope Script -Value $oldSettings[$key]}
        throw
    }
}
function Edit-SetupLocation {
    Save-CapriPage
    $window=New-Object Windows.Forms.Form
    try{
        $window.Text=Text-Capri 'locationPath'
        $window.StartPosition='CenterParent';$window.Font=$form.Font
        $window.ShowInTaskbar=$false;$window.Icon=$form.Icon
        $window.MinimizeBox=$window.MaximizeBox=$false;$window.FormBorderStyle='FixedDialog'
        $window.ClientSize=[Drawing.Size]::new((D 640),(D 322))
        $caption=New-SetupCaption $window (Text-Capri 'locationPath')
        Set-CapriBounds $caption 20 10 600 32
        $targetField=New-Object Capri.Setup.Cyberpunk.TextBox
        $targetField.Text=$options.target
        Set-CapriBounds $targetField 20 53 452 32
        $window.Controls.Add($targetField)
        $choose=New-SetupAction $window (Text-Capri 'browse') {
            $picker=New-Object Windows.Forms.FolderBrowserDialog
            try{
                $picker.Description=Text-Capri 'locationBrowse'
                $picker.SelectedPath=$targetField.Text
                if($picker.ShowDialog($window) -eq 'OK'){
                    $targetField.Text=Resolve-CapriInstallFolder $picker.SelectedPath $sourceRoot $version
                }
            }catch{[Windows.Forms.MessageBox]::Show($window,(Capri-SetupError $_.Exception.Message),(Text-Capri 'error'))|Out-Null}
            finally{$picker.Dispose()}
        } 'secondary'
        Set-CapriBounds $choose 488 46 132 36
        $entries=New-Object Capri.Setup.Cyberpunk.ComboBox
        $entries.DropDownStyle='DropDownList'
        $window.Controls.Add($entries)
        Set-CapriBounds $entries 20 130 600 32
        $listTitle=New-SetupCaption $window (Text-Capri 'existingInstallations')
        Set-CapriBounds $listTitle 20 94 600 30
        foreach($entry in $script:installations){$null=$entries.Items.Add('v'+$entry.version+' | '+$entry.path)}
        $entries.Enabled=$entries.Items.Count -gt 0
        $entries.Add_SelectionChangeCommitted({$targetField.Text=$script:installations[$this.SelectedIndex].path})
        $reset=New-SetupAction $window (Survey-Capri 'resetDesktop') {
            try{
                $target=Assert-CapriTarget $targetField.Text.Trim() $sourceRoot $version
                $prompt=(Survey-Capri 'resetConfirm')+[Environment]::NewLine+$target
                if([Windows.Forms.MessageBox]::Show($window,$prompt,$this.Text,'YesNo','Question','Button2') -ne 'Yes'){return}
                $backup=Reset-CapriDesktopPreferences $target $sourceRoot $version
                $message=if($backup){(Survey-Capri 'resetBackup')+[Environment]::NewLine+$backup}else{Survey-Capri 'resetEmpty'}
                [Windows.Forms.MessageBox]::Show($window,$message,$this.Text,'OK','Information')|Out-Null
            }catch{[Windows.Forms.MessageBox]::Show($window,$_.Exception.Message,(Text-Capri 'error'),'OK','Warning')|Out-Null}
        } 'secondary'
        Set-CapriBounds $reset 20 189 600 40
        $syncFolder={
            $path=$targetField.Text.Trim()
            $reset.Enabled=[IO.Directory]::Exists($path) -and [IO.File]::Exists([IO.Path]::Combine($path,'.capri-install.json'))
            $entries.SelectedIndex=-1
            for($i=0;$i -lt $script:installations.Count;$i++){
                if($script:installations[$i].path -ieq $path.TrimEnd('\')){$entries.SelectedIndex=$i;break}
            }
        }
        $targetField.Add_TextChanged($syncFolder)
        & $syncFolder
        $discard=New-SetupAction $window (Text-Capri 'cancel') {$window.Close()}
        $ok=New-SetupAction $window 'OK' {
            try{Set-SetupLocation $targetField.Text;$window.DialogResult='OK'}
            catch{[Windows.Forms.MessageBox]::Show($window,(Capri-SetupError $_.Exception.Message),(Text-Capri 'error'))|Out-Null}
        } 'primary'
        Set-CapriBounds $discard 310 255 148 45
        Set-CapriBounds $ok 470 255 150 45
        $window.AcceptButton=$ok;$window.CancelButton=$discard
        [Capri.Setup.Cyberpunk.Theme]::AttachWindow($window)
        if($window.ShowDialog($form) -eq 'OK'){Render-CapriPage}
    }finally{$window.Dispose()}
}
