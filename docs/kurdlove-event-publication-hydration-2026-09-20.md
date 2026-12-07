# Package 38: account-bound event publication hydration

Date: September 20, 2026. Local implementation only. No backend, real-user data, provider/admin settings, commit/push or publication changes. No layout changes.

## Finding And Fix

An actual-source isolated probe reproduced a split identity: the event insert used the initiating account, while RSVP summaries, organizer data, media references and signing used the shared global client. No real requests or database writes were made by the probe.

- `createLiveEvent` now passes its captured publication account to `mapEventRows`. RSVP summaries, organizer reads, both profile-photo pipelines and event-cover signing consequently use the same fixed-account client and existing lifecycle guards.
- Creation selects `deleted_at` and uses the existing event-row validator before enrichment. The response must match the requested ID and initiating owner and have valid core fields/status with no deletion marker.
- A foreign-owner acknowledgement is not treated as proof of this user's publication. It does not hydrate a foreign profile or expose a confirmed content ID through the recovery exception.
- An acknowledged owned event whose row/enrichment cannot be rendered retains its ID through `PublishedContentReadError`. The existing form navigates to that ID instead of attempting another create. Account departure overrides this recovery result, including departure and return to the same account.
- Transport errors still reconcile a lost write acknowledgement once by exact ID and owner. This change does not add automatic writes, require a launch-ready organizer for a pending own event, or change moderation status.

## Verification

- `node scripts/event-publication-hydration-check.cjs`: **98/98 PASS**. Actual API, account capture, publication confirmation, RSVP mapping, profile-avatar code and both media pipelines; in-memory query/storage/provider responses, no real network or accounts.
- Coverage includes initiating identity at every dispatched request, account departure/return at each phase, thrown and returned errors, lost acknowledgements, exact-owner lookup, malformed rows/enrichment/attendance, wrong-owner avatars, missing optional organizer/media data and same-ID explicit retry. Listener disposal is checked after failures and success.
- Six cases wire the actual Create Event callback into the actual API: successful save, enrichment failure, unknown write, wrong-owner acknowledgement, account departure and screen departure. They check navigation, preserved draft, cache/alert behavior, one insert attempt and unlocked submission state. They are isolated callback tests, not rendered-browser or physical-mobile acceptance.
- Existing publication-confirmation **62/62** and account-recovery **94/94** checks PASS. Their event fixtures now execute the actual row validator and assert the passed account, while preserving their original recovery/ID/lifecycle assertions.
- `pnpm rork:check`: TypeScript and lint PASS.
- Registered as `active-app:event-publication-hydration-check` and local master stage `event_publication_hydration`.
- Fresh normal Expo web export with authentication required and demo/E2E access disabled: **71/71 signed-out routes PASS**.
- Final master scan: **110/110 local stages PASS**, `testSimulation: false`; 34 other stages unrun by the runner. Evidence: `tmp/master-scan/2026-09-20T21-40-52-255Z-e6e111f2/results.json`, completed `2026-09-20T21:47:36.169Z`. This includes the translation check with zero missing classified active-user sources. It is not a remote CI run, deployment or staging/native/provider acceptance.
- Artifact secret checks cover raw text and decoded strings across two JavaScript bundles, with zero supplied known-secret comparison values. They do not certify native binaries, history, image/font metadata, runtime injection, arbitrary obfuscation, data-flow safety or credential validity.

## Remaining Boundaries

1. Next: durable local event draft/publication recovery. Package 37's ID and immutable payload are held only by the mounted form. Closing/reloading the app loses that pending state; recovery must define account/project isolation, schema validation, privacy, retention and explicit resume/discard behavior before implementation.
2. Live creation after app restart, edited uncertain live drafts, other publication types, partial media writes and independent runtimes remain separate contracts. This package does not claim all publication/retry paths are complete.
3. Existing event-row validation covers core identity/status fields, not a new exhaustive validation of every optional database field. Server authorization, moderation, media policies and database uniqueness are unchanged and require authenticated staging acceptance.
4. Legacy HTTP API behavior is unchanged. Signed-out web routes and isolated account tests do not certify provider delivery, native permissions or physical iPhone/Android behavior. Other open plan items and approved design work remain open.

## Final Evidence

Normal main bundle: `entry-a4bee2bfb5cf73bea84602020c61a5d5.js`, 8213212 bytes, SHA256 `EE636F19E8EDA1DC3DE3DDAA179E569C513B1F21FE5722404CA6ABC2FC18F4F6`.

| File | SHA256 |
| --- | --- |
| `rork-2026-main/expo/lib/api/events.ts` | `2867CA552D124BC63205D07839D378CB380683D3A87D8E7B41B67C5F294B0197` |
| `scripts/event-publication-hydration-check.cjs` | `7698D093459EA2237A3FF1768C0C69AAE9EA3F780C9A87BD505C0463740F8930` |
| `scripts/publication-confirmation-check.cjs` | `249718B48A34BA77260F7E7F80E79A1FE5A47EA8A5C1A99F79860A252978D8DE` |
| `scripts/publication-account-recovery-check.cjs` | `48263501A785496ECCF6ABE385852784E44153697A468B5CC35F3993B284EE34` |
