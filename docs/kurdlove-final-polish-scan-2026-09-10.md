# KurdLove: siste lokale polish- og filscan

Dato: 10. september 2026.

## Status

De konkrete lokale feilene funnet i denne runden er rettet. Dette er ikke en paastand om at alle mulige feil er borte, eller en godkjenning for publisering. Ingen databaseendringer, deploy, Expo-oppdatering, commit eller push ble gjort i denne runden.

59 kilde-, sikkerhets-, konfigurasjons-, oppforsels- og byggkontroller bestar samlet. Den separate artefaktkontrollen bestar ogsa etter vanlig appbygg: 60 lokale kontroller totalt. Admin er kontrollert i 92 seksjon/tema/skjerm-kombinasjoner. Appens 71 registrerte visninger er kontrollert med tilgjengelighetsmotor pa engelsk/lyst tema og Sorani/morkt tema.

## Rettelser

| Omrade | Hva som er endret |
| --- | --- |
| Admin, morkt tema | De eldre modulene folger na valgt tema. Felter, varsler, statusmerker, tabeller, hjelpefelt, handlingsknapper og ikoner har lesbar kontrast. |
| Admin, mobilmeny | En sammenfoldet desktopmeny blokkerer ikke lenger apning/lukking av mobilens menygrupper. Escape lukker og flytter tastaturfokus tilbake til menyknappen. |
| Admin, temagrense | Valgt tema formidles ogsa til eksisterende dialoger utenfor selve Workspace. Attributtet ryddes bort ved avmontering. Ingen tilgangskontroller er fjernet. |
| App, overskrifter | Lokaliserte navigasjonsoverskrifter bruker na temafargen, inkludert native ColorValue. Svart tekst pa mork bakgrunn er rettet. |
| App, tastatur | Rullbare innstillingssider kan fokuseres med tastatur pa web. Native oppforsel er beholdt. |
| App, Feed | Retry for stories bruker en stabil funksjonsreferanse. Typekontroll og lint bestar uten feil eller advarsler. |
| App, startpakke | Direkte ikonimporter reduserer eksporterte ikonfontfiler fra 19 til 4. Det vanlige bygget bekrefter 4 TTF-filer. Ingen synlige ikoner er fjernet. |
| Lokal oppstart | Standard webkommando prioriterer IPv4, slik at lokal 127.0.0.1-adresse virker pa denne Windows-maskinen. Dette lager ikke en offentlig mobiltunnel. |
| Eldre mobilkode | Den sarbare image-size-kjeden bruker na image-size-safe 2.0.3. En liten kompatibilitetsadapter beholder eldre Metros filsti-API. Gyldig PNG, filsti og avvisning av ugyldig ICNS/JXL er testet. |
| Byggpakker | Begge EAS-ignorefiler utelater private testlister, lokal provider-state, gamle prosjektmapper og genererte adminbygg. Tester kontrollerer bade utelatelser og at appkode/konfigurasjon beholdes. |
| Filhygiene | Ny skrivebeskyttet SHA-256-filscan viser eksakte dubletter, navnekollisjoner, manglende filer og navn som kan tyde pa gamle kopier. Ingen automatisk sletting. |
| Dokumentasjon | README og statusindeks skiller na mellom staging/produksjon og nyere Sorani-stotte. Eldre lanseringsbevis er tydelig merket som historiske. |
| Live testverktoy | Admin-testens databaseforbindelse bruker verifisert TLS og validerer forbindelsesoppsettet for en eventuell testkonto opprettes. Selve live testen ble ikke kjort. |

## Kontrollbevis

| Kontroll | Resultat |
| --- | --- |
| Samlet lokal suite | 59 PASS, 0 feil. `tmp/master-scan/2026-09-10T19-32-38-729Z-38183e2a/summary.md`. 35 andre steg var ikke valgt, og teller ikke som bestatt. |
| Artefaktkontroll | PASS etter vanlig appbygg. Riktig staging-prosjekt, ingen treff fra den lokale hemmelighets-/monsterscanningen. `tmp/app-final-artifact-check.json`. Ikke en garanti mot enhver form for lekkasje. |
| App, engelsk/lyst | 71/71, 0 tilgjengelighetsfunn. `tmp/app-accessibility-english-light.json`. |
| App, Sorani/morkt | 71/71, 0 tilgjengelighetsfunn. `tmp/app-accessibility-sorani-dark.json`. |
| Admin | 23 seksjoner x 4 visninger = 92. Desktop 1440x900 og mobil 390x844, begge temaer. Ingen axe-funn, horisontal overflow, uventede eksterne foresporsler eller JavaScript-kjorefeil. `tmp/admin-local-ui/report.json`. |
| Mobilmeny | Sammenfoldet desktop -> mobil -> lukk gruppe -> Escape/fokus: PASS. |
| Visuell kontroll | Skjermbilder for Dashboard, Users og Release Settings. Lyse merkelapper/ikoner i morkt tema ble oppdaget visuelt og korrigert utover axe-funnene. |
| App, vanlig webbygg | PASS. Ingen E2E-/demo-innlogging i sluttbygget. |
| Utlogget web | Standard velkomst/auth/adminruter bestar. Ekstra kontroll av Feed, Swipe, events, tjenester, meldinger, profil, rediger profil og sprakinnstillinger bestar. `tmp/app-final-auth-boundary.json`. |
| Adminbygg | PASS, 11 genererte sider, Next.js 15.5.25. |
| Eldre mobilbygg | Webeksport bestar etter parser-kompatibilitetsrettelsen. Det gjor ikke legacy-prosjektet til et godkjent publiseringsmal. |
| Typekontroll/lint | PASS uten feil/advarsler i siste samlede suite. |
| Lokal appserver | Velkomstside i mobilbredde og navigasjon til innlogging kontrollert; ingen JavaScript-kjorefeil registrert. Utviklingsserveren viser fortsatt React Native Web-varsler om eldre shadow-/textShadow-stiler. Det er vedlikeholdsvarsler, ikke en lanserings- eller funksjonsgodkjenning. |
| Produksjonsavhengigheter | Root `pnpm audit --prod`: 0 kjente funn. Aktiv app `npm audit --omit=dev`: 0 kjente funn. Et tidsbilde av registeret, ikke en generell sikkerhetsgaranti. |
| Sorani-katalog | 3 092 registrerte brukerrettede kilder, 0 manglende. Menneskelig kvalitetssikring av oversettelsene gjenstar. |

Admin-testen bruker utelukkende lokale fixtures. Den fabrikerte sesjonen er ikke gyldig, og all trafikk mot Supabase er erstattet i nettleseren. Dette tester presentasjon og navigasjon, ikke faktisk adminautorisasjon, fulle brukerdata eller vellykkede servermutasjoner. Appens automatiske tilgjengelighetstest dekker lokale standardskjermer, ikke hver mulig dialog, langtekst, feilmelding eller fysisk skjermleser.

## Filer, dubletter og eldre mapper

Filscanningen dekker sporbare og ikke-ignorerte filer i hele arbeidsmappen, inkludert aktiv app, admin, Supabase, eldre app/API, dokumentasjon og verktoy. Den har undersokt 1 119 filer. Endelig detaljinventar: `tmp/repository-file-audit.json`.

Avhengigheter, cache, private mapper og genererte bygg er ikke telt som produktkode. Arkivprosjektene `kurdmatch2025`, `our-love-story` og `sharakam-platform` er ikke gjeninnfort i den aktive byggkjeden. Innholdet i ignorerte arkivmapper er ikke linje-for-linje gjennomgatt eller slettet.

Seks eksakte dublettgrupper ble beholdt med grunn:

| Gruppe | Beslutning |
| --- | --- |
| icon.png + offentlige appikoner | Native app og offentlig web trenger egne stabile filstier. Beholdt. |
| adaptive-icon.png | Separate aktive/eldre Expo-prosjekter. Beholdt. |
| splash-icon.png | Separate aktive/eldre Expo-prosjekter. Beholdt. |
| favicon.png | Separate aktive/eldre Expo-prosjekter. Beholdt. |
| sentry.edge.config.ts / sentry.server.config.ts | Ulike Next.js-inngangspunkter, selv om innholdet er likt. Beholdt. |
| authSessionEvents / auth-session-events | Separate bygg uten kryssimporter. Ikke koblet sammen bare for a spare noen hundre byte. |

Samlet ekstra innhold i disse gruppene er 778 984 byte. Ingen bokstavstorrelse-kollisjoner eller manglende oppforte filer ble funnet. Navn med copy/backup var legitime butikktekst-/backupdrillfiler, ikke dokumenterte slettbare kopier.

`.next-admin-pages` var en lokal generert adminmappe, ikke kildekode. Den er na korrekt ignorert i Git og EAS. Den er ikke destruktivt slettet. De omfattende eldre CSS-lagene er heller ikke massefjernet: denne runden retter den konkrete temagrensen med separat, avgrenset modul-CSS. Full CSS-konsolidering er et eget vedlikeholdsarbeid, ikke et krav om a slette fungerende kode i en sluttkontroll.

## Gjenstar utenfor den lokale kontrollen

1. **Produksjonsparitet:** den tidligere read-only-kontrollen fant seks manglende migreringer og `process-media-deletions`. Se migreringslisten i [oppfolgingsrapporten](kurdlove-follow-up-scan-2026-09-10.md). Det krever avklart produksjonsmal, backup og egen godkjenning. Ingen utrulling ble utfort her.
2. **Live admin:** brukeren har senere avvist nye admin-kontoer og vil beholde kun sin eksisterende admin. Ingen midlertidig admin ble opprettet. Videre kontroll ma bruke eksisterende innlogging og godkjente lesende handlinger, eller lokale fixtures. Tester som oppretter admin eller endrer roller skal ikke kjores.
3. **Fysiske enheter:** ekte iPhone/Android, tastatur, skjermleser, stor tekst, bildebibliotek/kamera, bakgrunn/gjenopptakelse, darlig nett og reell Expo/native oppforsel.
4. **Integrasjoner:** e-postlenker, CAPTCHA, sosial innlogging, Sentry-symbolisering, APNs/FCM og sandbox-betalinger ma verifiseres med faktiske provideroppsett. Store-/bank-/identitetsavtaler kan ikke erstattes av lokale tester.
5. **Sprak og virksomhet:** menneskelig Sorani-review, godkjente juridiske tekster, operatordata og reelle samtykkende testere.
6. **Utrulling:** lokale rettelser oppdaterer ikke allerede publisert app/admin. Commit, push og deploy er ikke gjort i denne runden.

De detaljerte eier-/providertrinnene star i [den manuelle planen](../PLAN.md#manual). Teknisk arbeid som kan gjores med bekreftet tilgang skal ikke feilaktig omtales som noe eieren ma kode selv.

## Gjenta kontrollene

- Filinventar: `node scripts/repository-file-audit.cjs`.
- Fil-/EAS-regresjoner: `node scripts/repository-file-audit-test.cjs`.
- Lokal admin med testbygget pa 3001: `node scripts/admin-local-ui-scan.cjs`. Krever stagingbygget som matcher testens isolerte fixtures; scriptet avviser ikke-lokal URL og sender ingen databaseoperasjoner videre.
- App-tilgjengelighet: `node scripts/active-app-accessibility-scan.cjs` med eget lokalt E2E-bygg. Bruk `ACCESSIBILITY_SCAN_LANGUAGE=ckb` og `ACCESSIBILITY_SCAN_THEME=midnight` for Sorani/morkt. Bygg alltid normalt igjen etterpa.
- Overordnet risikoinndeling og valg av tester: [master scan-guiden](../PLAN.md#verification).

Lokale forhondsvisninger er [appen](http://127.0.0.1:8098/welcome) og [admin](http://127.0.0.1:3001/admin). De virker bare pa denne PC-en mens serverne kjorer; dette er ikke mobil- eller publiseringslenker.

<a id="b06-profile-dependencies-4-october-2026"></a>

## B06: profilavhengigheter, 4. oktober 2026

Avgrenset leveranse under samme B06-ID. Ingen ny filscan eller gjenapning av tidligere leveranser.
De tre registrerte `react-hooks/exhaustive-deps`-varslene hadde samme arsak: en ny tom liste ble
laget ved hver rendering mens valgt profilsporring manglet data. Den valgte datakilden avledes
forst; en `useMemo` beholder fallbacklisten til data faktisk endres. Nye profilrader, tomming og
bytte mellom lokal/live-modus vises fortsatt. Konto-/kanselleringsvern, effekter, query-aktivering
og lagringsfunksjoner er uendret; kildeavstemming mot den lagrede forversjonen bekrefter dette.

| Kontroll | Resultat og bevis |
| --- | --- |
| Varsler for/etter | 3 -> 0, ingen feil eller undertrykking. [For](verification/b06-profile-dependencies-2026-10-04/lint-before.json), [etter](verification/b06-profile-dependencies-2026-10-04/lint-after.json). |
| Malrettede runtimeprover | 9/9 bestar: tom/lastet/endret/tomt data, inaktiv datakilde, laste-/feilstatus, modus-/kontobytte, utlogging og separate providerinstanser. [Sluttresultat](verification/b06-profile-dependencies-2026-10-04/runtime-final.json). |
| Kontroll mot gammel kode | Samme korrigerte testoppsett mot faktisk kilde lagret i for-lint gir 6 forventede identitetsfeil og 3 PASS. [Forversjon](verification/b06-profile-dependencies-2026-10-04/runtime-baseline.json). |
| Berorte regresjoner | 7/7 grupper: nye profilavhengigheter, lokal profilkryptering/-commit, kontoisolasjon, discovery-refresh, ytelses- og samtidighetskontrakt. [Runner](../tmp/master-scan/2026-10-04T16-43-21-838Z-6e7a21d7/results.json). 253 andre grupper var ikke valgt. |
| Typer og pakking | Appens typekontroll bestar. Offline iOS/Android/web-eksport bestar med testinnlogging og QA-modus avslatt. [Pakkelogg](verification/b06-profile-dependencies-2026-10-04/exports-final.log). |
| Kilde-/artefaktidentitet | Fire berorte kode-/testfiler og de tre plattformenes pakker er registrert med kontrollsummer. [Samlet bevis](verification/b06-profile-dependencies-2026-10-04/evidence.json). |

Testoppsettet kjorer faktisk AppData-kilde med simulerte hook-slots og query-resultater; dette
er ikke en ekte React-renderer eller fysisk mobiltest. De forste `runtime-before/after.json`
viser en feil i testens default-importmock, ikke produktfeil. Mocken er rettet; begge opprinnelige
logger beholdes. Discovery-regresjonen manglet to eksisterende lokale datakilder i testoppsettet;
de er lagt til med avvisning dersom live-refresh prover a bruke dem. Feed-produktkoden er urort.
Forste runner/pakking ble stoppet av `spawn EPERM`; nye kjorelogger viser vellykket lokal kontroll.

Eksport er JavaScript/Hermes-pakking, ikke kompilert/installert native app. Sentrys varsel om
manglende eksplisitt organisasjon/prosjekt er ikke operativ Sentry-verifikasjon; C05 beholdes.
B06s registrerte lintrest er lukket. Sluttkandidatens tidsavhengige malinger/lisenser/sarbarheter
samles i C04, og native ytelse i T20. B05s Swift/Apple-backupverifikasjon og fysisk T19 star apne.
Neste uavhengige kodepunkt i PLAN.md er C01. Ingen backend-/admin-/miljofilendring, commit/push,
OTA eller publisering inngikk.

<a id="b06-c04-closure-6-october-2026"></a>

## B06 / C04: avgrenset avslutningspakke, 6. oktober 2026

Eier ba om punkt 1-3 foer innlogging; punkt 4 er uttrykkelig satt paa vent.
Dette er bevis for eksisterende restpunkter, ikke en ny plan eller fullscan.

### Avhengigheter

Fire av de seks varslene i rotarbeidsomraadets lagrede kontroll fra 4. oktober er
rettet. Etterkontrollen returnerte ogsaa fem varsler som ikke var med i det gamle
registersvaret, med oppdateringer 5./6. oktober. De ble haandtert i samme B06-pakke.
Ingen av varslene ble undertrykt eller lagt paa en unntaksliste.

| Pakke | Endring | Spor |
| --- | --- | --- |
| esbuild / tsx | 0.27.7 -> 0.28.1; tsx 4.21.0 -> 4.23.15 med kompatibel esbuild-avhengighet. Seksten eksisterende visningstester bruker naa eksplisitt rotavhengighet fremfor en gammel pnpm-store-sti. | [esbuild-varsel](https://github.com/advisories/GHSA-g7r4-m6w7-qqqr) |
| fast-uri | 3.1.7 -> 3.1.8 | [normalisering](https://github.com/advisories/GHSA-hrr3-gc8f-f4qj) |
| grpc-js | 1.14.4 -> 1.14.5; dekker to varsler | [sertifikatkontroll](https://github.com/advisories/GHSA-m9gg-hp2v-232j), [feilutlevering](https://github.com/advisories/GHSA-f596-whhp-79r4) |
| proxy-addr | 2.0.7 -> 2.0.8, via Express i API-prosjektet | [proxy-tillit](https://github.com/advisories/GHSA-jqcg-44mw-7w3h) |
| compression | 1.8.1 -> 1.8.2 | [avbrutte svar](https://github.com/advisories/GHSA-vc2v-76pw-4v95) |
| source-map-js | 1.2.1 -> 1.2.2 | [seksjonsgrenser](https://github.com/advisories/GHSA-68fv-2mgg-jv7q) |
| sharp | 0.35.4 -> 0.35.5, med librsvg 2.63.2 | [bildeavhengighet](https://github.com/advisories/GHSA-wq5f-xc86-pv6w) |
| shell-quote | 1.10.0 -> 1.11.0 | [linjeskift etter kommentarer](https://github.com/advisories/GHSA-pqg4-j6r4-53mv) |

Sluttkontrollen har **to hoye varsler, null kritiske, moderate eller lave**. De ni
rettede varslene er fravaerende i sluttresultatet. Dette er ikke null sarbarheter.
[Avgrensede registerresultater, versjoner og avhengighetsstier](verification/b06-c04-closure-2026-10-06/dependency-audit-summary.json).

- **node-forge 1.4.0**: [ingen publisert rettet versjon](https://github.com/advisories/GHSA-86w9-cpqp-85rv).
  Rotlaasen trekker den inn gjennom legacy Expo 55 CLI og kode-signering.
  Den installerte kode-signeringmodulen kaller faktisk `certificate.verify` og
  `publicKey.verify`; den er derfor ikke godkjent som generelt uutnyttbar.
- **braces 3.0.3**: [ingen publisert rettet versjon](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm).
  Registrerte stier gaar gjennom Metro/Jest/micromatch i legacy mobilverktroy.
  micromatch kan sende monstre til braces. En tekstkontroll fant ingen direkte
  produktimport av node-forge/braces/micromatch, men dette er ikke fullstendig
  bevis for indirekte utilgjengelighet. Begge forblir aapne under B06/C04.

Ingen selvlaget kryptografisk rettelse eller ubekreftet pakkeerstatning er innfort.
Rotlaasens diff er kontrollert strukturert: bare de navngitte pakkene, deres
plattformbinarier og tilhorende avhengighets-/peer-koblinger endres; tsx trenger
ikke lenger get-tsconfig/resolve-pkg-maps. Installasjonen brukte laast fil og
deaktiverte livssyklusskript. Aatte gamle deprecation-varsler og legacy
Firebase/AsyncStorage-peer-varsel bestaar. Expo-appens separate npm-laas er
ikke endret eller godkjent gjennom denne pnpm-kontrollen.

### Kontrollverktoy

- UUID-kontrollen forventet gammel `visibleShared`-tekst. Den kontrollerer naa
  faktisk normalisering, UUID-avvisning og bruk av normalisert id inne i
  `sendLiveMessage`. Produktets delingskode er uendret.
- Pakkescriptkontrollen traverserte `tmp/font-diagnostics/bin` og stoppet med
  EPERM. Midlertidige `tmp`/`.tmp`-nedlastinger er ikke prosjektpakker og utelates.
  Ekte prosjektmapper kontrolleres fortsatt; tilgangsfeil der skal fortsatt feile.
- Begge opprinnelige feil er gjenskapt foer retting. Forste revisjon av
  testforventningen brukte feil funksjonsnavn; dette er korrigert til
  `sendLiveMessage`, ikke registrert som produktfeil.

### Resultater og grenser

| Kontroll | Resultat |
| --- | --- |
| Avgrenset avhengighetsregresjon | [9/9 bestaar](verification/b06-c04-closure-2026-10-06/dependency-final.json): byggpakke, TypeScript-kjorer, URI/proxy/shell/source-map, bildekonvertering, gRPC-feil og gzip. Lokale engangsservere og kunstige data, ingen kontoer. |
| Kontrollverktoyregresjon | [6/6 bestaar](verification/b06-c04-closure-2026-10-06/tooling-results.json). Mutasjoner som fjerner normalisering, UUID-validering eller riktig lagring blir fortsatt oppdaget. |
| Eksisterende kontrollinnganger | Implementation-kontrollen bestaar; pakkescriptkontrollen bestaar med 364 scripts i 10 pakker. |
| Berort delingskontrakt | Vanlig deling 106/106 og AI-deling 112/112 lokale PGlite-/klientprover bestaar. Ingen gjentatt live A06-aksept. |
| Isolert adminvisning | [20 kontrollpunkter bestaar](verification/b06-c04-closure-2026-10-06/admin-fixture-results.json), inkludert seks bredder, tastatur og touch-emulering. Ingen ekte admininnlogging eller backendforbindelse. |
| Bygg | API TypeScript-bygg og isolert Next-bygg bestaar; 11/11 statiske sider generert. Bygget er beholdt i `tmp/b06-dependency-2026-10-06/admin-build`. Ingen Sentry-opplasting eller deploy. |

Foerste avhengighetstest viste to prosessstarter sperret av sandbox og en ugyldig
lesing av sharp sin ikke-eksporterte package.json. [Foerste resultat](verification/b06-c04-closure-2026-10-06/dependency-initial.json)
beholdes; den offentlige `sharp.versions`-API-en brukes naa og samme avgrensede
test bestaar med prosessrettighet. Dette er ikke tre produktfeil.

C04s to navngitte kontrollverktoyfeil er lukket. B06/C04 beholder de to navngitte
leverandorvarslene og sluttkandidatens avhengighets-/lisensbevis. C02/C01/C05/C06
og de uavklarte eierbeslutningene er ikke lukket av denne pakken. Punkt 4,
produksjon, kontoinnlogging, stagingaktivering, commit/push og publisering er urort.

<a id="b06-active-dependencies-9-october-2026"></a>

## B06: aktive avhengigheter og bygg, 9. oktober 2026

C02s navngitte leverandor-/domene-/korrekturavhengigheter har ikke faatt nye
eiersvar. I samsvar med PLAN.md er neste tilgjengelige uavhengige B06-rest tatt
samlet. Dette er ikke ny fullscan eller utvidet omfang. Tidligere leveranser og
den store eksisterende arbeidskopien er bevart; ingen konto eller tjeneste endret.

### Leverte rettelser

Den tidligere pnpm-kontrollen dekket ikke den aktive Expo-appens separate npm-laas.
[Foermaalingen](verification/b06-dependencies-2026-10-09/before.json) har fire
ulike registervarsler i roten og ni ulike registervarsler i Expo. Npm teller
ogsaa overordnede pakker som pavirket: 27 pakker betyr ikke 27 forskjellige feil.

| Forbruker / pakke | Lokal rettelse | Bevis / varsel |
| --- | --- | --- |
| Aktiv Expo: brace-expansion | 1.1.18 -> 1.1.21 og tre forekomster 5.0.9 -> 5.0.12. Versjonsavgrensede overrides; ingen tvungen bytting av hovedversjon. | Tre forskjellige varsler: [rekursjon i nesting](https://github.com/advisories/GHSA-qhr7-859c-m2p7), [rekursjon i kommadeler](https://github.com/advisories/GHSA-6j4f-fj2g-mc7p), [kvadratisk omskriving](https://github.com/advisories/GHSA-q2hr-2g5m-vwhr). |
| Aktiv Expo: compression | 1.8.1 -> 1.8.2 | [Avbrutte svar](https://github.com/advisories/GHSA-vc2v-76pw-4v95). |
| Aktiv Expo: shell-quote | 1.10.0 -> 1.11.0 | [Linjeskift etter kommentar](https://github.com/advisories/GHSA-pqg4-j6r4-53mv). |
| Aktiv Expo: source-map-js | 1.2.1 -> 1.2.2 | [Ugyldige seksjonsgrenser](https://github.com/advisories/GHSA-68fv-2mgg-jv7q). |
| Admin og eksisterende bildevert: Next.js | Begge forbrukere 15.5.25 -> 15.5.27. Forste ettermaaling avdekket den andre forbrukeren; samme rettelse ble fullfort der. | [SSG/ISR cacheforgiftning](https://github.com/advisories/GHSA-4jqv-mc3x-m676), [innholdsbytte/tjenestenekt](https://github.com/advisories/GHSA-mcj8-r9mp-w47p). |

Dette lukker **aatte ulike registrerte varsler**, seks i Expo og to i Next.js.
Expo 57.0.21 og React Native 0.86.3 er uendret. Installasjonene slo av
livssyklusskript; ingen audit-varsel er undertrykt og ingen audit-fix/rammeverks-
nedgradering er brukt. Endrede pakkers metadata angir MIT eller BSD-3-Clause.
Dette er ikke full juridisk aksept av appens fonter/medier eller ferdig C04-lisensbevis.

### Gjenskaapt avvist rettelse

Npm tilbød http-cache-semantics 4.3.0, og en proeveoppgradering fjernet varselet
fra registermaalingen. Den ble **ikke** godtatt som sikkerhetsrettelse:
[4.3.0-proven](verification/b06-dependencies-2026-10-09/cache-probe-4.3.0.json)
gjenskaper deling av null-ferskhetssvar ved max-stale, og private/no-store svar
gir ogsaa treff ved direkte pakke-API-bruk. Kun kunstige minnedata, ingen
nettverkstrafikk, ekte cookies eller paavist utnyttelse av KurdLove.

Bare denne proeveoppgraderingen ble tatt ut. Tidligere laast 4.2.0 er bevart;
[4.2.0-proven](verification/b06-dependencies-2026-10-09/cache-probe-4.2.0.json)
og det aapne registervarselet er fortsatt synlige. Dette er ett eksisterende
pakkeproblem, ikke tre nye produktfeil. [Mellommaalingen](verification/b06-dependencies-2026-10-09/after.json)
er historikk, ikke sluttresultatet.

### Kontroll og avgrensning

| Kontroll | Faktisk resultat |
| --- | --- |
| Malrettede regresjoner | [16/16 bestaar](verification/b06-dependencies-2026-10-09/regressions.json), inkludert alle fire brace-expansion-installasjoner, shell/source-map/gzip, versjoner/lisenser og eksisterende ngrok-klient med HTTP-cache avslatt. To identiske lokale foresporsler gir to servertreff; ingen tunnel startes. |
| Aktiv Expo: typer og lint | Endelig `pnpm rork:check` returnerer 0, med null feil og null advarsler. De to ref-varslene fra forste kontroll er lukket ved aa bevare tellerobjektet i oppryddingseffekten, ikke kopiere en gammel tellerverdi. Ingen regel er slaatt av. |
| Berort utkastopprydding | [Atte livssyklusprover](verification/b06-dependencies-2026-10-09/draft-lifecycle.json) bestaar mot de faktiske effektfunksjonene, inkludert ny effektkjoring etter opprydding. `onboarding-draft-cleanup-check.cjs` har 40/40 og `registration-draft-cleanup-check.cjs` 45/45 bestatt. Ingen tekst, UI, lagringsformat, tilgangsregel eller nettverkskall er endret; samme refobjekt invaliderer fortsatt sen operasjon. |
| Avledede sprakhenvisninger | Bare de to berorte filavtrykkene og 34 kildeposisjoner (+8 linjer hver) er oppdatert i eksisterende `language-source.generated.json`. Eksakt strukturavstemming bekrefter uendrede tekster, ID-er, tellinger, kontekster, raainventaravtrykk og dynamiske kilder. 41/41 kildekontroller bestaar; ingen ny inventarskanning eller oversettelsesendring. |
| Adminbygg | Next 15.5.27 produksjonsbygg bestaar, 11/11 statiske sider. Lokal HTTP-/CSS-/redirect-royktest paa den kontrollerte ledige porten 31109 bestaar; testserveren stoppet. Ingen ekte admininnlogging. |
| Bildevertsbygg | Next 15.5.27 bestaar, 4/4 statiske sider og 2/2 eksportmaal. Ingen Worker-/nettstedspublisering. |
| Mobil/web-pakking | [Endelig offline eksportlogg](verification/b06-dependencies-2026-10-09/exports-final.log) og [endelig hash-/kildekartbevis](verification/b06-dependencies-2026-10-09/bundle-sources-final.json): iOS, Android og web bestaar med QA av, etter begge komponentrettinger. Inputavtrykk inkluderer pakke/laas og begge komponenter. Hovedkartene har 4504/4588/4074 kilder; alle aatte kart er kontrollert. Ingen av de tre aapne risikopakkene finnes i de genererte kildekartene. Dette er JavaScript/Hermes-eksport, ikke Swift/Xcode-kompilering, signert app eller fysisk test. Forste eksportbevis beholdes separat, ikke omskrevet. |
| Endelig registermaaling | [Sluttresultat og inputavtrykk](verification/b06-dependencies-2026-10-09/final.json): roten har to hoye varsler, Expo tre ulike varsler fordelt paa 23 pavirkede pakker. Null kritiske varsler i begge. |

De aapne pakkene er fortsatt:

- **node-forge 1.4.0:** ingen rettet versjon i register/leverandorvarsel ved kontroll.
  Baade legacy og aktiv Expo CLI trekker inn pakken. Aktiv signeringskode kaller
  faktisk `validateSelfSignedCertificate`, og sertifikatpakken kaller `verify`.
  Fravaer i appeksporten er ikke bevis for at bygge-/signeringsflyten er uutnyttbar.
- **braces 3.0.3:** fortsatt ingen publisert rettet versjon. Aktiv Metro/file-map
  bruker micromatch som trekker inn braces; legacy Metro/Jest-stier er ogsaa bevart.
  Ikke med i observerte appeksporter, men ingen generell verktroyrisikoaksept.
- **http-cache-semantics 4.2.0:** aktiv laas trekker den inn som utviklingsavhengighet
  via `@expo/ngrok -> got -> cacheable-request`. Den eneste registrerte app-laasstien
  har cache avslatt i det undersokte klientoppsettet, etterprovd med en lokal server.
  Ikke med i observerte appeksporter. Pakken er fortsatt sarbar i den isolerte
  proven; 4.3.0 er ikke godkjent som rettelse, og det innfores ingen risikofritak.

**B06 er delvis levert, ikke lukket.** Rettbare varsler i denne pakken er behandlet;
verifisert leverandorrettelse eller uttrykkelig begrunnet risikobehandling for
restvarslene, endelig kandidatavhengig lisens-/sikkerhetsbevis under C04 og native
ytelse T20 gjenstaar. Den ordinare arbeidstillatelsen er ikke tolket som risikoaksept.
Neste tilgjengelige uavhengige lokale arbeid er C01s manglende serverkontrakt;
C02s navngitte avklaringer venter fortsatt. Ingen commit/push, remote-endring,
ny administratorkonto, aktivering eller publisering er gjort.

<a id="b06-upstream-10-october-2026"></a>
## B06: Avgrenset Leverandorkontroll, 10. Oktober

Bare de tre allerede aapne pakkene er kontrollert mot offisielle registerdata,
uten ny fullscan, installasjon eller endring i laasfiler.
[Registerbevis](verification/b06-upstream-2026-10-10/registry.json) viser fortsatt
node-forge 1.4.0, braces 3.0.3 og http-cache-semantics 4.3.0 som nyeste versjoner.
4.3.0 er den samme versjonen som allerede feilet den avgrensede cacheproven;
den er ikke proevd eller installert paa nytt.

De offisielle varslene for
[node-forge](https://github.com/advisories/GHSA-86w9-cpqp-85rv),
[braces](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm) og
[http-cache-semantics](https://github.com/advisories/GHSA-ch52-4w7c-c8xp)
oppgir fortsatt ingen rettet versjon ved kontrollen. B06-rest og tidligere
risikoavgrensning beholdes; ingen generell risikoaksept eller ny pakkeoppgave.
Etter eiers beskjed om aa utsette C03-innlogging velges eksisterende C05 som
neste uavhengige arbeid. Dette erstatter eldre neste-steg-tekst, ikke levert bevis.

<a id="b06-upstream-12-october-2026"></a>
## B06: Avgrenset Leverandorkontroll, 12. Oktober

De samme tre aapne pakkene er kontrollert lesende mens C05s normale
admininnlogging og beskyttede restore, samt C02s ekte Excel-kontroll, fortsatt
har de dokumenterte tilgangs-/verktoyforutsetningene. Ingen av disse forsokene
er gjentatt, og ingen ny generell avhengighets- eller appscan er startet.

[Register- og varselbevis](verification/b06-upstream-2026-10-10/recheck-2026-10-12.json)
viser uendrede sisteversjoner og identiske integritetsavtrykk mot 10. oktober:
node-forge 1.4.0, braces 3.0.3 og http-cache-semantics 4.3.0.
GitHubs eksisterende varsler for
[node-forge](https://github.com/advisories/GHSA-86w9-cpqp-85rv),
[braces](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm) og
[http-cache-semantics](https://github.com/advisories/GHSA-ch52-4w7c-c8xp)
oppgir fortsatt ingen rettet versjon. 4.3.0 er den samme pakken som feilet den
tidligere cacheproven; versjonsnummeret tilsidesetter ikke dette beviset.
Ingen pakke er installert, omprovd eller gitt risikofritak.

Fire navngitte pakke-/laasfiler er hashbundet og uendret etter kontrollen.
B06 forblir delvis levert med de samme tre restvarslene. C04s endelige
kandidatbevis og T20 er uendret. Ingen produkt-/backend-/konto-/sikkerhetsendring,
bygg, deploy, publisering, commit eller push. C05 forblir neste driftspunkt;
e-postdomenet er fortsatt en navngitt eieravklaring i C02/H04, ikke et nytt
implementeringsspor. Laste omfang og tidligere ferdige leveranser beholdes.

<a id="b06-forge-backport-14-october-2026"></a>
## B06: Avgrenset Signaturretting, 14. Oktober

Dette er retting av det eksisterende node-forge-varselet, ikke en ny fullscan.
B01s ekte nettleser-/Google-aksept har fortsatt den dokumenterte tilgangsgrensen;
sprak-/produktvalgene er ikke endret eller tolket som utsatt. Arbeidet fortsetter
derfor med en konkret rettingskandidat under eksisterende B06.

### Rettelse og kilde

Den lille endringen i `lib/rsa.js` er hentet fra
[node-forge PR 1152](https://github.com/digitalbazaar/forge/pull/1152), fast commit
`ceba34402e329f0365134f23fe19898756527d65`. Den kontrollerer antall elementer
i den indre algoritmestrukturen ved signaturkontroll. Forslaget er fortsatt
umerget; dette er en lokalt ettertestet backport, ikke en offisiell ny utgivelse
eller generell kryptografisk sertifisering. Versjonsnummeret forblir 1.4.0.
[Kildeavtrykk](verification/b06-forge-candidate-2026-10-14/source.json) og
[isolert kandidatbevis](verification/b06-forge-candidate-2026-10-14/completion.json)
beholdes som forste fase; [installert sluttbevis](verification/b06-forge-candidate-2026-10-14/integration-completion.json)
er nyere leveranse og erstatter bare kandidatens tidligere ikke-installert-status.

Rotprosjektet bruker pnpms versjonsbundne `patchedDependencies`; aktiv Expo
bruker `patch-package` i `postinstall`. Begge patchfiler har samme kildeendring.
En filavtrykk-/versjonsvakt kontrollerer de faktiske CLI- og sertifikatimportene,
og `pnpm rork:check` kjorer na `pnpm dependencies:forge-check` forst.
Expo-patch og vakt er inkludert av eksisterende `.easignore`.
Ved bevisst installasjon med `--ignore-scripts` i npm maa den avgrensede
`npm run postinstall` kjores for kontroll/bygg; manglende eller endret patch
avvises av vakten. pnpms native patch er ogsaa provd med livssyklusskript avslatt.

### Ettertest

| Kontroll | Faktisk resultat |
| --- | --- |
| Gjenskaping for retting | Fire ugyldige indre strukturer godtas i originalbiblioteket; samme problem gjenskapes i den faktiske Expo-sertifikatforbrukeren med bare genererte testnokler. Upstreams nye RSA-regresjon feiler som forventet. [Baseline](verification/b06-forge-candidate-2026-10-14/baseline.json), [upstream-baseline](verification/b06-forge-candidate-2026-10-14/upstream-baseline.json). Dette er bevis paa feilen, ikke sikkerhets-PASS. |
| Rettet isolert kandidat | 20/20 malrettede kontroller bestaar: avslag, gyldige signaturer, PSS/OAEP, Expo-sertifikat, signering og CSR. [Resultat](verification/b06-forge-candidate-2026-10-14/candidate.json). |
| Upstream-regresjoner | RSA, ASN.1, X.509 og CSR: 264 bestatt, fire eksisterende hoppede tester, null feil. [Resultat](verification/b06-forge-candidate-2026-10-14/upstream-candidate.json). Ingen hoppet test regnes som bestatt. |
| Faktisk installert kode | 17/17 kontroller mot begge faktiske verktroykjeder, inkludert avvisning ved feil hash/versjon. Alle bibliotekfiler matcher den ettertestede kandidaten. [Logg](verification/b06-forge-candidate-2026-10-14/installed-patch-check.log). |
| Rene installasjoner | Isolert npm-ci med postinstall og pnpm-installasjon med native patch bestaar; begge gir samme bibliotek. Dette er avgrensede dependency-fixtures, ikke nye komplette appbygg. [npm](verification/b06-forge-candidate-2026-10-14/clean-npm-ci.log), [pnpm](verification/b06-forge-candidate-2026-10-14/clean-pnpm-check.log). |
| App-/skriptkontroll | `pnpm rork:check`: patchregresjoner, TypeScript og lint bestaar. `pnpm scripts:check`: plankontroll og 385 skriptkoblinger bestaar. [Appkontroll](verification/b06-forge-candidate-2026-10-14/rork-check.log), [skriptkontroll](verification/b06-forge-candidate-2026-10-14/scripts-check.log). |

### Bevaring og aapen rest

1 040 eksisterende npm-pakkeoppforinger er uendret. 14 utviklingspakker er lagt
til for patchverktroyet; ingen eksisterende versjon er oppgradert i denne pakken.
Rotlaasens endring er begrenset til patchregistrering og to Forge-avhengighetsstier.
431 av de 433 tidligere kildekontrollene er bytebevart; bare Expos pakke- og
laasfil er endret blant disse, i tillegg til de nye build-stottefilene.
APK 23, den rettede lokale web-ZIP-en, aktiv .env/EAS, appkonfigurasjon og laast
planomfang er bevart. Ingen ny appbygging, UI-/backend-/kontoendring, publisering,
kjop, commit eller push er gjort.

Registerkontrollen returnerer fortsatt exit 1: tre unike varsler og 26
berorte pakkeoppforinger, null kritiske. node-forge-varselet er ikke undertrykt
eller skjult med et nytt versjonsnummer. Patchverktroyet gir en ekstra
utviklingsforbruker av det allerede aapne braces-varselet gjennom
`find-yarn-workspace-root`/`micromatch`; dette er eksplisitt registrert, ikke
godkjent bort. [Auditlogg](verification/b06-forge-candidate-2026-10-14/npm-audit.log).
**B06 forblir delvis levert:** node-forge har naa en installert, ettertestet lokal
retting; offisiell leverandoroppfolging og C04s sluttkandidatkontroll beholdes.
braces og http-cache-semantics er fortsatt urettet og er neste selvstendige B06-rest.
Ingen generell risikoaksept er gitt, og M1 er ikke oppnaadd.

Forste npm-forsok hadde Windows-feil ved laasfilskriving; separat lock-only og
eksplisitt postinstall bestod. To antakelser i evidensverktoyet er korrigert:
pnpm erstatter opprinnelig pakkesti med en patch-hash-sti, og APK-kandidatens
egen versionCode maa skilles fra aktive kildekontroller. Opprinnelige feil er
bevart i [installasjonsloggen](verification/b06-forge-candidate-2026-10-14/npm-install.log),
[forste forseglingsforsok](verification/b06-forge-candidate-2026-10-14/integration-seal-attempt-01.json)
og [andre forseglingsforsok](verification/b06-forge-candidate-2026-10-14/integration-seal-attempt-02.json).
Ingen av disse er skjult som produktfeil eller brukt til aa gjenapne ferdig UI.

<a id="b06-braces-depth-15-october-2026"></a>
## B06: Avgrenset Dybdevern, 15. Oktober

Dette videreforer bare det kjente braces-varselet under samme B06. Arbeidet
startet 14. oktober og ble avsluttet etter lokal midnatt 15. oktober; evidensmappen
beholder startdatoen. Ingen ny fullscan eller gjenapning av leverte appflyter.

### Rettelse og grense

Fem runtimefiler i braces 3.0.3 har en versjonsbundet lokal patch fra
[upstream PR 87](https://github.com/micromatch/braces/pull/87), fast commit
`d44b9b1ee12e7804d4232d5a47a4a0c61d2fbefe`. Bare sikkerhetshunkene fra denne
commiten er brukt paa 3.0.3; andre parse-/quote-/range-endringer paa master er
ikke tatt inn. Forslaget er ikke merget eller en offisiell rettet utgivelse.
[Kilde- og testavtrykk](verification/b06-braces-candidate-2026-10-14/source.json)
og [installert sluttbevis](verification/b06-braces-candidate-2026-10-14/completion.json)
binder patch, faktiske installasjoner, tester og bevarte filer sammen.

Monsternesting over 100 avvises, og AST-vandring har dybdevern og vern mot
sykluser i parent-kjeden. Dette er en bevisst kompatibilitetsgrense: kallere maa
haandtere SyntaxError/RangeError. Det er ikke generell sikkerhet for vilkaarlige
brukerleverte globber/AST-er. Kartesisk ekspansjon, kjoretid for genererte
regulaere uttrykk, fiendtlige getters/proxies og vilkaarlig array-valued AST-text
er ikke kvalifisert. [Registervarselet](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm)
beholdes synlig; [vedlikeholderens innvending](https://github.com/micromatch/braces/issues/70)
mot generell utnyttbarhet endrer ikke de konkret gjenskapte lokale stackoverlopene.
Ingen generell fjernangrepsbane er paastatt verifisert.

Rotprosjektet bruker `pnpm.patchedDependencies`, aktiv Expo bruker eksisterende
`patch-package` i postinstall. Ny versjons-/filavtrykksvakt inngaar i Expos
`security:patch-check`; `pnpm rork:check` kjorer baade Forge- og braces-kontrollene
for typer/lint. Patch/vakt er med i EAS-innholdet. npm-installasjoner med
`--ignore-scripts` trenger eksplisitt postinstall for kontroll/bygg.

### Ettertest

| Kontroll | Faktisk resultat |
| --- | --- |
| Baseline | 30 avgrensede observasjoner: 18 stackoverlop og 12 vellykkede parse-/walk-kall paa Node 22. Dette er feilgjenskaping, ikke sikkerhets-PASS. [Observasjoner](verification/b06-braces-candidate-2026-10-14/baseline-observed.log). |
| Isolert retting | 48/48 kontroller bestaar for dybdegrenser, avslag og ordinare tilfeller. [Logg](verification/b06-braces-candidate-2026-10-14/candidate-guards.log). |
| Upstream og kompatibilitet | Alle 764 tester fra 3.0.3 bestaar baade for og etter, ingen hoppet over. 9 600 ordinare output-sammenligninger er like. [Upstream](verification/b06-braces-candidate-2026-10-14/upstream-candidate.log), [sammenligning](verification/b06-braces-candidate-2026-10-14/ordinary-comparison.log). |
| Faktisk installert kode | 96 bibliotekprover, 13 forbrukerprover og sju integritetsprover bestaar, totalt 116. Begge faktiske micromatch-stier og aktiv Metro includedByGlob er med; feil kildeavtrykk/versjon avvises. [Sluttkontroll](verification/b06-braces-candidate-2026-10-14/installed-final.log). |
| Rene installasjoner | npm-ci med begge patcher, pnpm med standardcache og uten side-effects-cache, samt transitiv micromatch-til-braces-installasjon bestaar. Seks faktiske/rene pakkekopier er kontrollert. [npm](verification/b06-braces-candidate-2026-10-14/clean-npm-ci.log), [pnpm transitiv](verification/b06-braces-candidate-2026-10-14/clean-pnpm-transitive-check.log). Avgrensede fixtures, ikke nye komplette appbygg. |
| App og tidligere retting | Forge-vaktens 17 kontroller, braces-vakten, Expo TypeScript og lint bestaar. Skriptkontrollen fant 386 gyldige koblinger. [Appkontroll](verification/b06-braces-candidate-2026-10-14/rork-check.log), [skriptkontroll](verification/b06-braces-candidate-2026-10-14/scripts-check.log). |

### Installasjonsavvik og bevaring

Den inkrementelle rotinstallasjonen rapporterte suksess, men filvakten fant
upatchet braces paa den nye patch-hash-stien. Maalrettet reimport ga samme
resultat. Den eksakte registrerte patchen ble derfor anvendt etter `git apply
--check`; faktisk installert kode bestod deretter alle kontroller. Rene direkte
og transitive pnpm-installasjoner bestaar separat. Dette er ikke paastand om
rettet pnpm-feil eller kjent rotarsak. Den nye vakten hindrer at denne upatchede
kopien stille passerer appens kontrollkommando.

Opprinnelig [vaktsvikt](verification/b06-braces-candidate-2026-10-14/installed-check.log)
og [vellykket patchkontroll](verification/b06-braces-candidate-2026-10-14/pnpm-package-patch-check.log)
beholdes. Sluttbeviset navngir ogsaa korrigerte testantakelser, Windows-feilen
ved forste npm-laasskriving, fixture-forberedelse, symlinkopplosning og
CRLF-normalisering. Disse er ikke skjult som produktfeil eller nye oppgaver.

Alle 1 054 eksisterende npm-pakkeoppforinger og hele aktive npm-laasfilen er
bytebevart. Rotlaasens semantiske endring er bare braces-patchregistrering og
forbrukerreferanse. Ingen nye produktavhengigheter er lagt til. 431 tidligere
produktkildefiler, APK 23, lokal web-ZIP, aktiv .env/EAS, Forge-patcher/vakt og
laast planomfang er bevart. Ingen UI-/backend-/kontoendring, nytt appbygg,
deploy, publisering, kjop, commit eller push.

### Gjeldende rest

**B06 forblir delvis levert.** Forge og braces har naa avgrensede installerte
lokale rettinger med ettertest. Offisiell leverandoroppfolging og C04s
sluttkandidatavhengige lisens-/sikkerhetsbevis beholdes. Registerkontrollen har
fortsatt exit 1: tre unike varsler, 26 berorte pakkeoppforinger og null kritiske;
ingen unntak eller kunstig versjonsnummer skjuler dem.
[Auditlogg](verification/b06-braces-candidate-2026-10-14/npm-audit.log).
**Neste urettede kjente pakkerest er http-cache-semantics 4.2.0.** Den tidligere
avviste 4.3.0 skal ikke blindt innfores. B01s faktiske innloggingsaksept, ovrig
laast rest og fysisk/iOS-aksept er ikke lukket; M1 er fortsatt aapen.

<a id="b06-cache-reuse-15-october-2026"></a>
## B06: Avgrenset Cache-Retting, 15. Oktober

Dette avslutter den konkrete lokale rettingspakken for det tredje kjente
B06-varselet. Tidligere Forge-/braces-bevis beholdes; ingen ny generell scan,
endret appdesign eller gjenapning av ferdige mobilflyter.

### Rettelse og grense

Aktiv Expo bruker fortsatt http-cache-semantics 4.2.0, naa med en versjonsbundet
patch av bare `index.js`. Bare runtime-/testdeltaet fra
[upstream PR 63](https://github.com/kornelski/http-cache-semantics/pull/63), commit
`497f230aaefc2013daa1d9785a6c6c34d08f6c75`, er tilbakefort. PR-en er ikke merget
eller en offisiell rettet utgivelse. Den tidligere avviste 4.3.0 er ikke installert.
Originalen samsvarer med commit `f01112e954b83cfa8765b633ba880e5e980aa54c`;
nyere master-endringer i status-API/Vary er ikke tatt med.
[Kildeavtrykk](verification/b06-cache-candidate-2026-10-15/source.json) og
[installert sluttbevis](verification/b06-cache-candidate-2026-10-15/completion.json)
binder kilder, patch, faktisk installasjon, tester og bevaring sammen.

Gjenbruk sjekker naa lagringstillatelse og relevante no-cache/private/no-store-,
must-/proxy-revalidate- og s-maxage-grenser, ogsaa ved stale-while-revalidate og
stale-if-error. Error-fallback krever samsvarende foresporsel, positiv tidsgrense
og tillatt gjenbruk. HEAD kan bare bruke en lagret GET-representasjon.
Cache-Control-direktiver normaliseres til sma bokstaver.

To kompatibilitetsendringer er eksplisitt provd: ferske must-/proxy-revalidate-
svar kan brukes fram til de blir gamle, og eksakt numerisk max-stale-/
stale-if-error-grense er inklusiv. Dette er dokumentert cacheatferd, ikke en
skjult svekkelse av konto-/sesjonsvern. Auth-/cookie-isolasjon krever fortsatt
riktige origin-direktiver, Vary og partisjonering av private cacher hos kalleren.
Eksplisitte public/immutable-valg kan fortsatt tillate cookie-svar. Se
[RFC 9111](https://www.rfc-editor.org/rfc/rfc9111.html).

[Registervarselet](https://github.com/advisories/GHSA-ch52-4w7c-c8xp) er omstridt
av [vedlikeholderen](https://github.com/kornelski/http-cache-semantics/issues/56).
Denne leveransen gjelder konkret gjenskapte bibliotekgrenser, ikke en paavist
kontolekkasje i KurdLove. Den faktiske stien er Expos ngrok/got/cacheable-request;
ngrok-klientens cache er normalt avslatt og gav to nettverkskall i ettertesten.
Rotprosjektets pnpm-laas har ingen http-cache-semantics-avhengighet.

Eksisterende Expo-postinstall anvender patchen og kontrollerer versjon og
LF-normalisert kildeavtrykk. `pnpm rork:check` kjorer naa ogsaa
`dependencies:cache-check`. Feil versjon, endret eller manglende fil avvises.
Patch og vakt inkluderes av eksisterende EAS-utelatelsesregler. Installasjon med
`--ignore-scripts` krever fortsatt eksplisitt postinstall foer kontroll/bygg.

### Ettertest

| Kontroll | Faktisk resultat |
| --- | --- |
| Baseline og kandidat | Originalen har 37 avvik fra 57 forventningsgrupper; disse inkluderer baade cachevern og bevisste kompatibilitetsendringer, ikke 37 paaviste kontolekkasjer. Patchet kandidat bestaar 57/57. [Baseline](verification/b06-cache-candidate-2026-10-15/baseline-probe-final.log), [kandidat](verification/b06-cache-candidate-2026-10-15/candidate-probe-final.log). |
| Upstream | 125/125 opprinnelige tester med fast klokke og 196/196 kandidat-/regresjonstester bestaar; ingen hoppet over. [Baseline](verification/b06-cache-candidate-2026-10-15/upstream-baseline-clock.log), [kandidat](verification/b06-cache-candidate-2026-10-15/upstream-candidate.log). |
| Kompatibilitet | 564 ordinare output-sammenligninger er identiske. Tolv eksplisitte max-stale-grensetilfeller har forventet endring; ovrig tilstand er identisk. [Sammenligning](verification/b06-cache-candidate-2026-10-15/ordinary-comparison-02.log). |
| Faktisk installert kode | 57 policygrupper, fem integritetsgrupper og aatte forbrukergrupper bestaar, totalt 70. Ekte loopback-HTTP kontrollerer public, cookie, no-cache, private, no-store og proxy-revalidate; faktisk ngrok-standardcache er avslatt. Bare syntetiske data, ingen tunnel eller brukerkonto. [Installert kontroll](verification/b06-cache-candidate-2026-10-15/installed-check.log). |
| Ren installasjon | npm-ci med alle tre patcher/vakter bestaar i en isolert fixture med 72 pakker. Faktisk cacheable-request-binding og 57 cachegrupper bestaar. Ikke en komplett fersk Expo-bygging. [Installasjon](verification/b06-cache-candidate-2026-10-15/clean-npm-ci-02.log), [cachekontroll](verification/b06-cache-candidate-2026-10-15/clean-cache-check.log). |
| App og tidligere rettinger | Eksisterende Forge-/braces-kontroller, ny cachekontroll, Expo TypeScript og lint bestaar. 387 skriptkoblinger er kontrollert. [Appkontroll](verification/b06-cache-candidate-2026-10-15/rork-check.log), [skriptkontroll](verification/b06-cache-candidate-2026-10-15/scripts-check.log). |

### Bevarte avvik og kildebevaring

Uendret upstream-baseline fikk foerst to en-millisekunds TTL-avvik, 123/125
bestatt. Samme tester bestod med fast klokke; [original logg](verification/b06-cache-candidate-2026-10-15/upstream-baseline.log)
er bevart. Forste ordinare sammenligning avviste den tilsiktede eksakte
grenseendringen; senere test krever endringen eksplisitt og sjekker resten likt.
[Opprinnelig sammenligning](verification/b06-cache-candidate-2026-10-15/ordinary-comparison.log).
Foerste rene npm-fixture anvendte alle patchene, men kalte Expos Forge-vakt uten
Expo installert. Fixturen kaller naa samme vakts eksporterte pakkekontroll;
[forste feil](verification/b06-cache-candidate-2026-10-15/clean-npm-ci.log) beholdes.
Ingen av disse er registrert som nye produktfeil eller skjult som bestatt.

Begge laasfilene og alle 1 054 eksisterende npm-pakkeoppforinger er uendret.
Bare kontrollskripter er endret i de to package.json-filene. 431 tidligere
produktkildefiler, Android APK 23, lokal web-ZIP, .env/EAS, eksisterende
Forge-/braces-patcher/vakter og laast planomfang er bytebevart. Patchen endrer
bare bibliotekets ene runtimefil; metadata, README og lisens er bevart.
Ingen UI-/backend-/kontoendring, nye avhengigheter, appbygg, publisering, kjop,
commit eller push.

### Gjeldende rest

**Alle tre kjente pakker har naa installerte og avgrenset ettertestede lokale
rettinger.** Det er ikke lenger en urettet lokal cache-kandidat aa implementere.
B06 forblir delvis levert: offisiell leverandoroppfolging, begrensningene over,
C04s sluttkandidatavhengige lisens-/sikkerhetsbevis og T20 beholdes.
[Registerkontrollen](verification/b06-cache-candidate-2026-10-15/npm-audit.log)
returnerer fortsatt exit 1 med tre unike varsler, 26 berorte pakkeoppforinger og
null kritiske. Ingen audit-unntak, kunstig versjon eller generell risikoaksept.
Neste prioriterte rest er B01s ekte provider-/nettleseraksept ved endret tilgang,
med samme appforst-rekkefolge og ovrige navngitte avhengigheter. Ingen gjentatt
uendret registerkontroll eller ny fullscan; M1 er fortsatt aapen.

<a id="b06-forge-canonical-17-october-2026"></a>

## B06: kanonisk signaturkontroll, 17. oktober 2026

Den avgrensede leverandoroppfolgingen fant en relevant endring i
[Forge PR 1160](https://github.com/digitalbazaar/forge/pull/1160), commit
`889cee0901659df2379f4153be322a45c6f202b5`. PR-en er fortsatt aapen.
De tre eksisterende registervarslene oppgir fortsatt ingen rettet versjon.
Braces-/cache-forslagene har ikke en ny kodeendring aa ta inn.
[Kildeobservasjoner](verification/b06-forge-canonical-2026-10-17/upstream-observations.json).

**Bare Forge-delbeviset fra 14. oktober er presisert/erstattet:** den installerte
elementtelling-rettingen avviste ekstra elementer, men godtok NULL-parametre
med innhold og ikke-minimale DER-lengder. Dette ble gjenskapt med syntetiske
signaturer i en isolert kopi av faktisk installert pakke, for eksponent 3 og
65537. Det er ikke en demonstrert forfalskning av et ekte KurdLove-sertifikat.
Tidligere tester for ekstra elementer var gyldige for sitt snevrere omfang.
Andre ferdige oppgaver er ikke aapnet paa nytt.

Den nye lokale rettingen bruker den pinnede kandidatens ene `lib/rsa.js`.
Versjon 1.4.0 beholdes. Forventet DigestInfo kodes kanonisk og sammenlignes
med inngangen. Det eksisterende, udokumenterte testflagget som tillater
etterfoelgende bytes beholdes; vanlige kall avviser fortsatt slike bytes.
Pakkepatcher for npm/pnpm og versjons-/kildevakten er oppdatert likt.
Ingen ny algoritme, kunstig versjon eller audit-unntak er lagt til.

| Kontroll | Resultat |
| --- | --- |
| Avgrenset gjenskaping | 36 baseline-forventninger oppfylt, inkludert de uttrykkelig forventede feilakseptene. Dette er ikke en sikkerhetsgodkjenning av baseline. |
| Isolert retting | 36/36 grupper bestaar: nye ugyldige encoderinger avvises, normal signering, Node/OpenSSL-samspill, PSS/OAEP, Expo-sertifikat, manifest og CSR bevares. |
| Pinnede upstream-tester | Baseline: 267 bestatt, to forventede feil, fire eksisterende hoppet over. Kandidat: 269 bestatt, null feil, samme fire hoppet over. RSA/ASN.1/X.509/CSR; ikke hele leverandorens testsuite. |
| Faktisk installert | 36/36 grupper i hver av de to pakkemiljoene. Fast prosjektkontroll er utvidet fra 17 til 23 grupper og bestaar. |
| Ren installasjon | Isolert npm-ci anvender patch automatisk; ren pnpm-install bruker laast patchhash. Alle bibliotekfiler er like mellom kandidat, faktiske installasjoner og rene fixtures; bare rsa.js avviker fra baseline. |
| Integrasjon | Eksisterende Expo-postinstall, avhengighetskontroller, TypeScript, lint og 389 skriptkoblinger bestaar. Braces/cache ble bare kjort som del av den eksisterende samlede integrasjonskontrollen. |

[Isolert bevis](verification/b06-forge-canonical-2026-10-17/isolated-completion.json),
[installasjon og ettertest](verification/b06-forge-canonical-2026-10-17/integration-completion.json).
Regresjonsharness: `scripts/b06-forge-canonical-check.cjs`.
Vedvarende kontroll: `scripts/forge-security-patch-check.cjs`.

pnpm-laasfilen endrer bare de fire Forge-patchidentitetene; dette er sammenlignet
mot foravtrykket. Pakkeversjoner, npm-laas, package.json, .env/EAS, planlaas og
levert web-ZIP er bevart. Publisert beta og Android 34 er ikke bygget eller
publisert paa nytt. Ingen UI-, backend-, konto-, tillatelses- eller betalingsendring.
Et innledende EPERM i teststarteren er en verktøyfeil, ikke en bestatt test;
de fullforte kjøringene er lagret separat. To uvedkommende peer-etiketter som
pakkeverktøyet fjernet, er tilbakefort; dette er ikke andre pakkeoppgraderinger.

**Gjeldende rest:** B06 er fortsatt delvis levert. Offisiell leverandorutgivelse/
dokumentert haandtering av de tre varsler, sluttkandidatbevis under C04 og faktisk
native ytelse under T20 er ikke godkjent av disse testene. Ikke gjenta samme
leverandor-/fullscan uten relevant ny endring. Appens eksisterende native-,
recovery-, menneskelige spraak- og fysiske akseptpunkter bestaar.
