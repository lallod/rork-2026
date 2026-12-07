# Pakke 63: manuell tekstsending og utkastopprydding

Dato: 22. september 2026. Del 1 er fortsatt aapen. Dette er en avgrenset forbedring, ikke full atomisk sendingsgjenoppretting.

## Levert

- Den vanlige sendeknappen i lokal og live chat beholder forsoks-ID til utkastoppryddingen er bekreftet lagret.
- Et fanget redigeringsnummer skiller sendt tekst fra ny tekst, ogsa nar brukeren endrer teksten og skriver de samme ordene igjen.
- Tekst skrevet mens lagringen venter blir beholdt og lagret for sendingsforlopet frigir ID-en.
- Ved feil beholdes teksten synlig. Utkastets Retry-handling husker at den sendte versjonen skal ryddes, ikke lagres tilbake som et nytt utkast.
- En bekreftet lokalt lagret melding fjernes ikke fra visningen ved senere feil i utkastopprydding.
- Sendeknappen og automatisk outbox-gjenforsok starter ikke samtidig i samme chatteskjerm.
- Ny tekst hindrer automatisk bytte til en annen rute/utkastkontekst. Delingskortet markeres brukt mens skjermen lever.

## Kontroll

323 fokuserte tester bestar: 29 nye `chat-send-finalization-check`, 32 omstart, 28 lokal lagring, 23 composer, 61 bilde/konto, 43 lyd/tekst, 27 utkastlagring, 42 utkastsletting og 38 live-outbox. Testene bruker faktisk klientkode og isolert lagring/transport, ikke ekte kontoer. TypeScript, lint og implementasjonsintegritet bestar.

Tre nettleserforlop bestar ved 390x844 og 360x800: utkastlagring, uklar meldingslagring etter oppdatering, og feil ved sletting av utkast etter bekreftet meldingslagring. Sistnevnte bevarer tekst/forsoks-ID, gjenapner siden og fullforer manuelt med bare en lagret melding. Skjermbilder i `rork-2026-main/expo/.tmp/chat-send-finalization/`; feiltilstanden ved 360x800 er visuelt kontrollert.

Etter nettleserkjoringen ble en ekstra kontroll lagt til for tekst skrevet under siste ko-opprydding. Begge lokale/live sendecallbacker er regresjonstestet for dette; hele nettleserforlopet er ikke kjort pa nytt etter denne siste avgrensede kontrollen.

Sprakdekning og klassifisering bestar: 720 kildefiler, 3124 aktive tekster, 410 dynamiske monstre, ingen manglende Sorani-oppslag. Menneskelig korrektur er fortsatt aapen. Windows-rapportfeil ble lost ved aa fjerne NTFS-komprimering fra tre berorte rapportfiler. Testkommandoer (325), skanningsmotorens regresjonstester og differansekontroll bestar.

Siste JavaScript-eksport for web/iOS/Android bestar i `tmp/chat-send-finalization-final`, med testtilgang av. Kontrollert at webpakken har siste kontekstvern og ikke lokal testtilgang. Byggidentiteter: web `3cb7dfa34faa4769488daa2a6b6bbf97`, iOS `57e65fa4ce6e1b392632a383c7046d72`, Android `8fc4e237d5d92b0696395505cea2b3eb`. Dette er ikke signerte/native installasjonsbygg eller fysisk akseptanse. Sentry-oppsett varsler fortsatt om manglende organisasjon/prosjekt. `expo/dist` er separat nettlesertestbygg og skal ikke publiseres.

## Neste, ikke ferdig

1. **Varig kobling mellom sendingskvittering, forsoks-ID, utkastgenerasjon og delingskontekst.** Denne pakken bruker et fanget redigeringsnummer i den aktuelle kontrolleren, ikke en varig kvittering.
2. Automatisk live-gjenforsok etter omstart er ikke koblet til utkastoppryddingen enna. Det kan fortsatt fullfore koelementet mens gammelt utkast finnes. Eldre koelementer uten sikker tilknytning ma ikke fa slette andre utkast.
3. Prosessdod/feil etter varig utkastopprydding, men for frigivelse av forsoks-ID, kan etterlate et allerede sendt forsok. Det ma kunne ryddes uten transport og skilles fra en ny, bevisst melding med samme tekst. Dette gjelder ogsa Retry-knappen for utkast.
4. Binde delingskontekst til den sendte versjonen og bevare brukt-status etter omstart. Fullfor trygg flytting av ny tekst mellom gammel delingsrute og vanlig chat.
5. Automatiske og manuelle operasjoner i forskjellige skjermer/prosesser, varige story-svar, filopprydding og fysisk prosessdodtest er ikke godkjent her.

Ingen backendendring, publisering, commit/push eller ekte kontoendring.
