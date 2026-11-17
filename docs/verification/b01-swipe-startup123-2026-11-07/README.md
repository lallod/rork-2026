# B01 / S06: førstesveip etter oppstart, Android 123

Dato: 7. november 2026. Dette er testbevis under `PLAN.md`, ikke en ny plan.

**Avgrenset funksjonstest bestått. Uavbrutt emulatorstabilitet og fysisk sveipeytelse er ikke godkjent.**

## Hva som ble avklart

Den eldre observasjonen i [sveipetesten fra 6. november](../b01-swipe-gestures-2026-11-06/README.md)
ble undersøkt uten å endre appen eller backend. Samme korte ADB-sveip ga ingen
handling ved to appstarter, mens en identisk gjentakelse etter første start
lagret én Like. Ingen handling ble sendt til et ekte medlem.

En avgrenset målehjelper gjenskapte den tidsstyrte injeksjonen etter en tredje
appstart. [Hendelsesloggen](cold-3-input-events.json) viser fem MOVE-hendelser:
siste MOVE var x=446,57 fra start x=270, altså bare 176,57 piksler.
Denne injeksjonen returnerte først ved 1007 ms, etter gestens budsjett på 350 ms.
UP ble sendt ved x=870 uten flere MOVE-hendelser. Skjermmålene er 1080x2400 ved
420 dpi; appens terskel tilsvarer 270 piksler. Den målte bevegelsen var dermed
for kort til å utløse en Like.

Dette stemmer med tidsløkken og synkron injeksjon i
[Androids InputShellCommand](https://raw.githubusercontent.com/aosp-mirror/platform_frameworks_base/master/services/core/java/com/android/server/input/InputShellCommand.java).
Den installerte React Native-kilden oppdaterer `gestureState.dx` ved MOVE,
ikke ved release. Kildehashene er lagret i [input-geometry.json](input-geometry.json).
Målingen forklarer den gjenskapte testbegrensningen, men beviser ikke årsaken
til enhver tidligere hendelse uten slik logging.

## Ettertest med komplette bevegelsespunkter

Testmetoden sender nå 20 MOVE-hendelser, inkludert sluttpunktet før UP.
Dette er en funksjonstest, ikke en 350-ms ytelsestest: synkron injeksjon i
emulatoren brukte flere sekunder. Det er ikke lagt inn oppvarmingstrykk i appen.

| Prøve | Første komplette sveip | Lagring | Angre |
| --- | --- | --- | --- |
| Appstart 1, `cold-4` | Bestått | Nøyaktig én test-Like | Fjernet |
| Appstart 2, `cold-5` | Bestått | Nøyaktig én test-Like | Fjernet |
| Android-omstart, `reboot-1` | Bestått etter systemgjenoppretting | Nøyaktig én test-Like | Fjernet |

Før hvert sveip ble den synlige, merkede AI-testprofilen Viyan kontrollert.
Bekreftelsen og neste kort ble dokumentert; databasen bekrefter riktig mål
og ingen andre nye interaksjoner. Første skjermlesing etter siste Angre var
fortsatt i ventetilstand. En ny, lesende kontroll bekreftet «Last swipe undone»;
Angre ble ikke trykket på nytt. Se [sluttkontrollen](reboot-1-rewind-settled.json).

## Emulatorforbehold

Etter Android-omstarten viste systemet
[«System UI isn't responding»](reboot-after-load.png). Ett valg av «Wait»
gjenopprettet visningen og beholdt innloggingen. Dette var en systemdialog,
ikke dokumentasjon på en KurdLove-krasj. Testen teller ikke som uavbrutt
oppstartsstabilitet. Den gamle Windows-krasjårsaken er heller ikke bevist rettet.
[Windows-kontrollen](host-final.json) viser samme emulatorprosess og ingen
ny relevant Windows-krasj i dette testvinduet.

En midlertidig UI-dumpfeil og en navnekollisjon i testskriptet ble håndtert
uten nye apphandlinger eller ekstra Android-omstart. Ingen emulatorwiping,
reinstallasjon, lagringslesing av innlogging eller innsprøyting av sesjon ble brukt.

## Tilbakeføring og omfang

- Alle fire vellykkede test-Likes, inkludert den tidlige gjentakelsen, ble angret.
- Midlertidig by, avstand og intensjonsfilter ble nøyaktig tilbakeført.
- Alle 119 tabellkontroller og serverens sikkerhetskontroller samsvarer med baseline.
- 517 arbeidsfiler, 517 kandidatfiler og installert APK er uendret.
- Appidentitet, tillatelser, nettverksmodus, tekststørrelse og tidssone er bevart.
- Berøringssporet er slått tilbake til opprinnelig verdi; målehjelperen er fjernet fra emulatoren.
- [Avsluttende feed](final-feed.png) er visuelt kontrollert. Den tidligere `99-restored-feed.png` viser bare oppstart, ikke godkjent sluttvisning.

Se [cleanup.json](cleanup.json), [postflight.json](postflight.json) og
[completion.json](completion.json). Ingen produktkode, produksjon, admin,
MFA, e-post, kjøp, OTA eller butikkpublisering ble endret.
S06 som helhet, mottakertester, kontobyttegrenser, iOS, skjermleser og fysisk
mobilaksept er ikke godkjent av denne avgrensede prøven.
