# Pakke 62: lokale sendingsforsok etter omstart

Dato: 22. september 2026. Del 1 er fortsatt aapen.

## Levert

- Lokal/demo-chat lagrer forsoks-ID og meldingsinnhold for sending, per eier og mottaker. Etter gjenapning/omstart gjenbrukes ID ved manuelt gjenforsok med samme innhold.
- Tekst, bilde og lyd bruker samme journal. Ingen automatisk sending ved oppstart. Maksimalt 50 uavklarte forsok per samtale; gamle forsok beholdes nar grensen naas.
- Ukjent versjon, feil eier/mottaker, ugyldig innhold og doble ID-er/innhold bevares og stopper endringer.
- Tapt bekreftelse pa journalskriving kontrolleres mot lagrede bytes. Lagringsfeil bruker eksisterende oversettbare meldinger.
- Forsinket klargjoring etter fokus-/kontobytte sender ikke meldingen og oppdaterer ikke gammel UI.
- Allerede lagret melding flyttes ikke nederst og mister ikke lest-status ved gjenforsok. Samme ID med annet innhold kan ikke overskrive historikken.
- Ny kontroll i samlet skanningsmotor og `active-app:local-send-restart-check`.

## Kontroller

294 fokuserte tester bestar:

| Kontroll | Antall |
| --- | ---: |
| local-send-restart-check | 32 |
| local-chat-storage-safety-check | 28 |
| chat-composer-retry-check | 23 |
| chat-image-account-safety-check | 61 |
| chat-voice-text-safety-check | 43 |
| chat-draft-persistence-check | 27 |
| chat-draft-deletion-check | 42 |
| message-outbox-recovery-check | 38 |

Siste nettleserbygg bestod begge forlop ved 390x844 og 360x800: utkastlagring og uklar meldingsbekreftelse fulgt av oppdatering/manuelt gjenforsok. Isolerte lokale data, ingen ekte konto/backend. Skjermbilder i `rork-2026-main/expo/.tmp/local-send-restart/`; bildet fra 360x800 er visuelt kontrollert.

TypeScript, lint, implementasjonsintegritet, testkommandoer (324), skanningsmotorens regresjonstester, produksjonsmiljokontroll og aktiv sprakklassifisering bestar. Sprakdekningstesten bestod etter at NTFS-komprimering ble fjernet fra rapportfilen som ga skrivefeil: 720 filer, 3124 aktive brukerrettede app/backend-tekster, 410 dynamiske monstre, ingen manglende oversettelser. Dette er automatisk katalogdekning, ikke menneskelig korrektur.

Siste cache-tomte JavaScript-eksport for web, iOS og Android bestod med testtilgang av. Utdata: `tmp/local-send-restart-final`. Dette er ikke signerte installasjonsbygg eller fysisk akseptanse. Sentry varsler fortsatt om manglende organisasjon/prosjekt; driftsoppsett er fortsatt aapent. Den separate `expo/dist`-mappen er nettleserens testbygg og skal ikke publiseres.

Byggidentiteter: web `74d38e7a50a2c3f68066dd41f9164004`, iOS `f9cc37c7bb85db7dae83116a111e076a`, Android `1e5fe3f0bed8adb142e2c118a3a6bdd6`.

## Gjenstar

1. **Sendingskvittering og utkast ma fullfores sammen.** Journalen fjernes fortsatt for teksten er varig fjernet fra utkastlageret. Prosessdod akkurat der, eller tap av bade skrive- og lesebekreftelse under fullforing, kan gi et gammelt utkast uten opprinnelig forsoks-ID. Neste avgrensede oppgave gjelder bade lokal og live chat.
2. Live-outbox har fra for egne varige ID-er, men er ikke endret eller ende-til-ende godkjent her. Varige story-svar og avstemming mot serveren gjenstar.
3. Journalen er lokal/demo-spesifikk, ikke del av live-kontosletting. Eieridentitet folger lokale samtaler, ikke backendprosjekt. Oppbevaring, prosjektisolering og samlet brukerbekreftet opprydding av demo-historikk ma avklares. Uavklarte forsok utlopes ikke automatisk.
4. Kryssprosess-/kryssfane-skriving er ikke atomisk. Serialisering gjelder flere skjermer i samme JS-kjoring. Omstart er simulert med delt lagring; fysisk prosessdod er ikke testet.
5. Ingen selvstendig oversikt over gamle forsok eller gjenoppretting av vedleggsfiler. Bilde/lyd krever samme tilgjengelige referanse for aa matche gammelt forsok.
6. Delingskontekst, tekst skrevet under sending, brukerbesluttet gjenoppretting av skadede data, native lyd/bilder og fysisk mobiltest er fortsatt aapne.

Ingen backendendring, ekte kontosletting, commit/push eller publisering.
