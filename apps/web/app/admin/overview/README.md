# KurdLove Admin Overview Redesign

Implemented locally on 2026-08-30. Frontend only; not deployed.

## Delivery Report

1. **Redesign.** New shared admin shell and dashboard front page: compact sidebar, search and tools, KPI strip, interactive world map, growth/status summaries, operational priorities, records and activity timeline. Light is the default; the same components support dark appearance.
2. **Files.** `Workspace.tsx` and its CSS module own navigation and layout. `Overview.tsx` and its CSS module own dashboard presentation. `UserWorldMap.tsx` owns map interaction; `geography.ts` owns aggregation. `../page.tsx` connects existing data and callbacks. Public geography references, dependency entries, focused tests and frontend integrity markers were added or updated.
3. **Preserved functions.** Existing section navigation, search, refresh, record-detail actions, queues, audit, sign-out and secondary admin tools retain their existing callbacks. Previous readiness and detailed analytics remain in an expandable section. No queries, mutations, auth flows, permission checks or business rules were replaced.
4. **Map implementation.** A lazily loaded SVG world map uses real Natural Earth geometry, D3 projection/zoom and Supercluster aggregation. It supports mouse drag/wheel, touch gestures, keyboard arrows, zoom controls, world reset, cluster drill-down, persistent selection, location list and an expanded view. Refresh preserves zoom and selection.
5. **Available geographic data.** Existing user detail code supports `city`, `country`, `latitude`, `longitude`, `source` and `updated_at`. The existing dashboard query only loads `user_id,city,country,updated_at` from `user_locations`. This redesign uses that unchanged query and joins already-loaded profile `created_at` values. It does not request private coordinates or infer location from IP. No region field is present in the dashboard payload.
6. **Precision.** A uniquely matched city uses a public city center, aggregated across matching rows. Country-only, unrecognized-city and ambiguous-city rows use a public country label point, never a capital inferred from the country. Unknown countries remain unresolved. No individual IDs or private positions are passed to map markers. Shares and seven-day counts refer to the loaded sample, not the entire database.
7. **Updates.** Manual refresh, using the existing dashboard loader. No relevant realtime subscription exists in the inspected admin loader. The header says manual refresh and shows the last update time, not a misleading LIVE badge. Only changed geographic groups receive a short highlight.
8. **Libraries.** D3 geo/selection/zoom and Supercluster provide mature projection, pointer/touch interaction and clustering without tile services or new API keys. The map loads separately from the initial UI. Public reference files total about 1.96 MB raw / 696 KB gzip; they are fetched once per browser module session. The production build reports 340 kB first-load JS for the complete existing admin route, not the map alone.
9. **Desktop tests.** Isolated browser component tests passed at 1280, 1366, 1440 and 1920 CSS pixels. Checks cover no page overflow/sidebar overlap, collapsed navigation, map drag/wheel/cluster drill-down, selection, reset, state preservation, dark appearance, keyboard interaction and record callbacks. Screenshots were inspected.
10. **Mobile tests.** At 390 CSS pixels, touch-emulated tests passed for navigation open/close, expanded map, synthetic pinch/pan, cluster tap, city detail open/close, reset, quick action and user-record callbacks. Landscape reflow was checked at 844 x 390. These are emulated interactions, not physical-device Safari/Android certification.
11. **Tablet tests.** The 768-pixel layout passed overflow checks and screenshot inspection. Navigation becomes a drawer, the map retains useful height, and supporting data moves below the main content. Large counts and long text were also tested at this width.
12. **200% zoom.** A 720-CSS-pixel layout equivalent to a 1440-pixel viewport at 200% passed reflow checks. Actual browser-chrome 200% zoom was not exercised; it remains a manual acceptance check.
13. **Limitations.** Existing dashboard queries sample at most 500 profiles and 500 recent location rows; these may not contain the same users. The UI exposes loaded/sample, missing and unresolved counts. Natural Earth 110m contains 177 country features, not every microstate. GeoNames cities15000 does not cover every village or alternative spelling. Unresolved cities fall back to country level. Authenticated end-to-end admin, role-specific sessions, physical devices, screen readers and full translated locales were not tested because this run did not access an authenticated admin browser session. Secondary admin screens retain their current inner design; this delivery targets the front page and shared shell.
14. **Local URL.** [KurdLove Admin](http://127.0.0.1:3000/admin). This loopback address opens on the development computer, not directly on another phone. No hosting or deployment settings were changed.

## Verification

- TypeScript: `pnpm --filter @kurdlove/web exec tsc --noEmit`.
- Production build: existing `scripts/start-admin-dev.cjs` flow.
- Geography: `node scripts/admin-overview-geography-test.cjs`, 12 focused checks including 500-row aggregation.
- Presentation: `node scripts/admin-overview-visual-test.cjs`.
- Existing integrity checks: `pnpm admin:guard` and `pnpm admin:doctor`.
- Visual cases include real zero values, missing geography, empty transactions, initial loading, partial source failure, offline reference loading/retry, large counts, long unbroken names and long category text.
- Browser tests render actual UI components with explicit isolated fixtures. They navigate to no admin URL, contain no credentials or sessions, block network traffic and make no backend requests. Fixture data is never imported by the application.
- Generated screenshots and results are in `.tmp/admin-overview-qa/` at the repository root. They are test-fixture screenshots, not production-user screenshots.

## Motion And Accessibility

- 140 ms hover/press, 200 ms minor state changes, 280 ms panel transitions.
- Small icon translations, bounded hover emphasis and selected-detail entrance.
- No continuous decorative animation, parallax, cursor effects or moving content.
- Reduced-motion overrides, visible focus, named icon controls and keyboard map navigation.
- Mobile navigation and expanded map use focus containment, Escape handling and inert background content.
- Status information uses text and icons, not color alone.

## Geographic References

### Optional Kurdistan Layer

The Kurdistan cultural-region layer is visible by default and can be toggled without moving the map or changing any user aggregation. A focus control fits its extent to the available map area, including the expanded mobile view. The contour uses a short fade when shown and respects reduced motion.

`kurdistanRegion.ts` contains an illustrative polygon generalized from the map image supplied by the user on 2026-08-30. It is not a surveyed boundary, recognized state boundary, administrative region, current census or claim of exclusive ethnic settlement. The UI explicitly identifies it as an approximate cultural region. Existing Natural Earth country geometry remains unchanged. The overlay is not used to classify users, calculate regional population or filter records.

Geographical context: the Library of Congress catalogs a historical [Kurdish-inhabited area map](https://www.loc.gov/item/2008624764/) from 2002. That catalog is contextual background, not the source of this user-reference contour. Different historical and cultural outlines can differ.

Tests cover polygon closure, finite coordinates, correct D3 spherical winding, bounded regional geometry, layer toggle, desktop/mobile focus fitting, dark appearance, touch controls, and preservation of map position and user-marker counts. No new data requests or dependencies were added for this layer.

- [Natural Earth terms](https://www.naturalearthdata.com/about/terms-of-use/): public-domain basemap.
- [GeoNames](https://www.geonames.org/) and [dataset documentation](https://download.geonames.org/export/dump/readme.txt): city reference data under CC BY 4.0.
- [D3 zoom](https://d3js.org/d3-zoom) and [Supercluster](https://github.com/mapbox/supercluster).
- Source metadata is recorded in `apps/web/public/admin-geography/sources.json`.
- `scripts/build-admin-map-geography.mjs` generates only public reference assets. It expects the GeoNames `cities15000.txt` extract in `.tmp/admin-geography/` and downloads the Natural Earth source. It does not read app user data.

## Scope Confirmation

These statements concern this redesign, not unrelated pre-existing workspace edits:

BACKEND: UNCHANGED

DATABASE: UNCHANGED

SUPABASE SECURITY/RLS: UNCHANGED

AUTHENTICATION/MFA: UNCHANGED

ROLES/PERMISSIONS: UNCHANGED

BUSINESS LOGIC: UNCHANGED
