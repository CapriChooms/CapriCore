# SPDX-License-Identifier: GPL-3.0-only
function Get-CapriComparisonFamilies {
    foreach($family in $modelComparison.families){$family}
    $custom=@($manifest.profiles | Where-Object {$_.id -match '^hf-[a-f0-9]{24}$'})
    if($custom.Count){
        [pscustomobject]@{
            id='imported';name='GGUF';descriptionKey='modelCompare.customUnavailable'
            logo='';models=[string[]]@($custom.id)
        }
    }
}

function Get-CapriComparisonChoiceLabel($Profile,[bool]$Recommended) {
    $entry=$modelComparison.models.PSObject.Properties[$Profile.id]
    $text=if($entry){$entry.Value.size}elseif($Profile.PSObject.Properties['name'] -and $Profile.name){$Profile.name}else{$Profile.model}
    if($Recommended){$text=([string][char]0x2605)+' '+$text}
    return $text
}

function Get-CapriComparisonModelState($Profile) {
    $alias=if($Profile.model -like 'qwen3.5:*'){'capri-'+$Profile.model}else{$Profile.model}
    if($Profile.id -eq $script:currentModelProfile){Text-Capri 'modelCurrent'}
    if($script:installedModelNames.Contains($Profile.model) -or $script:installedModelNames.Contains($alias)){
        Text-Capri 'modelInstalled'
    }
}

function Get-CapriComparisonValues($Profile) {
    $entry=$modelComparison.models.PSObject.Properties[$Profile.id]
    $estimate=$memoryEstimates.models.PSObject.Properties[$Profile.id]
    $status=@(Get-CapriComparisonModelState $Profile)
    if($Profile.PSObject.Properties['experimental'] -and $Profile.experimental){$status+='BETA'}
    if($Profile.id -in $script:modelRecommendedIds){$status+=(Text-Capri 'modelRecommended')}
    $unknown=Text-Capri 'unknown'
    if(-not $entry -or -not $estimate){
        return [string[]]@((Text-Capri 'modelCompare.customUnavailable'),$unknown,$unknown,$unknown,
            $unknown,$unknown,$unknown,$unknown,$Profile.model,$unknown,($status -join ' / '))
    }
    $entry=$entry.Value
    $memory=$estimate.Value
    $device=Get-CapriEffectiveLanguageDevice
    $onGpu=$hardware.vramGiB -gt 0 -and $device -ne 'cpu'
    $ram=if($onGpu){Format-CapriMemoryRange $memory.hostRam}else{Format-CapriMemoryRange $memory.cpuRam}
    $vram=if($onGpu){Format-CapriMemoryRange $memory.vram}else{'0 GiB'}
    $size=$storageCatalog.models.PSObject.Properties[$Profile.model]
    $disk=if($size){Format-CapriGiB $size.Value}else{$unknown}
    $plan=Get-CapriMemoryBudget @{
        profile=$Profile.id;downloadModels=$true;languageDevice=$device;conversationLanguage=$options.conversationLanguage
        recognition=$false;router=$false;voiceMode='off'
    } $hardware $memoryEstimates
    $required=Get-CapriRequiredRam $Profile $hardware $memoryEstimates $device
    $fit=if(-not $hardware.ramGiB){'fitUnknown'}
        elseif(-not (Test-CapriProfileRam $hardware.ramGiB $required) -or $plan.ram.exceedsAvailable){'fitTight'}
        elseif($null -eq $hardware.availableRamGiB -or ($onGpu -and $null -eq $hardware.availableVramGiB)){'fitUnknown'}
        else{'fitOk'}
    $parameters=if($entry.PSObject.Properties['parametersKey']){Text-Capri $entry.parametersKey}
        elseif($entry.PSObject.Properties['parameters']){$entry.parameters}
        else{$entry.size}
    return [string[]]@(
        (Text-Capri $entry.purposeKey),(Text-Capri $entry.qualityKey),
        $ram,$vram,(Text-Capri $entry.speedKey),(Text-Capri ('modelCompare.'+$fit)),$disk,
        (Text-Capri $entry.inputKey),$entry.name,$parameters,($status -join ' / ')
    )
}

function Update-CapriComparisonColumn([int]$Column) {
    $family=$script:modelComparisonFamilies[$Column]
    $id=$family.models[$script:fields.modelComparison.GetVariant($Column)]
    $values=$script:fields.modelValues
    if(-not $values.ContainsKey($id)){
        $values[$id]=[string[]](Get-CapriComparisonValues $script:modelComparisonProfiles[$id])
    }
    $script:fields.modelComparison.SetColumn($Column,$values[$id],
        ($id -eq $options.profile),($id -in $script:modelRecommendedIds))
}

function Get-CapriModelSuggestions {
    Get-CapriRecommendedLanguageProfiles $options.conversationLanguage $modelBenchmark $manifest.profiles $hardware $memoryEstimates $catalog (Get-CapriEffectiveLanguageDevice)
}

# Also used when going directly from Character to Review without visiting Model.
function Sync-CapriRecommendedProfile($Recommended) {
    if($script:modelSelectionExplicit -or $script:currentModelProfile -or
       $options.inferenceMode -ne 'local' -or $options.modelSource -ne 'catalog'){return}
    if(-not $PSBoundParameters.ContainsKey('Recommended')){$Recommended=@(Get-CapriModelSuggestions)}
    if($Recommended.Count){$options.profile=$Recommended[0].id}
}

function Update-CapriModelRecommendations {
    if($script:page -ne 'model' -or -not $script:fields.ContainsKey('modelComparison')){return}
    $recommended=@(Get-CapriModelSuggestions)
    Sync-CapriRecommendedProfile $recommended
    $script:fields.modelValues=@{}
    $script:fields.pickerItems=@{}
    $script:modelRecommendedIds=@($recommended | ForEach-Object {$_.id})
    $label=$script:fields.modelRecommendations
    $label.Text=if($recommended.Count){(Text-Capri 'modelRecommended')+': '+$recommended[0].model+[char]10+(Text-Capri 'survey.recommendation')}else{''}
    $label.Visible=$recommended.Count -gt 0 -and $null -ne $script:fields['comparisonDialog']
    $table=$script:fields.modelComparison
    for($column=0;$column -lt $script:modelComparisonFamilies.Count;$column++){
        $family=$script:modelComparisonFamilies[$column]
        $preferred=$script:modelComparisonVariants[$family.id]
        if($options.profile -in $family.models){$preferred=$options.profile}
        if($preferred -notin $family.models){$preferred=$script:modelRecommendedIds | Where-Object {$_ -in $family.models} | Select-Object -First 1}
        if($preferred -notin $family.models){
            $preferred=if($family.id -eq 'qwen' -and 'balanced' -in $family.models){'balanced'}
                elseif($family.id -eq 'liquid' -and 'lfm3-1.7b' -in $family.models){'lfm3-1.7b'}
                else{$family.models[0]}
        }
        $items=[string[]]@($family.models | ForEach-Object {
            Get-CapriComparisonChoiceLabel $script:modelComparisonProfiles[$_] ($_ -in $script:modelRecommendedIds)
        })
        # Build every company menu during warmup, independently of the visible mode.
        $script:fields.pickerItems[$family.id]=[string[]]@(foreach($id in $family.models){
            $entry=$modelComparison.models.PSObject.Properties[$id]
            $name=if($entry){$entry.Value.name}else{Get-CapriComparisonChoiceLabel $script:modelComparisonProfiles[$id] $false}
            if($id -in $script:modelRecommendedIds){$name+='  '+[char]0x2605}
            $name
        })
        $selectedIndex=[Array]::IndexOf($family.models,$preferred)
        $selector=$table.GetSelector($column)
        $variantsChanged=$selector.Items.Count -ne $items.Length -or $selector.SelectedIndex -ne $selectedIndex
        if(-not $variantsChanged){
            for($i=0;$i -lt $items.Length;$i++){
                if($selector.Items[$i] -cne $items[$i]){$variantsChanged=$true;break}
            }
        }
        if($variantsChanged){$table.SetVariants($column,$items,$selectedIndex)}
        Update-CapriComparisonColumn $column
    }
    Sync-AfterglowPicker
}

function Select-CapriComparisonVariant($Table,[bool]$Choose) {
    if($script:page -ne 'model' -or $script:syncingPage -or $Table -ne $script:fields.modelComparison){return}
    $column=$Table.EventColumn
    $family=$script:modelComparisonFamilies[$column]
    $index=$Table.GetVariant($column)
    if($index -lt 0){return}
    $id=$family.models[$index]
    $script:modelComparisonVariants[$family.id]=$id
    if($Choose -or $options.profile -in $family.models){
        $previous=$script:fields.modelColumn
        $options.profile=$id
        $script:modelSelectionExplicit=$true
        if($previous -ne $column){Update-CapriComparisonColumn $previous}
        Update-CapriComparisonColumn $column
        Sync-AfterglowPicker
        $script:fields.boundModel=Get-SetupModelState
        Update-CapriMemoryBudgetView -DeferLayout
        Update-AfterglowModelLayout
    }else{
        Update-CapriComparisonColumn $column
    }
    if($script:fields['comparisonDialog']){
        if($Choose){$script:fields.comparisonDialog.DialogResult='OK'}
        else{Layout-AfterglowComparison}
    }
}

function Set-CapriModelComparisonFamilies($Table) {
    $script:modelComparisonFamilies=@(Get-CapriComparisonFamilies)
    $familyKey=$script:modelComparisonFamilies.id -join '|'
    if($Table.CachedLayout.FamilyKey -ceq $familyKey){return}
    $Table.Initialize(
        [string[]]@($script:modelComparisonFamilies.name),
        [string[]]@($script:modelComparisonFamilies | ForEach-Object {Text-Capri $_.descriptionKey}),
        [string[]]@($script:modelComparisonFamilies | ForEach-Object {
            if($_.logo){Join-Path $sourceRoot $_.logo}else{''}
        }),$script:modelComparisonRows,
        (Text-Capri 'modelCompare.select'),(Text-Capri 'modelCompare.selected'),$script:displayDpi,$Table.CachedLayout.Rtl
    )
    $Table.CachedLayout.FamilyKey=$familyKey
}

function Sync-CapriModelComparison {
    $table=$script:fields.modelComparison
    Set-CapriModelComparisonFamilies $table
    $script:modelComparisonProfiles=@{}
    foreach($profile in $manifest.profiles){$script:modelComparisonProfiles[$profile.id]=$profile}
    Update-CapriHardwareLabel
    Update-CapriModelRecommendations
}

function Add-CapriModelComparison([bool]$Rtl) {
    $script:modelComparisonRows=[string[]]@(
        'bestFor','quality','ram','vram','speed','fit','disk','inputs','model','parameters','status' |
            ForEach-Object {Text-Capri ('modelCompare.'+$_)}
    )
    # Keep one table per cached page. The comparison dialog borrows it while
    # open, so a change of variant stays in sync with the compact chooser.
    $script:fields.modelRecommendations=New-Object Capri.Setup.Cyberpunk.Label
    $script:fields.modelRecommendations.Visible=$false
    $body.Controls.Add($script:fields.modelRecommendations)
    $table=New-Object Capri.Setup.Cyberpunk.ModelComparisonTable
    $table.Name='model-comparison-table'
    $table.AccessibleName=Text-Capri 'modelCompare.model'
    $table | Add-Member -NotePropertyName CachedLayout -NotePropertyValue @{FamilyKey='';Rtl=$Rtl}
    Set-CapriModelComparisonFamilies $table
    $table.Visible=$false
    Set-CapriBounds $table 0 0 1 1
    $table.Anchor='Top,Left'
    $body.Controls.Add($table)
    $script:fields.modelComparison=$table
    $script:fields.storageEstimate=Add-CapriLabel '' 0 1
    $script:fields.storageEstimate.Visible=$false
    $table.add_VariantChanged({param($sender,$eventArgs) Select-CapriComparisonVariant $sender $false})
    $table.add_ChoiceMade({param($sender,$eventArgs) Select-CapriComparisonVariant $sender $true})
}
