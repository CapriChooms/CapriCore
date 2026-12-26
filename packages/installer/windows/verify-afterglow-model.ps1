# SPDX-License-Identifier: GPL-3.0-only
# Run on the live model page under wizard.ps1 -VerificationDirectory. Use
# real CheckedChanged/SelectedIndexChanged events, including page resync.
function Assert-AfterglowModeCache {
    $f=$script:fields
    $handles=@{}
    foreach($key in @('local','api','huggingface')){
        $card=$f.modelCards[$key]
        if(-not $card.IsHandleCreated -or $card.Width -le 0 -or $card.Height -le 0){
            throw "Model card was not warmed up: $key"
        }
        $handles[$key]=$card.Handle
    }
    if(-not $f.apiDiagram.IsHandleCreated -or $f.apiDiagram.Height -ne $f.apiDiagram.GetHeight($f.apiDiagram.Width)){
        throw 'Provider diagram was not measured before the API tab opened.'
    }
    $storage=$script:navigationStorageEstimate
    $comparison=$f.modelValues
    $previews=$f.budgetCache
    $measurements=@()
    foreach($key in @('api','huggingface','local','api','huggingface','local')){
        $clock=[Diagnostics.Stopwatch]::StartNew()
        $f[$key].PerformClick()
        $handlerMs=$clock.Elapsed.TotalMilliseconds
        $form.Update()
        $paintMs=$clock.Elapsed.TotalMilliseconds
        $measurements+=@{mode=$key;handlerMs=[Math]::Round($handlerMs,1);paintMs=[Math]::Round($paintMs,1)}
        $card=$f.modelCards[$key]
        if($card.Handle -ne $handles[$key] -or -not $card.Visible -or $card.Top -lt $f.modelModes.Bottom -or
           @($f.modelCards.Values | Where-Object {$_.Visible}).Count -ne 1 -or $body.HorizontalScroll.Visible){
            throw "Model tab changed its handle, overflowed or left the old view visible: $key"
        }
        if($storage -ne $script:navigationStorageEstimate -or $comparison -ne $f.modelValues -or $previews -ne $f.budgetCache){
            throw "Model tab discarded the prepared storage, comparison or memory cache: $key"
        }
        if($measurements.Count -le 3){
            $fresh=Get-CapriStorageEstimate $options $manifest $storageCatalog $rocmVoice $hardware
            if((Format-CapriStorageEstimate $fresh) -ne $f.storageEstimate.Text){throw "Stale disk estimate: $key"}
            if($key -eq 'api'){
                $apiPlan=$options.Clone()
                $apiPlan.profile='minimal'
                $apiPlan.downloadModels=$false
                $apiPlan.router=$true
                $apiPlan.languageDevice=Get-CapriEffectiveLanguageDevice
                $apiMemory=Get-CapriMemoryBudget $apiPlan $hardware $memoryEstimates
                foreach($kind in @('ram','vram')){
                    if(($script:memoryBudget[$kind].estimate -join '|') -ne ($apiMemory[$kind].estimate -join '|')){
                        throw "The API budget still includes the local model in $kind."
                    }
                }
            }
            if($key -ne 'local'){Save-WizardView ('model-'+$key)}
        }
    }
    Write-CapriJson (Join-Path $check ($language+'-model-cache.json')) @{passed=$true;samples=$measurements}
}

function Assert-AfterglowModelSelection {
    $f=$script:fields
    $families=$script:modelComparisonFamilies
    $qwen=[Array]::IndexOf($families.id,'qwen')
    $liquid=[Array]::IndexOf($families.id,'liquid')
    if($qwen -lt 0 -or $liquid -lt 0 -or $f.modelCompanyTabs.Count -ne $families.Count){
        throw 'Model company tabs do not match the catalog.'
    }
    $f.local.Checked=$true
    $f.models.Checked=$true
    Assert-AfterglowModeCache
    $f.modelCompanyTabs[$qwen].Checked=$true
    $f.modelPicker.SelectedIndex=[Array]::IndexOf($families[$qwen].models,'minimal')
    if($options.profile -ne 'minimal' -or -not $f.modelPicker.Visible -or -not $f.compareModels.Visible){
        throw 'The first local model was not selected.'
    }
    $smallRam=$script:memoryBudget.ram.estimate[1]
    $smallDisk=$f.storageEstimate.Text
    $f.modelPicker.SelectedIndex=[Array]::IndexOf($families[$qwen].models,'quality')
    if($options.profile -ne 'quality' -or $smallDisk -eq $f.storageEstimate.Text -or $smallRam -ge $script:memoryBudget.ram.estimate[1]){
        throw 'Model selection did not change disk and memory estimates immediately.'
    }
    $f.modelCompanyTabs[$liquid].Checked=$true
    $f.modelPicker.SelectedIndex=[Array]::IndexOf($families[$liquid].models,'lfm3-vl-2b')
    if($options.profile -ne 'lfm3-vl-2b' -or $f.modelComparison.GetVariant($liquid) -ne $f.modelPicker.SelectedIndex){
        throw 'Changing companies did not synchronize the model comparison.'
    }
    $f.modelCompanyTabs[$qwen].Checked=$true
    if($options.profile -ne 'quality'){throw 'A company tab forgot the previously selected variant.'}
    $f.modelComparison.SelectVariant($liquid,[Array]::IndexOf($families[$liquid].models,'lfm3-1.7b-qad'))
    if($options.profile -ne 'quality'){throw 'Previewing another column silently switched the selected model.'}
    $f.modelComparison.Choose($liquid)
    if($options.profile -ne 'lfm3-1.7b-qad' -or -not $f.modelCompanyTabs[$liquid].Checked -or
       $f.modelPicker.SelectedIndex -ne $f.modelComparison.GetVariant($liquid)){
        throw 'Comparison selection did not update the company and model.'
    }
    $f.languageDevice.SelectedIndex=$f.languageDevice.Items.Count-1
    if($options.languageDevice -ne 'cpu' -or $script:memoryBudget.mode -ne 'cpu'){
        throw 'Selecting CPU did not update the memory plan.'
    }
    $modelStorage=$f.storageEstimate.Text
    $f.models.Checked=$false
    if($options.downloadModels -or $f.storageEstimate.Text -eq $modelStorage){
        throw 'Deferring model download did not update the disk estimate.'
    }
    $f.api.Checked=$true
    if($options.inferenceMode -ne 'api' -or $f.languageDevice.Enabled -or $f.models.Enabled -or $f.modelPicker.Visible){
        throw 'API mode kept the local model options.'
    }
    $apiDisk=$f.storageEstimate.Text
    $f.huggingface.Checked=$true
    if($options.inferenceMode -ne 'local' -or $options.modelSource -ne 'huggingface' -or $f.models.Enabled -or
       -not $f.languageDevice.Enabled -or $f.storageEstimate.Text -ne $apiDisk -or $script:memoryBudget.mode -ne 'unknown'){
        throw 'Choose later did not keep local inference with an unknown model size.'
    }
    $f.local.Checked=$true
    Save-CapriPage
    Sync-AfterglowModel
    if($options.modelSource -ne 'catalog' -or $options.profile -ne 'lfm3-1.7b-qad' -or $f.models.Checked){
        throw 'Local model choice did not survive a mode change.'
    }
    $f.languageDevice.SelectedIndex=$f.languageDevice.Items.Count-2
    $f.models.Checked=$true
    $f.modelCompanyTabs[$qwen].Checked=$true
    $f.modelPicker.SelectedIndex=[Array]::IndexOf($families[$qwen].models,'minimal')
    Save-CapriPage
    if($options.languageDevice -ne 'auto' -or -not $options.downloadModels -or $options.profile -ne 'minimal'){
        throw 'Could not restore a low-memory local setup.'
    }
}
Assert-AfterglowModelSelection

