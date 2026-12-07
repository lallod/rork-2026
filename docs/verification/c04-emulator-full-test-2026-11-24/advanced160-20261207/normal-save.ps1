param([Parameter(Mandatory=$true)][string]$Label)
$ErrorActionPreference='Stop'
if($Label -notmatch '^[a-z0-9-]+$'){throw 'Invalid evidence label'}
$adb='C:/Users/Lallo/Desktop/codex/1/tmp/c05-android-runtime-20261010/sdk/platform-tools/adb.exe'
$folder='C:/Users/Lallo/Desktop/codex/1/docs/verification/c04-emulator-full-test-2026-11-24/advanced160-20261207'
function Read-AgeUi {
 $remote='/data/local/tmp/c04-age-'+[guid]::NewGuid().ToString('N')+'.xml'
 & $adb -s emulator-5570 shell uiautomator dump $remote
 if($LASTEXITCODE -ne 0){throw 'UI dump failed'}
 & $adb -s emulator-5570 pull $remote tmp/c04-age-current.xml
 if($LASTEXITCODE -ne 0){throw 'UI pull failed'}
}
function Capture-AgeUi([string]$name){
 $target=Join-Path $folder ($name+'.xml')
 if(Test-Path -LiteralPath $target){throw 'Evidence already exists'}
 Copy-Item -LiteralPath tmp/c04-age-current.xml -Destination $target
 & $adb -s emulator-5570 shell screencap -p /data/local/tmp/c04-age-current.png
 & $adb -s emulator-5570 pull /data/local/tmp/c04-age-current.png (Join-Path $folder ($name+'.png'))
 if($LASTEXITCODE -ne 0){throw 'Screenshot failed'}
}
function Tap-ObservedNode($node){
 if(!$node -or $node.enabled -ne 'true'){throw 'Expected enabled control unavailable'}
 if($node.bounds -notmatch '^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$'){throw 'Invalid bounds'}
 $left=[int]$Matches[1];$top=[int]$Matches[2];$right=[int]$Matches[3];$bottom=[int]$Matches[4]
 if($bottom -gt 2143 -or $top -lt 283 -or $bottom -le $top){throw 'Control not fully within content viewport'}
 & $adb -s emulator-5570 shell input tap ([int](($left+$right)/2)) ([int](($top+$bottom)/2))
 if($LASTEXITCODE -ne 0){throw 'Tap failed'}
}
Read-AgeUi
$button=$null
for($i=0;$i -lt 4;$i++){
 [xml]$ui=Get-Content -LiteralPath tmp/c04-age-current.xml
 if(!$ui.SelectSingleNode('//node[@text="Filters"]')){throw 'Not on expected filter form'}
 $button=$ui.SelectSingleNode('//node[@content-desc="Apply swipe filters"]')
 if($button -and $button.bounds -match '^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$' -and [int]$Matches[2] -ge 283 -and [int]$Matches[4] -le 2143 -and [int]$Matches[4] -gt [int]$Matches[2]){break}
 $button=$null
 & $adb -s emulator-5570 shell input swipe 1012 1980 1012 650 500
 Read-AgeUi
}
if(!$button){throw 'Visible Apply button not reached within bound'}
Capture-AgeUi ($Label+'-apply-ready')
Tap-ObservedNode $button
$saved=$false
for($i=0;$i -lt 6;$i++){
 Read-AgeUi
 [xml]$ui=Get-Content -LiteralPath tmp/c04-age-current.xml
 if($ui.SelectSingleNode('//node[@text="Could not save filters"]')){Capture-AgeUi ($Label+'-save-failed');throw 'App reported save failure'}
 if($ui.SelectSingleNode('//node[@text="Filters saved"]') -and $ui.SelectSingleNode('//node[@content-desc="Open swipe filters"]')){$saved=$true;break}
}
if(!$saved){Capture-AgeUi ($Label+'-save-unresolved');throw 'Save did not settle within bound'}
Capture-AgeUi ($Label+'-saved')
$open=$ui.SelectSingleNode('//node[@content-desc="Open swipe filters"]')
if(!$open -or $open.bounds -ne '[918,147][1044,273]' -or $open.enabled -ne 'true'){throw 'Unexpected filter header target'}
& $adb -s emulator-5570 shell input tap 981 210
Read-AgeUi
[xml]$ui=Get-Content -LiteralPath tmp/c04-age-current.xml
if(!$ui.SelectSingleNode('//node[@text="Filters"]')){throw 'Filter form did not reopen'}
Capture-AgeUi ($Label+'-reopened')
$ui.SelectNodes('//node[@text]') | Where-Object {$_.text -match '^\d+-\d+$|^\d+ km$'} | ForEach-Object {$_.text+' '+$_.bounds}
