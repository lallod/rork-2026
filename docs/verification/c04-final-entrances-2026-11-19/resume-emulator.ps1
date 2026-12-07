$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../..')).Path
$sdk = Join-Path $root 'tmp/c05-android-runtime-20261010/sdk'
$device = Join-Path $root 'tmp/b01-google-play-runtime-20261015'
$emulator = Join-Path $sdk 'emulator/emulator.exe'
$config = Join-Path $device 'avd/B01Google36.avd/config.ini'
$output = Join-Path $root 'tmp/c04-emulator-resume-20261119'
$receipt = Join-Path $PSScriptRoot 'emulator-resume.json'
if ((Test-Path -LiteralPath $output) -or (Test-Path -LiteralPath $receipt)) {
    throw 'Preserve the existing attempt; this helper is single-use.'
}
foreach ($path in @($emulator, $config, (Join-Path $device 'android-home'))) {
    $resolved = (Resolve-Path -LiteralPath $path).Path
    if (-not $resolved.StartsWith($root + '\', [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Unexpected runtime path outside this workspace.'
    }
}
$ini = Get-Content -LiteralPath (Join-Path $device 'avd/B01Google36.ini')
if ($ini -notcontains "path=$device\avd\B01Google36.avd") { throw 'Unexpected AVD data path.' }
$existing = @(Get-CimInstance Win32_Process -Filter "Name='emulator.exe' OR Name='qemu-system-x86_64.exe'")
if ($existing.Count) { throw 'An emulator already exists; do not start another.' }
$listeners = [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
if (@($listeners | Where-Object Port -in @(5570,5571)).Count) { throw 'Device port occupied.' }
$null = New-Item -ItemType Directory -Path $output
$env:ANDROID_HOME = $sdk
$env:ANDROID_SDK_ROOT = $sdk
$env:ANDROID_AVD_HOME = Join-Path $device 'avd'
$env:ANDROID_USER_HOME = Join-Path $device 'android-home'
$flags = @('-avd','B01Google36','-port','5570','-no-snapshot','-no-audio','-no-boot-anim',
    '-gpu','software','-memory','3072','-cores','4','-camera-back','emulated',
    '-camera-front','none','-no-metrics','-crash-report-mode','never')
$stdout = Join-Path $output 'emulator.stdout.log'
$stderr = Join-Path $output 'emulator.stderr.log'
$record = [ordered]@{
    format = 'kurdlove.c04-emulator-resume.v1'
    taskId = 'C04'
    startedAt = [DateTime]::UtcNow.ToString('o')
    candidate = '8072c9e2bebadc14652feae7eac475df9fbb8830'
    avd = 'B01Google36'
    flags = $flags
    configBeforeSha256 = (Get-FileHash -LiteralPath $config -Algorithm SHA256).Hash.ToLowerInvariant()
    priorConfiguration = 'tmp/b01-runtime-gate144-restart-20261115.ps1'
    changedPrerequisite = 'Fresh chat initialized supported control runtime; no emulator window was present.'
    originalChatRuntime = 'One initialization after that new evidence still failed with kernel-assets OS error 3; no reset or further retry.'
    result = 'START_REQUESTED'
    wipe = $false
    snapshotRestore = $false
    apkInstalled = $false
    screenshotAttempted = $false
    emulatorInput = $false
    adbUsed = $false
    login = $false
    accountDataRead = $false
    appCodeChanged = $false
    securityChanged = $false
    publication = $false
    newUserJourneysApproved = @()
}
# Preserve a receipt even if launch or the bounded boot observation fails.
try {
    $process = Start-Process -FilePath $emulator -ArgumentList $flags -WorkingDirectory $root `
        -WindowStyle Hidden -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru
    $record.launcherPid = $process.Id
    $deadline = (Get-Date).AddSeconds(150)
    $boot = @()
    do {
        Start-Sleep -Seconds 3
        $process.Refresh()
        $boot = @(Select-String -LiteralPath $stdout -Pattern 'Boot completed in' -ErrorAction SilentlyContinue)
    } while (-not $process.HasExited -and -not $boot.Count -and (Get-Date) -lt $deadline)
    $record.launcherRunning = -not $process.HasExited
    $record.bootReportedByEmulator = $boot.Count -gt 0
    $record.bootEvidence = @($boot | Select-Object -First 1 | ForEach-Object { $_.Line.Trim() })
    $record.result = if ($record.bootReportedByEmulator) { 'BOOT_REPORTED_NO_UI_ACCEPTANCE' } elseif ($process.HasExited) { 'LAUNCHER_EXITED' } else { 'RUNNING_BOOT_NOT_CONFIRMED' }
    if ($process.HasExited) { $record.exitCode = $process.ExitCode }
} catch {
    $record.result = 'LAUNCH_OR_OBSERVATION_FAILED'
    $record.failure = $_.Exception.Message
    throw
} finally {
    $record.finishedAt = [DateTime]::UtcNow.ToString('o')
    $record.configAfterSha256 = (Get-FileHash -LiteralPath $config -Algorithm SHA256).Hash.ToLowerInvariant()
    $record.next = 'Observe the fresh emulator only through the working supported control session. Prior screenshot failure is not declared fixed; no app test has passed.'
    $record | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $receipt -Encoding UTF8
    $record | ConvertTo-Json -Depth 6
}
