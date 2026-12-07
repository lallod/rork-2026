param(
    [ValidateSet('Before','Capture','Scroll','Idle','End')][string]$Action,
    [ValidatePattern('^[a-z0-9-]+$')][string]$Name = 'sample',
    [ValidateSet('Down','Up')][string]$Direction = 'Down',
    [ValidateRange(1,12)][int]$Count = 8
)

. (Join-Path $PSScriptRoot '../b01-startup-timing145-2026-11-17/fixture/measure.ps1') -LoadFunctionsOnly
$out = $PSScriptRoot
$expectedApk = 'e96117120626265d50ad69bcc938b1dc9a976299323dd98577520b485429fc09'

function Number-From([string]$Text, [string]$Pattern) {
    $match = [regex]::Match($Text, $Pattern)
    if (-not $match.Success) { throw "Missing metric: $Pattern" }
    return [long]$match.Groups[1].Value
}

function Sample([string]$Label, [bool]$Image = $true) {
    $started = [DateTime]::UtcNow.ToString('o')
    $memory = Invoke-Adb @('shell','dumpsys','meminfo','-s',$package)
    $graphics = Invoke-Adb @('shell','dumpsys','gfxinfo',$package)
    $processId = Number-From $memory 'MEMINFO in pid (\d+)'
    if ($script:expectedProcess -and $processId -ne $script:expectedProcess) { throw 'App process changed; do not claim continuous runtime' }
    if ((Number-From $graphics 'Graphics info for pid (\d+)') -ne $processId) { throw 'Graphics process mismatch' }
    if ($Image) { Capture $Label }
    $value = [ordered]@{
        startedAt=$started; returnedAt=[DateTime]::UtcNow.ToString('o'); pid=$processId
        pssKB=(Number-From $memory 'TOTAL PSS:\s+(\d+)'); rssKB=(Number-From $memory 'TOTAL RSS:\s+(\d+)')
        javaHeapPssKB=(Number-From $memory 'Java Heap:\s+(\d+)'); nativeHeapPssKB=(Number-From $memory 'Native Heap:\s+(\d+)')
        views=(Number-From $memory 'Views:\s+(\d+)'); bitmapKB=(Number-From $memory 'Bitmap \(malloced\):\s+\d+\s+(\d+)')
        graphicsStatsSinceNs=(Number-From $graphics 'Stats since:\s+(\d+)ns')
        totalFrames=(Number-From $graphics 'Total frames rendered:\s+(\d+)'); jankyFrames=(Number-From $graphics 'Janky frames:\s+(\d+)')
        cumulativeFrameP50Ms=(Number-From $graphics '50th percentile:\s+(\d+)ms')
        cumulativeFrameP95Ms=(Number-From $graphics '95th percentile:\s+(\d+)ms')
        image= $(if ($Image) { "$Label.png" } else { $null })
        scope='App-specific Android counters; no reset, forced GC, payload inspection or physical-device performance claim.'
    }
    Save-Json $Label $value
    Write-Output ($value | ConvertTo-Json -Compress)
}

$controls = Read-Controls
if ($controls.version -ne '146' -or $controls.airplane -ne '0' -or $controls.proxy -ne 'null' -or $controls.reverse) { throw 'Unexpected candidate/device setup' }
if ($Action -eq 'Before') {
    if (Test-Path -LiteralPath (Join-Path $out 'before.json')) { throw 'Baseline already recorded' }
    $nodes = Read-Ui
    if (-not (Is-TestProfile $nodes)) { throw 'Original ordinary test profile not visible' }
    $processId = Invoke-Adb @('shell','pidof',$package)
    Save-Json 'before' @{at=[DateTime]::UtcNow.ToString('o'); controls=$controls; pid=$processId; nodes=$nodes; taskIds=@('B01','B06'); mutationsRequested=$false}
    $script:expectedProcess = [long]$processId
    Sample '01-profile-baseline'
    return
}

$before = Get-Content -Raw -LiteralPath (Join-Path $out 'before.json') | ConvertFrom-Json
if (($before.controls | ConvertTo-Json -Compress) -cne ($controls | ConvertTo-Json -Compress)) { throw 'Candidate or device controls changed' }
$script:expectedProcess = [long]$before.pid
if ((Invoke-Adb @('shell','pidof',$package)) -ne $before.pid) { throw 'Original app process not running' }
if (Test-Path -LiteralPath (Join-Path $out "$Name.json")) { throw 'Phase already recorded' }
if ($Action -eq 'Scroll') {
    $start = [DateTime]::UtcNow.ToString('o')
    $y1 = 1800; $y2 = 650
    if ($Direction -eq 'Up') { $y1 = 650; $y2 = 1800 }
    for ($i=0; $i -lt $Count; $i++) {
        [void](Invoke-Adb @('shell','input','touchscreen','swipe','540',"$y1",'540',"$y2",'450'))
        Start-Sleep -Milliseconds 350
    }
    Save-Json "$Name-gestures" @{startedAt=$start; finishedAt=[DateTime]::UtcNow.ToString('o'); direction=$Direction; count=$Count; input='Vertical list scroll, no tap or content action'}
    Sample $Name
} elseif ($Action -eq 'Idle') {
    for ($i=1; $i -le 3; $i++) {
        Start-Sleep -Seconds 20
        Sample "$Name-$i" ($i -eq 3)
    }
} elseif ($Action -eq 'End') {
    $nodes = Read-Ui
    if (-not (Is-TestProfile $nodes)) { throw 'Original test profile not visible' }
    Sample $Name
    Save-Json 'postflight' @{at=[DateTime]::UtcNow.ToString('o'); controls=$controls; pid=$before.pid; nodes=$nodes; originalTestProfileVisible=$true; sameProcess=$true; controlsUnchanged=$true; databaseAccessByDriver=$false; sessionSecretsRead=$false; codeChanged=$false}
} else {
    Sample $Name
}
