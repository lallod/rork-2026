# KurdLove: oppfolgingsscan 10. september 2026

## Konklusjon

Det var fortsatt arbeid som kunne gjores her. Denne runden retter appens feilhandtering ved lasting, oppdaterer sikkerhetspakker og forbedrer kontroller som kunne gi feil status. Endringene er lokale. Ingen databaseendringer, utrulling, butikkinnsending eller betaling ble utfort i denne runden.

59 av 59 lokale kontroller bestar. Dette betyr ikke at hele produktet er ferdig godkjent for lansering: produksjonsparitet, eksterne integrasjoner og fysisk enhetstesting har fortsatt egne porter.

## Fikset

| Omrade | Rettelse |
| --- | --- |
| Feed | Oppdatering henter innlegg, stories og skjulte innlegg sammen. |
| Flere innlegg | Feil blir fanget og gir en synlig retry. Et gammelt svar etter refresh eller kontobytte kan ikke legges til i listen. |
| Stories | Lastingsfeil vises med retry samtidig som resten av Feed fortsatt kan brukes. |
| Swipe | Feil i profiler, preferanser, datinghistorikk eller medlemsstatus vises som feil, ikke en tom matchliste. Retry laster alle fire pa nytt. Kort-handlinger sperres mens kritiske data mangler. |
| Sorani | Seks nye bruker-/tilgjengelighetstekster er oversatt. Registrert appkatalog har 3 092 brukerrettede kilder og null manglende oversettelser. Katalogdekning er ikke en garanti for perfekt sprak eller at alle fremtidige tekster er registrert. |
| App-pakker | Expo 57.0.21, expo-router 57.0.20 og patcher for AI SDK/js-yaml. Den aktive appens produksjonsavhengigheter har null audit-funn. |
| Admin-pakker | Next.js minimum 15.5.24, sharp minimum 0.35.4 og js-yaml minimum 4.3.2. Admin bygger og genererer sine 11 sider. |
| Native assets | Scanningen leser dagens expo-splash-screen-plugin, inkludert eventuelle plattform-/dark-varianter. |
| Artefaktscan | Forventet Supabase-prosjekt tas fra appbyggets konfigurasjon, ikke fra en separat administrativ DB-forbindelse. Feil prosjekt og hemmeligheter blir fortsatt avvist. |
| EAS-scan | Preview/production kontrolleres mot hvert sitt byggmiljo. En staging-databasescan kan ikke omdefinere hva produksjon skal peke pa. |
| Nye brukere | Kontrollen er inkludert i master scan. Den bruker verifisert TLS, read-only transaksjon og rolle-/claim-simulering, kontrollerer alle utvalgte brukere og feiler ved tomt utvalg eller manglende innhold. Ingen identiteter skrives i rapporten. |
| Migreringsscan | `--check` gir FINDING ved manglende migreringer. Read-only-modus verifiserer TLS og oppretter ingen skjemaer/tabeller. `--apply` er separat og krever eksplisitt bekreftet prosjekt. |
| Testgrunnlag | Nettleserfixturene har gyldig lokasjon/avstand og samsvarende datingvalg. Service-testen forventer beholdt kladd ved feil, ikke falsk lokal publisering. |

## Kontrollbevis

| Kontroll | Resultat / bevis |
| --- | --- |
| Lokal master scan | 59 PASS, 34 andre kontroller ikke valgt. `tmp/master-scan/2026-09-10T18-09-43-930Z-47c6df64/summary.md` |
| Nettleser, mobil 390 x 844, engelsk | 11/11: fem nye lese-/retry-scenarioer og seks feil ved brukerhandlinger. Tester bruker kun lokal API-simulering. |
| Nettleser, mobil 390 x 844, Sorani | 5/5 nye lese-/retry-scenarioer. RTL, oversettelser og horisontal overflow kontrollert. |
| Nettleser, desktop 1440 x 900 | 5/5 nye lese-/retry-scenarioer. Horisontal overflow kontrollert. |
| Skjermbilder | `tmp/discovery-browser/390x844-en`, `390x844-ckb` og `1440x900-en`. Feil og vellykket gjenoppretting. |
| Vanlig appbygg | Nytt web-bygg med appens faktiske staging-konfigurasjon bestar signed-out smoke. Lokale API-simuleringer er ikke igjen i det ferdige bygget. |
| Ferdig artefakt | PASS: riktig staging-prosjekt og ingen funn i undersokte tekst-/kodefiler. Dette er monstergjenkjenning, ikke en garanti mot enhver form for hemmelighet eller runtime-lekkasje. |
| Lokal appserver | Velkomstside og navigasjon til innlogging kontrollert i nettleser; ingen rapporterte JavaScript-kjorefeil. `tmp/discovery-browser/local-welcome-final.png`. |
| Expo Doctor | 21/21. `tmp/master-scan/2026-09-10T17-58-33-687Z-a175d0e0/expo_doctor.log` |
| Admin-bygg | PASS. Samme mappe, `admin_build.log`. |
| Aktiv app audit | 0 funn. Samme mappe, `active_dependency_audit.log`. |
| Root audit | Fortsatt 2 high-funn i gammel `apps/mobile`-avhengighetskjede. Samme mappe, `root_dependency_audit.log`. |
| Staging | Nye-brukere-kontroll, 169/169 migreringer, security boundary og 22/22 deployede funksjoner: PASS. `tmp/master-scan/2026-09-10T17-48-48-202Z-aaf25d9c/summary.md` |
| Streng migreringskontroll, staging | PASS med verifisert TLS/read-only. `tmp/master-scan/2026-09-10T18-00-31-260Z-77deed38/migration_plan.log` |
| EAS-miljoer | PASS etter korrigert kontekstvalg. `tmp/master-scan/2026-09-10T18-05-01-241Z-3b198c90/summary.md` |
| Produksjonsmigreringer | FINDING, seks mangler. `tmp/master-scan/2026-09-10T18-00-25-332Z-b0637094/summary.md` |
| Produksjonsfunksjoner | FINDING, 21/22. `tmp/master-scan/2026-09-10T17-53-56-287Z-e0970452/edge_deployment.log` |

Den utvalgte nye, virkelige staging-brukeren kunne lese 25 AI-testinnlegg, 20 stories, 8 events, 8 tjenester og 50 ufiltrerte datingprofiler. Antallet synlige Swipe-kort avhenger fortsatt av brukerens egne filtre. Dette er database-tilgangsbevis, ikke en fysisk mobiltest eller bevis pa aktivitet fra 50 ekte mennesker.

Appen ble startet lokalt pa [http://127.0.0.1:8098/welcome](http://127.0.0.1:8098/welcome). Oppstarten bruker `--dns-result-order=ipv4first` fordi `--localhost` ellers bandt seg bare til IPv6 pa denne maskinen. Dette er en lokal PC-adresse, ikke en mobil-/Expo-tunnel eller publisert oppdatering. Serveren ma fortsatt kjore for at lenken skal virke.

## Gjenstar: kan gjores her med avklart produksjonsgodkjenning

1. Ta fersk backup/status av produksjon og bekreft riktig prosjekt: `eauapgyhgzzasibwfxpp`.
2. Anvend de seks ventende migreringene i rekkefolge:
   - `202609010001_event_rsvp_public_summaries.sql`
   - `202609010002_report_media_upload_recovery.sql`
   - `202609010003_anonymous_questions_public_projection.sql`
   - `202609010004_member_moderation_status_guards.sql`
   - `202609020001_moderation_guard_security_hardening.sql`
   - `202609040001_trigger_function_privilege_hardening.sql`
3. Deploy `process-media-deletions`, kontroller schedule/heartbeat og sperrene rundt sletting. Ikke prosesser ekte slettekoer som en tilfeldig test.
4. Kjor read-only sikkerhetskontroll, avgrensede testkonto-flyter og oppryddingskontroll. Ikke tell en vellykket deploy som funksjonelt bevis.
5. Bygg og rull ut godkjent app/admin med de nye sikkerhetspakkene. Lokale pakkeendringer beskytter ikke automatisk en allerede publisert versjon.

Dette er tekniske oppgaver Codex kan utfore; de er ikke klassifisert som noe eieren ma gjore for hand. De holdes atskilt fra denne scanningen fordi de endrer produksjon.

## Gjenstar: valg, tilgang eller fysiske enheter

| Punkt | Hva som trengs fra eier/tester | Hva Codex kan gjore videre |
| --- | --- | --- |
| Apple/iOS | Apple Developer-medlemskap og riktig rolle for signerte iOS-builds; fysisk iPhone til native QA. | Klargjore signing, preview-build og sjekkliste, kontrollere feil og rapporter. |
| Android | Fysisk Android og eventuelt Play Console-tilgang for native betaling/push. | Klargjore preview/internal-testing uten offentlig publisering. |
| Push | Ekte enheter og varslingssamtykke. | Kontrollere tokenregistrering, APNs/FCM-oppsett, leveringskvitteringer og retry. |
| Betaling | Kontoavtaler, bank/skatt/identitetskontroll, produkt/prisvalg og sandbox-kontoer. | Konfigurere integrasjon og hemmeligheter sikkert, teste checkout/webhooks/restore/refund. Ikke aktivere betaling for testbevis foreligger. |
| SMTP/CAPTCHA | Valgt leverandor, eid domene og DNS-/konto-tilgang. | Gjore dashboard-/DNS-oppsett sammen med eier og teste e-postlenker/rate limits. |
| Sosial innlogging | Beslutning om Google/Apple skal vaere med ved lansering, samt provider-kontoer. | Konfigurere og teste. Funksjonene er forelopig ikke aktivert i EAS-miljoene. |
| Feilovervaking | Valgt Sentry-prosjekt/tilgang. EAS har forelopig ingen DSN eller aktiv symbolopplasting. | Legge inn riktig konfigurasjon og teste en kontrollert feil. |
| Reelle testere | Samtykkende voksne mennesker som utforer oppgaver pa egne enheter. | Kontrollere bevis, datatilgang og tekniske feil. AI-testinnhold erstatter ikke dette. |
| Sprak/juridisk | Menneskelig Sorani-review og godkjente virksomhets-/vilkarsopplysninger. | Finne manglende tekster, eksport/import og RTL-feil; innarbeide godkjente tekster. |

De detaljerte manuelle trinnene finnes i [den manuelle planen](../PLAN.md#manual). Tidligere tester og tall der er historiske og skal ikke tolkes som nye bevis fra denne runden.

## Restfunn og avgrensning

- Den gamle `apps/mobile`-appen har fortsatt to `image-size`-advarsler uten upstream patch i audit-registeret. Den er ikke aktiv lanseringsapp. Ikke bygg/publiser den; avklar separat avvikling eller oppgradering. Den aktive Expo-appen bruker `image-size-safe` og en testet Metro-guard.
- Ingen Supabase-migrering eller Edge Function-kode ble endret her. Forbedringene i DB-verktoy er lokale sikkerhets-/rapporteringsendringer.
- Browserfixturer tester frontend, ikke signerte Supabase-sesjoner. Rolle-/claim-simulering tester datatilgang, ikke native push, kjop eller nettverksforhold pa telefonen.
- Denne runden er ikke en ny komplett autentisert gjennomgang av hver adminside eller en full tilgjengelighetsaudit. De tidligere rapportene ma suppleres etter produksjonsendringer.
- Ingen commit, push, Expo-oppdatering eller publisering ble utfort i denne runden.

## Sikkerhetskilder

Pakkefunnene ble kontrollert mot audit-registeret og vedlikeholdernes advisories: [Next.js Windows](https://github.com/vercel/next.js/security/advisories/GHSA-p293-qw3h-jr36), [Next.js AVIF](https://github.com/vercel/next.js/security/advisories/GHSA-2xp9-vwfh-vxw4), [sharp/libheif](https://github.com/lovell/sharp/security/advisories/GHSA-rgj7-g3m4-5g8c) og [js-yaml](https://github.com/nodeca/js-yaml/security/advisories/GHSA-2883-xcg3-v3hh). Konkrete installerte versjoner ligger i lasfilene; audit-resultater er et tidsbilde, ikke en varig garanti.
