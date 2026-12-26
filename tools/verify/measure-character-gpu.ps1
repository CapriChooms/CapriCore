# Measure the Electron process tree during an active, visible scene on Windows.
param([string]$ProcessIds)
$ErrorActionPreference = 'Stop'
$ids = $ProcessIds.Split(',') | ForEach-Object { [int]$_ }
$timer = [Diagnostics.Stopwatch]::StartNew()
$previous = $null
# Windows also enumerates GPU instances belonging to unrelated processes that may
# exit mid-sample. Validate our own counters and retain the minimum sample count.
$samples = Get-Counter '\GPU Engine(*)\Utilization Percentage','\GPU Process Memory(*)\Dedicated Usage' -SampleInterval 1 -MaxSamples 16 -ErrorAction SilentlyContinue | ForEach-Object {
    $processes = Get-Process -Id $ids -ErrorAction SilentlyContinue
    $seconds = $timer.Elapsed.TotalSeconds
    $cpuSeconds = ($processes | Measure-Object CPU -Sum).Sum
    $engines = @{}
    $memory = 0
    $seen = $false
    foreach ($counter in $_.CounterSamples) {
        if ($counter.Status -notin @(0,1)) { continue }
        if ($counter.InstanceName -notmatch '^pid_(\d+)_(.+)$' -or [int]$Matches[1] -notin $ids) { continue }
        if ($counter.Path.EndsWith('dedicated usage')) {
            $seen = $true
            $memory += $counter.CookedValue
        } else {
            # Aggregate each physical engine across PIDs, then take the busiest engine.
            $engines[$Matches[2]] += $counter.CookedValue
        }
    }
    if ($previous -and $seen -and $engines.Count) {
        [pscustomobject]@{
            cpuPercent = 100 * ($cpuSeconds - $previous.cpu) / ([Environment]::ProcessorCount * ($seconds - $previous.seconds))
            gpuPercent = ($engines.Values | Measure-Object -Maximum).Maximum
            ramMiB = ($processes | Measure-Object WorkingSet64 -Sum).Sum / 1MB
            vramMiB = $memory / 1MB
        }
    }
    $previous = @{cpu=$cpuSeconds; seconds=$seconds}
}
if (@($samples).Count -lt 8) { throw 'Insufficient Windows GPU performance samples' }
$samples | ConvertTo-Json -Compress
