# SPDX-License-Identifier: GPL-3.0-only
function New-SceneCaption([string]$Text=''){
    $label=New-SetupCaption $script:fields.scene $Text
    $label.BackColor=[Drawing.Color]::Transparent
    return $label
}
function Build-SetupScene([string]$PageKey) {
    $f=$script:fields
    $scene=New-Object Capri.Setup.Cyberpunk.AfterglowScene
    $body.Controls.Add($scene)
    $f.scene=$scene
    $f.heading=New-SceneCaption
    $f.heading.Font=New-CapriFont 26 'Bold' 'Bahnschrift'
    $f.heading.AutoEllipsis=$true
    $f.headingSize=26
    $f.stage=New-SceneCaption
    $f.stage.Font=New-CapriFont 10 'Bold'
    $f.stage.ForeColor=[Drawing.Color]::FromArgb(255,196,94)
    $f.reportButton=$reportButton
    $f.logsButton=$logButton
    $f.reportStatus=New-SceneCaption
    $f.reportStatus.AutoEllipsis=$true
    if($PageKey -eq 'finish-success'){
        $scene.Mode='finish'
        $f.finishMessage=New-SceneCaption
        $f.finishPaths=New-SceneCaption
        $f.finishPaths.Visible=$false
        $f.routerWarning=New-SceneCaption
        $f.routerWarning.ForeColor=[Drawing.Color]::FromArgb(255,196,94)
        foreach($key in @('launch','preloadOnFirstLaunch')){
            $c=New-Object Windows.Forms.CheckBox
            $c.BackColor=[Drawing.Color]::Transparent
            $c.Text=Text-Capri $(if($key -eq 'launch'){'survey.launch'}else{'survey.preload'})
            $scene.Controls.Add($c)
            $f[$key]=$c
            $script:infoTips.SetToolTip($c,(Text-Capri ('info.'+$key)))
        }
        $f.launch.Add_CheckedChanged({
            if(-not $script:syncingPage -and $script:page -eq 'finish'){
                $next.Text=if($this.Checked -and $script:launchFailure){Text-Capri 'retry'}else{Text-Capri 'finish'}
            }
        })
        return
    }
    $f.details=New-Object Capri.Setup.Cyberpunk.SceneButton
    $f.details.Add_Click({
        $f=$script:fields
        $f.showDetails=-not $f.showDetails
        Fit-CapriPage
    })
    $scene.Controls.Add($f.details)
    $f.showDetails=$false
    $box=New-Object Capri.Setup.Cyberpunk.LogTextBox
    $box.Multiline=$true;$box.ReadOnly=$true;$box.ScrollBars='Vertical'
    $scene.Controls.Add($box)
    $f.log=$box
    $f.progressText=New-SceneCaption
    if($PageKey -eq 'finish'){
        $scene.Mode='recovery'
        $f.failure=$box
        return
    }
    $scene.Mode='install'
    $f.gallery=[Capri.Setup.Cyberpunk.SetupGallery]::new($sourceRoot,$installerLanguage)
    $f.gallery.Font=New-CapriFont 10
    $scene.Controls.Add($f.gallery)
    $f.links=[Capri.Setup.Cyberpunk.SetupLinks]::new($installerLanguage)
    $f.links.Font=New-CapriFont 10 'Bold'
    $scene.Controls.Add($f.links)
    $f.percent=New-SceneCaption
    $f.percent.Font=New-CapriFont 29 'Regular' 'Bahnschrift'
    $f.percent.TextAlign='MiddleRight'
    $f.progress=New-Object Capri.Setup.Cyberpunk.ProgressBar
    $f.progress.Style='Continuous'
    $f.progress.AnimateProgress=$false
    $scene.Controls.Add($f.progress)
    $f.recovery=New-SceneCaption
}
function Sync-SetupScene {
    $f=$script:fields
    $f.scene.CharacterId=$options.characterId
    $f.reportStatus.Text=''
    if($script:page -eq 'progress'){
        # The gallery is cached before the user chooses the app language.
        $f.gallery.SetRussianInterface($installerLanguage -eq 'ru' -or $options.interfaceLanguage -eq 'ru')
        $bar=$script:fields.progress
        $script:fields.heading.Text=if($options.updating){(Text-Capri 'updatingTo') -f ('v'+$version)}else{$translations.$installerLanguage.pages[6]}
        $script:shownProgress=$script:installProgress
        $bar.AnimateProgress=-not $script:installProgress.pauseStarted -and -not $script:installProgress.complete -and -not $script:failure
        if($script:progressView){
            $script:fields.stage.Text=$script:progressView.stage
            $bar.Style=$script:progressView.style
            $bar.Value=$script:progressView.value
            $script:fields.progressText.Text=$script:progressView.text
            $script:fields.log.Text=$script:progressView.log
        }else{
            $script:fields.stage.Text=Text-Capri 'working'
            $bar.Style='Continuous'
            $bar.Value=0
            $script:fields.progressText.Text=Format-CapriInstallProgress
            $script:fields.log.Clear()
        }
        $script:fields.recovery.Text=if($script:recovered){Text-Capri 'recovered'}else{''}
        $script:fields.reportStatus.Text=''
        $next.Enabled=$false
        if(-not $options.updating){$f.heading.Text=Text-Afterglow 'Installing CapriCore' 'Устанавливаем CapriCore' ($translations.$installerLanguage.pages[6]+' CapriCore')}
        Update-SetupScene
        return
    }
    if(-not $script:result){
        $f.failure.Text=$script:failure
        $f.stage.Text=([string]$script:installProgress.value)+'%   ·   '+(Text-Capri 'failed')
        $f.heading.Text=Text-Afterglow 'Installation interrupted' 'Установка прервана' (Text-Capri 'failed')
        $f.progressText.Text=$script:failure
        $f.progressText.AutoEllipsis=$true
        $next.Text=Text-Capri 'retry'
        return
    }
    $f.stage.Text=Text-Capri 'complete'
    $f.stage.ForeColor=[Drawing.Color]::FromArgb(0,248,120)
    $f.heading.Text=Text-Afterglow 'CapriCore is ready' 'CapriCore готов' (Text-Capri 'complete')
    $localCatalog=$options.inferenceMode -eq 'local' -and $options.modelSource -ne 'huggingface'
    $f.finishMessage.Text=if($options.inferenceMode -eq 'api'){Text-Capri 'inferenceSetup'}elseif($options.modelSource -eq 'huggingface'){Text-Capri 'inferenceHuggingFaceSetup'}elseif($script:result.modelsReady){Text-Capri 'ready'}else{Text-Capri 'deferred'}
    $f.routerWarning.Text=if($script:result.PSObject.Properties['routerNetworkUnavailable'] -and $script:result.routerNetworkUnavailable){
        Text-Afterglow 'Chat is available. Setup could not download the optional request classifier. Check access to huggingface.co and rerun setup to enable it.' 'Чат доступен. Не удалось скачать дополнительный классификатор запросов. Проверьте доступ к huggingface.co и повторите установку, чтобы включить его.'
    }elseif($script:result.PSObject.Properties['routerNativeLibraryUnavailable'] -and $script:result.routerNativeLibraryUnavailable){
        Text-Afterglow 'Install Microsoft Visual C++ Redistributable (x64) and rerun setup to enable the request classifier. Chat is available.' 'Для классификатора запросов установите Microsoft Visual C++ Redistributable (x64) и повторите установку. Чат доступен.'
    }else{''}
    $f.routerWarning.Visible=[bool]$f.routerWarning.Text
    $f.finishPaths.Text=@($options.target,((Text-Capri 'dataLabel')+' · '+(Join-Path $options.target 'data')),((Text-Capri 'logsLabel')+' · '+(Join-Path $options.target 'logs'))) -join [Environment]::NewLine
    $f.launch.Checked=$script:launchOnFinish
    $f.preloadOnFirstLaunch.Checked=$localCatalog -and $script:preloadOnFirstLaunch
    $f.preloadOnFirstLaunch.Visible=$localCatalog
    $f.preloadOnFirstLaunch.Enabled=$localCatalog
    $next.Text=if($script:launchFailure -and $script:launchOnFinish){Text-Capri 'retry'}else{Text-Capri 'finish'}
}
function Update-SetupScene {
    $f=$script:fields
    $f.scene.Paused=[bool]$script:installProgress.pauseStarted
    $f.scene.Progress=$f.progress.Value
    $f.percent.Text=$f.progress.Value.ToString()+'%'
    $f.percent.AccessibleName=$f.percent.Text
    $f.progressText.AccessibleDescription=Text-Capri 'installationWarning'
}
function Layout-SetupScene {
    $f=$script:fields
    $w=$body.ClientSize.Width
    $h=[Math]::Max((D 396),$body.ClientSize.Height)
    $body.AutoScrollMinSize=[Drawing.Size]::new(0,$h)
    $f.scene.SetBounds(0,0,$w,$h)
    $pad=D 45
    $left=[int]($w*0.51)
    $f.reportStatus.Visible=[bool]$f.reportStatus.Text
    $f.reportStatus.SetBounds($pad,(D 8),($w-2*$pad),(D 38))
    if($script:page -eq 'finish' -and $script:result){
        $y=[Math]::Max((D 39),[int](($h-(D 256))/2))
        $f.stage.SetBounds($pad,$y,$left,(D 29))
        $f.heading.SetBounds($pad,($y+(D 30)),$left,(D 58))
        $f.finishMessage.SetBounds($pad,($y+(D 92)),$left,(D 68))
        $f.launch.SetBounds($pad,($y+(D 171)),$left,(D 37))
        $f.preloadOnFirstLaunch.SetBounds($pad,($y+(D 210)),$left,(D 44))
        $f.routerWarning.SetBounds($pad,($y+(D 257)),$left,(D 92))
        return
    }
    $f.details.Text=if($f.showDetails){Text-Afterglow 'Hide details' 'Скрыть подробности'}else{Text-Afterglow 'Details  ›' 'Подробности  ›'}
    $f.log.Visible=$f.showDetails
    $f.log.BringToFront()
    if($script:page -eq 'progress'){
        $baseline=$h-(D 89)
        # A long localized heading must fit between the margin and the avatar.
        $headingWidth=[Math]::Min([int]($w*0.61),([int]($w*0.66)-$pad))
        if($f['measuredHeading'] -cne $f.heading.Text){
            $baseFont=New-CapriFont 26 'Bold' 'Bahnschrift'
            try{$f.headingWidth=[Windows.Forms.TextRenderer]::MeasureText($f.heading.Text,$baseFont).Width}
            finally{$baseFont.Dispose()}
            $f.measuredHeading=$f.heading.Text
        }
        $size=[Math]::Max(15,[Math]::Min(26,[int][Math]::Floor(26*($headingWidth-(D 20))/[Math]::Max(1,$f.headingWidth))))
        if($size -ne $f.headingSize){
            $old=$f.heading.Font
            $f.heading.Font=New-CapriFont $size 'Bold' 'Bahnschrift'
            $f.headingSize=$size
            $old.Dispose()
        }
        $mediaVisible=-not $f.showDetails -and -not $f.recovery.Text
        $f.gallery.Visible=$mediaVisible
        $f.links.Visible=$mediaVisible
        $f.recovery.Visible=-not $f.showDetails -and [bool]$f.recovery.Text
        # Leave the centre of the landscape open between the poster and links.
        $top=if($f.reportStatus.Text){D 52}else{D 32}
        $mediaHeight=[Math]::Min((D 210),($baseline-$top-(D 124)))
        $linkWidth=[Math]::Min((D 260),[int](($w-2*$pad)*0.42))
        $posterWidth=[Math]::Min([int]($mediaHeight*1.86),[int](($w-2*$pad)*0.45))
        $f.gallery.SetBounds($pad,$top,$posterWidth,$mediaHeight)
        $f.links.SetBounds(($w-$pad-$linkWidth),$top,$linkWidth,[Math]::Min((D 174),$mediaHeight))
        $f.scene.BarY=$baseline
        $f.progress.SetBounds($pad,$baseline,($w-2*$pad),(D 10))
        $f.stage.SetBounds($pad,($baseline-(D 105)),$headingWidth,(D 33))
        $f.heading.SetBounds($pad,($baseline-(D 71)),$headingWidth,(D 58))
        $f.percent.SetBounds(($w-$pad-(D 114)),($baseline-(D 72)),(D 114),(D 58))
        $f.progressText.SetBounds($pad,($baseline+(D 14)),($w-2*$pad-(D 170)),(D 70))
        $f.details.SetBounds(($w-$pad-(D 166)),($baseline+(D 22)),(D 166),(D 40))
        $f.recovery.SetBounds($pad,($baseline-(D 187)),($w-2*$pad),(D 70))
        $f.log.SetBounds($pad,(D 48),($w-2*$pad),($baseline-(D 164)))
    }else{
        $y=[Math]::Max((D 56),[int](($h-(D 230))/2))
        $f.stage.SetBounds($pad,$y,($w-2*$pad),(D 37))
        $f.heading.SetBounds($pad,($y+(D 38)),($w-2*$pad),(D 58))
        $f.progressText.SetBounds($pad,($y+(D 100)),($w-2*$pad),(D 80))
        $f.details.SetBounds($pad,($y+(D 185)),(D 180),(D 43))
        $f.log.SetBounds($pad,(D 48),($w-2*$pad),($y+(D 124)))
    }
}
