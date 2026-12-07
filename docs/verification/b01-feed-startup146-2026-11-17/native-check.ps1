param([ValidateSet('Before','Install','Measure','Postflight')][string]$Action)

. (Join-Path $PSScriptRoot '../b01-startup-timing145-2026-11-17/fixture/measure.ps1') -LoadFunctionsOnly
$out = $PSScriptRoot

function Compare-Controls($Before, $After, [switch]$Upgrade) {
    foreach ($property in $Before.PSObject.Properties) {
        if ($Upgrade -and $property.Name -in @('version','apkSha256')) { continue }
        if ($property.Value -cne $After[$property.Name]) { throw "Changed control: $($property.Name)" }
    }
}

if ($Action -eq 'Before') {
    if (Test-Path -LiteralPath (Join-Path $out 'before-upgrade.json')) { throw 'Preflight already recorded' }
    $controls = Read-Controls
    $nodes = Read-Ui
    if (-not (Is-TestProfile $nodes)) { throw 'Original ordinary test profile not visible' }
    if ($controls.version -ne '145' -or $controls.airplane -ne '0' -or $controls.proxy -ne 'null' -or $controls.reverse) { throw 'Unexpected baseline' }
    Capture '01-before-upgrade'
    Save-Json 'before-upgrade' @{at=[DateTime]::UtcNow.ToString('o'); controls=$controls; nodes=$nodes; originalProfile=$true}
    Write-Output 'ORIGINAL_TEST_PROFILE_145_CONFIRMED'
    return
}

$before = Get-Content -Raw -LiteralPath (Join-Path $out 'before-upgrade.json') | ConvertFrom-Json
$signing = Get-Content -Raw -LiteralPath (Join-Path $root 'docs/verification/b01-feed-startup146-build-2026-11-17/signing.json') | ConvertFrom-Json
if ($signing.versionCode -ne 146 -or -not $signing.existingIdentityPreserved -or -not $signing.permissionsUnchanged -or -not $signing.backupGuardsPreserved) { throw 'Signed candidate guards missing' }
if ($Action -eq 'Install') {
    if (Test-Path -LiteralPath (Join-Path $out 'installed.json')) { throw 'Upgrade already recorded' }
    Compare-Controls $before.controls (Read-Controls)
    $apk = Join-Path $root $signing.apk
    if ((Get-FileHash -LiteralPath $apk -Algorithm SHA256).Hash.ToLowerInvariant() -ne $signing.sha256) { throw 'Signed APK changed' }
    $install = Invoke-Adb @('install','-r',$apk)
    if ($install -notmatch 'Success') { throw 'In-place upgrade failed' }
    $expectedApk = $signing.sha256
    $after = Read-Controls
    Compare-Controls $before.controls $after -Upgrade
    if ($after.version -ne '146') { throw 'Wrong installed version' }
    Save-Json 'installed' @{at=[DateTime]::UtcNow.ToString('o'); controls=$after; dataIdentityPreserved=$true; output=$install; uninstall=$false; clearedAppData=$false}
    Write-Output 'ANDROID146_INSTALLED_WITH_DATA_IDENTITY_PRESERVED'
    return
}

$expectedApk = $signing.sha256
$installed = Get-Content -Raw -LiteralPath (Join-Path $out 'installed.json') | ConvertFrom-Json
Compare-Controls $installed.controls (Read-Controls)
if ($Action -eq 'Postflight') {
    $nodes = Read-Ui
    if (-not (Is-TestProfile $nodes)) { throw 'Original test profile not visible' }
    Capture '08-returned-profile'
    Save-Json 'postflight' @{at=[DateTime]::UtcNow.ToString('o'); controls=(Read-Controls); nodes=$nodes; originalTestProfileVisible=$true; databaseAccessByDriver=$false; sessionSecretsRead=$false}
    Write-Output 'ORIGINAL_TEST_PROFILE_146_CONFIRMED'
    return
}

if (Test-Path -LiteralPath (Join-Path $out 'launch.json')) { throw 'Measurement already started; no automatic repetition' }
try {
    $oldPid = [regex]::Match((Invoke-Adb @('shell','ps','-A','-o','PID,NAME')), '(?m)^\s*(\d+)\s+com\.kurdlove\.app\s*$').Groups[1].Value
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
    if (-not $newPid -or $newPid -eq $oldPid) { throw 'New process not established' }
    Save-Json 'measurement' @{at=[DateTime]::UtcNow.ToString('o'); startedAt=$startedAt; sampleCount=1; oldPid=$oldPid; newPid=$newPid; launchReturnedMs=$launchReturnedMs; frames=$frames; status='VISUAL_REVIEW_PENDING'; accepted=$false; firstLaunchAfterUpgrade=$true; meaning='Monotonic host bounds include capture/transport overhead. Existing data/cache retained; first start after in-place update, not identical cache state or a causal speed benchmark.'}
    Write-Output 'ANDROID146_SIX_TIMESTAMPED_FRAMES_CAPTURED'
} catch {
    Save-Json 'stopped' @{at=[DateTime]::UtcNow.ToString('o'); error=$_.Exception.Message; accepted=$false; automaticRetry=$false}
    throw
}
