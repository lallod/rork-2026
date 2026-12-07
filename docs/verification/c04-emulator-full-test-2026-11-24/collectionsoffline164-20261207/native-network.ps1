param([ValidateSet('off','on')][string]$Mode,[Parameter(Mandatory=$true)][string]$Label)
$ErrorActionPreference='Stop'
$adb='C:/Users/Lallo/Desktop/codex/1/tmp/c05-android-runtime-20261010/sdk/platform-tools/adb.exe'
$dir='C:/Users/Lallo/Desktop/codex/1/docs/verification/c04-emulator-full-test-2026-11-24/collectionsoffline164-20261207'
function Facts { return @{at=[DateTime]::UtcNow.ToString('o');wifi=((& $adb -s emulator-5570 shell settings get global wifi_on)-join '').Trim();mobile=((& $adb -s emulator-5570 shell settings get global mobile_data)-join '').Trim();airplane=((& $adb -s emulator-5570 shell settings get global airplane_mode_on)-join '').Trim();network=((& $adb -s emulator-5570 shell dumpsys connectivity | Select-String 'Active default network:')-join '').Trim();appPid=((& $adb -s emulator-5570 shell pidof com.kurdlove.app)-join '').Trim()} }
$before=Facts
if($Mode -eq 'off'){
 if($before.wifi -ne '1' -or $before.mobile -ne '1' -or $before.airplane -ne '0' -or $before.network -match 'none'){throw 'Unexpected online baseline'}
 & $adb -s emulator-5570 shell svc wifi disable
 & $adb -s emulator-5570 shell svc data disable
}else{
 & $adb -s emulator-5570 shell svc wifi enable
 & $adb -s emulator-5570 shell svc data enable
}
Start-Sleep -Seconds 3
$after=Facts
$result=@{mode=$Mode;before=$before;after=$after;emulatorOnly=$true}
$receipt=Join-Path $dir ($Label+'.json');if(Test-Path -LiteralPath $receipt){throw 'Receipt exists'}
$result|ConvertTo-Json -Depth 5|Set-Content -LiteralPath $receipt -Encoding utf8NoBOM
if($Mode -eq 'off' -and ($after.wifi -ne '0' -or $after.mobile -ne '0' -or $after.network -notmatch 'none')){throw 'Offline state not established'}
if($Mode -eq 'on' -and ($after.wifi -ne '1' -or $after.mobile -ne '1')){throw 'Network not restored'}
$result|ConvertTo-Json -Depth 5
