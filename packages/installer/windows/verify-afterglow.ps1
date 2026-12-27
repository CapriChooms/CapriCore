# SPDX-License-Identifier: GPL-3.0-only
    if(-not $existingSession -and $VerificationFault -eq 'update-review'){
        $target=Join-Path $check 'Installed Capri test profile'
        $originalTarget=$options.target
        $identity=Join-Path $target '.capri-install.json'
        $state=Join-Path $target '.runtime/installer/state.json'
        $saved=@{schemaVersion=1;status='installing';plan=@{target=$target}}
        Write-CapriJson $identity @{schemaVersion=1;productId='capri.desktop';root=$target;version='1.3.1';installId=[Guid]::NewGuid().ToString()}
        $core=Join-Path $target 'config/core.local.json'
        Write-CapriJson $core @{model='capri-qwen3.5:0.8b';upstreamModel='qwen3.5:0.8b'}
        $languages=Join-Path $target 'data/desktop/languages.json'
        Write-CapriJson $state $saved
        Initialize-CapriUpdateOptions $target
        if($script:page -ne 'character' -or $options.target -ne $originalTarget){throw 'An unfinished installation prefilled Setup choices.'}
        $saved.status='complete'
        Write-CapriJson $state $saved
        [IO.Directory]::CreateDirectory((Split-Path $languages -Parent))|Out-Null
        [IO.File]::WriteAllText($languages,'malformed')
        Initialize-CapriUpdateOptions $target
        if($script:page -ne 'character' -or $options.target -ne $originalTarget -or $options.repair){
            throw 'Invalid saved settings changed the default Setup choices.'
        }
        Write-CapriJson $languages @{schemaVersion=1;settings=@{interface='ru';conversation='ru';speech='off'}}
        Write-CapriJson $core @{model='unknown-local-model';upstreamModel='qwen3.5:0.8b';resourceProfile='minimal'}
        Initialize-CapriUpdateOptions $target
        if($script:page -ne 'character' -or $options.target -ne $originalTarget -or $options.repair){
            throw 'Update prefill would silently replace an unknown installed model.'
        }
        Write-CapriJson $core @{model='capri-qwen3.5:0.8b';upstreamModel='qwen3.5:0.8b'}
        Initialize-CapriUpdateOptions $target
        Render-CapriPage
        if($script:page -ne 'character' -or $options.target -ne $target -or $options.interfaceLanguage -ne 'ru' -or
            $options.conversationLanguage -ne 'ru' -or $options.profile -ne 'minimal' -or $options.acceptLicense -or $script:session){
            throw 'The verified update did not prefill the saved choices on the first page.'
        }
        $pages=@('model','components','review')
        foreach($expectedPage in $pages){
            $next.PerformClick()
            if($script:page -ne $expectedPage -or $script:session -or $script:worker){
                throw ('Upgrade wizard did not remain interactive on page '+$expectedPage+'.')
            }
        }
        $next.PerformClick()
        if($script:page -ne 'review' -or $options.acceptDownloads -or $script:fields.ContainsKey('consent') -or
            -not $script:fields.accept.Highlighted -or $script:session){
            throw 'Clicking Install without an accepted license must point to the license and keep the upgrade idle.'
        }
        $back.PerformClick()
        if($script:page -ne 'components' -or $script:session){
            throw 'The previous settings page was not reachable from Review.'
        }
        # Exercise the actual footer and session controls without starting a worker.
        $timer.Stop()
        $next.PerformClick()
        if($script:page -ne 'review'){throw 'Review is unavailable for the pause check.'}
        $installBounds=$next.Bounds
        $folder=New-CapriSession
        Open-CapriSession $folder
        $script:recovered=$false
        $script:installProgress=New-CapriInstallProgress
        Show-CapriNewProgress
        $pausePath=Join-Path $folder 'pause'
        if($pause.Bounds.IntersectsWith($installBounds)){$pause.PerformClick()}
        if(Test-Path -LiteralPath $pausePath){throw 'A second Install click paused the new session.'}
        if(-not $cancel.Enabled){throw 'Cancel was blocked while opening the progress page.'}
        Wait-CapriVerificationEvents ([Windows.Forms.SystemInformation]::DoubleClickTime+50)
        Sync-SetupProgressActions $false
        $pause.PerformClick()
        if(-not (Test-Path -LiteralPath $pausePath) -or -not $editSetup.Visible){throw 'Manual pause failed.'}
        $pause.PerformClick()
        if((Test-Path -LiteralPath $pausePath) -or $editSetup.Visible){throw 'Manual resume failed.'}
        Clear-CapriSession
        Write-CapriJson (Join-Path $check 'update-review.json') @{passed=$true;fromVersion='1.3.1';checks=@('unfinished','malformed-settings','unknown-model','saved-settings','character','license')+$pages+@('install-authorization','edit-settings','repeat-install-click','manual-pause-resume')}
        $form.Close();$timer.Dispose();$form.Dispose();return
    }
    if($VerificationFault -eq 'completion'){
        $timer.Stop()
        $checks=@()
        foreach($case in @('complete','failed','cancelled','complete-then-failed')){
            $options.target=Join-Path $check ('fixture-'+$case)
            $folder=New-CapriSession;Open-CapriSession $folder;Render-CapriPage
            $events=if($case -eq 'complete-then-failed'){@(@{type='complete';modelsReady=$true})}else{@(@{type=$case;modelsReady=$true;message='Synthetic setup failure'})}
            [IO.File]::WriteAllLines((Join-Path $folder 'events.jsonl'),[string[]]@($events|ForEach-Object{$_|ConvertTo-Json -Compress}))
            Write-CapriJson (Join-Path $folder 'worker.done.json') @{exitCode=$(if($case -eq 'complete'){0}else{1})}
            $before=$script:completionNoticeCount
            $form.WindowState='Minimized'
            if($case -eq 'complete'){
                Write-CapriJson (Join-Path $folder 'worker.json') @{pid=$PID;stamp=[Capri.Setup.SessionIO]::Stamp($PID)}
                Poll-CapriInstall
                if($script:page -ne 'progress' -or $script:completionNoticeCount -ne $before -or $form.WindowState -ne 'Minimized'){throw 'Completion notice appeared before the worker exited.'}
                Remove-Item -LiteralPath (Join-Path $folder 'worker.json')
            }
            Poll-CapriInstall;Poll-CapriInstall;Show-CapriCompletionNotice
            $expected=if($case -eq 'complete'){1}else{0}
            if($script:page -ne 'finish' -or $script:completionNoticeCount-$before -ne $expected){throw ('Incorrect completion notice: '+$case)}
            if($case -eq 'complete' -and $script:fields.stage.Text -ne (Text-Capri 'complete')){throw 'Completion did not retain its localized finish page.'}
            $restored=$form.WindowState -ne 'Minimized'
            if($restored -ne ($case -eq 'complete')){throw ('Incorrect window restore: '+$case)}
            $checks+=@{case=$case;notifications=$expected;finishPage=$script:page;restored=$restored}
            $form.WindowState='Normal'
            Clear-CapriSession
        }
        Write-CapriJson (Join-Path $check 'completion.json') @{passed=$true;checks=$checks;noticeText=(Text-Capri 'complete');desktopAlertsSent=$false}
        $form.Close();$timer.Dispose();return
    }
    if($VerificationFault -eq 'report-export'){
        $script:page='progress';Render-CapriPage;Update-CapriDownloadProgress ([pscustomobject]@{received=1024;total=$null})
        if($script:fields.progress.Style -ne 'Continuous' -or $script:installProgress.value -ne 0 -or -not $script:installProgress.transfer){throw 'Unknown download size did not retain overall progress and transfer text.'}
        $script:failure='Injected installation failure before npm/Node is ready.';$script:page='finish';Render-CapriPage
        $script:fields.reportButton.PerformClick()
        if(-not $script:lastDiagnosticReport -or -not (Test-Path -LiteralPath $script:lastDiagnosticReport)){throw 'The report button did not save a ZIP.'}
        $script:fields.logsButton.PerformClick()
        if(-not $script:lastSetupLog -or -not (Test-Path -LiteralPath $script:lastSetupLog)){throw 'The logs button did not create the combined log.'}
        Write-CapriJson (Join-Path $check 'report-export.json') @{file=$script:lastDiagnosticReport;log=$script:lastSetupLog;label=$script:fields.reportButton.Text;ownerDataAccessed=$false}
        $form.Close();$timer.Dispose();return
    }
    if($VerificationFault -eq 'reconnect'){
        if(-not $script:session -or -not $script:uiLease.IsOwner()){throw 'Fixture UI did not reconnect.'}
        $deadline=[DateTime]::UtcNow.AddSeconds(10)
        do{Poll-CapriInstall;[Windows.Forms.Application]::DoEvents();[Threading.Thread]::Sleep(50)}while($script:fields.progress.Value -ne 20 -and [DateTime]::UtcNow -lt $deadline)
        if($script:fields.progress.Value -ne 20 -or -not $pause.Enabled -or -not $cancel.Enabled){throw 'Recovered controls/progress are unavailable.'}
        if(-not(Test-Path -LiteralPath (Join-Path $script:session 'pause'))){throw 'Reconnection silently resumed installation.'}
        if(-not $editSetup.Visible){throw 'Recovered pause has no path back to setup.'}
        $pause.PerformClick()
        if(Test-Path -LiteralPath (Join-Path $script:session 'pause')){throw 'Resume did not clear the pause.'}
        Poll-CapriInstall
        if($script:fields.recovery.Text -or $pause.Text -ne (Text-Capri 'pause')){throw 'Resume left a stale automatic-pause notice.'}
        if($editSetup.Visible){throw 'Edit remained visible during an active transfer.'}
        $pause.PerformClick()
        if(-not $editSetup.Visible -or $editSetup.Bounds.IntersectsWith($cancel.Bounds) -or $editSetup.Bounds.IntersectsWith($reportButton.Bounds)){throw 'Invalid paused navigation.'}
        $editSetup.PerformClick()
        if($script:page -ne 'progress' -or $pause.Enabled -or -not $script:cancelRequested){throw 'Edit did not wait for the worker.'}
        $deadline=[DateTime]::UtcNow.AddSeconds(10)
        do{Poll-CapriInstall;[Windows.Forms.Application]::DoEvents();[Threading.Thread]::Sleep(50)}while($script:page -ne 'review' -and [DateTime]::UtcNow -lt $deadline)
        if($script:page -ne 'review' -or $script:session -or $options.acceptDownloads -or $options.profile -ne 'balanced'){throw 'Edit did not restore the review page.'}
        $setupSteps.Controls[0].PerformClick()
        if($script:page -ne 'character'){throw 'Cannot return to the first step.'}
        Write-CapriJson (Join-Path $check 'recovery.json') @{reconnected=$true;progress=20;resumeWorked=$true;cancelWorked=$true;pausedUntilExplicitResume=$true}
        $form.Close();$timer.Dispose();return
    }
    $verificationIds=if($VerificationLanguages){@($VerificationLanguages -split ',')}else{@($locales|ForEach-Object{$_.id})}
function Save-WizardView([string]$Name){
    Wait-CapriVerificationEvents 32
    if($footer.Bottom -ne $form.ClientSize.Height -or $body.Bottom -gt $footer.Top){throw "Unreachable footer on $Name"}
    if($body.HorizontalScroll.Visible){throw "Unexpected horizontal scrolling on $Name"}
    $bitmap=[Drawing.Bitmap]::new($form.Width,$form.Height)
    try{
        $form.DrawToBitmap($bitmap,$form.ClientRectangle)
        $bitmap.Save((Join-Path $check ($language+'-'+$Name+'.png')),[Drawing.Imaging.ImageFormat]::Png)
    }finally{$bitmap.Dispose()}
}
function Get-SetupLinkFrame($Button,[string]$EventName,[Drawing.Color]$Seed){
    $eventMethod=$Button.GetType().GetMethod($EventName,[Reflection.BindingFlags]'Instance,NonPublic')
    $null=$eventMethod.Invoke($Button,@([EventArgs]::Empty))
    $bitmap=[Drawing.Bitmap]::new($Button.Width,$Button.Height)
    $stream=[IO.MemoryStream]::new()
    $graphics=[Drawing.Graphics]::FromImage($bitmap)
    try{
        $graphics.Clear($Seed)
        $Button.DrawToBitmap($bitmap,$Button.ClientRectangle)
        $bitmap.Save($stream,[Drawing.Imaging.ImageFormat]::Png)
        return [Convert]::ToBase64String($stream.ToArray())
    }finally{$graphics.Dispose();$stream.Dispose();$bitmap.Dispose()}
}
function Assert-SetupPage([string]$Name){
    if($script:page -ne $Name -or -not $body.Visible){throw "Expected $Name on navigation, got $script:page"}
    if($script:worker -or $script:session){throw 'Unexpected installation during setup survey.'}
}
foreach($language in $verificationIds){
    $script:installerLanguage=$language
    $script:page='character'
    $script:result=$null
    $script:failure=''
    $options.acceptDownloads=$false
    $options.acceptLicense=$false
    $options.interfaceLanguage=$language
    $options.conversationLanguage=if($catalog.id -contains $language){$language}else{'en'}
    $options.target=Join-Path $check 'Offline fixture'
    Render-CapriPage
    Assert-SetupPage 'character'
    foreach($button in $setupSteps.Controls){
        $flags=[Windows.Forms.TextFormatFlags]'NoPadding,NoPrefix,SingleLine'
        $caption=[Windows.Forms.TextRenderer]::MeasureText($button.Text,$button.Font,[Drawing.Size]::Empty,$flags).Width
        $needed=$caption+$button.Height+[Math]::Floor($button.Height/3)
        if($needed -le ($setupSteps.Width/4-$button.Height/3) -and $button.Width -lt $needed){
            throw "Setup step caption clipped after changing language to $language."
        }
    }
    $card=$script:fields.characterId
    if($script:characterChoiceIds -contains 'johnny'){
        $card.SelectedIndex=[Array]::IndexOf($script:characterChoiceIds,'johnny')
        if($options.characterId -ne 'johnny'){throw 'Character selection was lost.'}
        $card.SelectedIndex=[Array]::IndexOf($script:characterChoiceIds,'capri')
    }
    if($folderButton.Text -ne $options.target -or $folderButton.Bounds.IntersectsWith($cancel.Bounds)){throw 'Folder path not displayed correctly.'}
    if($minimizeSetup.Bounds.IntersectsWith($closeSetup.Bounds) -or $minimizeSetup.Bounds.IntersectsWith($pageHelp.Bounds)){throw 'Invalid minimize button geometry.'}
    Save-WizardView 'character'
    $next.PerformClick()
    Assert-SetupPage 'model'
    Save-WizardView 'model'
    . (Join-Path $PSScriptRoot 'verify-afterglow-model.ps1')
    $next.PerformClick()
    Assert-SetupPage 'components'
    $script:fields.recognition.Checked=$true
    Save-WizardView 'components'
    $next.PerformClick()
    Assert-SetupPage 'review'
    if($next.PreviewRole -ne 'pending' -or $script:fields.ContainsKey('consent')){throw 'Wrong Review confirmation controls.'}
    $next.PerformClick()
    if(-not $script:fields.accept.Highlighted -or $options.acceptDownloads -or $script:session){throw 'License was not required.'}
    $script:fields.accept.Checked=$true
    if($script:fields.accept.Highlighted -or $options.acceptDownloads){throw 'License feedback or authorization persisted.'}
    Update-CapriDiskReview -Available 0
    if($next.Enabled -or -not $script:fields.diskWarning.Visible){throw 'Missing disk warning.'}
    Update-CapriDiskReview -Available 1TB
    if(-not $next.Enabled){throw 'Valid choices were rejected.'}
    $script:fields.rows[1].PerformClick()
    Assert-SetupPage 'model'
    if($options.acceptDownloads -or $options.profile -ne 'minimal'){throw 'Review edit did not invalidate consent and preserve the model.'}
    $next.PerformClick()
    $next.PerformClick()
    Assert-SetupPage 'review'
    Save-CapriPage
    Update-CapriDiskReview -Available 1TB
    Fit-CapriPage
    $reader=[Capri.Setup.Cyberpunk.NoticeReader]::new([IO.File]::ReadAllText((Join-Path $sourceRoot 'THIRD_PARTY_NOTICES.md')),$form.Font)
    try{
        if($reader.Text -match '\| ---|\]\(' -or $reader.Text -notmatch 'libopus-wasm' -or $reader.Text -notmatch 'https://www.gnu.org/licenses/gpl.en.html' -or $reader.Text -notmatch 'Endfield'){throw 'Notices lost content or exposed raw markup.'}
    }finally{$reader.Dispose()}
    Save-WizardView 'review'
    if($options.acceptDownloads -or -not (Confirm-SetupInstall) -or -not $options.acceptDownloads -or -not $options.acceptLicense){
        throw 'Download authorization must be granted only on Install.'
    }
    Write-CapriJson (Join-Path $check ($language+'-selection.json')) $options
    Write-CapriJson (Join-Path $check ($language+'-layout.json')) @{rtl=$form.RightToLeftLayout;title=$form.Text;versionLabel=$releaseLabel.Text;languageCount=$locales.Count;dpi=$script:displayDpi;fontUnit=[string]$form.Font.Unit;footerTop=$footer.Top;footerBottom=$footer.Bottom;clientHeight=$form.ClientSize.Height;perMonitorV2=[Capri.Setup.Display]::PerMonitorV2($form.Handle)}
    $script:page='progress'
    $script:installProgress=New-CapriInstallProgress
    Render-CapriPage
    $script:installProgress.value=46
    $script:fields.progress.Value=46
    $script:fields.progressText.Text=Format-CapriInstallProgress
    Update-SetupScene
    $gallery=$script:fields.gallery
    $links=$script:fields.links
    if(-not $gallery.Visible -or -not $links.Visible -or $links.Controls.Count -ne 3 -or
        $gallery.Right -gt $links.Left -or [Math]::Max($gallery.Bottom,$links.Bottom) -gt $script:fields.stage.Top){
        throw 'Missing or overlapping media controls on the download page.'
    }
    foreach($link in $links.Controls){
        if($link.AccessibleDescription -notmatch '^https://(capri-core\.com|discord\.gg)/' -or
            -not $links.ClientRectangle.Contains($link.Bounds)){throw 'Invalid setup shortcut.'}
    }
    $play=$gallery.Controls['play']
    $afterglowUrl='https://www.youtube.com/watch?v=XhzAQodCP8o'
    $capriSite='https://capri-core.com/#media/watch-trailer'
    $capriYoutube='https://www.youtube.com/watch?v=IkLp7tqWEq4'
    $capriUrl=if($language -eq 'ru'){$capriSite}else{$capriYoutube}
    if($gallery.SelectedIndex -ne 0 -or $play.AccessibleName -notlike '*Afterglow 1.5.0' -or
        $play.AccessibleDescription -cne $afterglowUrl){
        throw 'Setup must open the gallery on Afterglow 1.5.0.'
    }
    $poster=[Drawing.Image]::FromFile((Join-Path $sourceRoot 'docs/readme/trailer-afterglow.jpg'))
    $poster.Dispose()
    Save-WizardView 'progress'
    if($language -eq @($verificationIds)[0]){
        $minimizeSetup.PerformClick()
        Wait-CapriVerificationEvents 40
        if($form.WindowState -ne 'Minimized'){throw 'Minimize did not work.'}
        $form.WindowState='Normal'
        Wait-CapriVerificationEvents 40
        if($script:page -ne 'progress' -or $script:installProgress.value -ne 46){throw 'Restore lost progress.'}
        if(-not [Windows.Forms.SystemInformation]::HighContrast){
            $scene=$script:fields.scene
            $scene.Paused=$true
            # A hidden panel must leave only the landscape, including after a
            # cached page is restored. Compare the same pixels at fixed progress.
            $getter=$scene.GetType().GetMethod('CurrentFrame',[Reflection.BindingFlags]'Instance,NonPublic')
            $x=$links.Left+[int]($links.Width/2)
            $y=$links.Top+[int]($links.Height/6)
            $lit=$getter.Invoke($scene,$null).GetPixel($x,$y)
            $links.Visible=$false
            $bare=$getter.Invoke($scene,$null).GetPixel($x,$y)
            $links.Visible=$true
            $again=$getter.Invoke($scene,$null).GetPixel($x,$y)
            if($lit -ne $again -or $lit -eq $bare -or $lit.GetBrightness()+0.08 -lt $bare.GetBrightness()){
                throw 'Shortcut glass did not refresh or darkened the landscape.'
            }
            foreach($item in $links.Controls){
                $normal=Get-SetupLinkFrame $item 'OnMouseLeave' 'Magenta'
                $active=Get-SetupLinkFrame $item 'OnMouseEnter' 'Lime'
                $restored=Get-SetupLinkFrame $item 'OnMouseLeave' 'Blue'
                if($normal -ceq $active -or $normal -cne $restored){throw "Unstable hover on $($item.Text)"}
            }
            $script:fields.scene.Paused=$false
        }
    }
    $gallery.Controls['play'].Controls['next'].PerformClick()
    if($gallery.SelectedIndex -ne 1 -or $play.AccessibleDescription -cne 'https://www.youtube.com/watch?v=IqrKC5lBw5c'){
        throw 'The second slide is not linked to the Johnny trailer.'
    }
    $play.Controls['next'].PerformClick()
    if($gallery.SelectedIndex -ne 2 -or $play.AccessibleDescription -cne $capriUrl){
        throw 'The third slide is not linked to the Capri trailer.'
    }
    $play.Controls['next'].PerformClick()
    if($gallery.SelectedIndex -ne 0 -or $play.AccessibleDescription -cne $afterglowUrl){
        throw 'Next must wrap to the Afterglow trailer.'
    }
    $play.Controls['previous'].PerformClick()
    if($gallery.SelectedIndex -ne 2 -or $play.AccessibleDescription -cne $capriUrl){
        throw 'Previous must wrap to the Capri trailer.'
    }
    if($language -in 'en','ru'){
        $options.interfaceLanguage=if($language -eq 'en'){'ru'}else{'en'}
        Render-CapriPage
        if($play.AccessibleDescription -cne $capriSite){throw 'Mixed Russian interface missed the website trailer.'}
        $options.interfaceLanguage=$language
        Render-CapriPage
        if($play.AccessibleDescription -cne $capriUrl){throw 'The cached gallery retained a stale trailer link.'}
    }
    $script:fields.details.PerformClick()
    if(-not $script:fields.log.Visible -or $gallery.Visible -or $links.Visible){throw 'Details failed to replace the gallery and shortcuts.'}
    $script:fields.details.PerformClick()
    $script:page='finish'
    $script:failure=Text-Capri 'failedHelp'
    Render-CapriPage
    Save-WizardView 'recovery'
    $back.PerformClick()
    Assert-SetupPage 'review'
    $back.PerformClick()
    Assert-SetupPage 'components'
    $script:page='finish'
    $script:failure=''
    $script:result=[PSCustomObject]@{modelsReady=$true}
    Render-CapriPage
    Save-WizardView 'finish'
}
