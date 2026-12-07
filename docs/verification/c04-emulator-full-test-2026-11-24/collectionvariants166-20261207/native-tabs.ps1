param([ValidateSet('saved','liked','grid')][string]$Tab,[Parameter(Mandatory=$true)][string]$Label)
$ErrorActionPreference='Stop';$adb='C:/Users/Lallo/Desktop/codex/1/tmp/c05-android-runtime-20261010/sdk/platform-tools/adb.exe'
function Read-Ui{& $adb -s emulator-5570 shell uiautomator dump /data/local/tmp/c04-tabs.xml;& $adb -s emulator-5570 pull /data/local/tmp/c04-tabs.xml tmp/c04-tabs.xml;[xml]$script:ui=Get-Content -LiteralPath tmp/c04-tabs.xml}
Read-Ui
if(!$script:ui.SelectSingleNode('//node[@resource-id="profile-settings-button"]')){if(!$script:ui.SelectSingleNode('//node[@content-desc="Profile" or @content-desc="پرۆفایل"]')){throw 'Profile tab unavailable'};& $adb -s emulator-5570 shell input tap 964 2240;Read-Ui}
$target=$null
for($i=0;$i -lt 6;$i++){
 $n=$script:ui.SelectSingleNode('//node[@resource-id="profile-tab-'+$Tab+'"]')
 if($n -and $n.bounds -match '^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$' -and [int]$Matches[2] -ge 299 -and [int]$Matches[4] -le 2143 -and ([int]$Matches[4]-[int]$Matches[2]) -gt 100){$target=@([int](([int]$Matches[1]+[int]$Matches[3])/2),[int](([int]$Matches[2]+[int]$Matches[4])/2));break}
 & $adb -s emulator-5570 shell input swipe 1055 1980 1055 650 500;Read-Ui
}
if(!$target){throw 'Profile content tab not reached'}
& ./tmp/c04-collectionvariants166-ui.ps1 -Action tap -X $target[0] -Y $target[1] -Shot $Label


