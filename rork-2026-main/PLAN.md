# Admin-dashboard fase — bygge et ekte kontrollsenter

## Funksjoner

- Bygge ut admin-dashboardet med egne arbeidsområder for grupper, events, brukere og moderering.
- Gi admin oversikt over nøkkeltall, status og varsler på ett sted.
- Gjøre det mulig å åpne hver lane som en egen underside med tydelige handlinger.
- Forberede modereringskø, brukeradministrasjon og innholdskontroll med klare statuser.
- Sikre at alt fungerer både i demo- og live-modus med tydelige fallback-tilstander.
- Bevare premium mobilfølelse: rask navigasjon, tydelig hierarki, mikro-interaksjoner.

## Design

- Eget admin-univers med konsekvent topplinje, tydelige statuskort og rolige farger for kontroll.
- Hver lane skal ha sin egen identitet (ikon, aksent) men dele samme rytme og typografi.
- Statuspiller, varsler og tomme tilstander skal alltid forklare neste steg.
- Bruke små animasjoner og haptics på viktige admin-handlinger.

## Sider / skjermer

- **Admin · Groups**: Liste over grupper med medlemskap, privat-status, moderering og hurtighandlinger.
- **Admin · Events**: Oversikt over events med RSVP, kapasitet, publisering og varsler.
- **Admin · Users**: Bruker-/profilliste med rolle, fullføringsgrad og synlighet.
- **Admin · Moderation**: Modereringskø med rapporter, status og handlinger (godkjenn/avvis).

## Plan i riktig rekkefølge

### Fase 1 — Admin-rute og struktur

- [x] Opprette `app/admin/` mappe med `_layout.tsx` og felles topplinje.
- [x] Legge admin-stack inn i root `_layout.tsx`.
- [x] Beskytte ruter mot ikke-admin med tydelig låst tilstand.

### Fase 2 — Admin-undersider

- [x] Bygge `admin/groups.tsx` med komplett liste, statuspiller og handlinger.
- [x] Bygge `admin/events.tsx` med RSVP-/kapasitetsoversikt og handlinger.
- [x] Bygge `admin/users.tsx` med rolle, profilkvalitet og synlighet.
- [x] Bygge `admin/moderation.tsx` med kø, kategori og handlinger.

### Fase 3 — Koble dashboard til undersider

- [x] Erstatte audit-lanes i hoved-dashboard med ekte navigasjon til admin-undersider.
- [x] Legge til varselbadges (åpne saker, manglende profiler osv).
- [x] Sørge for at quick actions går rett til riktig admin-lane.

### Fase 4 — Innhold, status og kvalitet

- [x] Fylle alle admin-sider med meningsfullt innhold for både demo og live.
- [x] Tydelige tomme tilstander og feil-tilstander.
- [x] Mikro-interaksjoner og haptics på viktige handlinger.

### Fase 5 — Validering

- [x] Kjøre runChecks og fikse alle feil.
- [x] Sjekke at navigasjon fra alle inngangsporter (profil, settings, groups, events) fortsatt fungerer.

## Resultat

- Admin-dashboardet er ikke lenger bare en oversikt, men et ekte kontrollsenter med egne arbeidsområder.
- Hver admin-lane har sin egen tydelig side klar for å kobles til live data senere.
- Appen er klar til neste steg: ekte admin-handlinger og live backend-integrasjon.
