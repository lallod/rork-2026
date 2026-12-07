param(
    [switch]$CaptureOnly,
    [switch]$LoadFunctionsOnly,
    [ValidatePattern('^[a-z0-9-]+$')][string]$CaptureName = '04-stopped-current'
)

$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../../..'))
$out = Split-Path -Parent $PSScriptRoot
$adb = Join-Path $root 'tmp/c05-android-runtime-20261010/sdk/platform-tools/adb.exe'
$serial = 'emulator-5570'
$package = 'com.kurdlove.app'
$expectedApk = 'fc0c5faad4d3d170c6ea2d36e2c4e3ed2e69e1c1948ea97e763c4160675f1012'

function Invoke-Adb([string[]]$Arguments, [switch]$Binary) {
    $info = [Diagnostics.ProcessStartInfo]::new($adb)
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    foreach ($arg in (@('-s', $serial) + $Arguments)) { $info.ArgumentList.Add($arg) }
    $process = [Diagnostics.Process]::new()
    $process.StartInfo = $info
    $stream = [IO.MemoryStream]::new()
    try {
        if (-not $process.Start()) { throw 'ADB did not start' }
        $stderr = $process.StandardError.ReadToEndAsync()
        $copy = $process.StandardOutput.BaseStream.CopyToAsync($stream)
        if (-not $process.WaitForExit(30000)) {
            $process.Kill($true)
            throw 'Bounded ADB command timed out'
        }
        $null = $copy.GetAwaiter().GetResult()
        $errorText = $stderr.GetAwaiter().GetResult()
        if ($process.ExitCode -ne 0) { throw "ADB exit $($process.ExitCode): $errorText" }
        $bytes = $stream.ToArray()
        if ($Binary) { return ,$bytes }
        return [Text.Encoding]::UTF8.GetString($bytes).Trim()
    } finally {
        $stream.Dispose()
        $process.Dispose()
    }
}

function Save-Json([string]$Name, $Value) {
    $target = Join-Path $out "$Name.json"
    $bytes = [Text.UTF8Encoding]::new($false).GetBytes(($Value | ConvertTo-Json -Depth 12) + "`n")
    $file = [IO.File]::Open($target, [IO.FileMode]::CreateNew)
    try { $file.Write($bytes, 0, $bytes.Length) } finally { $file.Dispose() }
}

function Read-Ui {
    $raw = Invoke-Adb @('exec-out', 'uiautomator', 'dump', '/dev/tty')
    $start = $raw.IndexOf('<?xml')
    $end = $raw.LastIndexOf('</hierarchy>')
    if ($start -lt 0 -or $end -lt $start) { throw 'Native hierarchy missing' }
    [xml]$xml = $raw.Substring($start, $end + 12 - $start)
    return @($xml.SelectNodes('//node') | ForEach-Object {
        [pscustomobject]@{ id=$_.'resource-id'; text=$_.text; description=$_.'content-desc'; package=$_.package; bounds=$_.bounds; enabled=$_.enabled; class=$_.class }
    })
}

function Capture([string]$Name) {
    $bytes = Invoke-Adb @('exec-out', 'screencap', '-p') -Binary
    if ([BitConverter]::ToString($bytes[0..7]) -ne '89-50-4E-47-0D-0A-1A-0A') { throw 'Invalid PNG' }
    $target = Join-Path $out "$Name.png"
    $file = [IO.File]::Open($target, [IO.FileMode]::CreateNew)
    try { $file.Write($bytes, 0, $bytes.Length) } finally { $file.Dispose() }
}

function Read-Controls {
    $dump = Invoke-Adb @('shell', 'dumpsys', 'package', $package)
    $apkPath = (Invoke-Adb @('shell', 'pm', 'path', $package)).Replace('package:', '').Trim()
    if ($apkPath -notmatch '^/data/app/[^\r\n]+/base\.apk$') { throw 'Unexpected APK path' }
    $apkHash = (Invoke-Adb @('shell', 'sha256sum', $apkPath)).Split(' ')[0]
    if ($apkHash -ne $expectedApk) { throw 'Installed candidate is not audited Android 145' }
    return [ordered]@{
        version=[regex]::Match($dump, 'versionCode=(\d+)').Groups[1].Value
        appId=[regex]::Match($dump, '(?:appId|userId)=(\d+)').Groups[1].Value
        dataInode=[regex]::Match($dump, 'ceDataInode=(\d+)').Groups[1].Value
        firstInstall=[regex]::Match($dump, 'firstInstallTime=([^\r\n]+)').Groups[1].Value.Trim()
        apkSha256=$apkHash
        api=(Invoke-Adb @('shell', 'getprop', 'ro.build.version.sdk'))
        fontScale=(Invoke-Adb @('shell', 'settings', 'get', 'system', 'font_scale'))
        nightMode=(Invoke-Adb @('shell', 'settings', 'get', 'secure', 'ui_night_mode'))
        airplane=(Invoke-Adb @('shell', 'settings', 'get', 'global', 'airplane_mode_on'))
        proxy=(Invoke-Adb @('shell', 'settings', 'get', 'global', 'http_proxy'))
        reverse=(Invoke-Adb @('reverse', '--list'))
    }
}

function Is-TestProfile($Nodes) {
    return (@($Nodes | Where-Object id -EQ 'profile-edit-button').Count -eq 1 -and
        @($Nodes | Where-Object text -EQ 'lallo.d').Count -ge 1 -and
        @($Nodes | Where-Object text -LIKE 'STAGING TEST A.*').Count -ge 1)
}

if ($LoadFunctionsOnly) { return }
if ($CaptureOnly) {
    Capture $CaptureName
    return
}

if (Test-Path -LiteralPath (Join-Path $out 'before.json')) { throw 'One-shot evidence exists; do not repeat' }
$before = Read-Controls
if ($before.version -ne '145' -or $before.airplane -ne '0' -or $before.proxy -ne 'null' -or $before.reverse) { throw 'Unexpected device configuration' }
$initial = Read-Ui
if (-not (Is-TestProfile $initial)) { throw 'Existing ordinary test profile not visibly established' }
Save-Json 'before' @{ at=[DateTime]::UtcNow.ToString('o'); controls=$before; nodes=$initial; taskId='B01'; sampleCount=1 }
Capture '01-before-profile'

try {
    $oldPid = Invoke-Adb @('shell', 'pidof', $package)
    $startedAt = [DateTime]::UtcNow.ToString('o')
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $launch = Invoke-Adb @('shell', 'am', 'start', '-W', '-S', '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER', '-n', "$package/.MainActivity")
    $launchReturnedMs = $clock.Elapsed.TotalMilliseconds
    Save-Json 'launch' @{ at=[DateTime]::UtcNow.ToString('o'); output=$launch; returnedMs=$launchReturnedMs; oldPid=$oldPid }
    $observations = @()
    $ready = $false
    for ($attempt=0; $attempt -lt 10 -and $clock.Elapsed.TotalSeconds -lt 90; $attempt++) {
        $inspectionStartedMs = $clock.Elapsed.TotalMilliseconds
        $nodes = Read-Ui
        $inspectionReturnedMs = $clock.Elapsed.TotalMilliseconds
        $feed = @($nodes | Where-Object id -EQ 'feed-create-post-composer').Count -eq 1
        $posts = @($nodes | Where-Object { $_.id -match '^post-[0-9a-f]{8}-[0-9a-f-]{27}$' }).Count
        $errorShown = @($nodes | Where-Object { $_.id -eq 'android:id/alertTitle' -or $_.text -match 'Could not load|not responding|keeps stopping' }).Count -gt 0
        $loading = @($nodes | Where-Object { $_.description -eq 'Loading feed posts' }).Count -gt 0
        $observations += [pscustomobject]@{inspectionStartedMs=$inspectionStartedMs; inspectionReturnedMs=$inspectionReturnedMs; feed=$feed; visiblePostCards=$posts; loading=$loading; errorShown=$errorShown}
        Save-Json "observation-$attempt" @{at=[DateTime]::UtcNow.ToString('o'); measurement=$observations[-1]; nodes=$nodes}
        if ($errorShown) { throw 'Native error displayed; do not retry startup automatically' }
        if ($feed -and $posts -gt 0 -and -not $loading) { $ready=$true; break }
        Start-Sleep -Milliseconds 250
    }
    if (-not $ready) { throw 'Feed content not observed within the bounded window' }
    $newPid = Invoke-Adb @('shell', 'pidof', $package)
    if (-not $newPid -or $newPid -eq $oldPid) { throw 'New app process not established' }
    Capture '02-measured-feed'
    Save-Json 'measurement' @{
        startedAt=$startedAt; at=[DateTime]::UtcNow.ToString('o'); sampleCount=1
        launchReturnedMs=$launchReturnedMs; oldPid=$oldPid; newPid=$newPid
        feedContentObservedWithinMs=$observations[-1].inspectionReturnedMs
        screenshotObservedWithinMs=$clock.Elapsed.TotalMilliseconds; observations=$observations
        meaning='Host-side upper bound including ADB launch transport and native hierarchy observation. Process-cold launch with existing data/cache; not a clean install, cold disk/cache, exact draw/network latency or physical performance acceptance.'
    }

    $current = Read-Ui
    $profileButtons = @($current | Where-Object id -EQ 'bottom-nav-profile')
    if ($profileButtons.Count -ne 1 -or $profileButtons[0].enabled -ne 'true') { throw 'Observed profile navigation unavailable' }
    $bounds = [regex]::Match($profileButtons[0].bounds, '^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$')
    if (-not $bounds.Success) { throw 'Invalid observed navigation bounds' }
    $x = [int]( ([int]$bounds.Groups[1].Value + [int]$bounds.Groups[3].Value) / 2 )
    $y = [int]( ([int]$bounds.Groups[2].Value + [int]$bounds.Groups[4].Value) / 2 )
    $null = Invoke-Adb @('shell', 'input', 'tap', [string]$x, [string]$y)
    $restored = Read-Ui
    if (-not (Is-TestProfile $restored)) { throw 'Original test profile not observed after navigation' }
    Capture '03-returned-profile'
    $after = Read-Controls
    if (($before | ConvertTo-Json -Compress) -cne ($after | ConvertTo-Json -Compress)) { throw 'Device controls changed' }
    Save-Json 'postflight' @{at=[DateTime]::UtcNow.ToString('o'); controls=$after; nodes=$restored; originalTestProfileVisible=$true; controlsUnchanged=$true; databaseReadOrWrittenByDriver=$false; sessionSecretsRead=$false}
    Save-Json 'completion' @{at=[DateTime]::UtcNow.ToString('o'); taskId='B01'; status='MEASURED_VISUAL_REVIEW_PENDING'; accepted=$false; sampleCount=1; candidate=145; newBuild=$false; newLogin=$false; settingsChanged=$false; newExport=$false; emailSent=$false; published=$false}
    Write-Output (@{status='MEASURED_VISUAL_REVIEW_PENDING'; feedContentObservedWithinMs=$observations[-1].inspectionReturnedMs; sampleCount=1; originalProfileReturned=$true} | ConvertTo-Json -Compress)
} catch {
    Save-Json 'stopped' @{at=[DateTime]::UtcNow.ToString('o'); error=$_.Exception.Message; accepted=$false; automaticRetry=$false; note='No logout, cache/data clear, credential or security-setting change is attempted.'}
    throw
}
