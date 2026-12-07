param([Parameter(Mandatory=$true)][string]$Id,[Parameter(Mandatory=$true)][string]$Label,[string]$ExpectedDescription='')
$ErrorActionPreference='Stop';$adb='C:/Users/Lallo/Desktop/codex/1/tmp/c05-android-runtime-20261010/sdk/platform-tools/adb.exe'
& $adb -s emulator-5570 shell uiautomator dump /data/local/tmp/c04-action.xml
& $adb -s emulator-5570 pull /data/local/tmp/c04-action.xml tmp/c04-action.xml
[xml]$ui=Get-Content -LiteralPath tmp/c04-action.xml
$nodes=@($ui.SelectNodes('//node')|Where-Object {$_.'resource-id' -eq $Id})
if($nodes.Count -ne 1){throw 'Exact target not uniquely visible'}
$n=$nodes[0];if($ExpectedDescription -and $n.'content-desc' -ne $ExpectedDescription){throw 'Unexpected current action'}
if($n.bounds -notmatch '^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$'){throw 'Invalid bounds'}
$x=[int](([int]$Matches[1]+[int]$Matches[3])/2);$y=[int](([int]$Matches[2]+[int]$Matches[4])/2)
if($y -lt 100 -or $y -gt 2140){throw 'Target outside safe content area'}
& ./tmp/c04-collectionvariants166-ui.ps1 -Action tap -X $x -Y $y -Shot $Label

