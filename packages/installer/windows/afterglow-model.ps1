# SPDX-License-Identifier: GPL-3.0-only
function Get-AfterglowComparisonLabel {
    $labels=@{
        en='Compare models';ru='Сравнить модели';de='Modelle vergleichen';fr='Comparer les modèles'
        es='Comparar modelos';it='Confronta modelli';pt='Comparar modelos';'pt-BR'='Comparar modelos'
        nl='Modellen vergelijken';pl='Porównaj modele';uk='Порівняти моделі';cs='Porovnat modely'
        sk='Porovnať modely';bg='Сравни моделите';hr='Usporedi modele';sr='Упореди моделе'
        sl='Primerjaj modele';ro='Compară modelele';hu='Modellek összehasonlítása';el='Σύγκριση μοντέλων'
        da='Sammenlign modeller';no='Sammenlign modeller';sv='Jämför modeller';fi='Vertaa malleja'
        et='Võrdle mudeleid';lv='Salīdzināt modeļus';lt='Palyginti modelius';is='Bera saman líkön'
        ca='Compara models';ar='مقارنة النماذج';he='השוואת מודלים';fa='مقایسه مدل‌ها';ur='ماڈلز کا موازنہ'
        hi='मॉडल की तुलना करें';bn='মডেল তুলনা করুন';ta='மாதிரிகளை ஒப்பிடு';te='మోడళ్లను పోల్చండి'
        mr='मॉडेलची तुलना करा';gu='મૉડલની તુલના કરો';pa='ਮਾਡਲਾਂ ਦੀ ਤੁਲਨਾ ਕਰੋ';zh='比较模型'
        ja='モデルを比較';ko='모델 비교';vi='So sánh mô hình';th='เปรียบเทียบโมเดล';id='Bandingkan model'
        ms='Bandingkan model';tl='Ihambing ang mga modelo';tr='Modelleri karşılaştır';sw='Linganisha modeli';af='Vergelyk modelle'
    }
    if($labels[$installerLanguage]){return $labels[$installerLanguage]}
    return $labels.en
}

# The compact selector and comparison dialog share the catalog's actual profile IDs.
function New-AfterglowModelTab($Parent,[string]$Name,[string]$Caption,[string]$Symbol=''){
    $tab=New-Object Capri.Setup.Cyberpunk.ModelTab
    $tab.Name=$Name
    $tab.Symbol=$Symbol
    $tab.Text=$Caption
    $tab.Font=New-CapriFont $(if($Name -like 'model-company-*'){10}else{10.5}) 'Bold'
    $Parent.Controls.Add($tab)
    return $tab
}

function New-AfterglowModelInfoCard([string]$Mode) {
    $panel=New-Object Capri.Setup.Cyberpunk.ModelCard
    $panel.Name='model-'+$Mode
    $panel.Visible=$false
    $body.Controls.Add($panel)
    $caption=New-SetupCaption $panel
    $caption.Font=New-CapriFont 10 'Bold'
    $caption.ForeColor=[Drawing.Color]::FromArgb(109,235,224)
    if($Mode -eq 'api'){
        $caption.Text=Text-Afterglow 'CapriCore sends your prompts to the provider you choose' 'CapriCore отправляет запросы выбранному провайдеру' (Text-Capri 'inferenceApi')
        $diagram=New-Object Capri.Setup.Cyberpunk.ApiDiagram
        $diagram.Language=$installerLanguage
        $panel.Controls.Add($diagram)
        $script:fields.apiDiagram=$diagram
        $help=Text-Afterglow 'After setup, open Settings → API connections. Choose a provider and a model, then enter an API key if required.' 'После установки откройте «Настройки → Подключения API». Выберите провайдера и модель. Если нужен ключ API, введите его там же.' (Text-Capri 'info.api')
    }else{
        $caption.Text=Text-Afterglow 'Choose your local model on first launch' 'Выбор локальной модели при первом запуске' (Text-Capri 'inferenceHuggingFace')
        $help=Text-Afterglow 'Setup installs CapriCore now. When you open it, pick a compatible model from Hugging Face. You can check its size before downloading it.' 'Сейчас установится CapriCore. При первом запуске выберите совместимую модель в библиотеке Hugging Face. Перед скачиванием вы увидите размер модели.' (Text-Capri 'inferenceHuggingFaceSetup')
    }
    $panel.AccessibleName=$caption.Text
    $note=New-SetupCaption $panel $help
    $note.ForeColor=[Drawing.Color]::FromArgb(176,193,206)
    return $panel
}

function Build-AfterglowModel {
    [Capri.Setup.Cyberpunk.ModelBrands]::Load($PSScriptRoot)
    $f=$script:fields
    $modes=New-Object Capri.Setup.Cyberpunk.ModelCard
    $modes.Name='model-modes'
    $modes.AccessibleName=Survey-Capri 'device' 'survey.hardware'
    $body.Controls.Add($modes)
    $f.modelModes=$modes
    foreach($mode in @('local','api','huggingface')){
        $caption=if($installerLanguage -in @('en','ru')){
            switch($mode){
                'local'{Text-Afterglow 'On this PC' 'На этом ПК'}
                'api'{Text-Afterglow 'Online API' 'Онлайн API'}
                'huggingface'{Text-Afterglow 'Choose later' 'Выбрать позже'}
            }
        }else{Text-Capri ('survey.'+$(if($mode -eq 'huggingface'){'huggingFace'}else{$mode}))}
        $tab=New-AfterglowModelTab $modes ('survey-answer-'+$mode) $caption $mode
        $tab.AccessibleDescription=Text-Capri ('info.'+$mode)
        $script:infoTips.SetToolTip($tab,$tab.AccessibleDescription)
        $tab.Add_CheckedChanged({param($sender) if($sender.Checked){Update-AfterglowModel -ModeOnly}})
        $f[$mode]=$tab
    }
    $card=New-Object Capri.Setup.Cyberpunk.ModelCard
    $card.Name='model-card'
    $card.AccessibleName=Survey-Capri 'modelLabel' 'modelCompare.model'
    $body.Controls.Add($card)
    $f.modelCard=$card
    $f.modelCards=@{
        local=$card
        api=(New-AfterglowModelInfoCard 'api')
        huggingface=(New-AfterglowModelInfoCard 'huggingface')
    }

    foreach($key in @('modelCaption','modelPurpose','modelSpecs')){
        $label=New-Object Capri.Setup.Cyberpunk.Label
        $label.UseMnemonic=$false
        $label.TextAlign='MiddleLeft'
        $label.ForeColor=[Drawing.Color]::FromArgb(176,193,206)
        $card.Controls.Add($label)
        $f[$key]=$label
    }
    $f.modelCaption.Font=New-CapriFont 9.5 'Bold'
    $f.modelCaption.ForeColor=[Drawing.Color]::FromArgb(109,235,224)
    $f.modelSpecs.Font=New-CapriFont 9.5
    $compare=New-Object Windows.Forms.LinkLabel
    $compare.Name='model-compare'
    $compare.Text=(Get-AfterglowComparisonLabel)+' ↗'
    $compare.LinkColor=$f.modelCaption.ForeColor
    $compare.ActiveLinkColor=[Drawing.Color]::FromArgb(111,250,161)
    $compare.LinkBehavior='HoverUnderline'
    $compare.Font=New-CapriFont 10 'Bold'
    $compare.TextAlign='MiddleRight'
    $compare.BackColor=[Drawing.Color]::Transparent
    $compare.Add_LinkClicked({Show-AfterglowComparison})
    $card.Controls.Add($compare)
    $f.compareModels=$compare
    $help=@('modelCompare.note','modelCompare.fitHelp','modelCompare.speedNote' | ForEach-Object {Text-Capri $_}) -join ([Environment]::NewLine+[Environment]::NewLine)
    $f.modelInfo=New-CapriInfoButton 'profile' $help
    $card.Controls.Add($f.modelInfo)
    $f.modelCompanyTabs=@()
    $picker=New-Object Capri.Setup.Cyberpunk.ComboBox
    $picker.Name='model-picker'
    $picker.DropDownStyle='DropDownList'
    $picker.IntegralHeight=$false
    $picker.MaxDropDownItems=12
    $picker.Font=New-CapriFont 14 'Bold'
    $picker.AccessibleName=$card.AccessibleName
    $picker.TabIndex=10
    $picker.Add_SelectedIndexChanged({
        param($sender)
        if($script:syncingPage -or $script:fields['syncingModel'] -or $sender.SelectedIndex -lt 0){return}
        $script:fields.modelComparison.SelectVariant($script:fields.modelColumn,$sender.SelectedIndex)
    })
    $card.Controls.Add($picker)
    $f.modelPicker=$picker

    $f.deviceLabel=Add-CapriLabel (Survey-Capri 'deviceLabel' 'modelCompare.deviceStage') 0 30
    if($installerLanguage -in @('ru','en')){
        $f.deviceLabel.Text=Text-Afterglow 'Model acceleration' 'Ускорение модели'
    }
    $f.deviceLabel.Anchor='Top,Left'
    $f.deviceLabel.TextAlign='MiddleLeft'
    $device=Add-CapriCombo 'languageDevice' 0 @(Get-CapriDeviceChoices) $options.languageDevice
    $device.AccessibleName=$f.deviceLabel.Text
    $device.FormattingEnabled=$true
    $device.Add_Format({param($sender,$eventArgs) $eventArgs.Value=([string]$eventArgs.ListItem -split ' \| ',2)[-1]})
    $device.Add_SelectedIndexChanged({param($sender) if($sender.SelectedIndex -ge 0){Update-AfterglowModel}})
    $f.deviceInfo=Add-CapriInfo 'languageDevice' 0 0 (Survey-Capri 'deviceHelp' 'info.hardware')
    $f.deviceRow=New-Object Windows.Forms.Panel
    $body.Controls.Add($f.deviceRow)
    $f.deviceRow.Controls.AddRange([Windows.Forms.Control[]]@($f.deviceLabel,$device,$f.deviceInfo))
    $download=Add-CapriCheck 'models' 0 $false
    $download.Left=0
    $download.Add_CheckedChanged({Update-AfterglowModel -DownloadOnly})
    $f.downloadInfo=Add-CapriInfo 'models' 0 0
    Add-CapriModelComparison ($form.RightToLeft -eq 'Yes')
}

function Save-AfterglowModel {
    $f=$script:fields
    $options.inferenceMode=if($f.api.Checked){'api'}else{'local'}
    $options.modelSource=if($f.huggingface.Checked){'huggingface'}else{'catalog'}
    if($options.inferenceMode -eq 'local'){
        $device=Selected-Capri 'languageDevice'
        $options.languageDevice=if($device -eq 'keep'){''}else{$device}
    }
    # Keep the user's local download preference when briefly switching modes.
    if($f.local.Checked -and $f.models.Enabled){$options.downloadModels=$f.models.Checked}
}

function Set-AfterglowModelMode {
    $f=$script:fields
    foreach($mode in $f.modelCards.Keys){$f.modelCards[$mode].Visible=$f[$mode].Checked}
    $f.deviceRow.Visible=$f.languageDevice.Enabled=-not $f.api.Checked
    $f.models.Visible=$f.models.Enabled=$f.downloadInfo.Visible=$f.local.Checked
}

function Update-AfterglowModel([switch]$ModeOnly,[switch]$DownloadOnly) {
    $f=$script:fields
    if($script:syncingPage -or $f['syncingModel'] -or $script:page -ne 'model'){return}
    Save-AfterglowModel
    if($ModeOnly){
        # All three native cards are ready. Mode changes do not affect the
        # comparison or hardware, so swap cards without rebuilding the catalog.
        $body.SuspendLayout()
        try{
            $body.AutoScrollPosition=[Drawing.Point]::Empty
            Set-AfterglowModelMode
            Set-AfterglowModelBounds
        }finally{$body.ResumeLayout($true)}
    }elseif(-not $DownloadOnly){
        Sync-AfterglowModel
        Update-AfterglowModelLayout
    }
    $f.boundModel=Get-SetupModelState
    Update-CapriMemoryBudgetView -DeferLayout
}

function Get-SetupModelState {
    return @($options.target,$options.repair,$options.languageDevice,$options.inferenceMode,$options.modelSource,
        $options.profile,$options.downloadModels,$options.conversationLanguage,$script:modelSelectionExplicit,
        $hardware.ramGiB,$hardware.vramGiB,$hardware.availableRamGiB,$hardware.availableVramGiB) -join '|'
}

function Sync-AfterglowModel {
    $f=$script:fields
    if($f['boundModel'] -ceq (Get-SetupModelState)){return}
    $f.syncingModel=$true
    try{
        $mode=if($options.inferenceMode -eq 'api'){'api'}elseif($options.modelSource -eq 'huggingface'){'huggingface'}else{'local'}
        $f[$mode].Checked=$true
        $device=if($options.languageDevice){$options.languageDevice}elseif($options.repair){'keep'}else{'auto'}
        Set-CapriPageCombo $f.languageDevice $device @(Get-CapriDeviceChoices)
        Set-AfterglowModelMode
        $f.models.Checked=$options.downloadModels
        Sync-CapriModelComparison
        $f.boundModel=Get-SetupModelState
    }finally{$f.syncingModel=$false}
}

function Sync-AfterglowPicker {
    $f=$script:fields
    $wasSyncing=$f['syncingModel']
    $f.syncingModel=$true
    try{
        # Repair can discover additional GGUF models when the target folder changes.
        $families=$script:modelComparisonFamilies
        $familyKey=$families.id -join '|'
        if($familyKey -ne $f['modelFamilyKey']){
            foreach($tab in $f.modelCompanyTabs){$tab.Dispose()}
            $companies=@{qwen='Alibaba';mistral='Mistral AI';gemma='Google';liquid='Liquid AI'}
            $f.modelCompanyTabs=@(for($i=0;$i -lt $families.Count;$i++){
                $family=$families[$i]
                $company=if($companies[$family.id]){$companies[$family.id]}else{$family.name}
                $tab=New-AfterglowModelTab $f.modelCard ('model-company-'+$family.id) $company $family.id
                $tab.TabIndex=2+$i
                $tab.Tag=$i
                $tab.AccessibleDescription=Text-Capri $family.descriptionKey
                $script:infoTips.SetToolTip($tab,$family.name+' · '+$tab.AccessibleDescription)
                $tab.Add_CheckedChanged({
                    param($sender)
                    if($script:syncingPage -or $script:fields['syncingModel'] -or -not $sender.Checked){return}
                    $script:fields.modelComparison.Choose($sender.Tag)
                })
                $tab
            })
            $f.modelFamilyKey=$familyKey
        }
        $col=0
        while($col -lt $families.Count -and $options.profile -notin $families[$col].models){$col++}
        if($col -eq $families.Count){
            $col=0
            $options.profile=$families[0].models[$f.modelComparison.GetVariant(0)]
        }
        $f.modelColumn=$col
        $f.modelCompanyTabs[$col].Checked=$true
        $family=$families[$col]
        $items=$f.pickerItems[$family.id]
        $picker=$f.modelPicker
        $index=[Array]::IndexOf($family.models,$options.profile)
        if(($items -join '|') -cne (@($picker.Items) -join '|')){
            $picker.BeginUpdate()
            try{$picker.Items.Clear();$picker.Items.AddRange($items)}finally{$picker.EndUpdate()}
        }
        $picker.SelectedIndex=$index
        $table=$f.modelComparison
        $status=$table.GetCellText($col,10)
        $f.modelCaption.Text=if($status){$status.ToUpperInvariant()}else{$family.name}
        $f.modelPurpose.Text=$table.GetCellText($col,0)
        $f.modelSpecs.Text=if($family.id -eq 'imported'){$table.GetCellText($col,8)}
            else{@($table.GetCellText($col,7),$table.GetCellText($col,6),'32K') -join '    ·    '}
    }finally{$f.syncingModel=$wasSyncing}
}

function Measure-AfterglowModelText($Control,[int]$Width,[int]$Minimum) {
    $flags=[Windows.Forms.TextFormatFlags]'WordBreak,NoPrefix'
    $size=[Drawing.Size]::new([Math]::Max(1,$Width),10000)
    $height=[Windows.Forms.TextRenderer]::MeasureText($Control.Text,$Control.Font,$size,$flags).Height
    return [Math]::Max((D $Minimum),($height+(D 4)))
}

function Layout-AfterglowModel([switch]$ReserveScroll) {
    $f=$script:fields
    $width=[Math]::Max(1,$body.ClientSize.Width)
    if($ReserveScroll){$width=[Math]::Min($width,($body.Width-[Windows.Forms.SystemInformation]::VerticalScrollBarWidth))}
    $scroll=$body.AutoScrollPosition
    $pad=D 5
    $modes=@($f.local,$f.api,$f.huggingface)
    $step=($width-2*$pad)/3
    $modeHeight=D 43
    foreach($tab in $modes){
        $modeHeight=[Math]::Max($modeHeight,(Measure-AfterglowModelText $tab ($step-(D 42)) 43))
    }
    $top=$modeHeight+2*$pad
    $f.modelModes.SetBounds($scroll.X,$scroll.Y,$width,$top)
    for($i=0;$i -lt 3;$i++){$modes[$i].SetBounds(($pad+$i*$step),$pad,($step-(D 2)),$modeHeight)}
    $top+=D 14
    $inset=D 16
    $inner=[Math]::Max(1,($width-2*$inset))
    # All three cards share a fixed origin. Measure static API and Hub text
    # once per viewport, even if the restored mode is local (and vice versa).
    foreach($card in @($f.modelCards.api,$f.modelCards.huggingface)){
        $y=D 10
        foreach($item in $card.Controls){
            $h=if($item -eq $f.apiDiagram){$item.GetHeight($inner)}else{Measure-AfterglowModelText $item $inner 24}
            $item.SetBounds($inset,$y,$inner,$h)
            $y+=$h+(D 7)
        }
        $card.SetBounds($scroll.X,($top+$scroll.Y),$width,($y+(D 5)))
    }
    $labelWidth=[int]($width*0.37)
    if($width -lt (D 445)){$labelWidth=$width}
    $h=Measure-AfterglowModelText $f.deviceLabel $labelWidth 32
    $f.deviceLabel.SetBounds(0,0,$labelWidth,$h)
    $x=$labelWidth+(D 8)
    $y=0
    if($labelWidth -eq $width){$y=$h;$x=0;$h=D 32}
    $h=[Math]::Max($h,$f.languageDevice.Height)
    $f.languageDevice.SetBounds($x,($y+($h-$f.languageDevice.Height)/2),($width-$x-(D 33)),$h)
    $f.deviceInfo.SetBounds(($width-(D 26)),($y+($h-(D 26))/2),(D 26),(D 26))
    $f.deviceRow.Size=[Drawing.Size]::new($width,($y+$h))
    $f.models.Size=[Drawing.Size]::new(($width-(D 33)),(Measure-AfterglowModelText $f.models ($width-(D 68)) 31))
    Layout-AfterglowLocalCard
    $maxBottom=[Math]::Max($f.modelCards.api.Bottom,($f.modelCards.huggingface.Bottom+$f.deviceRow.Height+(D 14)))
    $maxBottom=[Math]::Max($maxBottom,($f.modelCard.Bottom+$f.deviceRow.Height+$f.models.Height+(D 24)))
    if(-not $ReserveScroll -and ($maxBottom-$scroll.Y+(D 6)) -gt $body.ClientSize.Height){
        # Reserve the same gutter on all tabs so toggling a scrollbar can
        # never force a second layout or create a horizontal scrollbar.
        Layout-AfterglowModel -ReserveScroll
        return
    }
    Set-AfterglowModelBounds
}

function Layout-AfterglowLocalCard {
    $f=$script:fields
    $width=$f.modelModes.Width
    $inset=D 16
    $inner=[Math]::Max(1,($width-2*$inset))
    $y=D 10
    $link=$f.compareModels
    $linkWidth=[Math]::Min([int]($inner*0.52),([Windows.Forms.TextRenderer]::MeasureText($link.Text,$link.Font).Width+(D 10)))
    $caption=$inner-$linkWidth-(D 42)
    $h=[Math]::Max((Measure-AfterglowModelText $link $linkWidth 28),(Measure-AfterglowModelText $f.modelCaption $caption 28))
    $f.modelInfo.SetBounds(($inset+$caption),(($h-(D 26))/2+$y),(D 26),(D 26))
    $link.SetBounds(($width-$inset-$linkWidth),$y,$linkWidth,$h)
    $f.modelCaption.SetBounds($inset,$y,$caption,$h)
    $y+=$h+(D 6)
    $tabs=$f.modelCompanyTabs
    $columns=[Math]::Min($tabs.Count,[Math]::Max(1,[int][Math]::Floor($inner/(D 115))))
    $step=($inner+(D 3))/$columns
    $tabHeight=D 31
    foreach($tab in $tabs){$tabHeight=[Math]::Max($tabHeight,(Measure-AfterglowModelText $tab ($step-(D 41)) 31))}
    for($i=0;$i -lt $tabs.Count;$i++){
        $tabs[$i].SetBounds(($inset+($i%$columns)*$step),$y,($step-(D 3)),$tabHeight)
        if(($i+1)%$columns -eq 0 -or $i -eq $tabs.Count-1){$y+=$tabHeight+(D 3)}
    }
    $y+=D 6
    $f.modelPicker.SetBounds($inset,$y,$inner,(D 34))
    $y=$f.modelPicker.Bottom+(D 7)
    foreach($label in @($f.modelPurpose,$f.modelSpecs)){
        $h=Measure-AfterglowModelText $label $inner 22
        $label.SetBounds($inset,$y,$inner,$h)
        $y+=$h+(D 3)
    }
    $f.modelCard.SetBounds($f.modelModes.Left,($f.modelModes.Bottom+(D 14)),$width,($y+(D 10)))
}

function Set-AfterglowModelBounds {
    $f=$script:fields
    $card=if($f.api.Checked){$f.modelCards.api}elseif($f.huggingface.Checked){$f.modelCards.huggingface}else{$f.modelCard}
    $card.Top=$f.modelModes.Bottom+(D 14)
    $bottom=$card.Bottom
    if(-not $f.api.Checked){
        $f.deviceRow.Top=$bottom+(D 14)
        $bottom=$f.deviceRow.Bottom
    }
    if($f.local.Checked){
        $f.models.Top=$bottom+(D 10)
        $f.downloadInfo.Location=[Drawing.Point]::new(($card.Width-(D 26)),($f.models.Top+($f.models.Height-(D 26))/2))
        $bottom=$f.models.Bottom
    }
    $height=$bottom-$body.AutoScrollPosition.Y+(D 6)
    if($height -le $body.ClientSize.Height){$height=0}
    if($body.AutoScrollMinSize.Height -ne $height){$body.AutoScrollMinSize=[Drawing.Size]::new(0,$height)}
}

function Update-AfterglowModelLayout {
    $body.SuspendLayout()
    try{
        Layout-AfterglowLocalCard
        Set-AfterglowModelBounds
    }finally{$body.ResumeLayout($true)}
    if($body.HorizontalScroll.Visible){Fit-CapriPage}
}

function Show-AfterglowComparison {
    $f=$script:fields
    $dialog=New-Object Windows.Forms.Form
    $f.comparisonDialog=$dialog
    $table=$f.modelComparison
    $note=$f.modelRecommendations
    $storage=$f.storageEstimate
    try{
        $dialog.StartPosition='CenterParent'
        $dialog.ShowInTaskbar=$false
        $dialog.ShowIcon=$false
        $dialog.Text=Get-AfterglowComparisonLabel
        $dialog.Font=$form.Font
        $dialog.RightToLeft=$form.RightToLeft
        $dialog.RightToLeftLayout=$form.RightToLeftLayout
        $dialog.BackColor=$body.BackColor
        $dialog.AutoScaleMode='None'
        $dialog.FormBorderStyle='None'
        $dialog.Padding=[Windows.Forms.Padding]::new(1)
        $dialog.ClientSize=[Drawing.Size]::new([Math]::Max((D 360),($form.ClientSize.Width-(D 96))),[Math]::Max((D 300),($form.ClientSize.Height-(D 108))))
        # Keep the header accessible while the table scrolls on small screens.
        $header=New-Object Windows.Forms.Panel
        $header.Dock='Top'
        $header.Height=D 58
        $title=New-SetupCaption $header $dialog.Text
        $title.Font=New-CapriFont 16 'Bold' 'Bahnschrift'
        Set-CapriBounds $title 20 0 ($dialog.ClientSize.Width/$script:displayScale-84) 58
        [Capri.Setup.Cyberpunk.SetupWindow]::DragFrom($title)
        $close=New-SetupAction $header '×' {$this.FindForm().DialogResult='Cancel'}
        $close.AccessibleName=Text-Capri 'cancel'
        $close.Font=New-CapriFont 18
        Set-CapriBounds $close ($dialog.ClientSize.Width/$script:displayScale-58) 8 42 42
        $dialog.CancelButton=$close
        $content=New-Object Capri.Setup.Cyberpunk.Panel
        $content.AutoScroll=$true
        $content.Dock='Fill'
        $dialog.Controls.AddRange([Windows.Forms.Control[]]@($content,$header))
        $content.Controls.AddRange([Windows.Forms.Control[]]@($note,$table,$storage))
        [Capri.Setup.Cyberpunk.Theme]::AttachWindow($dialog)
        $note.Visible=$script:modelRecommendedIds.Count -gt 0
        $storage.Visible=$true
        $table.Visible=$true
        $content.Add_Resize({Layout-AfterglowComparison})
        Layout-AfterglowComparison
        $null=$dialog.ShowDialog($form)
    }finally{
        $table.CloseDropDowns()
        foreach($control in @($table,$note,$storage)){
            $control.Visible=$false
            $control.SetBounds(0,0,1,1)
            $body.Controls.Add($control)
        }
        $f.Remove('comparisonDialog')
        $dialog.Dispose()
    }
}

function Layout-AfterglowComparison {
    $f=$script:fields
    $dialog=$f.modelComparison.Parent
    $pad=D 18
    $x=$pad+$dialog.AutoScrollPosition.X
    $y=$pad+$dialog.AutoScrollPosition.Y
    $width=[Math]::Max((D 260),($dialog.ClientSize.Width-2*$pad-[Windows.Forms.SystemInformation]::VerticalScrollBarWidth))
    if($script:modelRecommendedIds.Count){
        $h=Measure-AfterglowModelText $f.modelRecommendations $width 42
        $f.modelRecommendations.SetBounds($x,$y,$width,$h)
        $y+=$h+(D 12)
    }
    $h=$f.modelComparison.MeasureHeight($width)
    $f.modelComparison.SetBounds($x,$y,$width,$h)
    $y+=$h+(D 12)
    $h=Measure-AfterglowModelText $f.storageEstimate $width 42
    $f.storageEstimate.SetBounds($x,$y,$width,$h)
}

