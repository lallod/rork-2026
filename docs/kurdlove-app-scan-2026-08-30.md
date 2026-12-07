# KurdLove appscan: funn og lanseringsstatus

Scan startet 30. august 2026. Videre kontroll og ny lokal regresjon er gjennomført 31. august (Europe/Oslo). Rekkefølge: brukerapp først, admin senere.

**Beslutning: ikke klar for publisering.** Den brede lokale kontrollen er gjennomført, og avgrensede lesekontroller er gjort mot kjent målmiljø. Det gjenstår produktrettinger, sikkerhetsbevis og tester med virkelige enheter og adskilte brukere. Ingen prosent eller samlet grønn indikator skal skjule dette.

Hovedplan: [total plan for kvalitet og lansering](../PLAN.md#execution). Sikker kjøring: [master scan](../PLAN.md#verification).

## Siste kontrollrunde: 31. august

**53 lokale kontrolltrinn: 41 PASS, 1 ERROR, 11 FINDING.** Det er ikke en komplett lanseringsgodkjenning. De 33 andre registrerte trinnene var utenfor standardkjøringen; enkelte er kjørt separat med eget bevis nedenfor. Forrige lokale runde hadde 50 trinn, 40 PASS, 1 ERROR og 9 FINDING. Ett kontrolltrinn kan inneholde flere testtilfeller eller funn.

### Nye undersøkelser: stories, spørsmål/svar og rapportering

- Tre nye kontroller har 52 testtilfeller: 42 PASS og 10 FINDING. Spørsmål/svar: 14 av 22 PASS. Stories: 15 av 15 PASS. Rapporter/vedlegg: 13 av 15 PASS. Testene kjører faktiske klientkilder med isolert datalager. Rapporttesten kjører også skjermens faktiske innsending, medieopplasting, kompensasjon og gjenoppretting, men uten React-rendering, ekte filer eller serverkall.
- S26: et anonymt spørsmål fra en annen bruker returnerer fortsatt stabil `authorId`, og klienten henter forfatterens profil. Bare det synlige forfatterobjektet skjules. Skjermens hjelpetekst lover konkret at profilnavnet skjules, men valget heter «Post anonymously»; det må ikke forstås som anonymitet i dataene. Skrivebeskyttet metadata bekrefter SELECT-rettighet til forfatterkolonnen og en offentlig lesepolicy uten særskilt anonymitetsfilter. Dette er ikke en påvist hendelse med eksisterende anonyme produksjonsspørsmål: inventaret har ingen slike rader, og en signert tobrukertest gjenstår.
- S27: et nytt eget svar lagres som pending, men klientens approved-filter fjerner det ved ny lasting. Andres ventende og slettede svar blir korrekt utelatt i den positive kontrollen. Egen pending-spørsmålsdetalj er derimot lesbar i klienttesten.
- S22 er utvidet: feil i svartelling blir null, feil i forfatteroppslag blir tom spørsmåls-/svarliste, og feil i svarreaksjoner blir null likerklikk. S23 er også utvidet: både spørsmål og svar blir lagret før forfatteroppslaget feiler; et nytt forsøk gir to rader i testlageret. Dette er fire feiltilstandstilfeller og to retry-tilfeller, ikke nye bevis for database-RLS eller samtidighet.
- S28: første rapportvedlegg blir liggende uten rapport når neste bilde avvises. Det samme skjer når bildene er lastet opp, men rapportinnsettingen avvises. Den faktiske gjenopprettingskoden kjøres etterpå og fanger ikke opp disse allerede fullførte medieopplastingene. Positiv kontroll viser at den fjerner et sporet objekt uten lagrede mediemetadata, og at én mislykket metadataoppretting kompenserer sin egen fil. Problemet er sammenhengen mellom bildegruppen og rapporten. Senere serveropprydding er ikke kjørt; permanent oppbevaring eller offentlig tilgang er ikke bevist.
- Stories består kontrollene for utløpt, slettet og ventende innhold, direkte oppslag av utløpt story, sett-status, aktuell bruker, eierskap ved sletting og reaksjoner samt feilforplantning. Visnings-/reaksjonsnøklene modelleres i minnet. Dette verifiserer ikke faktiske RLS-regler, avspilling, bildeinnhold, lyd, bakgrunn/forgrunn eller utløp mens skjermen allerede er åpen.
- Rapportens positive kontroller omfatter innloggingskrav, aktuell avsender fremfor innsendt ID, AI-målets identitet, kategorier, avvist eget/manglende mål før opplasting og korrekt kobling av vedlegg ved vellykket innsending. Ingen ekte rapport, varsling eller opplasting er utført. MIME-svar og fillesing er simulert, ikke en sikkerhetskontroll av faktiske bildefiler.
- Ny skrivebeskyttet lesing: 1 spørsmål, 1 svar, 0 anonyme/ventende spørsmål, 0 ventende svar, 0 aktive stories, 1 utløpt story, 1 visning, 1 reaksjon, 0 rapporter og 0 rapportmediefiler. Alle syv undersøkte tabeller har aktiv RLS, og rapportbøtten er privat. Policy-, nøkkel- og triggermetadata er registrert uten innhold eller private identiteter. Fravær av testdata er ikke bevis for at de nye feilgrenene virker i produksjon.

Alle 53 lokale trinn er kjørt på nytt; ingen tidligere PASS er gjenbrukt. Den ene ERROR er fortsatt admin-kartkontrollen S10. De tidligere 40 arrangements-/kommentar-/tjenestetilfellene ble også gjentatt uendret med 33 PASS og 7 FINDING. Nettleser, fysisk mobil, signerte klienttoken, samtidige databaseskrivinger og leverandørlevering er ikke testet i denne fortsettelsen. Bare kontrollverktøy og dokumentasjon er endret; produktkode, sikkerhetsinnstillinger og produksjonsdata er urørt.

Den avsluttende regresjonen gjentok ti berørte trinn: fem PASS og fem FINDING, uten ERROR. Alle seks klientområder og 52 nye tilfeller ga samme resultat. Én testtittel er presisert til valg av rapportbøtte, fordi dens private tilgangsregler ikke kjøres i klienttesten. Privatmarkeringen er separat metadata, ikke et testet filtilgangsbevis. Funnene er ikke gjort grønne ved å senke forventningene. Gjentakelsen er ikke en uavhengig sikkerhetsrevisjon.

### Forrige undersøkelsesrunde: arrangementer, kommentarer og tjenester

- Tre nye kontroller kjører de faktiske API-klientene med avgrensede data i minnet: 40 testtilfeller, 33 PASS og 7 FINDING, gruppert som S21-S25 nedenfor. Arrangementer: 10 av 13 PASS. Kommentarer: 11 av 12 PASS. Tjenester: 12 av 15 PASS. Ingen ekte påmelding, kommentar, omtale, kontaktforespørsel eller varsling er opprettet.
- S21: klienten viser 1 deltaker når tre påmeldinger finnes, men bare egen rad er lesbar. Den teller også `interested`/`declined` som deltakere og behandler egen `interested` som `going`. Skrivebeskyttet metadata bekrefter aktiv RLS og en eneste påmeldingspolicy som tillater egen bruker eller admin. Den nåværende klienten kan derfor ikke utlede globalt deltakerantall fra disse radene. Testens radfiltrering er simulert, ikke en kjørt medlems-RLS-matrise.
- S22: feil ved henting av påmeldinger blir vellykket resultat med null deltakere og ingen egen påmelding. Feil ved henting av omtalenes forfatterprofiler blir vellykket tom omtalesamling. Positiv kontroll viser at primærfeil og reaksjonsfeil i kommentarlesingen faktisk forplantes; problemet gjelder bestemte sekundæroppslag.
- S23: kommentarinnsetting lykkes i testlageret, men et påfølgende forfatteroppslag feiler. Klienten rapporterer hele handlingen som mislykket; samme forsøk etter at oppslaget virker gir to lagrede kommentarer. Skjermkoden gjenoppretter utkastet i denne feilgrenen. Den er kildeinspisert, ikke rendret i denne runden. Tester av tapt nettverkssvar, samtidige trykk og en eventuell retting med idempotens gjenstår.
- S24: en egen ventende omtale slettes og sendes inn igjen. Klientens upsert beholder slettefeltet, men returnerer en vellykket ventende omtale. S25: en ny, uslettet ventende omtale filtreres bort ved ny lasting, også for eieren. Lokal skjermstatus kan vise den før omstart, men er ikke varig bevis for lagring/synlighet.
- Positive kontroller omfatter innloggingskrav, aktuell bruker fremfor innsendt bruker-ID, avvist fremmed sletting, korrekt egen sletting og at andre påmeldinger bevares ved avmelding. Egne tjenester kan ikke anmeldes eller kontaktes gjennom de testede klientfunksjonene. Andre brukeres ventende omtaler forblir skjult i klienttesten. Dette er ikke bevis for at manipulerte API-kall avvises av databasen.
- Nytt live inventar: 1 arrangement, 1 påmelding (`going`), 2 aktive kommentarer, 0 omtaler og 0 aktive blokkeringspar. Alle tre undersøkte tabeller har aktiv RLS. Primærnøkkelen for påmelding er arrangement/bruker; omtaler har unik tjeneste/forfatter og karakterkrav 1-5. Kapasitets-, identitets-, synlighets-, modererings- og varslingstriggere finnes og er aktivert der oppgitt i inventaret. Ingen av disse triggerne er kjørt som skrivetest; navn/aktivering beviser ikke full funksjonssemantikk. Anonym SELECT-rettighet er ikke i seg selv tilgang til rader: RLS gjelder fortsatt.
- Omtaletesten ble presisert fra slettet godkjent omtale til slettet ventende omtale: endring av godkjenningsstatus har en separat adminregel. Den korrigerte testen endrer ikke status og hevder ikke at et vanlig medlem kan omgå moderering. Kildekontrollen for samtidighet beskriver nå sine tekstmarkører som begrenset kildebevis, ikke som utført databasekapasitets- eller retry-test.

I den forrige fortsettelsen ble alle 50 lokale trinn kjørt på nytt. Den ene ERROR var admin-kartkontrollen S10; ingen tidligere PASS ble gjenbrukt. Nettleser, fysisk mobil, signerte klienttoken, faktiske samtidige databaseskrivinger og leverandørlevering ble ikke testet der. Bare kontrollverktøy og dokumentasjon ble endret; produktkode og produksjonsdata var urørt.

Den forrige målrettede sluttregresjonen gjentok syv trinn etter presisering av testoppsettet: fire PASS og tre FINDING. Alle de 40 klienttilfellene ble kjørt igjen med samme 33 PASS / 7 FINDING. Funnene er ikke gjort grønne ved å endre forventningene til feil oppførsel. Gjentakelsen er en regresjonskontroll, ikke en uavhengig sikkerhetsrevisjon.

### Forrige undersøkelsesrunde: kontobytte og varsler

- S18 er gjenskapt med faktiske kontekstfunksjoner og installert QueryClient: innlogging som en annen bruker og rask ut-/innlogging beholdt forrige brukers profilcache. Et forsinket profilsvar kunne også overskrive neste brukers cache, både ved vellykket lagring og ved feil som rullet tilbake gamle data. Vanlig fullført utlogging, fornyet token for samme bruker og lagring i samme sesjon besto. Dette er et lokalt cache-/sesjonsfunn, ikke bevis for at databasen tillater endring av en annen konto.
- Den samme testen kjørte faktisk meldingsutboks med simulert lokal lagring. Separate avsender-/mottakerkøer, 20 samtidige ulike meldinger, isolert fjerning og avvisning av feil eier/ugyldige data besto. Samlet: 11 testtilfeller, 7 PASS og 4 FINDING. Kontekstene ble kjørt én gang for å hente deres faktiske callbacks; dette er ikke en React-renderer eller en test av signerte brukersesjoner.
- S19 er gjenskapt gjennom faktisk varselklient og synlighetsfilter: `data.actorId` faller bort, og mottakeren blir tolket som aktør for innleggsvarsler. Kommentarvarsler fra en blokkert eller skjult person gikk derfor gjennom som egen aktivitet. Profilvarsler fra blokkert person ble korrekt skjult, og et vanlig tillatt innleggsvarsel ble vist. Skjermen sender tomme innholdslister til dette filteret i live-modus, slik testoppsettet også gjør.
- S20 er gjenskapt med faktisk native-varselhåndtering og simulert Expo-svar: ved kald oppstart åpnet appen et tidligere kontovarsels mål etter innlogging som en annen bruker. Lesestatusoppdateringen endret ingen rad for den fremmede kontoen, men navigeringen skjedde likevel. Normal åpning for riktig eier og fjerning av lytter besto. Det er ikke bevist at privat målinnhold kan leses; dette krever egen tilgangstest.
- Varseltesten hadde 13 tilfeller: 9 PASS og 4 FINDING. Den bekreftet også klientens eierfilter, avvist utlogget lesing, faste interne ruter og at den faktiske pusharbeiderens innholdsfunksjon erstatter privat meldingstekst med generisk tekst. Ingen push ble sendt, ingen enhet registrert og ingen utrullet funksjon kalt.
- Ny skrivebeskyttet varsellesing: pushflagget er false, 0 pushenheter, 10 aktive varsler hvorav 2 innleggsvarsler har aktørfelt, og 0 aktive blokkeringspar. SELECT-reglene er eier/admin-baserte. Anonym og medlemsrolle kan ikke kalle undersøkt køhenting; medlemsrollen kan heller ikke kalle undersøkt opprettingsfunksjon. Dette er aggregert inventar og rettighetsmetadata, ikke en kjørt varsel-RLS-matrise eller leveringsprøve. Ingen varseltekst, navn, enhetstoken eller privat innhold ble hentet.
- Testkjøreren skiller nå testoppsettfeil fra produktfunn: feilkode 2, prosessignal og oppstartsfeil gir ERROR også i et FINDING-trinn. Nye negative verktøytester besto. Den gamle auth-kildekontrollen beskriver ikke lenger sine tekstmarkører som bevis for sikker cache ved kontobytte.

I forrige fortsettelse ble alle 47 lokale trinn kjørt på nytt etter disse tilleggene. Ingen tidligere PASS ble gjenbrukt. Nettleser-, fysisk mobil- og leverandørtester ble ikke gjentatt der. Produktkode, brukerdata, innstillinger og utrulling var uendret.

Den forrige målrettede sluttregresjonen gjentok syv berørte trinn: fem PASS og to FINDING i konto-/varseltestene. Den bekrefter at funnene er reproducerbare og at kjører-, kilde- og kontraktkontrollene fortsatt består. Gjentakelsen er ikke en uavhengig sikkerhetsrevisjon. Rapporttall, funn-ID-er og skillet mellom nye og tidligere bevis er kontrollert i dokumentene.

### Tidligere undersøkelser, med uendret avgrensning

- Nytt S15-bevis: faktisk profilklient og faktisk Edge-handler ble koblet sammen med simulerte auth-/RPC-/lagringssvar. Ved 51 og 120 tillatte bilder kom bare 50 bilde-URL-er tilbake; 1 og 50 besto. Klienten deler ikke opp forespørselen, mens tjenesten begrenser hvert kall til 50. Dette er gjenskapt lokalt, ikke med oppretting av flere produksjonsprofiler.
- Nytt S16-bevis: mislykket funksjonsflaggoppslag og én manglende bilde-ID valgte den eldre bildeveien. Ved manglende ID gjaldt det hele gruppen, også identifiserte bilder. Det er en svakhet i klientens feilvalg, ikke bevis for omgått lagringstilgang: den eldre signeringen var simulert. Åtte av tolv medietilfeller besto, inkludert avvist innlogging, RPC-avslag, manglende serverresultat og valg av sladdet variant. Dette beviser ikke den faktiske SQL-matrisen for private bilder.
- Medieinventaret er lest uten endringer: alle seks undersøkte appbøtter er private; V2 er aktiv, mens sladding og opprydding er avslått. 11 aktive profilbilder har mediereferanse; det finnes ni aktive varianter av hver av typene full/card/avatar/blur. Ingen personlige bildesynlighetsinnstillinger eller aktive/tilbakekalte tilgangstillatelser finnes som testgrunnlag. Ingen foto-URL, bildeinnhold eller private stier ble hentet. Dette er inventarbevis, ikke en full tilgangstest.
- Nytt S17-avklaringspunkt: klienten ber om ett års nettlesercache ved V2-opplasting; bildelenker utstedes for 10 eller 60 minutter. En ny aggregert lesing bekrefter ett års cachemetadata på 36 av 49 lagrede profilbildefiler, og én time på de andre 13. Dette er objektmetadata, ikke målte HTTP-/CDN-svar. Tilbakekallingsfunksjonen endrer tilgangsrader, ikke filer eller cache. Virkningen av gamle lenker, blokkering og cache må bevises før privatbildetilgang aktiveres. Ingen live tilbakekalling er utført.
- Hemmelighetskontroll av eksisterende webbygg besto for åtte tekstfiler, inkludert to JavaScript-filer. JavaScript-strenger og JSON ble også tolket uten å kjøre appkoden. Ingen treff i de undersøkte mønstrene; forventet Supabase-adresse og offentlig anon-nøkkel finnes. Ingen kjente hemmelige verdier var tilgjengelige for eksakt sammenligning, så den delen hadde null testverdier. Dette omfatter ikke native-bygg, Git-historikk, binærmetadata, vilkårlig obfuskering eller full sporing av nettverkskall.
- Gjenopprettingstesten bruker nå den installerte Expo-lenketolkeren, ikke en forenklet erstatning. Web-/native-lenker, manglende token, leverandørfeil, avviste kode-/tokenbytter og rollevisning besto. Fire ekstra kildekjøringer bekrefter offentlig web, lokal web, konfigurert mobiladresse og manglende mobiloppsett. Lokal PC-adresse blir fortsatt brukt som e-postreturadresse fra lokal web; testen godkjenner ikke denne som brukbar på en annen telefon. E-postlevering, innlogget recovery og admin-overgang er fortsatt uprøvd ende til ende.

- Nytt bekreftet S04-bevis: installert `image-size` 1.2.1 låser seg på en feilformet ICNS-buffer, også når den sendes gjennom Metros inngang for PNG-filer. Begge forsøk ble stoppet etter 250 ms i separate arbeidstråder med minnegrenser; et gyldig PNG-bilde besto først i begge. Ingen feilformet fil ble skrevet til disk eller lastet opp. Dette bekrefter en sårbar lokal byggeverktøybane, ikke utnyttelse av mobilappen eller en offentlig opplastingsrute.
- Fersk pakkeaudit viser 41 high-markeringer i avhengighetskjeden, fortsatt knyttet til de samme to underliggende `image-size`-varslene. Dette erstatter det tidligere øyeblikksbildet med åtte markeringer og betyr ikke 41 ulike sikkerhetshull. Ingen pakker eller låsefiler er oppdatert.
- Ny skrivebeskyttet tilgangstest besto 96 sjekkpunkter for alle 12 medlemsprofiler; administratoren var utenfor medlemsmatrisen. Den kontrollerte aktive RLS-regler, kolonnerettigheter for e-post/fødselsdato, egen privatprofil, egen nøyaktig posisjon og filtrering av offentlige alder-/posisjonsoppslag. 11 profiler hadde skjult synlighet og én oppfylte gjeldende offentlig profilpredikat. Ingen eksisterende blokkeringspar finnes, så den delen er uttrykkelig uprøvd. Testen simulerer databaserolle og brukerkrav i transaksjonen, ikke klientinnlogging med signert JWT.
- Tjenesteproben er rettet: gjeldende RPC-argumenter, offentlig nøkkel, eksakt HTTPS-mål, ingen omdirigeringer, tidsgrenser og kontroll av svarinnhold. 24 svarscenarier pluss mål-/nøkkel-/nettverksregler besto. Live svarte auth korrekt, anonym bildelisting ble avvist og en tilfeldig ugyldig invitasjon ga `false`. Lagringens HTTP 400 godtas kun for den observerte strukturen `statusCode=403`, `error=Unauthorized`, `code=AccessDenied`; andre 400-/500-svar gir ikke grønt lys.

- S01 er gjenskapt på spørringsnivå: både åpen chat og samtalelisten beholdt gammelt resultat etter en simulert innkommende melding. Manuell oppdatering virket. En positiv kontroll med oppdateringsintervall virket også. Den faktiske QueryObserver og appens spørringsvalg ble brukt; testen er ikke en rendret skjerm eller en totelefonstest.
- S02 er gjenskapt i den faktiske kontoslettearbeideren med simulert lagring: kontoen ble markert ferdig, men to bildefiler i andre størrelser lå igjen. 11 øvrige scenarier besto, blant annet feil ved lagring, avvist tilgang og deaktiverte oppryddingsflagg. Ingen ekte konto eller fil ble slettet, og arbeiderne er ikke endret eller utrullet.
- 13 klienttester for profillister besto: sortering, duplikater, selvreferanser, slettede/ufullstendige profiler, bildeoppløsning, skjult online-status, feilforplantning og tydelig AI-merking. Private og blokkerte profiler var serverfiltrerte testresultater; dette beviser ikke faktiske RLS-regler. Den foreldede tekstforventningen i S08 er oppdatert etter disse testene.
- Utlogget rutetest krever nå faktisk samme-opprinnelse-redirect til `/welcome` eller `/auth` for beskyttede ruter. 36 regeltilfeller og ugyldig URL ble kontrollert, og alle ti beskyttede ruter besto den strengere nettleserkontrollen. Dette gjaldt det lokale bygget uten testinnlogging fra forrige runde.
- S09 er rettet i kildekontrollen: en Git-ignorert midlertidig QA-fil unntas bare fra regelen om direkte auth-lagringsnøkkel. Faktiske hemmelighetsmønstre skannes fortsatt der. Sporede filer unntas ikke, og mislykket Git-kontroll gir feil. Brukerens QA-fil er beholdt.
- Funksjonsinventaret bruker nå Supabases offisielle CLI-liste og krever `ACTIVE`, ikke en vilkårlig HTTP-status. Ny lesing bekrefter 21 av 22 lokale funksjoner aktive; den bevisst deaktiverte medieoppryddingen er fortsatt et åpent avklaringspunkt.
- Databaseleseren krever nå verifisert TLS, skrivebeskyttet sesjon/transaksjon, tidsgrense og én SQL-setning per kall. Første forsøk stoppet korrekt på manglende sertifikatkjede. Med offisielt Supabase-CA oppgitt for prosessen besto begge inventar-/ytelseslesingene. Ingen serverinnstilling eller global tillitsliste er endret.
- Den gjenværende `ERROR` er S10, admin-kartets direkte innlasting av lokale geografifiler. Den er ikke skjult eller automatisk godkjent i denne appfasen.

Endringene i fortsettelsene gjelder kontrollverktøy, tester og dokumentasjon. De gjenskapte produktfeilene er dokumentert, ikke rettet. Tidligere 71 ruter, 77 interaksjoner og tilgjengelighetskontroll ble ikke kjørt på nytt i denne fortsettelsen og skal ikke telles som nye bevis.

Forrige fortsettelse avsluttet med ni beståtte kontrolltrinn. Den nye samlede runden over inkluderer også seks lokale testtilfeller som bekrefter at tilgangsscanneren oppdager feil kolonnerettighet, lekkede profilrader, for bred privat-RPC, feil brukerkrav og uventet avvist medlemslesing. Disse verktøytestene er ikke seks ekte brukerreiser.

En tidligere fortsettelse avsluttet med syv målrettede trinn: seks PASS og ett fortsatt åpent parser-FINDING. Den etterfølgende runden med 45 trinn kjørte alle valgte tester på nytt; ingen tidligere PASS ble gjenbrukt. Artefaktskanningen bekrefter at de to lokale JavaScript-filenes SHA-256 fortsatt samsvarer med tabellen nederst. Det er ikke laget eller publisert et nytt appbygg i den siste fortsettelsen.

Forrige sluttregresjon gjentok åtte berørte kontrolltrinn: syv PASS og ett fortsatt åpent medie-FINDING. Verktøy-, artefakt-, kildehemmelighets-, TLS-regel- og recovery-kontrollene besto; produktets bildefeil ble ikke skjult for å få grønn status. Dette er en gjentakelse, ikke en uavhengig sikkerhetsrevisjon.

## 1. Omfang og bevis

- Aktiv app: `rork-2026-main/expo`. Eksisterende admin-kode er bare vurdert der felles kontrollverktøy traff den; ny admin-utvikling og autentiserte adminhandlinger er ikke utført.
- Kildegrunnlag: lokal arbeidskopi med eksisterende, ikke-committede endringer. Dette er ikke en frosset, signert utgivelseskandidat. HEAD er ikke alene tilstrekkelig til å identifisere det testede produktet.
- Lesekontroller: Supabase `eauapgyhgzzasibwfxpp`; aggregert skjema, status og tellinger. Ingen private samtaletekster, passord eller hemmelige nøkkelverdier er tatt inn i rapporten.
- Ingen produksjonsmigrering, kontoendring, betalingsbelastning, e-postutsending, mediesletting, publisering eller push til Git er utført i denne scanningen.
- Isolerte nettlesertester brukte lokale testdata med ekte backendkobling og betaling avslått. Registrering, kommentarer, rapportering, sletting og premium i disse testene beviser bare lokal oppførsel.
- Tall for ruter inkluderer aliaser, parameteriserte visninger og Expo-overganger som viser at admin er web-only. De er ikke 71 ulike komplette forretningsprosesser.

## 2. Resultater

| Kontroll | Resultat | Viktig avgrensning |
| --- | --- | --- |
| Standard lokal scan, første brede runde | 31 trinn: 28 PASS, 3 ERROR | Historisk resultat. Siste utvidede runde står øverst: 53 trinn, 41 PASS, 1 ERROR, 11 FINDING. |
| TypeScript, lint og knappkontroll | PASS | Inngår i de 31 trinnene, skal ikke dobbelttelles som ekstra fulltester. |
| Rutereferanser og lokale integrasjonskontrakter | PASS | Kilde-/logikktester, ikke leverandørtransaksjoner. |
| Isolert rutetest, 390 x 844 | 71 ruter, ingen rapporterte feil eller horisontal overflow | Lokal nettleser, ikke fysisk iPhone eller Android. |
| Isolert interaksjonstest | 77 bestått, 0 feil, 0 hoppet over | Lokale kontoer og data. Ingen ekte kjøp eller fysiske slettinger. |
| Automatisert tilgjengelighet, axe 4.10.3 | 71 ruter, 0 registrerte regelbrudd | Standard testtilstand. Ikke alle modaler, begge temaer eller VoiceOver/TalkBack. |
| Responsiv rutetest | 10 sentrale ruter besto ved både 320 x 900 og 1440 x 900 | Kontrollerer blant annet lasting og overflow, ikke full visuell godkjenning. |
| Ferskt bygg og utloggede ruter | PASS, 7 ruter i første runde | Kontrollerer adgangsporten. Redirect til velkomst er forventet, ikke bevis for innlogget funksjon. |
| Siste bygg uten testinnlogging og utloggede brukerflater | Nytt bygg besto; 10 beskyttede ruter viste velkomst ved gjennomgang av resultatene | Observerte visninger, ikke et direkte API-angrep eller en komplett sesjonstest. |
| Utloggede interaksjoner | 2 valgte scenarier besto | Skjemavalidering og feil/gjenopprettingsruter. Ingen e-postlenke ble sendt eller brukt. |
| Passordgjenoppretting, lokal logikktest | PASS med faktisk Expo-tolker og fire returadressecaser | Supabase er simulert; reell levering på mobil og admininngang må testes separat. Lokal web produserer fortsatt lokal returadresse. Skjerm-/ruteforventninger er kildeasserts, ikke rendret UI. |
| Ferdige webfiler, hemmelighetsmønstre | PASS, åtte tekstfiler / to JS | Ingen kjente hemmelige verdier til eksakt sammenligning. Native, historikk og binærmetadata er ikke omfattet. Ingen sikkerhetssertifisering. |
| Profilbilder, klient til Edge-kilde | 8 av 12 tilfeller PASS, 4 FINDING | To størrelsestilfeller gjenskaper samme 50-bildersgrense; to gjelder legacy-fallback. Serverens tilgangsavgjørelser og lagring er simulert. |
| Medietilgang, live inventar | Lesing fullført; seks private bøtter | Sladding avslått; ingen grant-/privatbildefixtures. Ingen signering, filnedlasting, tilgangsendring eller RLS-matrise for foto kjørt. |
| Kontobytte, profilcache og meldingsutboks | 7 av 11 tilfeller PASS, 4 FINDING | Faktiske callbacks, QueryClient og utbokskode; én gangs kontekstkall med simulerte hooks/auth/lagring. Ikke rendret React, signerte token eller serverautorisasjon. |
| Varselgrenser og kald pushåpning | 9 av 13 tilfeller PASS, 4 FINDING | Faktisk klient, filter, navigering, native-runtime og pushinnholdsfunksjon. Database og Expo er simulert; ingen reell pushlevering eller varsel-RLS-test. |
| Varsler, live inventar | Lesing fullført; push avslått, 0 enheter | 10 aktive varsler, 2 med innlegg/aktørfelt, 0 blokkeringspar. Bare aggregerte tall og policy-/rettighetsmetadata. |
| Arrangementer, faktiske klientfunksjoner | 10 av 13 tilfeller PASS, 3 FINDING | Eierfiltrering og nøkkelkonflikter er simulert. Deltakerantall/status og skjult oppslagsfeil gjenskapt. Ingen faktisk kapasitetstest eller samtidig databaseskriving. |
| Kommentarer, faktiske klientfunksjoner | 11 av 12 tilfeller PASS, 1 FINDING | Forfatteroppslag etter lagring feiler; ny innsending lager duplikat i minnet. Eierskap, tom tekst og utlogget tilstand har positive kontroller. Ikke rendret holdegest eller live innlegg. |
| Tjenesteomtaler og kontakt, faktiske klientfunksjoner | 12 av 15 tilfeller PASS, 3 FINDING | Egen ventende omtale skjules ved reload, slettet ventende omtale forblir slettet ved ny innsending, og forfatterfeil blir tom liste. Ingen anmeldelse eller kontaktforespørsel sendt. |
| Samfunnsfunksjoner, live inventar | Lesing fullført; 3 tabeller med aktiv RLS | 1 arrangement, 1 going-påmelding, 2 kommentarer, 0 omtaler/blokkeringspar. Metadata for policy, utvalgte constraints og triggere; ingen innholdstekst eller medlems-RLS-skrivetest. |
| Databaseforbindelse og avgrenset sikkerhetskontroll | PASS | Ingen anonym skrivetilgang funnet av denne kontrollen; ikke en full rolle-/RLS-revisjon. |
| Faktisk lesetilgang for medlemsprofiler | 96 sjekkpunkter besto for 12 medlemmer | Skrivebeskyttet rolle-/kravsimulering. Ingen blokkeringspar, klient-JWT eller skriverettigheter testet. Offentlig egnethet sammenlignes med eksisterende predikat, ikke en uavhengig implementasjon av alle profilkrav. |
| Offentlige tjenesteprober | 3 forventede svar, samlet PASS | Auth-innstillinger, avvist anonym lagringslisting og ugyldig invitasjon. Ikke e-postlevering, bildeopplasting, gyldig invitasjon eller betaling. |
| Migreringshistorikk | 163 lokale og 163 eksterne versjonsnumre samsvarer | Lik historikk beviser ikke likt filinnhold, alle objektdetaljer eller korrekt semantikk. |
| Profilfeltlåser | Navn, fødselsdato og kjønn har aktive database-triggere | Manipulerte klientforespørsler er ikke kjørt mot ekte kontoer nå. |
| Edge Functions, offisiell inventarliste | 21 av 22 lokale funksjoner finnes som ACTIVE | Kildeinnhold og alle funksjonskall er ikke ende-til-ende-verifisert. Se medieopprydding nedenfor. |
| EAS miljøkontroll | PASS for undersøkte offentlige miljøverdier | Preview og production bruker samme database. Ikke en test av push-/butikk-/betalingslegitimasjon. |
| Expo Doctor | 17 av 18 kontroller besto | Tre pakker ligger én patch etter forventet SDK-54-versjon. |
| Avhengighetskontroll for aktiv app | 41 high-markeringer i avhengighetskjeden | Fortsatt to underliggende varsler knyttet til `image-size`, ikke 41 ulike beviste angrep på appen. |
| Lokal bildeparser / Metro PNG-inngang | FINDING i begge, gyldig PNG-kontroll besto | ICNS-feilen er gjenskapt med tids- og minnegrenser. JXL/HEIF-varselet er ikke gjenskapt separat. Ingen offentlig endpoint-test. |
| Produksjonsdata og betabevis | FINDING: 24 minimumsaktivitetskrav ikke oppfylt | Ikke 24 separate kodefeil. Antall rader er ikke et mål på testkvalitet. |

Den publiserte velkomstsiden på `kurdlove-beta.pages.dev` ble også sett på i mobilstørrelse. Lasting, bilde og skjemaer var synlige uten observert horisontal overflow eller konsollfeil. Ingen innlogging eller utsending ble gjort. Den publiserte siden viser andre tekster og visuell profil enn det lokale bygget, så den skal ikke behandles som samme verifiserte kandidat.

## 3. Rettet i denne runden

### Testkjøreren

Alle 86 testtrinn har nå en eksplisitt risikoklasse. Standardkjøring velger bare de 53 lokale trinnene. Første brede runde hadde 59/31; 22 nye lokale trinn og fem skrivebeskyttede målmiljøtester er lagt til gjennom fortsettelsene. Nettverk, nettleser og målmiljøtester må velges eksplisitt; skrivetester krever i tillegg bekreftet prosjekt og skrivevalg.

Feil, timeout, manglende prosessrettighet, ugyldige testnavn og mangelfullt resultat gir ikke lenger en vellykket samlet avslutning. Resume kjører det valgte utvalget på nytt og lager en ny rapport. Uvalgte tester står som ikke kjørt, ikke som bestått. Verktøyets simulerte regresjonstester lagres separat og merkes som simulering.

Bare feilkode 1 bruker trinnets oppgitte FINDING/BLOCKED-status. Andre feilkoder, oppstartsfeil og prosessignal klassifiseres som ERROR; timeout beholder TIMEOUT. Første kjøring av kontobyttetesten hadde en feil i testimporten og kode 2, som feilaktig ble merket FINDING av den daværende kjøreren. Både importen og klassifiseringen er rettet og testet; den ugyldige kjøringen er ikke produktbevis.

Regresjonstestene besto etter siste verktøyendring. Loggfilteret skjuler vanlige hemmelighetstyper og e-postadresser; dette erstatter ikke manuell gjennomgang før rapporter deles. Hemmelighetskontrollen skriver ikke lenger ut treffverdier.

### Appens tilgjengelighetsstatus

Kommentarens holdehandling oppgir deaktivert tilstand. Vis-flere-valget i profilredigering oppgir både deaktivert og utvidet tilstand. Endringene er begrenset til semantikk; ingen backend- eller profilregel er endret.

## 4. Prioritert restliste

P0 betyr stopp før den angitte overgangen; det er ikke automatisk en påvist produksjonshendelse. P1 må avklares eller rettes før berørt funksjon lanseres.

| ID | Prioritet / type | Funn og nødvendig tiltak |
| --- | --- | --- |
| S01 | P1, gjenskapt isolert | Åpen chat og samtaleliste får ikke løpende oppdatering i testen av deres faktiske QueryObserver-oppsett. Ingen Realtime-tabeller er publisert i målmiljøet. Rett mottaksoppdatering/gjenopptakelse med deduplisering, og test med to ulike brukere mens mottakerens chat står åpen. Produktretting gjenstår. |
| S02 | P0 før slettingsgodkjenning, gjenskapt isolert | Kontoslettingsarbeideren samler originaler fra `media_assets`, men ikke variantfiler fra `media_variants`. Den faktiske arbeideren markerte sletting ferdig med to varianter igjen i simulert lagring. Rett oppryddingen og bevis deretter fysisk sletting med disponibel testkonto. Ikke kjør eksisterende brukeres slettekø for å teste dette. |
| S03 | P1, bekreftet pakkeavvik | Oppdater kontrollert fra Expo 54.0.36 til forventet 54.0.37, expo-constants 18.0.13 til 18.0.14 og expo-file-system 19.0.23 til 19.0.24, eller dokumenter en annen samlet SDK-plan. Kjør ny native/web-regresjon etter endringen. |
| S04 | P1, gjenskapt lokal byggesårbarhet | `image-size` 1.2.1 via Metro 0.83.3 henger på feilformet ICNS selv gjennom PNG-inngangen. Filendelse er derfor ikke tilstrekkelig kontroll. Avgrens ubetrudde byggressurser og velg gjennomgått parserretting/oppgradering, med ny Expo/Metro-regresjon. Begge advisories oppgir ingen patchet versjon ved kontrollen; auditens tvungne hovedversjonsskifte er ikke kjørt. Ingen påvist offentlig/mobileksponering. |
| S05 | P0 før skriveprøver | Preview og production peker til samme Supabase-prosjekt. Etabler separat staging eller en konkret, eksplisitt godkjent testavgrensning med egne objekter og oppryddingsbevis. Ikke behandle preview som ufarlig testdatabase. |
| S06 | P0 før lansering, manglende bevis | 0 menneskelig verifiserte betaøkter og 0 aktiverte pushenheter ble registrert. Kjør reelle tobrukerreiser og fysisk mobiltest, inkludert bakgrunn/forgrunn, offline, lenker, opplasting, blokkering og kontobytte. |
| S07 | P1, bevisst deaktivert funksjon | `process-media-deletions` mangler som utrullet funksjon, i tråd med eksisterende runbook. `media_cleanup_enabled` og dens produksjonsklar-markering er false. Avklar ønsket lanseringsomfang og følg godkjent aktiverings-/gjenopprettingsløp. Ikke aktiver automatisk. |
| S08 | Klientkontroll rettet; avgrenset RLS-lesebevis bestått | 13 profilklienttester og 96 faktiske database-lesesjekker for 12 medlemmer består. E-post/fødselsdato har ikke direkte medlems-/anonym SELECT, og undersøkte profil-/posisjonsoppslag følger eier/offentlig-filter. Blokkeringspar mangler; reelle klienttoken, manipulerte skrivekall og bredere RPC-matrise gjenstår. Ikke full tilgangsgodkjenning. |
| S09 | Kildekontroll rettet; webartefakter mønsterskannet | Den Git-ignorerte QA-filen beholdes. Bare auth-lagringsregelen har et snevert, Git-verifisert unntak for midlertidige filer; hemmelighetsmønstre skannes fortsatt. Negative tester og mønsterscan av åtte ferdige webtekstfiler består. Native-bygg, historikk, binærmetadata, bredere hemmelighetstyper og faktisk nettverksdataflyt gjenstår ved kandidatfrys. Ingen kjente hemmelige verdier var tilgjengelige for eksakt artefaktsammenligning. |
| S10 | P1 i admin-fasen | Nettverkskontrollen flagger admin-kartets lokale geografifiler med `credentials: 'omit'`. Dokumenter godkjent klientmønster eller et snevert unntak. Funnet beviser ikke ekstern datalekkasje. |
| S11 | P0 før integrasjonsgodkjenning | E-postlenker, push, signerte appbygg og eventuell sandbox-betaling mangler ferske ende-til-ende-bevis. Faktisk Expo-tolker og lokal kode-/tokenavvisning er testet med simulert Supabase. Lokal web setter fortsatt lokal returadresse, mens mobil bruker konfigurert adresse; ingen offentlig e-postlenke må peke til 127.0.0.1. Betaling og Apple-innlogging er avslått i produksjonsprofilen; avklar førsteutgavens scope. |
| S12 | P1, driftsbevis | Bygget varsler om manglende Sentry organization/project og faller tilbake på miljøverdier; sourcemap-autoopplasting er deaktivert i EAS-profilene. Bekreft faktisk feilrapportering, sourcemaps, mottaker og varslingsrutine uten persondata. Varslet alene beviser ikke at all overvåking er av. |
| S13 | P0 før kandidatfrys | Lokal arbeidskopi, publisert web og installerte mobilbygg er ikke identifisert som samme utgivelse. Samle godkjente endringer, migreringer, konfigurasjon og artefakthash i én kandidat. Publisering krever egen godkjenning. |
| S14 | Identifiserte kontrollfeil rettet | Offisielt funksjonsinventar erstatter OPTIONS, beskyttede utloggede ruter krever innloggingsport og databaselesing verifiserer TLS/skrivebeskyttelse. Tjenesteproben bruker korrekte argumenter/mål/svar. Kjøreren klassifiserer nå også kode 2, signal og oppstartsfeil som ERROR, ikke produkt-FINDING. Tre tidligere live-prober og nye negative regeltester består. Ikke full funksjons-, leverandør- eller kvotegodkjenning. |
| S15 | P1, gjenskapt bildebortfall | Profilklienten sender hele bildelisten i ett kall; Edge tar bare de første 50 unike ID-ene. 51/120 tillatte bilder gir bare 50 URL-er. Del opp i avgrensede klientkall og bevar rekkefølge, duplikatreferanser, feil og tilgangsavslag. Test 0/1/50/51/120 bilder og delvis feil. Ikke fjern serverens grense ukritisk. |
| S16 | P1 før privatbildefunksjon, gjenskapt feilvalg | Funksjonsflaggfeil behandles som V2 avslått; én manglende bilde-ID sender også identifiserte bilder til legacy. Skill ukjent/feilet flagg fra bevisst deaktivert, og ikke nedgrader hele bildesettet. Test at feil ikke åpner en alternativ originalbildevei. Ingen påvist produksjonslekkasje: V2-lagringsregler kan fortsatt avvise originalen, og live privatbildetilgang er avslått. |
| S17 | P1 før privatbildefunksjon, uavklart tilbakekalling/cache | V2-opplasting ber om `cacheControl=31536000`; 36 av 49 profilbildefiler har ett års cachemetadata i målmiljøet. Signerte lenker varer 600/3600 sekunder. SQL-tilbakekalling oppdaterer grant/request uten fil-/cacheinvalidering. Definer og håndhev akseptabel frist for ny tilgang etter tilbakekalling/blokkering; test gammel URL fra både varm og kald klient/cache i eget miljø. Faktisk CDN-plan/HTTP-header og live effekt er ikke målt. Allerede nedlastede kopier eller skjermbilder kan ikke loves slettet. |
| S18 | P0 før kontoisolasjonsgodkjenning, gjenskapt isolert | Ny bruker kan arve tidligere profilcache, og et gammelt profilsvars resolve/reject kan overskrive neste brukers data etter cachetømming. Knytt cache, lokale overrides og asynkrone svar til konto/sesjonsgenerasjon; gamle resultater må ignoreres etter bytte. Test direkte bytte, rask ut-/innlogging, sen suksess/feil og tokenfornyelse, deretter rendret tobrukerreise. Ingen påvist fremmed databaseskriving. |
| S19 | P1 før varselgodkjenning, gjenskapt isolert | Varselklienten mister aktør-ID og bruker mottaker-ID for innleggsvarsler. Det omgår blokkert/skjult-aktørfilteret som egen aktivitet. Bevar separat mottaker og aktør gjennom hele kjeden, definer håndtering av ukjent aktør, og test eksisterende og nye varsler etter blokkering/skjuling. Eier-RLS alene erstatter ikke dette filteret. Ingen eksisterende blokkeringspar var tilgjengelig for live prøve. |
| S20 | P1 før pushaktivering, gjenskapt isolert | Lagret pushrespons fra konto A åpner et mål i konto B uten bekreftet eierskap. Lesestatusfilteret hindret fremmed radendring i testen, men navigeringen ventet ikke på noen kontroll. Kontroller gjeldende konto og varslets eierskap før åpning; forkast foreldede responser ved utlogging/bytte. Test kald/varm oppstart, slettet/ukjent varsel og kontobytte mens oppslaget pågår. Ingen bevist lesetilgang til privat målinnhold. Push er fortsatt avslått. |
| S21 | P1, gjenskapt klient-/policykonflikt | Totalt deltakerantall beregnes fra eierfiltrerte påmeldinger. Ikke-going-rader telles også, og egen interested vises som påmeldt. Skill autorisert aggregert going-antall fra egen påmeldingsstatus; ikke åpne alle deltakeridentiteter som snarvei. Bevis telling fra flere brukere, avmelding, statusbytte og sisteplass-konkurranse i isolert database. Live har foreløpig bare én going-rad. |
| S22 | P1, gjenskapt misvisende feiltilstand | RSVP-lesefeil blir null deltakere/ikke påmeldt; feil i omtaleprofiler blir vellykket tom liste. Det samme er nå gjenskapt for spørsmåls-/svarforfattere, svartelling og svarreaksjoner. Skill ukjent/feilet fra faktisk tomt resultat, og bevar korrekt tidligere tilstand. Test delvise feil, gjenoppretting og at brukeren ikke får en falsk lagringsfeil etter vellykket skriving. |
| S23 | P1, gjenskapt duplikat ved retry | Kommentar, spørsmål og svar kan lagres før forfatteroppslaget feiler, mens klienten rapporterer mislykket sending. Ny innsending gir to rader i testlageret. Skill lagringsbekreftelse fra etterfølgende profilhenting og definer idempotens per sendeforsøk. Test sekundærfeil, tapt svar, samtidige trykk og to bevisst ulike innsendinger av samme tekst. Ingen ekte duplikater er opprettet. |
| S24 | P1, gjenskapt gjeninnsendingsfeil | Ny innsending av en slettet ventende omtale treffer unik tjeneste/forfatter, beholder deleted_at og returnerer likevel pending-suksess. Definer en autorisert gjenopprettings-/nyinnsendingsflyt, med korrekt slette- og modereringsstatus. Test pending og tidligere godkjent omtale separat; ikke omgå admin-eid moderering. SQL-triggere er ikke kjørt i klienttesten. |
| S25 | P1, gjenskapt manglende eierstatus | Klientens approved-filter skjuler også egen uslettede pending-omtale ved ny lasting. Vis egen ventende status med avgrenset eierlesing, uten å offentliggjøre andres ventende omtaler. Bevis omstart, kontobytte, moderatorgodkjenning/avslag og sletting fra både eierens og andres side. Lokal optimistisk skjermstatus er ikke varig lagringsbevis. |
| S26 | P1 før anonymfunksjonen godkjennes | Anonyme spørsmål returnerer stabil forfatter-ID og utløser profilhenting hos andre medlemmer; bare navnevisningen skjules. Avklar anonymitetsløftet og innfør en serverstyrt offentlig representasjon uten identifiserende forfatterfelt dersom innholdet skal være anonymt for andre. Eierskap og autorisert moderering må fortsatt virke. Bare å slette authorId i UI er ikke tilstrekkelig. Test direkte API, liste, detalj, søk, varsler og eier/admin separat. Ingen eksisterende anonyme spørsmål i live-grunnlaget. |
| S27 | P1, gjenskapt bortfall av eget pending-svar | Nytt eget svar returneres etter lagring, men forsvinner fra klientens svarliste ved reload. Skill egen modereringsstatus fra offentlig approved-liste uten å åpne andres ventende svar. Test omstart, kontobytte, godkjenning/avslag og sletting. Egen pending-spørsmålsdetalj består allerede sin klientkontroll. |
| S28 | P1, gjenskapt avbrutt rapportvedleggsløp | Fullførte bildeopplastinger fjernes fra lokal gjenopprettingssporing før rapporten finnes. Feil i neste bilde eller rapportinnsetting etterlater ukoblede medieobjekter også etter faktisk klientgjenoppretting i testen. Definer sikker sporing/gjenbruk eller kompensasjon frem til rapportkobling er bekreftet. Test delvis batch, avbrutt app, retry, tapt bekreftelse og eierskap; ikke slett filer som allerede er knyttet til en lagret rapport. Live har ingen rapportmedier. Senere serveropprydding og offentlig tilgang er ikke prøvd. |

S04-kilder, kontrollert 31. august: [GHSA-w3rx-r6r6-pgpr](https://github.com/advisories/GHSA-w3rx-r6r6-pgpr) og [GHSA-5p2g-fcmc-qvqq](https://github.com/advisories/GHSA-5p2g-fcmc-qvqq). Begge oppgir berørte versjoner til og med 2.0.2 og ingen patchet versjon. Varslene gjelder bildeparsing/ressursforbruk. Det lokale ICNS-beviset avklarer byggverktøybanen, men skal ikke oversettes til en påstand om utnyttbar mobilapp.

S17-kilder, kontrollert 31. august: Supabase dokumenterer at signerte lagringslenker har egne levetider og ikke trekkes tilbake av Auth-nøkkelendringer. Med Smart CDN er tokenutløp og responsens cachelevetid adskilt; tokenutløp fjerner ikke en eksisterende cacheoppføring. Dette støtter risikoen som skal testes, ikke en påstand om observert lekkasje i dette prosjektet. `private, no-store` på resolverens JSON er ikke en kontroll av lagringsobjektets HTTP-header. Se [signerte lagringslenker](https://supabase.com/docs/guides/storage/serving/downloads) og [Smart CDN og cache](https://supabase.com/docs/guides/storage/cdn/smart-cdn). Ingen eksisterende bilder er slettet eller endret som et tiltak.

### Hvor kodefunnene kan etterprøves

- S01: `rork-2026-main/expo/app/(tabs)/messages/chat.tsx`, `liveMessagesQuery`; `app/(tabs)/messages/index.tsx`, `liveConversationsQuery`; push- og AppState-håndtering. Utboks-retry er ikke det samme som løpende mottak.
- S02: `supabase/functions/process-account-deletions/index.ts`, innsamling av `bucket,storage_path` før `deleteUser`; `supabase/migrations/202608190001_media_pipeline_v2_foundation.sql`, variant- og kørelasjoner. Gjenskapt av `scripts/account-deletion-media-behavior-check.cjs`, uten å slette en faktisk konto.
- S07: `docs/MEDIA_PIPELINE_PRODUCTION_RUNBOOK.md`, avsnitt om bevisst avslått produksjonsopprydding og separat aktivering.
- S08: `rork-2026-main/expo/lib/api/profiles.ts`, `fetchLiveSocialProfiles`; `hydrateSupabasePublicProfiles(orderedRows)` er nå awaitet før videre sammenslåing.
- S04: `scripts/image-parser-exposure-check.cjs`, installert `image-size` og `metro/src/Assets.js`. Positiv kontroll, kort frist og avslutning av hver arbeidstråd er inkludert.
- S08, databasebevis: `scripts/profile-access-read-audit.cjs`; kun profil-ID-er og booleanske metadata leses for matrisen, bare tellinger/navn på kontrollpunkter logges. Hver rolle/brukerkontekst tilbakestilles med savepoint, og hele lesetransaksjonen rulles tilbake.
- S10: `apps/web/app/admin/overview/UserWorldMap.tsx`, lokale `world`/`cities`-ressurser.
- S14: `scripts/supabase-edge-deployment-scan.cjs`, `scripts/supabase-service-restriction-check.cjs`, `scripts/supabase-target-read-query.cjs` og `rork-2026-main/expo/scripts/web-route-smoke.cjs`.
- S09, artefakter: `scripts/artifact-secrets-check.cjs`, `scripts/lib/artifact-secret-policy.cjs` og egne negative/positive fixtures. Rapporten inneholder filnavn, hash og trefftyper, ikke hemmelighetsverdier.
- S11: `rork-2026-main/expo/lib/supabase/auth.ts`, `getSupabaseEmailRedirectUrl`; `scripts/active-app-password-recovery-check.cjs` kjører faktisk installert `expo-auth-session/src/QueryParams.ts`.
- S15/S16: `rork-2026-main/expo/lib/supabase/profilePhotoMedia.ts`, `lib/media/mediaPipelineFlags.ts`, `lib/api/profiles.ts` sin samlede bildehydrering og `supabase/functions/resolve-profile-media/index.ts`. Gjenskapt av `scripts/profile-media-behavior-check.cjs`.
- S17: `rork-2026-main/expo/lib/supabase/profilePhotos.ts:106`, resolverens signeringslevetider og `revoke_profile_photo_access` i `supabase/migrations/202608190001_media_pipeline_v2_foundation.sql:618`. `scripts/sql/media-access-read-inventory.sql` viser bare aggregert status og policydefinisjoner.
- S18: `rork-2026-main/expo/contexts/AppAccessContext.tsx:124`, `AppDataContext.tsx:194` og `lib/api/queryKeys.ts`. Gjenskapt av `scripts/account-isolation-behavior-check.cjs`; meldingsutboksens positive kontroller ligger i samme test.
- S19: `rork-2026-main/expo/lib/api/notifications.ts:36`, `normalizeEntityUserId`, `lib/notifications/visibility.ts` og `app/(tabs)/notifications/index.tsx:203`. Gjenskapt av `scripts/notification-boundary-behavior-check.cjs`.
- S20: `rork-2026-main/expo/lib/notifications/pushRuntime.ts:8`, `markLiveNotificationRead` og `lib/notifications/navigation.ts`. Testen bruker den faktiske `publicNotificationContent`-funksjonen fra `supabase/functions/send-push-notification/index.ts`; den starter ikke arbeideren. Live status ligger i `scripts/sql/notification-read-inventory.sql`.
- S21/S22: `rork-2026-main/expo/lib/api/events.ts:168`, RSVP-oppslag/telling i `mapEventRows`; `lib/api/services.ts:822`, ignorert feil fra forfatteroppslag. Gjenskapt av `scripts/community-client-behavior-check.cjs` med begrenset querymodell i `scripts/lib/community-client-fixture.cjs`.
- S23: `rork-2026-main/expo/lib/api/social.ts:2190`, innsetting før `profileError`; `components/CommentsSheet.tsx:478`, gjenopprettet utkast etter avvist sending. Klienttesten gjentar det samme kallet, ikke en rendret brukerhandling.
- S24/S25: `rork-2026-main/expo/lib/api/services.ts:750` og `:888`, approved-filter og upsert uten nullstilling av deleted_at; `app/service-profile.tsx:540`, midlertidig ventende tilbakemelding. Testen for gjeninnsending starter med pending, slik at den ikke forutsetter tillatelse til å endre modereringsstatus.
- S21-S25, metadata: `scripts/sql/community-read-inventory.sql`. Kapasitetsfunksjonen i `supabase/migrations/202608020007_write_concurrency_guards.sql` bruker låsing og going-telling; modereringsvakten i `202608010001_security_boundary_hardening.sql` avviser statusendring fra vanlig medlem. Disse kildefunnene erstatter ikke kjøring av de utrullede funksjonene med riktige brukertoken.
- S22/S23/S26/S27: `rork-2026-main/expo/lib/api/questions.ts`, `mapQuestionRows`, `mapAnswerRows`, `createLiveQuestion`, `createLiveQuestionAnswer` og `fetchLiveQuestionAnswers`. `app/create-question.tsx` bruker «Post anonymously», med presisering om skjult profilnavn; `app/question-detail.tsx` har midlertidig lokal pending-status. Gjenskapt av `scripts/discussion-safety-behavior-check.cjs --area=questions`.
- S28: `rork-2026-main/expo/app/report.tsx`, `handleSubmit`; `lib/supabase/reportMedia.ts`, sekvensiell bildegruppe; `lib/media/storage.ts`, rydding av per-fil-kø etter metadata; `mediaUploadRecovery.ts` og `mediaUploadRecoveryQueue.ts`. Testen kjører disse faktiske funksjonene med simulert lagring/AsyncStorage og fildekoding. Den rendrer ikke skjermen og kjører ikke senere serverarbeider.
- Stories og rapportmetadata: `rork-2026-main/expo/lib/api/social.ts`, `fetchLiveStories`, `fetchLiveStory` og egne visnings-/reaksjons-/slettekall; `scripts/sql/discussion-safety-read-inventory.sql` for syv tabellers RLS, policyer og nøkler. Story-avspilling på enhet, aktive SQL-triggere og faktiske medietilganger må fortsatt prøves separat.

## 5. Datastatus og bakgrunnsjobber

- 13 auth-brukere/profiler: 2 aktive ordinære medlemmer uten intern testmerking, 2 aktive interne testmedlemmer, 8 ufullstendige interne testmedlemmer og 1 aktiv superadmin. Kontotelling verifiserer ikke at personene er ulike eller at en test er gjennomført.
- 108 offentlige tabeller og 162 RLS-regler. Den eneste tabellen uten aktiv RLS i inventaret er PostGIS-tabellen `spatial_ref_sys`, ikke en identifisert brukerinnholdstabell.
- 274 security-definer-funksjoner krever fortsatt rolle- og parameterbasert tilgangsvurdering. Den avgrensede anonyme skrivekontrollen erstatter ikke dette.
- 0 registrerte menneskelig verifiserte betaøkter, 0 aktiverte pushenheter og manglende registrert aktivitet på en rekke kjerneflyter. Lukk dette med testscenarier og mottakerbevis, ikke med fabrikerte profiler eller poster for å nå et tall.
- Siste varsellesing bekrefter fortsatt 0 pushenheter og deaktivert pushflagg. 10 varsler er aktive, 2 har innleggs-/aktørfelt, og ingen aktive blokkeringspar finnes. Undersøkt køhenting kan ikke kjøres som anonym eller medlem; medlemsrollen har heller ikke rettighet til undersøkt varseloppretting. Dette godkjenner ikke all varsel-RLS eller faktisk mottakerlevering.
- Ny lesing av arrangements-/kommentar-/omtaleinventar viser 1 aktivt arrangement, 1 going-påmelding, 2 aktive kommentarer og ingen omtaler, øvrige RSVP-statuser eller aktive blokkeringspar. Den gir ikke datagrunnlag for en live prøve av flerbrukertelling, omtaler etter sletting, kapasitet eller blokkering. Ingen testdata ble lagt inn for å fylle dette hullet.
- Siste diskusjons-/rapportinventar viser 1 spørsmål, 1 svar, ingen anonyme eller ventende spørsmål/svar, 1 utløpt og 0 aktive stories, 1 visning og 1 reaksjon. Det er 0 rapporter og 0 rapportmedier, dermed heller ingen observerte ukoblede rapportmedier. Aktiv RLS på alle syv tabeller og privat rapportbøtte erstatter ikke en signert medlems-/medietilgangstest.
- Daglig kontoslettejobb er aktiv med plan `17 3 * * *`. Siste registrerte SQL-jobb 30. august kl. 03:17 UTC hadde status succeeded. Det beviser ikke vellykket HTTP-kall til arbeider eller fysisk sletting av alle filer.
- Mediekø: 2 ventende, 0 forfalte, 0 under behandling og 0 feilet ved kontrollen. Eksisterende nådefrist og deaktivert arbeider er ikke endret.
- Historiske spørringsaggregater: 633 spørringsmønstre med minst 10 kall; ett hadde gjennomsnitt over 500 ms, høyeste 576,34 ms. Dette er et signal for senere gjennomgang, ikke en belastningstest eller stabilt ytelsesløfte.

## 6. Tre kvalitetsporter videre

### Kvalitetsport A: rettinger og sikker testbase

Fullfør S01-S05, bildebortfallet S15, kontoisolasjonen S18 og varselfilteret S19. Rett også deltakerantall/feiltilstand S21/S22, retry for kommentarer/spørsmål/svar S23, omtalenes livsløp S24/S25, anonymitetsgrensen S26, egne pending-svar S27 og rapportvedlegg S28 før disse funksjonene godkjennes. Lukk S16/S17 før privatbildetilgang og S20 før push aktiveres. Gjør hver feil reproducerbar, rett avgrenset, og kjør både målrettet test og relevant regresjon. Kontroller at kontrollverktøy selv feiler når en forventet beskyttelse tas bort i en isolert test. Avklar gratis/betalt scope og aktive innloggingsleverandører.

### Kvalitetsport B: ekte appreiser

På adskilte testbrukere og installerte iOS-/Android-bygg: registrering, profilfoto, matching, løpende chat, kommentarer, rapportering, blokkering, arrangementer, tjenester, pause/restart/sletting og varsler. Test også mottakerens side, nettbrudd og kontobytte. Gjenta relevante skjermbilder i begge temaer, med stor tekst og redusert bevegelse. Kjør VoiceOver/TalkBack og tastaturkontroll. Betaling testes i sandbox hvis funksjonen skal med.

### Kvalitetsport C: samlet kandidat og lanseringsøvelse

Etter appfasen ferdigstilles admin-plan/integrasjonsveiviser fra hovedplanen. Frys deretter én kandidat med revisjon, build-ID, konfigurasjon og kjente avvik. Kjør alle obligatoriske tester på nytt, verifiser backup/restore og rollback på godkjent testgrunnlag, kontroller butikk-/personvernopplysninger og få eksplisitt go/no-go. Ingen gammel PASS eller manuelt satt integrasjonsstatus kan erstatte ny dokumentasjon.

## 7. Lokale bevisfiler

Rapporter i `tmp` er lokale arbeidsbevis og skal gjennomgås før eventuell deling. De er ikke i seg selv en offentlig lanseringsrapport. Tidspunktene i mappenavn er UTC.

| Bevis | Mappe under `tmp/master-scan/` |
| --- | --- |
| 31 lokale trinn | `2026-08-30T21-27-44-171Z-2f5c674c` |
| Expo Doctor og pakkeaudit | `2026-08-30T21-35-39-701Z-57387718` |
| Første ferske utloggede rutetest | `2026-08-30T21-36-32-073Z-3277c29c` |
| Database: lesekontroll og produksjonsdata | `2026-08-30T21-37-34-474Z-359900e5` |
| Utloggede interaksjoner | `2026-08-30T21-39-19-231Z-14deef27` |
| EAS miljøkontroll | `2026-08-30T21-40-29-918Z-b27bb05b` |
| 71 isolerte ruter og 77 interaksjoner | `2026-08-30T21-41-11-038Z-bb265ea7` |
| Tilgjengelighet på 71 ruter | `2026-08-30T21-52-33-242Z-8d20f9dd` |
| Smal mobil, 10 ruter | `2026-08-30T21-53-54-183Z-1e4a1c73` |
| Stor skjerm, 10 ruter | `2026-08-30T21-54-05-411Z-a8b04402` |
| Siste ferske bygg uten testinnlogging | `2026-08-30T21-56-06-283Z-f8935045` |
| Utlogget kontroll av 10 beskyttede brukerflater | `2026-08-30T22-02-20-361Z-3213c9dd` |
| Strengere utlogget kontroll av 10 beskyttede ruter og auth-regeltester | `2026-08-30T22-14-27-677Z-dd02f492` |
| Isolert chat/sletting, hemmelighetsregler og testkjørerregresjon | `2026-08-30T22-18-11-947Z-4bc7e5b1` |
| Inventar-/TLS-regeltester med simulerte svar | `2026-08-30T22-22-01-512Z-8284836e` |
| Korrekt TLS-stopp uten CA og offisielt Edge-inventar | `2026-08-30T22-22-30-620Z-96424742` |
| Verifisert TLS: to skrivebeskyttede databasekontroller med offisielt CA | `2026-08-30T22-28-01-243Z-c583c735` |
| Forrige samlede lokale runde, 38 trinn inkludert 13 profilklienttester | `2026-08-30T22-31-59-308Z-b2787704` |
| Forrige målrettede regresjon av ni kontrolltrinn | `2026-08-30T22-36-19-862Z-7b28644c` |
| Parserbevis, fersk pakkeaudit og Doctor; første strengere tjenesteprobe stoppet på pakket tilgangsavslag | `2026-08-30T22-45-01-553Z-2e275b53` |
| Rettet tjenesteprobe: 24 regeltilfeller og tre forventede live-svar | `2026-08-30T22-50-34-729Z-a6ad9bc9` |
| Verifisert TLS og skrivebeskyttet profilmatrise: 96 sjekkpunkter, 12 medlemmer | `2026-08-30T22-54-22-110Z-99697a12` |
| Forrige samlede lokale runde: 41 trinn, 37 PASS, 1 ERROR, 3 FINDING | `2026-08-30T22-55-57-504Z-e00d30a9` |
| Forrige målrettede gjentakelse: seks kontrolltrinn PASS, parserfeilen fortsatt FINDING | `2026-08-30T23-00-10-162Z-3323d3b1` |
| Første artefaktmønsterscan og positive/negative verktøytester | `2026-08-30T23-05-08-519Z-a03bc20b` |
| Skrivebeskyttet medieinventar med verifisert TLS | `2026-08-30T23-07-03-557Z-38b02709` |
| Faktisk Expo-lenketolker og klient/Edge-bildefunn | `2026-08-30T23-09-37-906Z-fd60829f` |
| Forrige samlede lokale runde: 45 trinn, 40 PASS, 1 ERROR, 4 FINDING, inkludert fire returadressecaser | `2026-08-30T23-14-42-769Z-49bfaad9` |
| Gjentatt medieinventar med cachemetadata: 49 filer, 36 med ett år / 13 med én time | `2026-08-30T23-20-05-300Z-03bbec2a` |
| Forrige målrettede regresjon: åtte trinn, syv PASS og ett fortsatt medie-FINDING | `2026-08-30T23-21-00-413Z-66780540` |
| Korrigert kontobyttetest og kjørerregler: 7 av 11 kontotilfeller PASS, 4 FINDING | `2026-08-30T23-29-58-523Z-0d605f2c` |
| Varseltest og kjørerregler: 9 av 13 varseltilfeller PASS, 4 FINDING | `2026-08-30T23-36-44-719Z-61a4c283` |
| Skrivebeskyttet varselinventar med verifisert TLS | `2026-08-30T23-37-02-231Z-e09ff99c` |
| Forrige samlede lokale runde: 47 trinn, 40 PASS, 1 ERROR, 6 FINDING | `2026-08-30T23-37-42-318Z-dfe61e7d` |
| Forrige målrettede regresjon: syv trinn, fem PASS og to konto-/varsel-FINDING | `2026-08-30T23-43-03-554Z-d64caf5f` |
| Presisert arrangement-/kommentar-/omtaletest: 40 tilfeller, 33 PASS, 7 FINDING | `2026-08-30T23-57-19-021Z-d5ff6afc` |
| Forrige samlede lokale runde: 50 trinn, 40 PASS, 1 ERROR, 9 FINDING | `2026-08-30T23-57-48-411Z-18446206` |
| Siste skrivebeskyttede samfunnsinventar, inkludert aktiv RLS og tabellrettigheter | `2026-08-30T23-59-27-001Z-a7fbf6b6` |
| Forrige målrettede regresjon: syv trinn, fire PASS og tre samfunns-FINDING | `2026-08-31T00-04-10-434Z-dba09d2a` |
| Skrivebeskyttet story-/diskusjons-/rapportinventar med verifisert TLS | `2026-08-31T00-17-46-000Z-426ca670` |
| Seks klienttrinn gjentatt; 52 nye tilfeller inkludert faktisk mediegjenoppretting: 42 PASS / 10 FINDING | `2026-08-31T00-20-03-221Z-6dd0e604` |
| Siste samlede lokale runde: 53 trinn, 41 PASS, 1 ERROR, 11 FINDING | `2026-08-31T00-20-33-916Z-4403b339` |
| Siste målrettede regresjon: ti trinn, fem PASS og fem klient-FINDING, uten ERROR | `2026-08-31T00-30-10-320Z-798ba571` |

Database-mappen inneholder også `launch-inventory-verified.log` og `edge-inventory.log`. Den nye inventarspørringen ligger i `scripts/sql/launch-readiness-inventory.sql` og inneholder bare SELECT-operasjoner og aggregerte/avgrensede metadata.

### Sertifikatkilde for siste lesekontroll

Sertifikatadressen ble verifisert i [Supabases offisielle dashboard-konfigurasjon](https://github.com/supabase/supabase/blob/master/apps/studio/hooks/custom-content/custom-content.json), i tråd med [Supabases SSL-veiledning](https://supabase.com/docs/guides/platform/ssl-enforcement). Den offentlige CA-filen ligger lokalt i `tmp/certificates/supabase-prod-ca-2021.crt`. SHA-256-sertifikatfingeravtrykk: `80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA`. Filen ble oppgitt med `SUPABASE_TARGET_DB_CA_FILE` kun til kontrollprosessen. Verifikasjon ble ikke slått av som reservevei.

Verktøytestene ligger separat under `tmp/master-scan-unit-tests` med `testSimulation: true`; de må aldri telles som beståtte apptester. Et forsøk på den siste utloggede testen (`2026-08-30T22-01-44-011Z-53ecd833`) ble korrekt avvist før nettleserstart fordi tre testadresser ikke matchet inventaret. Etter korrigering av testutvalget besto kjøringen over. Den avviste kjøringen er ikke en produktfeil eller et bestått testbevis.

Første kontobytteforsøk (`2026-08-30T23-29-06-733Z-704778e8`) hadde en ugyldig standardimport i testoppsettet og feilkode 2. Det er forkastet som produktbevis, selv om den gamle kjøreren feilmerket det FINDING. Den korrigerte testen og nye negative klassifiseringstester er kjørt på nytt i senere rapporter.

Første omtaletest (`2026-08-30T23-52-54-045Z-c72d3129`) brukte en godkjent omtale før sletting/gjeninnsending. Den modellerte ikke modereringstriggerens avvisning av statusendring. S24 støttes derfor av den senere presiserte pending-testen, ikke en påstand om at den første sekvensen lykkes mot databasen. Første samfunnsinventar (`2026-08-30T23-53-07-048Z-7778b52a`) er supplert med tabellenes faktiske RLS-aktivering i den siste lesingen over.

### Sluttkontroll av lokalt bygg

Et nytt bygg uten demo-/E2E-innlogging er laget etter den isolerte testpakken. Innlogging kreves, appens innloggingsleverandør er Supabase, og betaling er avslått. Den siste rutetesten besto, og de ti utloggede brukerflatene viste velkomst. Ingen av byggene er publisert. Tilgjengelighets- og interaksjonstesten over gjelder det isolerte testbygget, ikke en installert produksjonsapp.

SHA-256 for de to JavaScript-filene i sluttbygget, registrert ved avslutning:

| Fil | SHA-256 |
| --- | --- |
| `entry-c66e523fb2c0870b4be50d3bd7ec986e.js` | `37766A36C9E00DC09E7B5223A5B19D1343F3A76C9ABC17EE7503A3F55A1DDE7B` |
| `index-b2ecab2af9f84ea9cbe9ef82eecdc553.js` | `D6AB761C28E369272E902D1C1CB07CD98C22FB8BE3EE3C432FBA9B2C38A9DE7E` |

Dette identifiserer de lokale filene, ikke en godkjent lanseringskandidat. Ny bygging endrer bevisgrunnlaget og krever relevant ny kontroll.
