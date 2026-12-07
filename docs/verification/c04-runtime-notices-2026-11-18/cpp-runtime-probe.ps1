$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
$ndkRelative = 'tmp/c05-android-runtime-20261010/sdk/ndk/27.1.12297006'
$ndk = Join-Path $root $ndkRelative
$outputRelative = 'tmp/c04-native-runtime-proof-20261118'
$output = Join-Path $root $outputRelative
$receipt = Join-Path $PSScriptRoot 'cpp-runtime-probe.json'
if ((Test-Path -LiteralPath $receipt) -or (Test-Path -LiteralPath $output)) { throw 'Preserve existing probe; do not repeat' }
$null = New-Item -ItemType Directory -Path $output
$base = Join-Path $ndk 'toolchains/llvm/prebuilt/windows-x86_64'
$strip = Join-Path $base 'bin/llvm-strip.exe'
$inventory = Get-Content (Join-Path $root 'docs/verification/c04-candidate146-github-2026-11-17/native-license-inventory.json') -Raw | ConvertFrom-Json
$rows = @()
foreach ($config in @(@('arm64-v8a','aarch64-linux-android'), @('x86_64','x86_64-linux-android'))) {
  $abi, $triple = $config
  $sourceRelative = "$ndkRelative/toolchains/llvm/prebuilt/windows-x86_64/sysroot/usr/lib/$triple/libc++_shared.so"
  $source = Join-Path $root $sourceRelative
  $destinationRelative = "$outputRelative/$abi-stripped.so"
  $destination = Join-Path $root $destinationRelative
  & $strip --strip-unneeded -o $destination $source
  if ($LASTEXITCODE -ne 0) { throw 'Isolated strip probe failed' }
  $prior = $inventory.archiveRead.signed.nativeLibraries | Where-Object { $_.entry -eq "lib/$abi/libc++_shared.so" }
  $hash = (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash.ToLowerInvariant()
  $rows += [ordered]@{ abi=$abi; source=$sourceRelative; sourceSha256=(Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash.ToLowerInvariant(); stripped=$destinationRelative; strippedSha256=$hash; priorPackagedSha256=$prior.sha256; match=($hash -eq $prior.sha256); strippedBytes=(Get-Item -LiteralPath $destination).Length; priorPackagedBytes=$prior.bytes }
}
$notice = "$ndkRelative/toolchains/llvm/prebuilt/windows-x86_64/NOTICE"
$result = [ordered]@{ taskIds=@('B06','C04'); recordedAt=[DateTime]::UtcNow.ToString('o'); mode='ONE_ISOLATED_STRIP_UNNEEDED_COMPARISON_NO_APK_CHANGE'; ndk='27.1.12297006'; rows=$rows; notice=$notice; noticeSha256=(Get-FileHash -LiteralPath (Join-Path $root $notice) -Algorithm SHA256).Hash.ToLowerInvariant(); allMatched=(@($rows | Where-Object { -not $_.match }).Count -eq 0); originalBinariesUnchanged=$true; appBuilt=$false; newMobileAcceptance=$false }
$result | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $receipt -Encoding utf8
$result | ConvertTo-Json -Depth 8
