# A06: Skrivevern for blokkert AI-innhold

Leveransebevis under eneste `PLAN.md`, ikke en ny arbeidsplan.

## Status

**Aktivert i staging og består 132/132 ekte Auth-/HTTP-etterkontroller.**
191 aktive / 191 lokale migreringer. Eierens «Neste» godkjente kun den eksakte
pakken `202609300002_ai_blocked_content_write_guards.sql` og ekte ettertest.
Ingen ventende aktivering eller ettertest for denne pakken. Tidligere
109/109 tilbakeførte kandidatkontroller beholdes som forberedende bevis.
Produksjon, eksisterende administrator/MFA, brytere og tidsplaner er urørt.

Tidligere kontaktvern 001 og lese-/reaksjons-/gjenopprettingsbevis beholdes.
Denne prøven undersøker bare egne AI-profilblokkeringer ved nye innholdshandlinger
og et konkret manglende forfattervern i kommentaroppretting.

## Gjenskapte Avvik

Baseline `05301dac-b220-4351-a9c2-fe19963e29a0` fullførte 72 positive/bevarte
kontroller. Av 36 separate observasjoner viste 34 et avvik fra forventningen:
18 skriveforsøk ble uventet godtatt, og 16 av dem endret data. Gjentatt lik på
medlemskommentar og gjentatt RSVP kunne lykkes uten å endre raden. Dette er
overlappende symptomer på fem manglende blokkeringskontroller og ett manglende
forfattervern, ikke 34 uavhengige feil.

- Nye og gjentatte reaksjoner på innlegg/story og AI-kommentarer, samt RSVP,
  godtok egen blokkering av hovedinnholdets AI-forfatter.
- AI-kommentarreaksjonen godtok også blokkering av selve kommentarens AI-forfatter.
- Reaksjoner på vanlige medlemskommentarer godtok blokkering av AI-innleggets forfatter.
- Kommentarer, svar og nye/endrede/gjenopprettede omtaler kunne skrives mot
  innhold fra en AI-profil som brukeren selv hadde blokkert.
- Kommentaroppretting kontrollerte ikke at AI-innleggets forfatter var tilgjengelig.
  Kommentaren kunne derfor opprettes mens forfatteren var pauset.

## Avgrenset Retting

Seks klausuler i fem eksisterende funksjoner:

| Funksjon | Endring |
| --- | --- |
| set_beta_synthetic_activity_interaction | Nye `like`/`rsvp` avvises ved egen blokkering av målforfatter eller AI-kommentarens hovedforfatter |
| set_beta_synthetic_post_comment_reaction | Ny lik avvises ved egen blokkering av AI-innleggets forfatter |
| create_beta_synthetic_post_comment | Eksisterende tilgjengelighetsfunksjon brukes for forfattervern; egen blokkering av forfatter avviser innsending |
| create_beta_synthetic_question_answer | Egen blokkering av AI-spørsmålets forfatter avviser innsending |
| upsert_beta_synthetic_service_review | Egen blokkering av AI-tjenestens forfatter avviser oppretting, endring og gjenoppretting |

SHA-256: `1935dad08507c867f2c9d24185dfc0809ec0fb5bf8f3aa968c783247b65badcf`.

Egne reaksjonsfjerninger, avmelding og sletting av egne kommentarer/svar/omtaler
bevares. Lagre, skjule og visningsregistrering endres ikke. Skjuling uten blokkering
blir ikke en kontaktblokk. Andre medlemmer og innhold fra urelaterte AI-forfattere
påvirkes ikke. Oppheving av blokkering gjenoppretter normale handlinger.

Ingen endring i delte hjelpefunksjoner, lesere, slettefunksjoner, tabeller,
rettigheter, signaturer eller feilmeldingstekster. Tidligere 013-/016-vern beholdes.
Ingen frontend-/oversettelsesendring nødvendig for denne pakken.

## Verifikasjon

| Kontroll | Resultat |
| --- | --- |
| [Baseline](verification/a06-ai-blocked-content-2026-09-30/baseline-results.json) | 72 bevarte kontroller; 34 overlappende avviksobservasjoner |
| [Kandidat](verification/a06-ai-blocked-content-2026-09-30/candidate-results.json) | 109/109, null gjenværende avvik i prøven |
| [Kandidat-/miljø-/differansevern](verification/a06-ai-blocked-content-2026-09-30/candidate-safety.tap) | 8/8 |
| Eksakt kandidatdifferanse | Bare seks klausuler i fem funksjoner; øvrig skjema, data, rettigheter og migreringshistorikk uendret |
| Full tilbakeføring og separat etterlesing | Bekreftet i alle tre databasekjøringer |
| Testrester | Null ordinære brukere, AI-profiler/aktiviteter, valg, kommentarer, reaksjoner, svar og omtaler |
| [Aktiveringskvittering](verification/a06-ai-blocked-content-2026-09-30/activation-receipt.json) | Eksakt kandidat, atomisk aktivering og separat etterlesing; eksisterende data uendret |
| [Ekte Auth-/HTTP](verification/a06-ai-blocked-content-2026-09-30/http-results.json) | 132/132, 663 HTTP-kall; faktisk appkode for skriving og egne slettinger |
| [Aktiveringsvern](verification/a06-ai-blocked-content-2026-09-30/activation-safety.tap) | 6/6 |
| [HTTP-vern](verification/a06-ai-blocked-content-2026-09-30/http-safety.tap) og [delte vern](verification/a06-ai-blocked-content-2026-09-30/shared-http-safety.tap) | 6/6 og 7/7 |

Kandidatrunde: `db456403-080d-46f9-8730-584c3402b566`.
Før/etter: `e1c1936fcbd101ba712385bcb2fdfb04d91aa29f2e24b95ccf260158761c23d9`.
Kandidat i transaksjonen: `8fa9209a99e26f0539c464fbe1d9201d242e715d4305def6ba5c4bb1dd0f0f14`.

Hver runde brukte to transaksjonslokale ordinære medlemmer, to kopierte AI-fixturer
og seks AI-aktiviteter med én medlemskommentar. Den offentlige testforfatterens
profilbilde var bare en transaksjonell metadatareferanse; ingen Storage-fil ble
lastet opp. Testinnhold og kandidat-SQL ble tilbakeført samlet.

Første probe hadde en feil importsti som ble rettet før nettverkskontakt. Første
databasekjøring stoppet ved en privat testforfatter som korrekt gjorde en
medlemskommentar utilgjengelig. Fixture ble gjort offentlig med eksisterende
fullføringskrav før ny baseline. Dette var testoppsettfeil, ikke produktfeil.
[Diagnostisk runde](verification/a06-ai-blocked-content-2026-09-30/fixture-diagnostic-results.json)
ble også tilbakeført med uendret separat etterlesing og null rester.

[Pakkemanifest](verification/a06-ai-blocked-content-2026-09-30/candidate-package.json),
[kildeavtrykk](verification/a06-ai-blocked-content-2026-09-30/source-manifest.json),
[førtilstand](verification/a06-ai-blocked-content-2026-09-30/before.json),
[kandidattilstand](verification/a06-ai-blocked-content-2026-09-30/candidate.json) og
[rollbackreferanse](verification/a06-ai-blocked-content-2026-09-30/rollback-reference.sql)
er lagret. Rå før-/ettermetadata finnes under `tmp/a06-ai-blocked-content`.

## Aktivering Og Ettertest

Aktivering `480fb064-a459-4369-a1f5-4a41c19e16cb` kontrollerte eksakt SQL,
kildeavtrykk og godkjent førtilstand under lås. De fem funksjonene og én
migreringspost ble aktivert samlet. Separat forbindelse bekreftet riktig
kandidat og uendrede eksisterende data; ingen ekstra SQL-endring nødvendig.

HTTP-runde `37ff47c9-e838-4fb7-b3fa-be635da1a08d` brukte to vanlige Auth-kontoer
og deres egne utstedte token. Appens faktiske funksjoner ble lastet uendret fra
`social.ts`, `questions.ts`, `services.ts`, `syntheticInteractions.ts` og
innstillingsfunksjonene. Ingen simulerte serversvar erstattet transporten.

- Nye og gjentatte reaksjoner/RSVP avvises ved blokkering av hovedforfatteren;
  AI-kommentarer kontrollerer også blokkering av kommentarforfatteren.
- Egne reaksjonsfjerninger og avmelding fungerer mens profilen er blokkert.
- Oppretting/endring/gjenoppretting av kommentarer, svar og omtaler avvises
  ved egen blokkering; feilforsøk etterlater data uendret.
- Egne slettinger gjennom appfunksjonene fungerer; andres slettinger avvises.
- Oppheving av blokkering gjenoppretter handlingene. Andre medlemmer og
  urelaterte AI-forfattere påvirkes ikke.
- Skjul uten blokkering, lagring, aktivitetsskjul og visningsregistrering
  beholder tidligere virkemåte.
- Pauset AI-forfatter avviser kommentaroppretting; gjenåpnet forfatter fungerer.
- Anonyme skrivekall til alle fem funksjonene avvises.

Begge ordinære kontoer, økter, testprofilmetadata, samtykkefiksturer, to AI-profiler,
seks AI-aktiviteter og tilhørende reaksjoner/svar/omtaler er ryddet. Null rester er
bekreftet. Ingen Storage-fil ble opprettet. Separat før-/etteravtrykk er identisk:
`eac133416adb95aa56d5db8c4548ffceda239c164c11d86bab7dfbe4f04bd4fd`.

Første HTTP-runde bestod uten test- eller produktrettinger. Ingen frontendendring,
deploy, produksjonsendring, admin-/MFA-endring eller global bryterendring er gjort.
[Leveransekilder](verification/a06-ai-blocked-content-2026-09-30/activation-http-source-manifest.json)
er festet med avtrykk. Rå metadata ligger under
`tmp/a06-ai-blocked-content-http/37ff47c9-e838-4fb7-b3fa-be635da1a08d`.

## Grenser

Den tidligere tilbakeførte databaseprøven er supplert med ekte Auth-/PostgREST-bevis.
Testoppleggets kontobinding er fast per testkonto; samtidige kontobytter omfattes
av tidligere lokale klientbevis, ikke denne runden. Visuell/native aksept inngår
ikke. Offentlige AI-leseregler endres ikke
til en ny privatlivsmodell. Tidligere lesing og medlemsblokkretninger testes ikke
om igjen uten relevant endring. Storage/eldre signerte lenker, privilegerte RPC-er
og arbeidertilgang/tidsplan beholder sin plass i hovedplanen.
