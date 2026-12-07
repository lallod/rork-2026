# A06: personlige AI-profilvalg

Dette er leveransebevis under eneste `PLAN.md`, ikke en ny arbeidsplan.

## Konkret funn og retting

Appens innstillingsleser hentet skjulte/blokkerte profiler bare fra de vanlige
medlemstabellene. AI-valg ligger i en annen eksisterende tabell/RPC. Derfor ble
lagrede AI-valg utelatt fra felles filtre og gjenopprettingslisten. Generisk
skjul fra swipe kunne dessuten sende AI-ID til en vanlig profilfremmednokkel;
fjerning fra innstillinger fjernet ikke det lagrede AI-valget.

Baseline bruker faktisk innstillingskode med isolert transport. Ti mislykkede
testoppforinger er overlappende kontrakter rundt denne koblingen, ikke ti
uavhengige sikkerhetsfeil. Transportens FK-avslag er simulert; baseline hevder
ikke at den gamle koden ble kjort i staging.

Rettet i klienten:

- Felles lesing inkluderer egne vanlige og AI-skjul-/blokkeringsvalg.
- Nye mal klassifiseres for skriving: AI-RPC for AI, eksisterende tabeller for medlemmer.
- Angring fjerner bare eget valg og bevarer andre mal, valgtyper og andre brukeres valg.
- Operasjonen bindes til innlogget konto; kontobytte stopper videre skriving.
- Ugyldige/feilende svar gir feil, ikke en tilsynelatende tom sikkerhetsliste.
- Profil, chat og rapportering oppdaterer felles innstillingscache etter bekreftelse.
- Gjenoppretting i innstillinger oppfrisker begge cachetypene, ogsa etter usikkert svar.

Ingen SQL, rettighet, admin, MFA, produksjon, bryter, tidsplan eller publisering endret.
Staging er fortsatt **188 aktive / 188 lokale migreringer**.

## Verifikasjon

Bevismappe: [a06-ai-profile-preferences-2026-09-29](verification/a06-ai-profile-preferences-2026-09-29).

| Kontroll | Resultat |
| --- | --- |
| Nye faktiske klient-/cachefunksjoner med isolert transport | 13/13 |
| Profil-/chat-/kontogrensekontroller, inklusive fire nye cacheprøver | 66/66 |
| Eksisterende rapporteringskontroller | 49/49 |
| Eksisterende preferanseskriving/kø/personvern | 7/7 |
| Ny stagingprobes tilgangs-/målvern | 6/6 |
| Delte Auth-/oppryddingsvern | 7/7 |
| Appens TypeScript 6.0.3, `--noEmit` fra Expo-mappen | Bestått |
| ESLint på seks berørte produktfiler | Bestått, ingen utdata |
| Ekte Auth-/HTTP med appens innstillingsfunksjoner | 30/30, 327 HTTP-kall |

HTTP-kjøring: `32ff47ba-86d6-4739-91fe-10cb2ea9f0c1` i staging
`jajzwkfwuoxkvisvznet`. To disponible ordinære medlemmer og en klonet AI-fixture.
Ingen ekte bruker ble redigert. Testene omfatter begge valgtyper, blandede
medlems-/AI-lister, duplikater, oppheving, andre brukeres separate valg,
anonyme skriveavslag og direkte tabellavslag.

Alle fixturekontoer, økter, profiler, skjul-/blokkeringsrader og AI-interaksjoner
ble fjernet og separat etterlest til null. Før-/etteravtrykket for eksisterende
tilstand er identisk:
`3906c4bff5d715f99d1852011cecb094d5648307cf842e4222672dd273b49bed`.
Rå før-/ettermetadata beholdes lokalt under
`tmp/a06-ai-profile-preferences-http/32ff47ba-86d6-4739-91fe-10cb2ea9f0c1`.
Den redigerte koden er ikke publisert til brukerne.

Et første typekontrollforsøk brukte rotmappens eldre TypeScript 5.9.3 mot
Expo-prosjektet og ga en generisk Promise-typefeil i urørt
`lib/media/mediaUploadRecovery.ts:42`. Dette er ikke telt som en ny appfeil eller
skjult som bestått. Expo-prosjektets egen installerte TypeScript 6.0.3 består;
ingen mediekode er endret i denne leveransen.

## Nøyaktige grenser

- Ekte HTTP-prøve bruker faktisk settings-/profilvalgsmodul. Konto-wrapperen er
  isolert til fixturekontoens faste JWT; kontobytte testes lokalt, ikke på telefon.
- Bare tilgjengelige AI-profiler er bevist her. Eksisterende RPC-er filtrerer
  utilgjengelige/pauserte AI-profiler; gjenoppretting rundt den overgangen gjenstår.
- AI-innleggsskjul og udekkede blokkgrenser for innhold/chat/deling gjenstår innen A06.
- Skjul er en personlig visningspreferanse, ikke en ny tilgangsregel for offentlig innhold.
- Blandet lagring bruker eksisterende separate kall, ikke en ny atomisk databaseoperasjon.
  Mislykkede svar må håndteres; lokal prøve viser konvergerende gjentakelse etter usikkert svar.
- Dette er ikke skjermbilder, native trykkprøver eller fysisk iOS-/Android-aksept.
- Ferdige medlemslese-, reaksjons-, rapport-, chat- og mediebevis er ikke åpnet på nytt.

Neste rest registreres bare i `PLAN.md`: personlig aktivitetsskjul og pauserte
AI-profilvalg/udekkede blokkgrenser, deretter tidligere navngitt Storage/RPC-rest.
