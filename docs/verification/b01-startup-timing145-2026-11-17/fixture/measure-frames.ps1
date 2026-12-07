param([ValidateSet('Measure','Postflight')][string]$Action = 'Measure')

. (Join-Path $PSScriptRoot 'measure.ps1') -LoadFunctionsOnly
$out = Join-Path $out 'attempt-2'
[void][IO.Directory]::CreateDirectory($out)

if ($Action -eq 'Postflight') {
    $before = Get-Content -Raw -LiteralPath (Join-Path $out 'before.json') | ConvertFrom-Json
    $nodes = Read-Ui
    if (-not (Is-TestProfile $nodes)) { throw 'Original test profile not visible' }
    Capture '07-returned-profile'
    $after = Read-Controls
    if (($before.controls | ConvertTo-Json -Compress) -cne ($after | ConvertTo-Json -Compress)) { throw 'Candidate or device controls changed' }
    Save-Json 'postflight' @{at=[DateTime]::UtcNow.ToString('o'); controls=$after; nodes=$nodes; originalTestProfileVisible=$true; controlsUnchanged=$true; databaseAccessByDriver=$false; sessionSecretsRead=$false}
    Write-Output 'ORIGINAL_TEST_PROFILE_AND_DEVICE_CONTROLS_PRESERVED'
    return
}

if (Test-Path -LiteralPath (Join-Path $out 'before.json')) { throw 'Second attempt already recorded; no automatic repetition' }
$before = Read-Controls
$nodes = Read-Ui
if (-not (Is-TestProfile $nodes)) { throw 'Existing ordinary test member not observed' }
if ($before.version -ne '145' -or $before.airplane -ne '0' -or $before.proxy -ne 'null' -or $before.reverse) { throw 'Unexpected device controls' }
Save-Json 'before' @{at=[DateTime]::UtcNow.ToString('o'); controls=$before; nodes=$nodes; taskId='B01'; method='One process-cold launcher start with timestamped screencaps, without UIAutomator requests during startup. Existing data and caches retained.'}

try {
    $oldPid = Invoke-Adb @('shell','pidof',$package)
    $startedAt = [DateTime]::UtcNow.ToString('o')
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $launch = Invoke-Adb @('shell','am','start','-W','-S','-a','android.intent.action.MAIN','-c','android.intent.category.LAUNCHER','-n',"$package/.MainActivity")
    $launchReturnedMs = $clock.Elapsed.TotalMilliseconds
    Save-Json 'launch' @{at=[DateTime]::UtcNow.ToString('o'); output=$launch; returnedMs=$launchReturnedMs; oldPid=$oldPid}
    $frames = @()
    foreach ($seconds in @(5,10,15,20,30,45)) {
        $remaining = 1000*$seconds - $clock.Elapsed.TotalMilliseconds
        if ($remaining -gt 0) { Start-Sleep -Milliseconds ([int]$remaining) }
        $captureStartedMs = $clock.Elapsed.TotalMilliseconds
        $name = 'frame-' + $seconds.ToString('00')
        Capture $name
        $captureReturnedMs = $clock.Elapsed.TotalMilliseconds
        $frames += [pscustomobject]@{file="$name.png"; targetSeconds=$seconds; captureStartedMs=$captureStartedMs; captureReturnedMs=$captureReturnedMs; sha256=(Get-FileHash -LiteralPath (Join-Path $out "$name.png") -Algorithm SHA256).Hash.ToLowerInvariant()}
    }
    $newPid = Invoke-Adb @('shell','pidof',$package)
    if (-not $newPid -or $newPid -eq $oldPid) { throw 'A new process was not established' }
    Save-Json 'measurement' @{at=[DateTime]::UtcNow.ToString('o'); startedAt=$startedAt; sampleCount=1; oldPid=$oldPid; newPid=$newPid; launchReturnedMs=$launchReturnedMs; frames=$frames; status='VISUAL_REVIEW_PENDING'; accepted=$false; meaning='Conservative monotonic host bounds, including launch transport and capture overhead. Images must be reviewed to identify the first observed loaded feed; do not infer exact completion time, physical speed or a cold-cache result.'}
    Write-Output (@{status='SIX_TIMESTAMPED_FRAMES_CAPTURED'; sampleCount=1; launchReturnedMs=$launchReturnedMs; originalDataRetained=$true} | ConvertTo-Json -Compress)
} catch {
    Save-Json 'stopped' @{at=[DateTime]::UtcNow.ToString('o'); error=$_.Exception.Message; accepted=$false; automaticRetry=$false}
    throw
}
