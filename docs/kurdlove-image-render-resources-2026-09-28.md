# A04: bildebehandlingens mellomressurser

Dato: 28. september 2026. Dette er leveransebevis under A04 i `PLAN.md`, ikke en ny plan.

## Grunnlag og avgrensning

- Kilde: lokalt, allerede endret arbeidstre over `69f658380854e2dad909d1345e044c22c5ed9fb8`.
- Bibliotek: installert `expo-image-manipulator` 57.0.16. Ingen pakkeoppgradering eller endring i `node_modules`.
- [Filfingeravtrykk](verification/image-render-source-2026-09-28.json) identifiserer de fire berørte appfilene og de to nye prøvene.
- Gjenbruker tidligere profilbilde-/medieavbruddsbevis. Bare bibliotekets interne arbeidsressurser er endret her.
- Ingen backendendring, databasehandling, publisering, commit eller push.

## Gjenskapt problem

Det tidligere brukte `manipulateAsync` i den installerte pakken frigjør kontekst og
renderreferanse først etter vellykket lagring. Feil under resize/render/save hopper
over denne oppryddingen. Nettutgaven lager dessuten en separat render-blob som
`release()` ikke tilbakekaller, også ved vellykket konvertering.

[Baselineprøven](verification/image-render-resources-baseline-2026-09-28.json) kjører
den installerte bibliotekshjelperen mot instrumenterte ressurser: fire av fem prøver
viser avvik. Dette er fire feilforløp, ikke fire uavhengige produktfeil. Tidligere
bevis for eksakt filopprydding beholdes; de dekket ikke disse interne objektene.

## Levert

- En felles `manipulateImageAsync` bruker bibliotekets offentlige kontekst-API.
  Bildevelger, bilde-til-bytes og profilkomprimering bruker samme hjelper.
- Hver operasjon eier sin kontekst og renderreferanse. Begge frigjøres i `finally`,
  også ved synkron handlingsfeil, sen avvisning eller lagringsfeil.
- Ressursene beholdes mens render/save pågår. En annen konvertering kan ikke
  frigjøre dem, og en oppryddingsfeil erstatter ikke opprinnelig resultat/feil.
- På web frigjøres kun renderreferansens egne, entydige blob. Original og lagret
  resultat er beskyttet, også ved de testede aliasene. Native filer slettes ikke
  av denne hjelperen. Ukjente/tvetydige ressurser beholdes.
- Originalfilen er lånt; returnert ferdigfil overleveres til eksisterende kallers
  livsløp. Tidligere fil-/variantopprydding er uendret.
- Ugyldige resize-/lagringsvalg avvises før allokering. Ingen nye brukerstrenger:
  valideringen bruker allerede oversatte meldinger.
- Den nye ressursprøven er registrert i pakkeskriptene og den eksisterende
  kontrollkjøreren, uten å starte en ny fullscan.

## Faktisk kontroll

| Kontroll | Resultat og grense |
| --- | --- |
| `node scripts/image-render-resources-check.cjs` | [41/41](verification/image-render-resources-2026-09-28.json). Instrumenterte ressurser: feil/suksess, parallelle og gjentatte konverteringer, sen avvisning, oppryddingsfeil, aliasvern og validering. iOS/Android-grenene er simulerte, ikke fysiske enheter. |
| `node scripts/profile-image-lifecycle-check.cjs` | 70/70. Eksisterende påstander beholdt; fixturen går nå gjennom den nye apphjelperen. |
| `node scripts/media-image-safety-behavior-check.cjs` | 63/63. Bytes/signaturer, størrelser, konvertering og eksisterende eksakte filopprydding. |
| `node scripts/native-media-lifecycle-check.cjs` | 75/75. Eksisterende simulerte konto-/OS-avbrudd; ikke native systemdialoger. |
| `node scripts/final-edge-cases-check.cjs` | 10/10, inkludert den berørte data-URI-sanitizeren. |
| `node scripts/image-render-browser-check.cjs` | [Chromium og WebKit består](verification/image-render-browser-2026-09-28.json). Faktisk installert webbibliotek, tre konverteringer per motor og én tvunget save-feil. Renderblobber frigjort, alle fire nødvendige bilder fortsatt dekodbare. Ingen eksterne kall eller sidefeil. |
| `pnpm rork:check` | Ingen typefeil eller lintfeil. De to tidligere cleanup-ref-varslene står fortsatt under B06. |

Bildene i nettleserprøven er genererte, ikke-personlige fargefelt. Pikselkontroll og
skjermbilder viser at resultater faktisk kan tegnes etter intern opprydding:
[Chromium](verification/image-render-chromium-2026-09-28.png),
[WebKit](verification/image-render-webkit-2026-09-28.png).

Nettleserprøven krevde lokal prosesskjøring utenfor verktøysandboxen. Første WebKit-
forsøk avdekket at testens nettverkssperre også blokkerte egne blob-adresser;
fixturen ble rettet til å tillate bare lokale blob-lesinger. Endelig prøve består
med eksterne forespørsler fortsatt blokkert.

## Fortsatt åpent innen eksisterende A04

Denne leveransen lukker den kjente, gjenskapte koderesten for interne
renderressurser. Den innfører ikke sletting av vellykkede forhåndsvisninger eller
en ny referanseteller for ferdigbilder. Deling mellom skjerm, utkast og publisert
lokalt innhold må fortsatt ha dokumentert siste eier før slike filer kan slettes.
Ingen opprydding ved utlogging eller unmount er lagt til på antakelser.

GC-tidspunkt, OS-terminering uten `finally`, native bibliotekfeil uten returnert
ressurshåndtak, begrenset lagring og fysisk minnebruk er ikke bevist av disse
prøvene. Disse grensene beholdes i T08/T19/T20. A04 er derfor **DELLEVERT**, ikke
fullt verifisert; M1 er fortsatt ikke oppnådd.
