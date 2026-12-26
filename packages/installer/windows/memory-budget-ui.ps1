# SPDX-License-Identifier: GPL-3.0-only
# Refresh the shared resource card and storage totals from the same selection.
$budgetPanel=New-Object Capri.Setup.Cyberpunk.Panel
$budgetPanel.BackColor=[Drawing.Color]::FromArgb(231,241,243)
$budgetPanel.Visible=$false
$form.Controls.Add($budgetPanel)
$budgetTitle=New-Object Capri.Setup.Cyberpunk.Label;$budgetPanel.Controls.Add($budgetTitle)
$budgetHelp=New-Object Capri.Setup.Cyberpunk.Label;$budgetPanel.Controls.Add($budgetHelp)
$budgetInfo=New-CapriInfoButton 'memory' ''
$budgetPanel.Controls.Add($budgetInfo)
$budgetRefresh=New-Object Capri.Setup.Cyberpunk.Button;$budgetRefresh.FlatStyle='Flat';$budgetPanel.Controls.Add($budgetRefresh)
$budgetRows=@{}
foreach($kind in @('ram','vram')){
    $label=New-Object Capri.Setup.Cyberpunk.Label;$budgetPanel.Controls.Add($label)
    $detail=New-Object Capri.Setup.Cyberpunk.Label;$budgetPanel.Controls.Add($detail)
    $bar=New-Object Capri.Setup.Cyberpunk.Panel;$budgetPanel.Controls.Add($bar)
    $bar.Add_Paint({param($sender,$eventArgs)
        $row=$sender.Tag;if(-not $row){return}
        $g=$eventArgs.Graphics;$w=$sender.ClientSize.Width;$h=$sender.ClientSize.Height
        $g.Clear([Drawing.Color]::FromArgb(23,49,61))
        if($null -eq $row.total -or $null -eq $row.available -or $row.total -le 0){return}
        $occupied=[Math]::Max(0,[Math]::Min($w,$w*($row.total-$row.available)/$row.total))
        $plannedMin=[Math]::Max(0,[Math]::Min(($w-$occupied),($w*$row.estimate[0]/$row.total)))
        $plannedMax=[Math]::Max($plannedMin,[Math]::Min(($w-$occupied),($w*$row.estimate[1]/$row.total)))
        $gray=New-Object Drawing.SolidBrush([Drawing.Color]::FromArgb(73,98,113))
        $color=if($row.exceedsAvailable){[Drawing.Color]::FromArgb(255,196,94)}else{[Drawing.Color]::FromArgb(109,247,242)}
        $accent=New-Object Drawing.SolidBrush($color)
        $range=New-Object Drawing.SolidBrush([Drawing.Color]::FromArgb(130,$color))
        try{
            $g.FillRectangle($gray,0,0,[single]$occupied,[single]$h)
            $g.FillRectangle($accent,[single]$occupied,0,[single]$plannedMin,[single]$h)
            $g.FillRectangle($range,[single]($occupied+$plannedMin),0,[single]($plannedMax-$plannedMin),[single]$h)
        }finally{$gray.Dispose();$accent.Dispose();$range.Dispose()}
    })
    $budgetRows[$kind]=@{label=$label;detail=$detail;bar=$bar}
}
$hardwareLine=New-Object Capri.Setup.Cyberpunk.Label
$hardwareLine.AutoEllipsis=$true
$hardwareLine.ForeColor=[Drawing.Color]::FromArgb(154,173,190)
$budgetPanel.Controls.Add($hardwareLine)
$budgetPanel.AutoScroll=$true
$budgetRefresh.PreviewRole='link'
$budgetRefresh.Text='↻'
$budgetRefresh.Font=New-CapriFont 16
$budgetInfo.Add_MouseEnter({$script:infoTips.SetToolTip($this,$this.AccessibleName)})
function Layout-CapriMemoryBudget {
    $geometry=@($budgetPanel.ClientSize.ToString(),$script:displayDpi,$installerLanguage,$budgetHelp.Text) -join '|'
    if($budgetPanel.Tag -ceq $geometry){return}
    $budgetPanel.Tag=$geometry
    $budgetPanel.AutoScrollPosition=[Drawing.Point]::Empty
    $width=$budgetPanel.ClientSize.Width
    $pad=D 17
    $column=$width-2*$pad
    $budgetTitle.SetBounds($pad,(D 16),($column-(D 43)),(D 27))
    $budgetRefresh.SetBounds(($width-$pad-(D 34)),(D 8),(D 38),(D 38))
    $hardwareLine.SetBounds($pad,(D 46),$column,(D 28))
    $y=D 80
    foreach($kind in @('ram','vram')){
        $row=$budgetRows[$kind]
        $row.label.SetBounds($pad,$y,$column,(D 24))
        $row.bar.SetBounds($pad,($y+(D 28)),$column,(D 7))
        $row.detail.SetBounds($pad,($y+(D 40)),$column,(D 36))
        $y+=D $(if($script:memoryBudget -and $script:memoryBudget.mode -eq 'unknown'){37}else{81})
    }
    $height=[Math]::Max((D 48),[Windows.Forms.TextRenderer]::MeasureText($budgetHelp.Text,$budgetHelp.Font,[Drawing.Size]::new($column,2000),'NoPrefix,WordBreak').Height)
    $budgetHelp.SetBounds($pad,$y,$column,$height)
    $budgetInfo.SetBounds($pad,($y+$height+(D 6)),$column,(D 34))
    $budgetPanel.AutoScrollMinSize=[Drawing.Size]::new(0,($budgetInfo.Bottom+(D 9)))
}
# The model page keeps the estimates and their localized labels together.
# Never reuse a snapshot from another installation target or hardware refresh.
function New-CapriBudgetPreview($Selection) {
    $unknown=$Selection.inferenceMode -ne 'api' -and ($Selection.modelSource -eq 'huggingface' -or $Selection.profile -match '^hf-[a-f0-9]{24}$')
    $budget=if($unknown){@{mode='unknown'}}else{Get-CapriMemoryBudget $Selection $hardware $memoryEstimates}
    $estimate=Get-CapriNavigationStorageEstimate $Selection
    $preview=@{
        budget=$budget
        storage=(Format-CapriStorageEstimate $estimate)
        totals=((Text-Afterglow '↓  Download' '↓  Загрузка')+' ≈ '+(Format-CapriGiB $estimate.downloadBytes)+'     |     '+(Text-Afterglow 'On disk' 'На диске')+' ≈ '+(Format-CapriGiB $estimate.requiredBytes))
    }
    foreach($kind in @('ram','vram')){
        if($unknown){
            $preview[$kind]=@{label=($kind.ToUpperInvariant()+'    —')}
            continue
        }
        $row=$budget[$kind]
        $knownUsage=$null -ne $row.available -and $null -ne $row.total -and $row.total -gt 0
        $occupied=if($knownUsage){[Math]::Max(0.0,($row.total-$row.available)).ToString('0.0')+' GiB'}else{Text-Capri 'unknown'}
        $free=if($knownUsage){$row.available.ToString('0.0')+' / '+$row.total.ToString('0.0')+' GiB'}elseif($null -ne $row.available){$row.available.ToString('0.0')+' GiB'}else{Text-Capri 'unknown'}
        $after=if($null -eq $row.remaining){Text-Capri 'unknown'}else{Format-CapriMemoryRange $row.remaining}
        $preview[$kind]=@{
            label=($kind.ToUpperInvariant()+'     '+(Format-CapriMemoryRange $row.estimate))
            detail=((Text-Capri 'budgetInUse')+': '+$occupied+"`n"+(Text-Capri 'budgetFree')+': '+$free+"`n"+(Text-Capri 'budgetAfter')+': '+$after)
            free=((Text-Capri 'budgetFree')+'  '+$free)
        }
    }
    return $preview
}

function Get-CapriBudgetPreview($Selection) {
    if($script:page -ne 'model'){return New-CapriBudgetPreview $Selection}
    $f=$script:fields
    $key=@($Selection.target,$Selection.characterId,$Selection.languageDevice,$Selection.conversationLanguage,
        $Selection.voiceMode,[bool]$Selection.voicePack,$Selection.recognition,$Selection.asrModel,$Selection.repair,
        $Selection.reuseDependencies,$hardware.ramGiB,$hardware.vramGiB,$hardware.availableRamGiB,$hardware.availableVramGiB) -join '|'
    if($f['budgetKey'] -cne $key -or $f['budgetStorage'] -ne $script:navigationStorageEstimate){
        $local=$Selection.Clone()
        $local.inferenceMode='local'
        $local.modelSource='catalog'
        $local.downloadModels=$true
        $f.budgetCache=@{}
        for($i=0;$i -lt $script:modelComparisonFamilies.Count;$i++){
            $local.profile=$script:modelComparisonFamilies[$i].models[$f.modelComparison.GetVariant($i)]
            $f.budgetCache[$local.profile]=New-CapriBudgetPreview $local
        }
        # A deferred download and an API connection use the same local runtime.
        $local.downloadModels=$false
        $local.profile='minimal'
        $f.budgetCache.deferred=New-CapriBudgetPreview $local
        $local.modelSource='huggingface'
        $f.budgetCache.huggingface=New-CapriBudgetPreview $local
        $f.budgetKey=$key
        $f.budgetStorage=$script:navigationStorageEstimate
    }
    $id=if($Selection.modelSource -eq 'huggingface'){'huggingface'}elseif($Selection.profile -match '^hf-[a-f0-9]{24}$' -or $Selection.downloadModels){$Selection.profile}else{'deferred'}
    if(-not $f.budgetCache.ContainsKey($id)){$f.budgetCache[$id]=New-CapriBudgetPreview $Selection}
    return $f.budgetCache[$id]
}

function Update-CapriMemoryBudgetView([switch]$DeferLayout) {
    if($script:page -notin @('device','model','voice','components','review')){return}
    $selection=$options.Clone()
    $selection.router=$true
    if($script:fields.ContainsKey('languageDevice') -and $script:fields.languageDevice.Enabled -and $script:fields.languageDevice.SelectedIndex -ge 0){
        $selection.languageDevice=Selected-Capri 'languageDevice'
    }
    if(-not $selection['languageDevice'] -or $selection.languageDevice -eq 'keep'){$selection.languageDevice=$script:currentLanguageDevice}
    if($script:fields.ContainsKey('conversationLanguage') -and $script:fields.conversationLanguage.Enabled){
        $selection.conversationLanguage=Selected-Capri 'conversationLanguage'
    }
    if($script:fields.ContainsKey('api')){$selection.inferenceMode=if($script:fields.api.Checked){'api'}else{'local'}}
    if($script:fields.ContainsKey('huggingface')){$selection.modelSource=if($script:fields.huggingface.Checked){'huggingface'}else{'catalog'}}
    if($script:fields.ContainsKey('models')){$selection.downloadModels=$script:fields.models.Checked}
    if($script:fields.ContainsKey('recognition')){$selection.recognition=$script:fields.recognition.Checked}
    if($script:fields.ContainsKey('asrModel')){$selection.asrModel=Selected-Capri 'asrModel'}
    if($script:fields.ContainsKey('voiceMode') -and $script:fields.voiceMode.SelectedIndex -ge 0){
        $selection.voiceMode=Selected-Capri 'voiceMode'
        $selection.voicePack=$selection.voiceMode -in @('bundled','custom')
    }
    if($selection.inferenceMode -eq 'api'){$selection.profile='minimal'}
    if($selection.inferenceMode -eq 'api' -or $selection.modelSource -eq 'huggingface'){$selection.downloadModels=$false}
    $preview=Get-CapriBudgetPreview $selection
    $script:memoryBudget=$preview.budget
    $unknown=$script:memoryBudget.mode -eq 'unknown'
    if($script:fields.ContainsKey('storageEstimate')){$script:fields.storageEstimate.Text=$preview.storage}
    if($totals.Text -cne $preview.totals){
        $totals.Text=$preview.totals
        $script:infoTips.SetToolTip($totals,$preview.storage)
    }
    $budgetPanel.SuspendLayout()
    try{
        $budgetTitle.Text=Text-Capri 'budgetTitle'
        $gpu=if($hardware['selectedGpu']){$hardware.selectedGpu.name}else{$hardware.gpu}
        $hardwareLine.Text=($gpu+' · '+$hardware.ramGiB+' GiB RAM').TrimStart(' ·'.ToCharArray())
        $budgetRefresh.AccessibleName=Text-Capri 'budgetRefresh'
        $script:infoTips.SetToolTip($budgetRefresh,$budgetRefresh.AccessibleName)
        foreach($kind in @('ram','vram')){
            $controls=$budgetRows[$kind]
            $controls.bar.Visible=-not $unknown
            $controls.detail.Visible=-not $unknown
            $controls.label.Text=$preview[$kind].label
            if($unknown){continue}
            $row=$script:memoryBudget[$kind]
            $controls.detail.Text=$preview[$kind].free
            $controls.detail.ForeColor=if($row.exceedsAvailable){[Drawing.Color]::FromArgb(155,57,20)}else{[Drawing.Color]::FromArgb(23,49,58)}
            $controls.bar.Tag=$row;$controls.bar.Invalidate()
            $controls.bar.AccessibleName=$controls.label.Text+'; '+$preview[$kind].detail
            $script:infoTips.SetToolTip($controls.bar,$preview[$kind].detail)
        }
        $warning=-not $unknown -and ($script:memoryBudget.ram.exceedsAvailable -or $script:memoryBudget.vram.exceedsAvailable)
        $budgetInfo.AccessibleName=Text-Capri 'info.memoryTitle'
        $budgetInfo.Name='memory-details'
        $budgetInfo.PreviewRole='link'
        $budgetInfo.Text=Text-Afterglow 'About the estimate  ›' 'Подробнее о расчёте  ›' (Text-Capri 'info.memoryTitle')
        $budgetInfo.Font=$form.Font
        $budgetInfo.AccessibleDescription=if($unknown){Text-Capri 'budgetHuggingFaceUnknown'}else{
            (@($hardwareLine.Text,$script:memoryBudget.mode,$budgetRows.ram.bar.AccessibleName,$budgetRows.vram.bar.AccessibleName,(Text-Capri 'budgetHelp')) -join ([Environment]::NewLine+[Environment]::NewLine))
        }
        $budgetHelp.Text=if($unknown){Text-Capri 'budgetHuggingFaceUnknown'}elseif($warning){Text-Capri 'budgetWarning'}elseif($null -eq $script:memoryBudget.ram.available -or ($script:memoryBudget.vram.estimate[1] -gt 0 -and $null -eq $script:memoryBudget.vram.available)){Text-Afterglow 'Free memory could not be verified' 'Не удалось проверить свободную память'}else{Text-Afterglow '✓  Enough memory' '✓  Памяти достаточно'}
        $budgetHelp.ForeColor=if($warning){[Drawing.Color]::FromArgb(155,57,20)}elseif($budgetHelp.Text.StartsWith('✓')){[Drawing.Color]::FromArgb(0,248,120)}else{[Drawing.Color]::FromArgb(45,69,77)}
    }finally{$budgetPanel.ResumeLayout($true)}
    if(-not $DeferLayout){Layout-CapriWizard}elseif(-not $script:syncingPage){Layout-CapriMemoryBudget}
}
$budgetRefresh.Add_Click({
    $budgetRefresh.Enabled=$false
    try{
        $script:navigationStorageEstimate=$null
        Update-CapriMemorySnapshot $hardware
        Update-CapriHardwareLabel
        if($script:page -eq 'model'){Update-CapriModelRecommendations;$script:fields.boundModel=Get-SetupModelState}
        Update-CapriMemoryBudgetView -DeferLayout
        Fit-CapriPage
    }
    finally{$budgetRefresh.Enabled=$true}
})
