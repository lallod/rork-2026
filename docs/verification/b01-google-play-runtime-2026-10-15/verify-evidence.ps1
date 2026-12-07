$ErrorActionPreference = 'Stop'
$checks = [System.Collections.Generic.List[object]]::new()
function Check([string]$name, [bool]$condition) {
  $checks.Add([pscustomobject]@{Name=$name;Passed=$condition})
}
function Tree([string]$name) {
  [xml](Get-Content -LiteralPath (Join-Path $PSScriptRoot "$name.xml") -Raw)
}
$runtime = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'runtime-ready.json') -Raw | ConvertFrom-Json
$preservation = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'preservation-and-cleanup.json') -Raw | ConvertFrom-Json
$image = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'image-source.properties') -Raw | ConvertFrom-StringData
Check 'Separate Android 36 runtime booted' ($runtime.Serial -eq 'emulator-5570' -and $runtime.BootCompleted -and $runtime.ApiLevel -eq '36')
Check 'Google Play image revision 7 installed' ($image['Pkg.Revision'] -eq '7' -and $image['SystemImage.TagId'] -eq 'google_apis_playstore' -and $image['SystemImage.Abi'] -eq 'x86_64')
Check 'Google services and Play Store packages present' ($runtime.GmsPath.StartsWith('package:') -and $runtime.PlayStorePath.StartsWith('package:') -and @($runtime.GmsVersion).Count -gt 0)
$welcome = Tree '01-first-open'
Check 'Existing candidate opens the welcome screen' ($null -ne $welcome.SelectSingleNode('//node[@resource-id="welcome-screen" and @package="com.kurdlove.app"]'))
$login = Tree '02-login'
Check 'Native login Google button enabled' ($null -ne $login.SelectSingleNode('//node[@resource-id="auth-google" and @enabled="true"]'))
foreach ($name in @('05-google-account-entry','08-google-retry-ready')) {
  $tree = Tree $name
  Check "$name reaches real Google account-entry UI" ($null -ne $tree.SelectSingleNode('//node[@package="com.google.android.gms" and @text="Sign in with ease"]'))
}
foreach ($name in @('06-google-cancel','09-google-retry-cancel')) {
  $tree = Tree $name
  $same = (Get-FileHash -LiteralPath (Join-Path $PSScriptRoot "$name.xml") -Algorithm SHA256).Hash -eq (Get-FileHash -LiteralPath (Join-Path $PSScriptRoot '02-login.xml') -Algorithm SHA256).Hash
  Check "$name restores unchanged idle login UI" ($same -and $null -ne $tree.SelectSingleNode('//node[@resource-id="auth-google" and @enabled="true"]') -and $null -eq $tree.SelectSingleNode('//node[@package="com.google.android.gms"]'))
}
Check 'Prior AVD file set and metadata preserved' ($preservation.OldAvdFileSetAndMetadataPreserved -and $preservation.OldAvdBaselineFiles -eq 99 -and $preservation.OldAvdCurrentFiles -eq 99)
Check 'APK and web package hashes preserved' ($preservation.ApkUnchanged -and $preservation.WebUnchanged)
Check 'Existing SDK license file preserved' (@($preservation.LicenseChecks).Count -eq 1 -and @($preservation.LicenseChecks | Where-Object {-not $_.Matches}).Count -eq 0)
Check 'Owned emulator and ADB stopped' ($preservation.OwnedEmulatorStopped -and $preservation.OwnedAdbStopped)
$result = [pscustomobject]@{
  At=(Get-Date).ToUniversalTime().ToString('o');Checks=@($checks.ToArray());Passed=@($checks | Where-Object Passed).Count
  Failed=@($checks | Where-Object {-not $_.Passed}).Count
  Scope='Evidence checks for new Google-enabled emulator and signed-out provider entry / Android Back / retry only; not successful sign-in, account isolation, consent, iOS or physical acceptance.'
}
$result | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $PSScriptRoot 'checks.json') -Encoding utf8
$result | ConvertTo-Json -Depth 5
if ($result.Failed -gt 0) { exit 1 }
