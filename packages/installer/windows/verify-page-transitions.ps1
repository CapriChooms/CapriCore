# SPDX-License-Identifier: GPL-3.0-only
# Runs inside the wizard's isolated verification session using its real native controls.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class CapriSetupPageVerification {
    [StructLayout(LayoutKind.Sequential)]
    private struct Rect { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)]
    private struct ComboInfo {
        public int Size;
        public Rect Item, Button;
        public int ButtonState;
        public IntPtr Combo, Edit, List;
    }
    [DllImport("user32.dll")] private static extern bool GetComboBoxInfo(IntPtr hwnd, ref ComboInfo info);
    [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr hwnd, int command);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern uint GetGuiResources(IntPtr process, uint flags);
    [DllImport("user32.dll")] private static extern int GetWindowLong(IntPtr hwnd, int index);
    [DllImport("user32.dll", EntryPoint="GetClassLongPtrW")]
    private static extern IntPtr GetClassLongPtr(IntPtr hwnd, int index);
    public static bool HasTaskbarIcons(IntPtr hwnd) {
        return GetClassLongPtr(hwnd, -14) != IntPtr.Zero && GetClassLongPtr(hwnd, -34) != IntPtr.Zero;
    }
    public static void ShowForVerification(IntPtr hwnd) { ShowWindow(hwnd, 8); } // SW_SHOWNA
    public static bool HasVisibleStyle(IntPtr hwnd) { return (GetWindowLong(hwnd, -16) & 0x10000000) != 0; }
    public static IntPtr ComboPopup(IntPtr hwnd) {
        ComboInfo info = new ComboInfo();
        info.Size = Marshal.SizeOf(typeof(ComboInfo));
        return GetComboBoxInfo(hwnd, ref info) ? info.List : IntPtr.Zero;
    }
}
'@

# Node's windowsHide can suppress the first native ShowWindow even though
# WinForms has already shown its managed form. Reveal just this isolated wizard.
if(-not [CapriSetupPageVerification]::IsWindowVisible($form.Handle)){
    [CapriSetupPageVerification]::ShowForVerification($form.Handle)
    [Windows.Forms.Application]::DoEvents()
}
if([IntPtr]::Size -eq 8 -and -not [CapriSetupPageVerification]::HasTaskbarIcons($form.Handle)){
    throw 'Missing Setup taskbar icon fallback.'
}
$fixtureProcess=[Diagnostics.Process]::GetCurrentProcess()
$interactiveTime=if($script:firstInteractiveAt){$script:firstInteractiveAt}else{[DateTime]::UtcNow}
$firstInteractive=[Math]::Round(($interactiveTime-$fixtureProcess.StartTime.ToUniversalTime()).TotalMilliseconds,1)
$initialGuiHandles=@{
    gdi=[CapriSetupPageVerification]::GetGuiResources($fixtureProcess.Handle,0)
    user=[CapriSetupPageVerification]::GetGuiResources($fixtureProcess.Handle,1)
}
$transitions=[Collections.Generic.List[double]]::new()

function Wait-CapriCachedPages {
    $budget=[Diagnostics.Stopwatch]::StartNew()
    while($script:pageWarmQueue.Count -and $budget.ElapsedMilliseconds -lt 10000){
        Wait-CapriVerificationEvents 16
    }
    if($script:pageWarmQueue.Count){throw 'Timed out preparing the cached wizard pages.'}
}

function Assert-CapriCachedPage([string]$Id, $ExpectedView, [int]$Step) {
    $visible=@($script:pageCache.Values|Where-Object{$_.body.Visible})
    $checks=[ordered]@{
        page=($script:page -eq $Id)
        visibleCount=($visible.Count -eq 1)
        activeView=[object]::ReferenceEquals($ExpectedView,$script:activePageView)
        cachedView=[object]::ReferenceEquals($ExpectedView,$script:pageCache[$Id])
        expectedBody=[object]::ReferenceEquals($ExpectedView.body,$body)
        expectedFields=[object]::ReferenceEquals($ExpectedView.fields,$script:fields)
        progress=($setupSteps.Visible -and $setupSteps.Current -eq $Step)
        title=($pageTitle.Visible -and -not [string]::IsNullOrWhiteSpace($pageTitle.Text))
        bodyAlive=(-not $ExpectedView.body.IsDisposed)
        nativeVisibility=[CapriSetupPageVerification]::IsWindowVisible($ExpectedView.body.Handle)
    }
    $failed=@($checks.GetEnumerator()|Where-Object{-not $_.Value}|ForEach-Object{$_.Key})
    if($failed.Count){
        $nativeForm=[CapriSetupPageVerification]::IsWindowVisible($form.Handle)
        $nativeStyle=[CapriSetupPageVerification]::HasVisibleStyle($ExpectedView.body.Handle)
        throw ('Invalid cache state for "'+$Id+'": '+($failed -join ', ')+'. Visible pages: '+
            (($visible|ForEach-Object{$_.key}) -join ', ')+'. Native Form: '+$nativeForm+'; body WS_VISIBLE: '+$nativeStyle)
    }
}

function Save-CapriCachedPageFrame([string]$Name){
    $frame=New-Object Drawing.Bitmap($form.Width,$form.Height)
    try{
        # Render the wizard itself without sampling other desktop windows.
        $form.DrawToBitmap($frame,[Drawing.Rectangle]::new(0,0,$frame.Width,$frame.Height))
        $frame.Save((Join-Path $check ($Name+'.png')),[Drawing.Imaging.ImageFormat]::Png)
    }finally{$frame.Dispose()}
}

if($script:pageWarmQueue.Count -or -not (Test-Path -LiteralPath (Join-Path $check 'loading.png'))){
    throw 'The wizard was interactive before the loading window and page cache were ready.'
}
$initialPages=@($script:surveyPages)+@('progress-johnny','finish-success')
Wait-CapriCachedPages
foreach($pageId in $initialPages){
    $view=$script:pageCache[$pageId]
    if(-not $view -or $view.body.IsDisposed -or -not $view.body.IsHandleCreated -or
       -not $view.body.Controls.Count){
        throw ('Page was not ready at wizard startup: '+$pageId)
    }
}
$characterView=$script:pageCache.character
$modelView=$script:pageCache.model
if($modelView.fields.modelCompanyTabs.Count -lt 2 -or @($modelView.fields.modelCompanyTabs|Where-Object {-not $_.IsHandleCreated}).Count){
    throw 'Company tabs were not prepared during loading.'
}
$componentsView=$script:pageCache.components
$reviewView=$script:pageCache.review
$devicePicker=$modelView.fields.languageDevice
$modelPicker=$modelView.fields.modelPicker
if(-not $devicePicker.IsHandleCreated -or -not $modelPicker.IsHandleCreated){
    throw 'The device and model pickers did not create their native handles at wizard startup.'
}
$devicePickerHandle=$devicePicker.Handle
$modelPickerHandle=$modelPicker.Handle
Assert-CapriCachedPage 'character' $characterView 0
if($setupLanguage.SelectedIndex -lt 0 -or $setupLanguage.Items.Count -ne $interfaceLocales.locales.Count -or
   $script:fields.interfaceLanguage.Items.Count -ne $interfaceLocales.locales.Count -or
   $script:fields.interfaceLanguage.SelectedIndex -lt 0 -or $script:fields.conversationLanguage.SelectedIndex -lt 0){
    throw 'The installer, interface or conversation language picker did not initialize.'
}
$cardPicker=$script:fields.characterId
if($cardPicker.Controls.Count -lt 1 -or $cardPicker.SelectedIndex -lt 0 -or
   -not $cardPicker.Controls[$cardPicker.SelectedIndex].Checked){
    throw 'The first setup page has no selected character card.'
}

$script:verifiedPageOverlap=$false
$visibleChanged={
    param($sender,$eventArgs)
    if($sender.Visible -and @($script:pageCache.Values|Where-Object{$_.body.Visible}).Count -gt 1){
        $script:verifiedPageOverlap=$true
    }
}
foreach($view in $script:pageCache.Values){$view.body.Add_VisibleChanged($visibleChanged)}

# Keep the selected CPU profile available even on small Windows CI runners.
$hardware.ramGiB=32
$hardware.availableRamGiB=24
$options.inferenceMode='local'
$options.modelSource='catalog'
$next.PerformClick()
Assert-CapriCachedPage 'model' $modelView 1
if(-not $modelView.fields.local.Checked){$modelView.fields.local.PerformClick()}
if($devicePicker.Handle -ne $devicePickerHandle -or $modelPicker.Handle -ne $modelPickerHandle){
    throw 'The device or model picker rebuilt its native window on first entry.'
}
# The combo displays localized labels and retains the actual ID in Items.
Set-CapriPageCombo $devicePicker 'cpu'
if((Selected-Capri 'languageDevice') -ne 'cpu'){throw 'The model page did not contain CPU mode.'}
$balancedFamily=-1
$companyTabs=$modelView.fields.modelCompanyTabs
if($companyTabs.Count -ne $script:modelComparisonFamilies.Count -or $companyTabs.Count -lt 2){
    throw 'Model company tabs are incomplete.'
}
for($column=0;$column -lt $companyTabs.Count;$column++){
    $family=$script:modelComparisonFamilies[$column]
    $companyTabs[$column].PerformClick()
    if(-not $companyTabs[$column].Checked -or $modelPicker.Items.Count -ne $family.models.Count -or
       $modelPicker.SelectedIndex -lt 0 -or $options.profile -ne $family.models[$modelPicker.SelectedIndex]){
        throw ('Company selection did not load the matching models: '+$family.id)
    }
    if('balanced' -in $family.models){$balancedFamily=$column}
}
if($balancedFamily -lt 0){throw 'The balanced model profile is missing.'}
$companyTabs[$balancedFamily].PerformClick()
$chosenVariant=[Array]::IndexOf($script:modelComparisonFamilies[$balancedFamily].models,'balanced')
$modelPicker.SelectedIndex=$chosenVariant
if($options.profile -ne 'balanced'){throw 'The cached model page did not select the model.'}
Save-CapriCachedPageFrame 'model-after-character'
$modelPicker.DroppedDown=$true
$modelPopupHandle=[CapriSetupPageVerification]::ComboPopup($modelPickerHandle)
if(-not $modelPicker.DroppedDown -or $modelPopupHandle -eq [IntPtr]::Zero -or
   -not [CapriSetupPageVerification]::IsWindowVisible($modelPopupHandle)){
    throw 'The native model dropdown did not open.'
}
$back.PerformClick()
Assert-CapriCachedPage 'character' $characterView 0
if($modelPicker.DroppedDown -or $modelPicker.Visible -or
   [CapriSetupPageVerification]::IsWindowVisible($modelPickerHandle) -or
   [CapriSetupPageVerification]::IsWindowVisible($modelPopupHandle)){
    throw 'The outgoing company model picker or its popup remained visible.'
}
Save-CapriCachedPageFrame 'character-after-model'

$roundTrips=5
for($i=0;$i -lt $roundTrips;$i++){
    $frameClock=[Diagnostics.Stopwatch]::StartNew()
    $next.PerformClick()
    Assert-CapriCachedPage 'model' $modelView 1
    $transitions.Add($frameClock.Elapsed.TotalMilliseconds)
    if($modelPicker.Handle -ne $modelPickerHandle -or $devicePicker.Handle -ne $devicePickerHandle -or
       $cardPicker.Visible -or [CapriSetupPageVerification]::IsWindowVisible($cardPicker.Handle)){
        throw 'Rapid navigation rebuilt a picker or displayed a character over the model page.'
    }
    if($modelPicker.SelectedIndex -ne $chosenVariant -or -not $companyTabs[$balancedFamily].Checked -or
       $options.profile -ne 'balanced' -or (Selected-Capri 'languageDevice') -ne 'cpu'){
        throw 'Rapid navigation lost the confirmed device, company or model.'
    }
    $frameClock.Restart()
    $back.PerformClick()
    Assert-CapriCachedPage 'character' $characterView 0
    $transitions.Add($frameClock.Elapsed.TotalMilliseconds)
    Wait-CapriVerificationEvents 8
    if([CapriSetupPageVerification]::IsWindowVisible($devicePickerHandle) -or
       $modelPicker.Visible -or [CapriSetupPageVerification]::IsWindowVisible($modelPickerHandle)){
        throw 'Rapid navigation exposed an outgoing model control.'
    }
}

# Stop at review without confirming the license or starting a worker.
$next.PerformClick()
$next.PerformClick()
Assert-CapriCachedPage 'components' $componentsView 2
if($script:fields.voiceMode.SelectedIndex -lt 0 -or -not $script:fields.recognition.Visible){
    throw 'Voice options were not restored on the components page.'
}
$next.PerformClick()
Assert-CapriCachedPage 'review' $reviewView 3
if(-not $script:fields.accept.Visible -or $script:fields.ContainsKey('consent') -or $script:worker){
    throw 'Review did not present the license before starting setup.'
}
$next.PerformClick()
if(-not $script:fields.accept.Highlighted -or $options.acceptLicense -or $options.acceptDownloads -or $script:worker){
    throw 'Install must highlight an unchecked license without starting downloads.'
}
Save-CapriCachedPageFrame 'license-feedback'
$next.PerformClick()
Wait-CapriVerificationEvents 1100
if($script:fields.accept.Highlighted -or $script:fields.accept.Checked){throw 'License feedback did not settle.'}
if($setupSteps.Controls.Count -ne 4){throw 'Missing step navigation buttons.'}
foreach($index in @(0,3,1,2,0,2,1,3)){
    $id=$script:questionPages[$index]
    $setupSteps.Controls[$index].PerformClick()
    Assert-CapriCachedPage $id $script:pageCache[$id] $index
    if($options.profile -ne 'balanced' -or $options.acceptDownloads -or $script:worker -or $script:session){
        throw 'Jumping between steps changed the model or started an install.'
    }
}
$setupSteps.Controls[3].PerformClick()
if($script:page -ne 'review' -or $script:fields.accept.Checked){throw 'Re-selecting Review acted like Install.'}
$back.PerformClick()
Assert-CapriCachedPage 'components' $componentsView 2
$back.PerformClick()
Assert-CapriCachedPage 'model' $modelView 1
if($script:verifiedPageOverlap){throw 'Two wizard page containers became visible during a transition.'}

$previousLanguage=$installerLanguage
$priorHeading=$pageTitle.Text
$newLanguage=if($previousLanguage -eq 'ru'){'ar'}else{'ru'}
Set-SetupLanguage $newLanguage
Wait-CapriCachedPages
Assert-CapriCachedPage 'model' $script:pageCache.model 1
if($installerLanguage -ne $newLanguage -or $pageTitle.Text -ceq $priorHeading -or
   -not $modelView.body.IsDisposed -or $options.profile -ne 'balanced' -or $options.languageDevice -ne 'cpu'){
    throw 'Changing wizard language did not rebuild the layout and preserve the selected model.'
}
$priorBody=$body
$oldDpi=$script:displayDpi
$VerificationDpi=if($oldDpi -eq 144){96}else{144}
Update-CapriDisplay
Wait-CapriCachedPages
Assert-CapriCachedPage 'model' $script:pageCache.model 1
if($script:displayDpi -ne $VerificationDpi -or -not $priorBody.IsDisposed -or
   $options.profile -ne 'balanced' -or $options.languageDevice -ne 'cpu' -or
   $script:fields.modelPicker.SelectedIndex -ne $chosenVariant){
    throw 'Changing DPI did not rebuild the page for the new scale and preserve the selected model.'
}

$sorted=@($transitions | Sort-Object)
Write-CapriJson (Join-Path $check 'page-cache.json') @{
    passed=$true;pagesPrepared=$initialPages.Count;roundTrips=$roundTrips;initialDpi=$oldDpi
    newDpi=$script:displayDpi;initialLanguage=$previousLanguage;newLanguage=$installerLanguage
    device=$options.languageDevice;profile=$options.profile;installationStarted=[bool]$script:worker
    firstInteractiveMs=$firstInteractive
    cachedTransitionP95Ms=[Math]::Round($sorted[[int][Math]::Ceiling($sorted.Count*0.95)-1],1)
    transitionSamples=$transitions.Count
    startupHandles=$initialGuiHandles
    finalHandles=@{
        gdi=[CapriSetupPageVerification]::GetGuiResources($fixtureProcess.Handle,0)
        user=[CapriSetupPageVerification]::GetGuiResources($fixtureProcess.Handle,1)
    }
}
$fixtureProcess.Dispose()
