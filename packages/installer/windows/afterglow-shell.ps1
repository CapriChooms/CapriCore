# SPDX-License-Identifier: GPL-3.0-only
function Text-Afterglow([string]$English,[string]$Russian,[string]$Fallback=''){
    if($installerLanguage -eq 'ru'){return $Russian}
    if($installerLanguage -ne 'en' -and $Fallback){return $Fallback}
    return $English
}
function New-SetupAction($Parent,[string]$Text,[scriptblock]$Action,[string]$Role='link'){
    $button=New-Object Capri.Setup.Cyberpunk.Button
    $button.Text=$Text
    $button.PreviewRole=$Role
    $button.Cursor=[Windows.Forms.Cursors]::Hand
    $button.Add_Click($Action)
    $Parent.Controls.Add($button)
    return $button
}
function New-SetupCaption($Parent,[string]$Text=''){
    $label=New-Object Capri.Setup.Cyberpunk.Label
    $label.Text=$Text;$label.TextAlign='MiddleLeft';$label.UseMnemonic=$false
    $Parent.Controls.Add($label)
    return $label
}
function Show-SetupText([string]$Title,[string]$Text,[switch]$Notices){
    $dialog=New-Object Windows.Forms.Form
    try{
        $dialog.Text=$Title;$dialog.StartPosition='CenterParent';$dialog.Font=$form.Font
        $dialog.ClientSize=[Drawing.Size]::new([Math]::Min((D 740),$form.ClientSize.Width-(D 60)),[Math]::Min((D 510),$form.ClientSize.Height-(D 70)))
        $dialog.ShowInTaskbar=$false;$dialog.Icon=$form.Icon
        if($Notices){
            $dialog.Padding=[Windows.Forms.Padding]::new((D 22),(D 18),(D 18),(D 12))
            $reader=[Capri.Setup.Cyberpunk.NoticeReader]::new($Text,$form.Font)
        }else{
            $reader=New-Object Capri.Setup.Cyberpunk.TextBox
            $reader.Multiline=$true;$reader.ReadOnly=$true;$reader.ScrollBars='Vertical';$reader.Dock='Fill'
            $reader.Text=[regex]::Replace($Text,'\r?\n',[Environment]::NewLine)
        }
        $reader.Select(0,0);$dialog.Controls.Add($reader)
        $ok=New-SetupAction $dialog 'OK' {$this.FindForm().Close()} 'primary'
        $ok.Height=D 42;$ok.Dock='Bottom';$dialog.CancelButton=$ok
        [Capri.Setup.Cyberpunk.Theme]::AttachWindow($dialog)
        $null=$dialog.ShowDialog($form)
    }finally{$dialog.Dispose()}
}
function Show-SetupDocument([string]$File){
    if($File -eq 'docs/privacy.md'){
        $policy=[IO.File]::ReadAllText((Join-Path $sourceRoot $File))
        $sections=$policy -split '(?m)^## ',2
        if($installerLanguage -eq 'ru' -and $sections.Length -eq 2){$policy=$sections[1]}
        else{$policy=$sections[0]}
        $policy=$policy -replace '(?m)^# ',' ' -replace ' · \[По-русски\]\(#[^)]+\)',''
        $policy=$policy -replace '\[([^\]]+)\]\(mailto:([^)]+)\)','$1 ($2)' -replace '\[([^\]]+)\]\([^)]+\)','$1'
        $policy=$policy.Replace('**','').Replace('`','').Trim()
        Show-SetupText (Text-Capri 'privacyPolicy') $policy
        return
    }
    $notices=$File -eq 'THIRD_PARTY_NOTICES.md'
    $title=if($notices){Text-Afterglow 'Third-party notices' 'Сторонние компоненты'}else{$File}
    Show-SetupText $title ([IO.File]::ReadAllText((Join-Path $sourceRoot $File))) -Notices:$notices
}
function Set-SetupLanguage([string]$LanguageId){
    if($LanguageId -eq $installerLanguage){return}
    Save-CapriPage
    $script:installerLanguage=$LanguageId
    Render-CapriPage
}
$form.FormBorderStyle='None'
$form.KeyPreview=$true
$form.AcceptButton=$next
$form.Add_KeyDown({param($sender,$eventArgs)
    if($eventArgs.KeyCode -eq 'Escape'){
        if($form.ActiveControl -is [Windows.Forms.ComboBox] -and $form.ActiveControl.DroppedDown){return}
        $eventArgs.SuppressKeyPress=$true
        $form.Close()
    }
})
$releaseLabel.TextAlign='MiddleLeft'
$releaseLabel.ForeColor=[Drawing.Color]::FromArgb(202,225,230)
$brand.AccessibleDescription='by Overyx'
foreach($area in @($sidebar,$brand,$releaseLabel)){[Capri.Setup.Cyberpunk.SetupWindow]::DragFrom($area)}
$setupLanguage=New-Object Capri.Setup.Cyberpunk.ComboBox
$setupLanguage.DropDownStyle='DropDownList'
$setupLanguage.MaxDropDownItems=14
$setupLanguage.IntegralHeight=$false
$setupLanguage.RightToLeft='No'
foreach($item in $locales){$null=$setupLanguage.Items.Add($item.id+' | '+$item.nativeName)}
$setupLanguage.Add_SelectionChangeCommitted({Set-SetupLanguage $locales[$this.SelectedIndex].id})
$sidebar.Controls.Add($setupLanguage)
$pageHelp=New-CapriInfoButton 'page' ''
$sidebar.Controls.Add($pageHelp)
$minimizeSetup=New-SetupAction $sidebar '—' {$form.WindowState='Minimized'}
$closeSetup=New-SetupAction $sidebar '×' {$form.Close()}
$setupSteps=New-Object Capri.Setup.Cyberpunk.SetupSteps
$setupSteps.Add_StepRequested({
    param($button,$eventArgs)
    Move-CapriSetupStep $script:questionPages[$button.TabIndex]
})
$form.Controls.Add($setupSteps)
$pageTitle=New-Object Capri.Setup.Cyberpunk.SetupTitle
$form.Controls.Add($pageTitle)
$folderButton=New-Object Capri.Setup.Cyberpunk.SetupFolder
$folderButton.Add_Click({Edit-SetupLocation})
$footer.Controls.Add($folderButton)
$totals=New-SetupCaption $footer
$totals.AutoEllipsis=$true
$logButton=New-SetupAction $footer '' {Open-CapriSetupLogs}
$reportButton=New-SetupAction $footer '' {Save-CapriReportFromWizard}
$filesButton=New-SetupAction $footer '' {Show-SetupText (Text-Capri 'locationPath') $script:fields.finishPaths.Text}
$editSetup=New-SetupAction $footer '' {Request-SetupStop -Edit}
function Sync-SetupProgressActions([bool]$Paused){
    $editSetup.Visible=$script:page -eq 'progress' -and $Paused -and -not $script:cancelRequested
    $cancel.Enabled=$script:page -ne 'progress' -or -not $script:cancelRequested
    $guard=$script:installProgress['pauseGuard']
    if($guard -and ($Paused -or $guard.ElapsedMilliseconds -ge [Windows.Forms.SystemInformation]::DoubleClickTime)){
        $script:installProgress.Remove('pauseGuard')
        $guard=$null
    }
    $pause.Enabled=$cancel.Enabled -and -not $guard
}
function Set-SetupFonts {
    $form.Font=New-CapriFont 10
    $releaseLabel.Font=New-CapriFont 12 'Bold' 'Bahnschrift'
    $setupLanguage.Font=New-CapriFont 10
    $setupSteps.Font=New-CapriFont 10 'Bold'
    $pageTitle.Font=New-CapriFont 26 'Bold' 'Bahnschrift'
    $minimizeSetup.Font=New-CapriFont 15
    $closeSetup.Font=New-CapriFont 18
    $next.Font=New-CapriFont 11 'Bold'
    $pageHelp.Font=New-CapriFont 12 'Bold'
    $totals.Font=New-CapriFont 10
    $budgetTitle.Font=New-CapriFont 13 'Bold'
    $budgetHelp.Font=New-CapriFont 9
}
Set-SetupFonts
$script:shellGeometry=''
function Layout-CapriWizard {
    if($form.WindowState -eq 'Minimized'){return}
    $wide=$form.ClientSize.Width/$script:displayScale
    $high=$form.ClientSize.Height/$script:displayScale
    $survey=$script:page -in $script:questionPages
    $compact=$high -lt 670
    $margin=if($wide -lt 960){20}else{45}
    $headerHeight=if($compact){52}else{66}
    $bottom=if($compact){66}else{88}
    $top=if($compact){155}else{213}
    if(-not $survey){$top=$headerHeight}
    $space=$high-$bottom-$top
    $inner=$wide-2*$margin
    $geometry=$form.ClientSize.ToString()+'|'+$script:displayDpi+'|'+($script:page -eq 'review')+'|'+$survey
    if($geometry -cne $script:shellGeometry){
        $script:shellGeometry=$geometry
        $sidebar.SetBounds(0,0,$form.ClientSize.Width,(D $headerHeight))
        Set-CapriBounds $brand 28 (($headerHeight-32)/2) 175 32
        Set-CapriBounds $releaseLabel 213 (($headerHeight-32)/2) 120 32
        Set-CapriBounds $setupLanguage ($wide-328) (($headerHeight-32)/2) 166 32
        $setupLanguage.DropDownWidth=D 294
        Set-CapriBounds $pageHelp ($wide-147) (($headerHeight-35)/2) 35 35
        Set-CapriBounds $minimizeSetup ($wide-101) (($headerHeight-40)/2) 40 40
        Set-CapriBounds $closeSetup ($wide-57) (($headerHeight-40)/2) 40 40
        Set-CapriBounds $setupSteps $margin ($headerHeight+$(if($compact){11}else{24})) $inner 26
        Set-CapriBounds $pageTitle $margin ($top-74) $inner 60
        if($compact){Set-CapriBounds $pageTitle $margin ($top-59) $inner 54}
        $footer.SetBounds(0,($form.ClientSize.Height-(D $bottom)),$form.ClientSize.Width,(D $bottom))
        $y=($bottom-46)/2
        $primary=if($script:page -eq 'review'){180}else{148}
        $right=$wide-30-$primary
        Set-CapriBounds $next $right $y $primary 46
        Set-CapriBounds $pause $right $y $primary 46
        Set-CapriBounds $back ($right-160) $y 154 46
        Set-CapriBounds $cancel ($right-132) $y 120 46
        Set-CapriBounds $folderButton 24 ($y-5) ($right-170) 56
        Set-CapriBounds $editSetup ($right-288) $y 154 46
        Set-CapriBounds $totals $margin $y ($right-166-$margin) 46
        $toolsWidth=[Math]::Min(330,$right-312)
        $logWidth=[Math]::Floor($toolsWidth*0.54)
        Set-CapriBounds $logButton 16 $y $logWidth 46
        Set-CapriBounds $reportButton (18+$logWidth) $y ($toolsWidth-$logWidth-2) 46
        Set-CapriBounds $filesButton 308 $y 112 46
    }
    $showBudget=$script:page -in $script:budgetPages
    $budgetPanel.Visible=$showBudget
    $contentWidth=$inner
    if($showBudget){
        $cardWidth=[Math]::Min(329,[Math]::Max(258,$inner*0.33))
        $contentWidth=$inner-$cardWidth-$(if($wide -lt 950){16}else{32})
        Set-CapriBounds $budgetPanel ($wide-$margin-$cardWidth) $top $cardWidth ([Math]::Min(365,$space-12))
        Layout-CapriMemoryBudget
    }
    if($survey){Set-CapriBounds $body $margin $top $contentWidth ($space-12)}
    else{$body.SetBounds(0,$sidebar.Bottom,$form.ClientSize.Width,($footer.Top-$sidebar.Bottom))}
}
function Update-CapriWizardChrome {
    $form.Text=Text-Capri 'title'
    $back.Text=Text-Capri 'back'
    $cancel.Text=Text-Capri 'cancel'
    $next.Text=Text-Capri 'next'
    if($script:page -ne 'review'){
        $next.PreviewRole='primary'
        $next.AccessibleDescription=''
        $script:infoTips.SetToolTip($next,$null)
        $next.Enabled=$true
    }
    $cancel.Enabled=$true
    $paused=$script:session -and (Test-Path -LiteralPath (Join-Path $script:session 'pause'))
    $pause.Text=Text-Capri $(if($paused){'resume'}else{'pause'})
    $survey=$script:page -in $script:questionPages
    $failed=$script:page -eq 'finish' -and -not $script:result
    $back.Enabled=$back.Visible=($survey -and $script:page -ne 'character') -or $failed
    if($failed){$back.Text='‹  '+(Text-Capri 'back')}
    $editSetup.Text=Text-Afterglow '‹ Stop and edit' '‹ К настройкам' (Text-Capri 'back')
    $editSetup.UseMnemonic=$false
    $script:infoTips.SetToolTip($editSetup,(Text-Afterglow 'Stop this installation and return to your choices.' 'Остановить установку и вернуться к выбору параметров.'))
    $next.Visible=$script:page -ne 'progress'
    $cancel.Visible=$script:page -in @('progress','character')
    $pause.Visible=$script:page -eq 'progress'
    $folderButton.Visible=$script:page -eq 'character'
    Sync-SetupProgressActions $paused
    $folderButton.Caption=Text-Afterglow 'Installation folder' 'Папка установки' (Text-Capri 'locationPath')
    $folderButton.Text=$options.target
    $folderButton.AccessibleName=$folderButton.Caption+' '+$options.target
    $folderButton.Invalidate()
    $script:infoTips.SetToolTip($folderButton,$options.target)
    $logButton.Visible=$reportButton.Visible=-not $survey
    $logButton.Text=Text-Capri 'logs'
    $reportButton.Text=Text-Afterglow 'Report ZIP' 'Отчёт ZIP' (Text-Capri 'saveDiagnostics')
    $reportButton.AccessibleDescription=Text-Afterglow 'Saves setup logs, system details and installation status to a local ZIP. Nothing is uploaded.' 'В ZIP сохранятся журналы установки, сведения о системе и статус установки. Архив останется на компьютере.'
    $script:infoTips.SetToolTip($reportButton,$reportButton.AccessibleDescription)
    $filesButton.Text=Text-Afterglow 'Files' 'Файлы' (Text-Capri 'locationPath')
    $filesButton.Visible=$script:page -eq 'finish' -and -not $failed
    $totals.Visible=$script:page -in $script:budgetPages
    $pageTitle.Visible=$setupSteps.Visible=$survey
    $setupLanguage.AccessibleName=Text-Capri 'uiLanguage'
    Set-CapriPageCombo $setupLanguage $installerLanguage
    $minimizeSetup.AccessibleName=Text-Afterglow 'Minimize' 'Свернуть'
    $script:infoTips.SetToolTip($minimizeSetup,$minimizeSetup.AccessibleName)
    $closeSetup.AccessibleName=Text-Capri 'cancel'
    $labels=$translations.$installerLanguage.pages
    $setupSteps.Titles=[string[]]@(
        (Text-Afterglow 'Character' 'Персонаж' (Character-Capri 'choose'))
        (Text-Afterglow 'Model' 'Модель' (Survey-Capri 'modelLabel'))
        $labels[4]
        (Text-Afterglow 'Review' 'Проверка' $labels[5])
    )
    $setupSteps.Current=[Array]::IndexOf($script:questionPages,$script:page)
    $setupSteps.Invalidate()
    if($survey){
        $setupSteps.AccessibleName=($setupSteps.Current+1).ToString()+'/4 '+$setupSteps.Titles[$setupSteps.Current]
        $pageTitle.Text=switch($script:page){
            'character'{Text-Afterglow 'Who is joining you?' 'Кто будет рядом?' (Character-Capri 'choose')}
            'model'{Text-Afterglow 'Where should the model run?' 'Где запускать модель?' (Survey-Capri 'modelLabel')}
            'components'{Text-Afterglow 'Voice and components' 'Голос и компоненты' $labels[4]}
            'review'{Text-Afterglow 'Ready to install?' 'Всё готово к установке?' $labels[5]}
        }
    }
    $pageHelp.AccessibleDescription=switch($script:page){
        'character'{(Character-Capri 'help')+[Environment]::NewLine+(Text-Capri 'info.interfaceLanguage')}
        'model'{Text-Capri 'info.profile'}
        'review'{Text-Capri 'info.consent'}
        'progress'{Text-Capri 'installationWarning'}
        'finish'{if($script:result){Text-Capri 'info.launch'}else{Text-Capri 'failedHelp'}}
        default{Text-Capri 'info.voiceMode'}
    }
    $script:infoTips.SetToolTip($pageHelp,(Text-Capri 'info.title'))
}
function Fit-CapriPageRows {
    if($script:page -notin @('model','components')){$body.AutoScrollPosition=[Drawing.Point]::Empty}
    switch($script:page){
        'character'{Layout-SetupCharacter}
        'model'{Layout-AfterglowModel}
        'components'{Layout-AfterglowComponents}
        'review'{Layout-SetupReview}
        default{Layout-SetupScene}
    }
}
function Build-CapriPageControls([string]$PageKey) {
    switch($script:page){
        'character'{Build-SetupCharacter}
        'model'{Build-AfterglowModel}
        'components'{Build-AfterglowComponents}
        'review'{Build-SetupReview}
        default{Build-SetupScene $PageKey}
    }
}
function Sync-CapriPageControls {
    switch($script:page){
        'character'{Sync-SetupCharacter}
        'model'{Sync-AfterglowModel}
        'components'{Sync-AfterglowComponents}
        'review'{Sync-SetupReview}
        default{Sync-SetupScene}
    }
}
