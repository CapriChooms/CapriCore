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

function Assert-CapriCachedPage([string]$Id, $ExpectedBody, $ExpectedHeading) {
    $current=$script:pageCache[$Id]
    $visible=@($script:pageCache.Values|Where-Object{$_.body.Visible})
    $checks=[ordered]@{
        page=($script:page -eq $Id)
        visibleCount=($visible.Count -eq 1)
        activeView=[object]::ReferenceEquals($current,$script:activePageView)
        cachedBody=[object]::ReferenceEquals($current.body,$body)
        expectedBody=[object]::ReferenceEquals($ExpectedBody,$body)
        heading=[object]::ReferenceEquals($ExpectedHeading,$script:fields.heading)
        bodyAlive=(-not $ExpectedBody.IsDisposed)
        headingAlive=(-not $ExpectedHeading.IsDisposed)
        nativeVisibility=[CapriSetupPageVerification]::IsWindowVisible($ExpectedBody.Handle)
    }
    $failed=@($checks.GetEnumerator()|Where-Object{-not $_.Value}|ForEach-Object{$_.Key})
    if($failed.Count){
        $nativeForm=[CapriSetupPageVerification]::IsWindowVisible($form.Handle)
        $nativeStyle=[CapriSetupPageVerification]::HasVisibleStyle($ExpectedBody.Handle)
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

$initialPages=@($script:surveyPages)
Wait-CapriCachedPages
foreach($pageId in $initialPages){
    $view=$script:pageCache[$pageId]
    if(-not $view -or $view.body.IsDisposed -or -not $view.body.IsHandleCreated -or
       -not $view.fields.heading.IsHandleCreated -or $view.body.Controls.Count -lt 2){
        throw ('Page was not ready at wizard startup: '+$pageId)
    }
}

$startupDevicePicker=$script:pageCache.device.fields.languageDevice
$startupModelPicker=$script:pageCache.model.fields.modelComparison.GetSelector(0)
if(-not $startupDevicePicker.IsHandleCreated -or -not $startupModelPicker.IsHandleCreated){
    throw 'The device and model pickers did not create their native handles at wizard startup.'
}
$devicePickerHandle=$startupDevicePicker.Handle
$modelPickerHandle=$startupModelPicker.Handle
Assert-CapriCachedPage 'interface' $script:pageCache.interface.body $script:pageCache.interface.fields.heading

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
$script:page='device'
Render-CapriPage
$deviceView=$script:pageCache.device
$modelView=$script:pageCache.model
$devicePicker=$deviceView.fields.languageDevice
$table=$modelView.fields.modelComparison
$modelPicker=$table.GetSelector(0)
Assert-CapriCachedPage 'device' $deviceView.body $deviceView.fields.heading
if($devicePicker.Handle -ne $devicePickerHandle){throw 'The device picker rebuilt its native window on first entry.'}
$cpu=$devicePicker.FindString('cpu |')
if($cpu -lt 0){throw 'The cached device page did not contain CPU mode.'}
$devicePicker.SelectedIndex=$cpu

# The regular verification path disables automatic reveals. Start them directly to
# exercise leaving a page while its heading or answers are still animating.
$deviceView.body.RevealQuestion()
$next.PerformClick()
Assert-CapriCachedPage 'model' $modelView.body $modelView.fields.heading
Save-CapriCachedPageFrame 'model-after-device'
if($deviceView.body.QuestionRevealActive -or $options.languageDevice -ne 'cpu'){
    throw 'Leaving the device reveal did not settle it and save the selected device.'
}
Select-CapriFixtureModel 'balanced'
if($options.profile -ne 'balanced'){throw 'The cached model page did not select the model.'}
$chosenVariant=$modelPicker.SelectedIndex
if($modelPicker.Handle -ne $modelPickerHandle){throw 'The model picker rebuilt its native window on first entry.'}
$modelPicker.DroppedDown=$true
$modelPopupHandle=[CapriSetupPageVerification]::ComboPopup($modelPickerHandle)
if(-not $modelPicker.DroppedDown -or $modelPopupHandle -eq [IntPtr]::Zero -or
   -not [CapriSetupPageVerification]::IsWindowVisible($modelPopupHandle)){
    throw 'The native model dropdown did not open.'
}
$back.PerformClick()
Assert-CapriCachedPage 'device' $deviceView.body $deviceView.fields.heading
if($modelPicker.DroppedDown -or $modelPicker.Visible -or
   [CapriSetupPageVerification]::IsWindowVisible($modelPickerHandle) -or
   [CapriSetupPageVerification]::IsWindowVisible($modelPopupHandle)){
    throw 'A model dropdown or native model control remained visible over the device page.'
}
Save-CapriCachedPageFrame 'device-after-model'

$roundTrips=5
for($i=0;$i -lt $roundTrips;$i++){
    $deviceView.body.RevealQuestion()
    $frameClock=[Diagnostics.Stopwatch]::StartNew()
    $next.PerformClick()
    Assert-CapriCachedPage 'model' $modelView.body $modelView.fields.heading
    $transitions.Add($frameClock.Elapsed.TotalMilliseconds)
    if($modelPicker.Handle -ne $modelPickerHandle -or $devicePicker.Visible -or
       [CapriSetupPageVerification]::IsWindowVisible($devicePickerHandle)){
        throw 'Rapid navigation rebuilt the model picker or displayed a device control over it.'
    }
    if($modelPicker.SelectedIndex -ne $chosenVariant){throw 'The model picker lost the selected variant.'}
    $modelView.body.RevealQuestion()
    $frameClock.Restart()
    $back.PerformClick()
    Assert-CapriCachedPage 'device' $deviceView.body $deviceView.fields.heading
    $transitions.Add($frameClock.Elapsed.TotalMilliseconds)
    Wait-CapriVerificationEvents 8
    if($devicePicker.Handle -ne $devicePickerHandle -or $modelView.body.QuestionRevealActive -or
       $modelPicker.Visible -or [CapriSetupPageVerification]::IsWindowVisible($modelPickerHandle)){
        throw 'Rapid navigation rebuilt the device picker or exposed the outgoing model.'
    }
    if($options.profile -ne 'balanced' -or (Selected-Capri 'languageDevice') -ne 'cpu'){
        throw 'Rapid navigation lost the confirmed device or model.'
    }
}
if($script:verifiedPageOverlap){throw 'Two wizard page containers became visible during a transition.'}

$next.PerformClick()
$priorHeading=$script:fields.heading
$previousLanguage=$installerLanguage
$script:installerLanguage=if($previousLanguage -eq 'ru'){'ar'}else{'ru'}
Render-CapriPage
if($script:fields.heading -eq $priorHeading -or $script:fields.heading.Text -cne (Get-CapriQuestionTitle 'model') -or
   $options.profile -ne 'balanced'){
    throw 'Changing wizard language did not rebuild the layout and preserve the selected model.'
}
Wait-CapriCachedPages
$priorHeading=$script:fields.heading
$oldDpi=$script:displayDpi
$VerificationDpi=if($oldDpi -eq 144){96}else{144}
Update-CapriDisplay
if($script:displayDpi -ne $VerificationDpi -or $script:fields.heading -eq $priorHeading -or
   $options.profile -ne 'balanced'){
    throw 'Changing DPI did not rebuild the page for the new scale and preserve the selected model.'
}
Wait-CapriCachedPages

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
