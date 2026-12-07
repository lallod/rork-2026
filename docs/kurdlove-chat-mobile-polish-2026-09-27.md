# Chat: compact feedback and mobile composer

Date: 27 September 2026. Scope: the existing Expo chat interface, not backend,
storage migration, release approval or a redesign of the whole application.

## Changes

- Identical local-history and saved-attempt read failures share one persistent
  error and one read-only retry. That retry reloads both covered sources.
- A recovery-only failure retains its own retry panel. A history-only failure
  keeps its history error. Readable saved attempts are not hidden by an unrelated
  history failure. No saved payload is reassigned, discarded or automatically sent.
- Repeated transient error notices are suppressed while a persistent surface
  owns the same error, and cleared so they do not reappear after recovery.
- Other errors use an alert icon, destructive color and an explicit close button.
  They no longer disappear after 1.8 seconds. Success/information remain separate.
- Narrow, landscape and enlarged-text layouts put image/gift/smile tools behind
  an accessible plus toggle. Input width stays unchanged when tools are opened.
  Composer controls have 48-point targets; text is 16 points with bounded growth.
- The composer participates in layout instead of covering history on short web
  screens. Recovery content can scroll independently. Short screens put notices
  in that scrollable area and omit the nonessential shared-interests strip.
- Sorani tool labels and gift insertion use existing translation infrastructure;
  inserting a gift phrase does not translate or replace the user's existing text.

## Verification

36 new actual-source checks cover combined/independent errors, retry ownership,
notice severity/expiry, responsive thresholds and server-update feedback.

19 selected scan groups passed in
`tmp/master-scan/2026-09-27T00-57-38-871Z-d7797706/results.json`.
Final script, translation, new UI checks and Expo type/lint checks passed again in
`tmp/master-scan/2026-09-27T01-02-14-917Z-82928398/results.json`.
This is an explicit selection, not a full repository scan.

All 12 final browser scenarios pass, six per backend configuration. Evidence:

- `tmp/chat-mobile-polish-mobile-2026-09-27/results.json`
- `tmp/chat-mobile-polish-api-mobile-2026-09-27/results.json`

Final diagnostic web entries: `19619bb496f011fce5db4dc1d02a9f0d`
(normal backend) and `8815067a9ca38a146f3288577ec36630` (alternative API).

The maintained visual harness exercises WebKit/Chromium, English/Sorani,
light/dark themes, widths 320/360/390/430, 568x320 landscape and 1280x800 desktop.
All external requests are blocked. The diagnostic build uses test-only flags
supplied to its build command; saved environment files are not modified. Do not
publish these diagnostic bundles.

Checks include exact-once explicit saved-message recovery, unchanged drafts,
unknown-data preservation, tool expansion and insertion, minimum target/input
sizes, independent failures, distinct error styling/dismissal and actual input
hit testing above navigation. Landscape recovery scrolling is checked as well.

An initial run caught a missing web `aria-expanded` value. Screenshot review
then caught a landscape error/recovery combination hiding the composer, despite
the first layout assertions passing. Both were corrected and the assertions
were strengthened. Earlier successful runs alone do not approve that state.

Before: `tmp/local-message-project-mobile-2026-09-27/chromium-en-320-midnight-unlinked-chat.png`.
After: `tmp/chat-mobile-polish-mobile-2026-09-27/chromium-en-320-midnight-unlinked-chat.png`.

Normal, unsigned local export: `tmp/chat-mobile-polish-export-2026-09-27`.
Final entry identifiers:

- Web: `43c5b8ba9d875465faca83b68b1119ec`.
- iOS Hermes: `1c3ae4c8e69455d5332228ca5cbe3996`.
- Android Hermes: `c2e7a54c575c3293af7cc503d29ccb3f`.

Normal preview restarted at `http://127.0.0.1:8098/welcome`, with normal saved
authentication configuration and no test flags. Agent-browser verified meaningful
welcome content, sign-in navigation and no runtime errors. Initial navigation
timed out while Metro compiled; the subsequent snapshot and screenshot confirmed
successful loading. Evidence: `tmp/chat-mobile-polish-preview.png`.

## Remaining boundaries

Native keyboard, dynamic type, VoiceOver/TalkBack, system media dialogs and
physical devices still require acceptance. The enlarged-font breakpoint has
source checks, not physical dynamic-type verification. Fixture browser images
do not establish real media delivery, RLS, backend concurrency or performance.

Legacy ownership recovery, local/demo retention/deletion, cross-runtime writes,
staging migrations and the remaining app/admin release plan are unchanged.
The existing Sentry missing-organization/project build warning remains.

No backend change, real account/data mutation, commit, push or publication.
