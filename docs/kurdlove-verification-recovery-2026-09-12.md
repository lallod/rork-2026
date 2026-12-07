# KurdLove: gjenopptakbar selfie-verifisering

Dato: 12. september 2026. Andre avgrensede del av arbeidspakke A. **Lokalt implementert, ikke publisert. R02 er fortsatt delvis åpen.**

## Endringer

- Innsending får faste UUID-er for forespørsel og mediepost før første opplasting. Samme app-runtime samler samtidige trykk til én operasjon.
- En versjonert, kontoavgrenset AsyncStorage-logg inneholder bare `version`, `userId`, `requestId` og `mediaAssetId`. Ingen selfie, lokal filadresse, bildelenke eller token lagres i denne loggen.
- Alle verifiseringslesinger og skriv bruker den opprinnelige kontoens token i en egen Supabase-klient uten persistert auth eller automatisk sesjonsbytte. Kontoendring/utlogging stopper senere trinn; allerede utsendte forespørsler kan fremdeles fullføres for opprinnelig konto.
- Det eksisterende `uploadMediaAsset`-inngangspunktet har en eksplisitt resume-variant. Den avklarer eksisterende mediepost og lagringsobjekt før ny opplasting, bruker `upsert: false` og gjenbruker samme primærnøkler.
- Tapte eller feilaktige svar etter medie-/forespørselsinnsetting avklares med lesing. Uavklart resultat beholder gjenopptakingsidentiteten. Ingen verifiserings-retry sletter en potensielt innsendt selfie.
- En allerede innsendt forespørsel gjenbrukes dersom profilstatusen feiler. Profiloppdateringen krever riktig bruker, uendret forrige status, tom `verified_at` og en bekreftet oppdatert rad. En samtidig godkjenning nedgraderes ikke.
- Gamle pending-forespørsler uten lokal logg kan også fullføre manglende profilstatus. Ferdig modererte forespørsler gjenopprettes som faktisk status, ikke som ny pending-forespørsel.
- Verifiseringssiden tilbyr «Continue verification submission» når tidligere selfie kan gjenbrukes, også etter omstart. Kamera/bildevelger låses under innsending/gjenopptakelse og mens en aktiv forespørsel vurderes. Lastingsfeil har egen prøv-igjen-handling.
- Kontoavgrensede callbacks beholdes. Begge statusspørringene oppdateres også etter mislykket innsending. Nye brukerfeil og handlinger har Sorani-tekst; rå leverandørfeil vises ikke i innsendingens feilmelding.

Designretning, navigasjon, andre opplastingsflaters kompensasjon, backend, SQL, RLS, leverandører og den eksisterende admin-kontoen er ikke endret av denne delpakken.

## Verifikasjon

- `node scripts/verification-recovery-behavior-check.cjs`: **50/50** tilfeller består. Bruker faktisk klient-, logg-, opplastings- og kontokode med simulerte transportfeil; inkluderer ni rendringstilstander med simulerte UI-primitiver. Dette er ikke piksel-/native-rendring.
- Dekker avbrudd før/etter hvert skrivetrinn, tapte svar, omstart, dobbelttrykk, uleselig logg, manglende disklagring, A -> B, utlogging, A -> B -> A, gammel forespørsel, null oppdaterte profilrader, godkjenning og avvisning.
- Eksisterende innstillings-/slettetester, API-sesjonstester og rapportmedietester består etter integrasjonen. Den nye suiten inngår i `active-app:media-upload-check`, `app:check` og masterscan.
- `pnpm rork:check` og `pnpm i18n:check` består. Språkinventarene er regenerert av eksisterende verktøy; dette erstatter ikke menneskelig Sorani-korrektur.
- Ny normal Expo webeksport består med demo/E2E-tilgang av og innloggingskrav på. `entry-800f5e3ce8397c15ec86229798d3bb9a.js`, SHA256 `8684C3A6C3C94E5D212D63F725469D1DECE0FB6073E8D1FA70B67867A87E56F7`.
- Eksisterende lokal devserver på `http://127.0.0.1:8098` svarer og viser velkomstsiden; direkte verifiseringsrute krever innlogging. Nettleserens innloggede verifiseringsflyt og native skjermer er ikke bekreftet i denne runden.
- Endelig lokal masterscan: **74/74 PASS**, 34 andre steg ikke kjørt. Bevis: `tmp/master-scan/2026-09-12T20-56-39-055Z-7e572c9e/results.json`. Ingen ny remote CI-kjøring dekker dette lokale treet.

## Hva som fortsatt må verifiseres eller utformes

1. **R02, serverkontrakt:** Prøv klientgenererte UUID-er, storage-listing, eierskap og alle feiltrinn med disponibel vanlig staging-bruker. Ingen slik servertest er kjørt her.
2. **R02, samtidige enheter/faner:** Den lokale operasjonslåsen og loggen er ikke en global unikhetsgaranti. To uavhengige runtimer kan lage forskjellige forespørsels-ID-er. Serverbasert unik aktiv forespørsel/atomisk innsending må avklares separat.
3. **R02, avbrutt opplasting/retention:** Om brukeren aldri prøver igjen, tømmer appdata eller avinstallerer, kan ulenket privat media bli liggende. Denne pakken bevarer det for sikker retry, men innfører ikke automatisk sletting. Et serverbasert, referansebevisst oppryddingsløp med fast retention og brukerens mulighet til å avbryte må være på plass før funksjonen publiseringsgodkjennes. Også ødelagt lokal logg trenger en kontrollert avklarings-/supportvei.
4. **R02, moderering:** Flere klient-/admintrinn er fortsatt ikke én databasetransaksjon. Samtidig avvisning og ny innsending må testes og få en atomisk serverkontrakt. Den lokale compare-and-set-vakten er ikke en erstatning.
5. **R01/R08:** Restart/deaktivering, vanlig utlogging, koordinering med SDK-intern inn-/utlogging og vern av usendte utkast/tilbakenavigasjon er neste lokale arbeid. Denne runden endrer ikke dem.
6. **UI/native:** Innlogget visuell kontroll på korte skjermer, Sorani RTL, faktisk bildevelger, app-kill/restart, nettbytte og tokenutløp på iOS/Android gjenstår. Dating-designen U00 er fortsatt egen senere pakke.

Ingen commit, push, deploy, butikkinnsending, migrering, live selfie-opplasting eller kontoendring er utført.
