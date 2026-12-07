# Local/demo message project isolation

Date: 27 September 2026. Part 1 remains in progress.

## Findings and changes

Local/demo chat histories and request decisions previously used global storage
records. Send-attempt journals included account/recipient IDs but not the backend
project. Reusing the same IDs in a different build environment could expose or
resume another environment's local data. Local draft bindings also accepted a
different project's scope. A story reply did not pass its current-account/focus
guard into the queued history append.

The shared `localMessageStorage.ts` now uses the same fixed, validated backend
identity as chat drafts. Supabase origins, API origins and API base paths are
distinct. New addresses are:

```text
kurdlove:local-message-threads:v2:[project]
kurdlove:local-message-requests:v2:[project]
kurdlove:local-send-attempts:v2:[project,owner,recipient]
```

Existing payload formats, per-runtime serialization, exact retry IDs, request
decisions, read receipts and draft-generation checks remain intact. Local bindings
must now name the exact current project, local mode, owner and recipient. A live
binding or a four-part projectless binding cannot authorize draft finalization.

Legacy global history/request records and matching projectless v1 send journals
are detected from their addresses, without reading their payloads. Affected
operations fail closed with the existing translated read-error/retry UI. This
also applies when a new-format record already exists: its presence is not proof
that older work was reconciled. Malformed legacy journal addresses are treated as
unresolved. A valid unrelated legacy conversation is left alone.

This is quarantine, **not migration or deletion**. Existing affected demo devices
will see a read error until ownership recovery is implemented. Nothing here
silently assigns older data to the current environment, resends it or erases it.

Queued story appends now recheck the captured account/focus guard before loading
and writing history. Thread/request mutations recheck after the new asynchronous
address validation. Already-started platform writes still cannot be cancelled.

## Verification

- 43 new actual-source checks pass in `scripts/local-message-project-check.cjs`:
  project/provider/base-path isolation, canonical origins, account/recipient
  separation, wrong draft authority, unreadable inventory, invalid configuration,
  unknown-data preservation, delayed checks and interrupted story replies.
- 30 distinct selected scan stages pass across these reports, not a full scan:
  - `tmp/master-scan/2026-09-27T00-21-28-275Z-6d34929d/results.json`: 18 PASS.
  - `tmp/master-scan/2026-09-27T00-27-52-886Z-4e67db45/results.json`: 11 PASS and
    one stale foreground fixture failure. That fixture still used a projectless
    draft, so the guarded send correctly did not start.
  - `tmp/master-scan/2026-09-27T00-31-04-574Z-b4cf5764/results.json`: corrected
    foreground fixture and final script integrity both PASS; assertions retained.
- Eight mobile-browser scenarios pass, covering chat, inbox and request screens:
  WebKit English 390x844, Chromium Sorani 360x800, WebKit Sorani 430x932 dark,
  Chromium English 320x568 dark, for both backend configurations.
  - `tmp/local-message-project-mobile-2026-09-27/results.json`
  - `tmp/local-message-project-api-mobile-2026-09-27/results.json`
- Browser assertions verify one same-ID retry, unchanged composer text, no
  unknown/foreign payload reads or display, preserved storage, localized feedback,
  no horizontal overflow and no runtime errors. External requests were blocked.
- Screenshots include `chromium-ckb-360-kurdlove-unlinked-chat.png` and
  `chromium-en-320-midnight-unlinked-chat.png` in the first evidence directory.
- Normal local preview restarted and checked with agent-browser: welcome loads,
  sign-in navigation works, no runtime errors. It uses normal saved configuration,
  not the test-only authentication flags.

## Build evidence

Normal web/iOS/Android exports, not installable signed release builds:
`tmp/local-message-project-export-2026-09-27`.

- Web entry: `6b07d8ea99998864fa2b2ee029973a38`.
- iOS Hermes entry: `ae6590338d25c969078ec9563df062be`.
- Android Hermes entry: `2f4072817b16a3eafdfe81ffaff04a55`.

Normal API web export: `tmp/local-message-project-api-export-2026-09-27`, entry
`ab87ffdff3ce5a1a39d3cd7583ef1d5f`.

Browser-only diagnostic exports use the existing demo/E2E flags supplied to their
individual build commands, never saved in `.env` or app configuration:

- `tmp/local-message-project-demo-export-2026-09-27`, entry
  `e7e016ddb46bc3d9d62ef3c06f539baf`.
- `tmp/local-message-project-api-demo-export-2026-09-27`, entry
  `d9126695d46a04f3d3fb9c3fc447890e`.

These diagnostic bundles must not be published. The first browser attempt used
the normal bundle and was redirected to welcome by the real login guard; it is
not counted as passing evidence. The eight passes use the diagnostic bundles.
Expo cache was cleared when changing build configuration. Sentry's pre-existing
missing organization/project configuration warning remains.

## Remaining boundaries

1. Explicit ownership recovery for projectless local histories, requests and
   journals is still required. Same IDs, similar text or a readable payload do
   not prove environment ownership. There is no automatic legacy migration.
2. Local/demo account deletion, retention limits, media-reference cleanup and
   decision/receipt expiry are not implemented by this package. Live account
   deletion must not erase demo data solely because an account ID matches.
3. History/request storage is still one shared record per project, with owner
   filtering. Corruption can block the whole project record. Per-owner storage,
   explicit repair/export and data minimization need separate design and tests.
4. Serial queues cover one runtime, not simultaneous tabs/processes or a storage
   transaction. Inventory scans are not atomic with writes. This does not add
   encryption, a server authorization boundary or an OS-backup guarantee.
5. Small-screen error states can repeat the same failure in a temporary notice,
   history row and recovery panel. The generic notice also uses the normal
   notice color for an error. Consolidating feedback and giving the composer
   more room at 320px remain targeted UI polish; no claim of perfect mobile UI.
6. Physical iPhone/Android, actual process death, keyboard/screen-reader behavior,
   authenticated staging/RLS and the broader app/admin release gates remain open.

No backend changes, real account deletion, credential changes, commit/push or
publication were performed.
