# A06: egne sikkerhetsvalg under AI-pause

Leveransebevis under eneste `PLAN.md`. Ingen ny plan eller generell scan.

## Funn

Tilgjengelige AI-profiler og innlegg støtter egne skjul-/blokkeringsvalg og
angring. Når profilen/innlegget pauses, innlegget skjules av moderator eller
AI-forfatteren pauses, filtrerer de eksisterende funksjonene også bort egne
lagrede valg. Samtidig avvises fjerning av valgene. Dermed kan brukeren ikke
rydde listen mens innholdet er utilgjengelig; valget dukker opp igjen senere.

Gjenskapt med vanlige, ikke-administrative databaseroller i en transaksjon som
ble rullet tilbake. **15 overlappende avvik** gjelder to lese-/skrivekontrakter
(profilvalg og innleggsskjul), ikke 15 uavhengige sikkerhetshull. Baseline hadde
37 beståtte oppsett-/avgrensningskontroller; avvikene registreres separat.

## Avgrenset kandidat

Kun `supabase/migrations/202609290016_ai_personal_safety_restoration.sql`.

- Egne profil-ID-er for `hide`/`block` beholdes i brukerens personlige liste.
- Egne innleggs-ID-er for `hide` beholdes også mens innlegget er utilgjengelig.
- Bare fjerning av egne sikkerhetsvalg tillates uten offentlig tilgjengelighet.
- Innlogging og aktiv ordinær konto kreves fortsatt for skriving.
- Kvitteringen for utilgjengelige mål viser ingen innholdstekst, metadata eller
  andres antall. `count: 0` er en nøytral kvittering, ikke en global telling.
- Andre brukeres valg, offentlig innholdslesing, reaksjoner/følging, hovedinnholdsvern,
  rettigheter og alle andre funksjoner beholdes uendret.

Dette er en klientpreferanse, ikke en åpning av tilgang til skjult innhold.
Eksisterende klientkode fra forrige leveranse håndterer begge ID-listene og
kvitteringene; ingen ny frontendendring i denne runden.

SHA-256: `d732ab255342cea96419a4109c664eda74127c7d16c9a9d7e4a81e04edeec839`.
Pakken er **godkjent, aktivert og etterprøvd i staging 30. september (Oslo)**.
Eierens «Neste» besvarte den eksakte forespørselen om kun denne pakken.
Staging har 189 aktive migreringer, arbeidsmappen har 189. Ingen ventende
aktivering eller ettertest for 016. Produksjon er ikke omfattet.

## Bevis

| Kontroll | Resultat |
| --- | --- |
| Baseline `b2145904-fcac-4282-83e3-65196f1d8859` | 15 gjenskapte avvik; rollback bekreftet |
| Kandidat `5e889084-68f3-4261-8f28-ce68fb483be9` | 54/54 kontroller, null avvik; rollback bekreftet |
| Nøyaktig SQL-/omfangs-/miljøvern | 7/7 |
| Eksisterende faktiske aktivitetsklient-/kontogrenseprøver | 133/133 |
| Forrige profilpreferanse-/cacheprøver | 13/13 |
| Atomisk aktivering og separat etterlesing | PASS; bare fire klausuler og én historikkrad |
| Aktiveringsvern / HTTP-prøvevern / delte Auth-vern | 6/6 + 6/6 + 7/7 |
| Ekte Auth-/HTTP-ettertest med faktiske appfunksjoner | 85/85 |

Kandidatprøven dekker tilgjengelig positiv kontroll, pauset profil, pauset innlegg,
moderatorskjult innlegg, pauset forfatter, egne/fremmede valg, bevarte sperrer for
innhold/engasjement/følging/liking, avvist ny skjuling mot utilgjengelig mål,
anonyme skriveavslag og idempotent fjerning av ukjent ID uten eksistensavsløring.

Begge databasekjøringer brukte kun to transaksjonelle ordinære medlemmer, én
AI-profil og ett AI-innlegg. Alle rader og kandidatdefinisjoner ble rullet tilbake.
Separat forbindelse fant null testrester og uendret eksisterende tilstand:

- Før/etter: `7d4efece373a24cda337e36d899f69f27f51296dde0e13100f61cdde8c0c7659`.
- Kandidat inne i transaksjonen: `8f1e75e507d753982ecf43e315b41dccd53035a6dc75ec0f2aa78e23c3a21af3`.
- Automatisk sammenligning tillot bare fire eksakte klausulendringer. Ingen
  endring i rettigheter, data, aktiveringshistorikk, offentlige lesere eller hjelpere.

Resultater, kildeavtrykk, kandidatmanifest og tidligere funksjonsdefinisjoner:
[bevismappe](verification/a06-ai-safety-restoration-2026-09-29).
Rå før-/ettermetadata ligger i de to kjøringsmappene under
`tmp/a06-ai-safety-restoration`.

## Aktivert og etterprøvd

Aktivering `e6ecd2db-0b4b-41bf-aa81-a92ae7e86b38` kontrollerte SQL-/kildeavtrykk,
godkjent førtilstand og rollbackreferanse før låst transaksjon. Eksakt kandidat
og historikkrad ble skrevet sammen; en separat forbindelse etterleste resultatet.
Ingen eksisterende datarader eller andre skjema-/rettighetsendringer ble godtatt.

Sluttrunden `503fb5e1-0c20-42ee-b86a-b28f4652537b` består **85/85**:

- To ordinære testkontoer logger inn gjennom Auth og bruker egne JWT-er.
- Appens faktiske innstillinger lagrer og fjerner skjul-/blokkeringsvalg for
  pauset AI-profil. En annen brukers valg beholdes.
- Appens faktiske feedfunksjoner lister og gjenoppretter skjulte innlegg når
  innlegget er pauset, moderatorskjult eller forfatteren er pauset.
- Innhold og engasjement forblir utilgjengelig; anonyme lesere avvises. Følge-/like-
  fjerning og nye sikkerhetsvalg mot utilgjengelige mål åpnes ikke av rettingen.
- Gjentatt fjerning og ukjente mål gir nøytral kvittering uten globale tellinger.
- Uinnloggede og suspenderte medlemmer får ikke skrive. Suspendering var kun
  privilegert oppsett av egen disponibel testkonto; alle innholdskall brukte vanlige JWT-er.
- Kontoer, økter, AI-profil/innlegg og tilhørende valg etterlest til null etter opprydding.
- Uavhengig før-/etteravtrykk for eksisterende tilstand er likt:
  `34b12b31e59e9cb205a111f64fb48cfb54daa9ea08b1c5a213ebee6ecef9e959`.

To tidligere HTTP-runder er bevart, ikke telt som beståtte sluttbevis:
`88616ed7-818c-44c3-8fe4-4a1b1336472b` forventet feilaktig tomt svar ved anonym
lesing, men eksisterende rettigheter gir korrekt `401/42501`. Andre runde
`74acf892-0676-444f-86bc-325c0509d069` stanset ved testoppsettets suspendering,
fordi moderering korrekt krever privilegert kontekst. Kun prøveoppsett/forventning
ble rettet; ingen ny produkt-/SQL-endring. Alle seks disponible kontoer fra de
tre HTTP-rundene og alt testinnhold er ryddet, med separat uendret etterlesing.

Kvittering, alle runders resultater, prøvevern og faktisk brukt kildeavtrykk ligger
i samme bevismappe. Rå metadata ligger under `tmp/a06-ai-safety-restoration-activation`
og `tmp/a06-ai-safety-restoration-http`. Kandidatmanifestet beholdes som historisk
godkjenningsgrunnlag; aktiveringskvitteringen overstyrer dets tidligere klargjort-status.

## Begrensninger

Den opprinnelige rollbackprøven bruker databasekrav og de 146 klientprøvene
isolert transport. Dette er nå supplert med faktisk Auth/PostgREST og appens
funksjoner. Kontoomslaget er isolert til fast test-JWT, ikke en native kontobytte-
eller skjermtest. Eksisterende lokale kontobyttebevis beholdes separat.

Ingen app/nettutgivelse, fysisk mobiltest, admin-/MFA-endring, produksjonsendring,
global bryterendring eller arbeiderkjøring er gjort. Blokkgrenser for øvrig
innhold/chat/deling og øvrig A06-rest forblir der de står i hovedplanen.
