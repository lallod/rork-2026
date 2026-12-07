$ErrorActionPreference='Stop'
$adb='C:/Users/Lallo/Desktop/codex/1/tmp/c05-android-runtime-20261010/sdk/platform-tools/adb.exe'
$receipt=[ordered]@{at=[DateTime]::UtcNow.ToString('o');phase='cleanup-cache-sync';candidate=166;beforeProcess=((& $adb -s emulator-5570 shell pidof com.kurdlove.app) -join '').Trim();wifi=((& $adb -s emulator-5570 shell settings get global wifi_on) -join '').Trim();appDataCleared=$false}
if($receipt.wifi -ne '1'){throw 'Network is not restored'}
& $adb -s emulator-5570 shell am force-stop com.kurdlove.app
& $adb -s emulator-5570 shell am start -n com.kurdlove.app/.MainActivity
$receipt.afterProcess=((& $adb -s emulator-5570 shell pidof com.kurdlove.app) -join '').Trim()
$receipt | ConvertTo-Json | Set-Content -Encoding utf8 docs/verification/c04-emulator-full-test-2026-11-24/membercollections166-20261207/cleanup-restart.json
