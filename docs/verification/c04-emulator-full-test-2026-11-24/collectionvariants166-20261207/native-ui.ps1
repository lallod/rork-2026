param([string]$Action='read',[int]$X,[int]$Y,[string]$Value,[string]$Shot)
$ErrorActionPreference='Stop'
$adb='C:/Users/Lallo/Desktop/codex/1/tmp/c05-android-runtime-20261010/sdk/platform-tools/adb.exe'
if($Action -eq 'tap'){ & $adb -s emulator-5570 shell input tap $X $Y  }
if($Action -eq 'text'){ & $adb -s emulator-5570 shell input text $Value  }
if($Action -eq 'back'){ & $adb -s emulator-5570 shell input keyevent 4  }
$remoteXml='/data/local/tmp/c04-ui-'+[guid]::NewGuid().ToString('N')+'.xml'
& $adb -s emulator-5570 shell uiautomator dump $remoteXml 
& $adb -s emulator-5570 pull $remoteXml tmp/c04-current.xml
if($LASTEXITCODE -ne 0){throw 'Fresh native snapshot unavailable'}
[xml]$doc=Get-Content tmp/c04-current.xml
$doc.SelectNodes('//node') | Where-Object { $_.text -or $_.'content-desc' } | ForEach-Object { '{0} {1} {2} focused={3}' -f $_.text,$_.'content-desc',$_.bounds,$_.focused }
if($Shot){
 if($Shot -notmatch '^[a-z0-9-]+$'){throw 'bad filename'}
 $d='docs/verification/c04-emulator-full-test-2026-11-24/collectionvariants166-20261207'
 & $adb -s emulator-5570 shell screencap -p /data/local/tmp/c04-media-current.png
 & $adb -s emulator-5570 pull /data/local/tmp/c04-media-current.png "$d/$Shot.png"  
 Copy-Item -LiteralPath tmp/c04-current.xml -Destination "$d/$Shot.xml"
}



