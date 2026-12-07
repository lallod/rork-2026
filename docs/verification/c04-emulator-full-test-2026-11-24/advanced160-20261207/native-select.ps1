param([Parameter(Mandatory=$true)][string]$Field,[Parameter(Mandatory=$true)][string]$Option,[Parameter(Mandatory=$true)][string]$Label)
$ErrorActionPreference='Stop'
$adb='C:/Users/Lallo/Desktop/codex/1/tmp/c05-android-runtime-20261010/sdk/platform-tools/adb.exe'
if($Field -notin @('Other languages','Kurdish dialect','Education','Smoking')){throw 'Unexpected filter'}
if($Label -notmatch '^[a-z0-9-]+$'){throw 'Invalid label'}
function Read-FilterUi {
 & $adb -s emulator-5570 shell uiautomator dump /data/local/tmp/c04-advanced-current.xml
 if($LASTEXITCODE -ne 0){throw 'Dump failed'}
 & $adb -s emulator-5570 pull /data/local/tmp/c04-advanced-current.xml tmp/c04-advanced-current.xml
 if($LASTEXITCODE -ne 0){throw 'Pull failed'}
 [xml]$script:currentUi=Get-Content -LiteralPath tmp/c04-advanced-current.xml
}
function Find-Description([string]$description) {return @($script:currentUi.SelectNodes('//node')) | Where-Object { $_.'content-desc' -ceq $description } | Select-Object -First 1}
function Get-VisibleCenter($node) {
 if(!$node -or $node.enabled -ne 'true' -or $node.bounds -notmatch '^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$'){return $null}
 $l=[int]$Matches[1];$t=[int]$Matches[2];$r=[int]$Matches[3];$b=[int]$Matches[4]
 if($t -lt 283 -or $b -gt 2143 -or ($b-$t) -lt 100){return $null}
 return @([int](($l+$r)/2),[int](($t+$b)/2))
}
function Tap-FilterNode($node) {$c=Get-VisibleCenter $node;if(!$c){throw 'Control not fully visible'};& $adb -s emulator-5570 shell input tap $c[0] $c[1];if($LASTEXITCODE -ne 0){throw 'Tap failed'}}
Read-FilterUi
$open=Find-Description 'Open swipe filters'
if($open){if($open.bounds -ne '[918,147][1044,273]'){throw 'Unexpected filter entry'};& $adb -s emulator-5570 shell input tap 981 210;Read-FilterUi}
if(!$script:currentUi.SelectSingleNode('//node[@text="Filters"]')){throw 'Not in filter form'}
$choice=$null
for($i=0;$i -lt 4;$i++){
 $node=Find-Description ($Field+': choices');$center=Get-VisibleCenter $node
 if($center){$choice=$node;break}
 & $adb -s emulator-5570 shell input swipe 1055 1990 1055 930 500
 Read-FilterUi
}
if(!$choice){throw 'Filter selector unreachable'}
Tap-FilterNode $choice
Read-FilterUi
$optionNode=$null
for($i=0;$i -lt 5;$i++){
 $node=Find-Description ($Field+': '+$Option);$center=Get-VisibleCenter $node
 if($center){$optionNode=$node;break}
 & $adb -s emulator-5570 shell input swipe 1055 1990 1055 930 500
 Read-FilterUi
}
if(!$optionNode){throw 'Filter option unreachable'}
Copy-Item -LiteralPath tmp/c04-advanced-current.xml -Destination ('docs/verification/c04-emulator-full-test-2026-11-24/advanced160-20261207/'+$Label+'-option.xml')
Tap-FilterNode $optionNode
& ./tmp/c04-advanced160-ui.ps1 -Shot ($Label+'-selected')
