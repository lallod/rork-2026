# A06: AI-blokkering og nye kontaktforsøk

Avgrenset leveransebevis under eneste `PLAN.md`, ikke en ny plan.

## Funn og avgrensning

Appens profilside avviser følge-/datinghandlinger når en profil er blokkert.
Serverens profilfunksjon manglet tilsvarende vern. Vanlig innlogget rolle kunne
fortsatt registrere `follow`, `like`, `superlike` og `photo_request` mot eget
blokkerte AI-mål. Tjenestekontaktfunksjonen tillot også en ny kontaktforespørsel
til en AI-tjeneste eid av den blokkerte profilen.

Baseline `8f179544-b5ec-4974-b218-0770e8b4767b` gjenskapte **10 overlappende
avvik**: fem handlinger ble godtatt og skrev rader. Dette er to manglende
serverkontroller, ikke ti uavhengige feil. 64 positive/bevarte kontroller bestod;
avvikene registreres separat fra disse kontrollene.

Tidligere chat-/delingsbevis ble lest før prøven. Den nye prøven kompletterer
disse med fire blokkerte AI-delingsmål, annen mottaker, egne historikkrader og
gjenoppretting. Nye meldinger og gjentatte sendeforsøk til blokkert mottaker
avvises allerede; egne historikkrader beholdes uten å bli synlige for andre.
Ingen ny chat-, historikk- eller delingsfunksjon er nødvendig for disse tilfellene.

## Kandidat

Kun `supabase/migrations/202609300001_ai_blocked_contact_guards.sql`:

- Profilfunksjonen avviser bare nye, aktiverte kontakt-/datingvalg når den
  innloggede brukeren har blokkert akkurat målprofilen.
- Tjenestekontakt avvises når den innloggede brukeren har blokkert forfatteren
  til akkurat den etterspurte AI-tjenesten.
- Fjerning av egne valg og oppheving av blokkering bevares. Private valg som
  lagring, skjuling og passering endres ikke. «Skjul» blir ikke en kontaktblokk.
- Andre medlemmer og urelaterte AI-mål påvirkes ikke.
- Eksisterende feilmeldingstekster gjenbrukes. Ingen frontend-/språkendring.
- Ingen endring i signaturer, rettigheter, lesefunksjoner, tabeller, hjelpefunksjoner
  eller tidligere 016-retting for gjenoppretting under pause.

SHA-256: `ccc9b224a4fc60f1ee40d8adb4a08e8be558c47a15e6babd2a06ce4d05c905d3`.
Pakken er **godkjent, aktivert og etterprøvd i staging**. Eierens «Neste» svarte
på forespørselen om kun denne migreringen og ekte HTTP-ettertest. **190 aktive /
190 lokale migreringer**. Ingen aktiverings-/ettertestrest for denne pakken.

## Verifikasjon

| Kontroll | Resultat |
| --- | --- |
| Kandidat `d6a693db-d8df-47cb-bd0d-b09e6849a69a` | 75/75, ingen gjenværende avvik i denne prøven |
| Kandidat-/omfangs-/miljøvern | 7/7 |
| Berørte faktiske profilklient-/kontogrenseprøver | 66/66 med isolert transport |
| Begge stagingtransaksjoner tilbakeført | Bekreftet |
| Uavhengig etterlesing og null testrester | Bekreftet i begge runder |
| Eksakt stagingaktivering, atomisk og separat etterlest | Bekreftet, kun to funksjoner og migreringspost |
| Aktiveringsvern | 6/6 |
| Ekte Auth-/HTTP-ettertest med appfunksjoner | 89/89, 369 HTTP-kall |
| HTTP-prøvevern og delte Auth-/miljøvern | 6/6 og 7/7 |
| To ordinære Auth-kontoer og alle HTTP-fixturer ryddet | Null rester, separat eksisterende tilstand uendret |

Hver stagingrunde brukte to transaksjonelle ordinære medlemmer, to nye AI-profiler
og tre nye AI-aktiviteter. Bare disse fixturene ble endret. Rollback omfattet alle
valg, tjenestekontakter, meldinger og kandidatdefinisjoner. Separat forbindelse
fant null rester og identisk eksisterende tilstand, inkludert tidligere schema,
data, migreringshistorikk, admin/MFA og brytere.

- Før/etter: `15c8c2f27d0fde904ffc909ffaa50f381cdf5fa19fe9aba1a87269273330770e`.
- Kandidat i transaksjonen: `c887e3d8c6f12236b80360fe93f7a13a0634a806cc7593c013f589ecd0031ce7`.
- Automatisk differansekontroll tillater bare de to eksakte klausulinnsettingene.

[Bevismappe](verification/a06-ai-blocked-contact-2026-09-30) inneholder resultater,
før-/kandidatmetadata, kildeavtrykk, godkjenningsmanifest og rollbackreferanse.
Rå ettermetadata ligger under `tmp/a06-ai-blocked-contact` med kjørings-ID-ene over.

## Aktivering og ekte ettertest

Aktivering `401a3d6d-cfb3-4bff-897e-9f692e5f2c4b` kontrollerte eksakt kildeavtrykk,
godkjent førtilstand og kandidat under lås. Separate etterlesinger bekreftet riktig
skjema og uendrede eksisterende data. Ingen rettigheter eller andre funksjoner endret.
[Aktiveringskvittering](verification/a06-ai-blocked-contact-2026-09-30/activation-receipt.json).

HTTP-runde `5c91a7d1-4d20-4174-a1a4-dde2260ed186` brukte ekte ordinære Auth-token
og appens faktiske profilvalg-, preferanse- og tjenestekontaktfunksjoner.
Alle fire kontaktvalg ble prøvd før blokkering, under blokkering, med fjerning av
eksisterende valg og etter oppheving. Avviste kall endret ingen valgrader.
Tjenestekontakt, andre medlemmer, urelatert AI-mål, skjul uten blokkering og private
valg ble kontrollert. Egen historikk beholdes; nye meldinger/gjentakelser og deling
av blokkert profil/innlegg/arrangement/tjeneste avvises uten å ramme andre medlemmer.
Anonyme skriveforsøk avvises. [Resultater](verification/a06-ai-blocked-contact-2026-09-30/http-results.json).

To vanlige testkontoer, to AI-profiler, tre AI-aktiviteter og tilhørende valg,
kontakter og meldinger er slettet. Separat før-/etteravtrykk er identisk:
`a5b0a2ee342fddccf33ad122c59d9ee10bb86a81ce6d4f86a2cf35926d509be2`.
Første lokale verntest hadde en testhjelper som erstattet eksplisitt manglende token
med standardtoken. Kun testen ble rettet før HTTP-kjøringen; ingen produktendring
eller mislykket remote-runde. Rå HTTP-metadata ligger under
`tmp/a06-ai-blocked-contact-http/5c91a7d1-4d20-4174-a1a4-dde2260ed186`.

## Ikke erklært ferdig

Den tidligere tilbakeførte databaseprøven er nå supplert med ekte Auth-/HTTP-bevis.
Kontobindingen i testopplegget er fast til hver testkonto; samtidige kontobytter
dekkes av tidligere lokale klientprøver, ikke denne HTTP-runden. Mobil-UI og fysisk
enhetstest er ikke utført her.

Offentlig AI-innholdslesing er ikke gjort om til en ny privatlivsmodell.
Øvrige reaksjons-/kommentar-/svar-/omtalegrenser er ikke lukket av denne prøven.
Storage, eldre signerte lenker, privilegerte RPC-er og arbeidertilgang/tidsplan
beholder sin plass i hovedplanen. Ingen produksjonsendring, adminendring,
publisering, commit/push eller global bryterendring er utført.
