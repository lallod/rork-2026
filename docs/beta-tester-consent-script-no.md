# KurdLove Beta Samtykke Script

Bruk dette før en tester legges inn i `docs/beta-launch-tracker.csv`.

## Kort forklaring til testeren

Hei! Du blir invitert til en lukket beta-test av KurdLove.

Dette betyr at du tester en app som ikke er offentlig lansert ennå. Vi trenger ekte testbrukere for å sjekke onboarding, profil, bilder, dating, meldinger, innlegg, stories, spørsmål, events, services, varsler og admin-moderering.

## Det testeren må forstå

Bekreft at testeren forstår dette:

- Kontoen brukes til beta-testing av KurdLove.
- Testaktivitet kan bli sett av admin for QA, support, sikkerhet og moderering.
- Testeren skal bare bruke egne bilder eller bilder de har rett til å bruke.
- Testeren skal ikke late som de er en annen person.
- Testeren skal ikke sende sensitive private opplysninger i meldinger eller innlegg.
- Testeren kan be om at beta-innhold fjernes før offentlig lansering.
- Push-varsling kan bare testes på en ekte mobil.
- Betatesten kan inneholde feil, manglende funksjoner eller endringer.

## Samtykke som skal bekreftes

Spør testeren:

> Samtykker du til å delta i lukket beta-test av KurdLove, bruke appen med din egen konto, og la admin se testaktiviteten din for QA, support, sikkerhet og moderering?

Godkjent svar:

- Ja, jeg samtykker.

Ikke godkjent:

- Kanskje.
- Jeg vet ikke.
- Ja, men ikke admin.
- Ja, men ikke med ekte konto.

## Etter samtykke

Når testeren har svart tydelig ja:

1. Legg inn ekte e-post i `docs/beta-launch-tracker.csv`.
2. Fyll inn testerens navn hvis du vil bruke det internt.
3. Sett `consent_confirmed` til `yes`.
4. Legg inn device/OS hvis testeren vet det.
5. Ikke send invite før alle 10 rader er klare og pre-send check passerer.

## Hvis testeren vil fjerne innhold før launch

Sett `content_removal_preference` til en tydelig verdi:

- `keep for launch`
- `remove before launch`
- `ask before launch`

Standard for usikkerhet er:

- `ask before launch`
