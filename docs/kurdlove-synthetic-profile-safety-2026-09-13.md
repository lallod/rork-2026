# Synthetic profile safety and account binding

Date: 2026-09-13. Seventeenth bounded local package, continuing P01/R01/R08. Not a launch approval.

## Reproduced and corrected

The first actual-source isolated run passed only 3 of 30 checks. All eight synthetic profile mutation types used the mutable global client; account changes did not stop old requests, and malformed acknowledgements could look successful. This is an in-memory reproduction, not evidence of a production incident.

- `setSyntheticProfileInteraction` now requires the initiating user ID and uses the existing account-pinned client. Sign-out, account changes and sign-out/back-in invalidate the in-flight result. Subscriptions are disposed on success and failure.
- Acknowledgements must match profile ID, interaction type, requested boolean and a nonnegative safe integer count. No database function was changed; the existing SQL response contract was read and retained.
- All profile-mutation callers forward the expected owner. Profile engagement reads used by these read-modify-write paths can also pin the expected owner. Other legacy/unscoped readers are not implicitly claimed fixed.
- Profile and chat private engagement cache keys include the owner. Supabase ownership comes from auth rather than a potentially stale current-profile object. Account/mode/recipient-keyed screen content discards old local UI state.
- Hide/block callbacks use immediate locks, wait for acknowledgement before showing confirmed state, ignore late callbacks after leaving, and preserve successful results when a later cache refetch rejects. Report follow-up safety already had the UI guard and now forwards the expected owner to the transport.
- Ordinary/local safety callers also use guarded callbacks and preserve the last confirmed UI state on surfaced errors. A missing cached preference is read before calculating a new list. This does NOT repair the older underlying local-preferences parser: see the explicit remaining defect below.
- The browser test exposed another real UI bug: a blocked chat target became `Conversation not found`, preventing unblock in that view. The unavailable-target view now recognizes the current user's stored block, presents an unblock action and Open Messages, and does not reconstruct hidden profile content or an enabled composer. Service safety actions use the resolved recipient/owner ID consistently.

## Verification

- 62/62 actual-source isolated transport/UI tests PASS in `scripts/synthetic-profile-safety-check.cjs`; registered in the local master scan and CI account-safety chain. Transport, storage and hook dependencies are isolated fixtures, not server authorization tests.
- Existing report draft tests 49/49, profile/social mapper tests 13/13, account-isolation tests 11/11, publication-account recovery 94/94 and runner regression tests PASS.
- First focused browser run: 3/5 PASS; the chat-block state bug was fixed. The second failure was a downstream scenario starting with the first failed scenario's still-blocked profile. The final fixture build passes **15/15 focused browser scenarios**: five each at English 390x844, Sorani 390x844 and English 360x640. Cases cover hide/show persistence, chat block/reopen/unblock, rejected local storage, profile menu navigation and block propagation to messages/search/settings. The other 93 scenarios per run were not selected.
- Final fixture bundle: `entry-c286de05cb58a8eac610665d21714e0d.js`. Screenshots are in `rork-2026-main/expo/.tmp/synthetic-profile-safety/{en-390x844,ckb-390x844,en-360x640}/`, with two images per viewport. English/Sorani blocked states, the compact blocked state and profile actions were visually inspected. Text and controls fit; existing profile-density/design work remains separate. Repository Playwright was used because `agent-browser` is unavailable. No native keyboard, assistive-technology or physical-device claim is made.
- TypeScript/lint and Sorani catalog checks PASS: 3,083 active user-visible source texts, zero missing. Catalog coverage is not human language acceptance.
- Two newly added callback fixture assertions initially modified copied VM globals after evaluation. The fixture now supplies those initial values before evaluating the actual callback; both assertions pass. No application behavior was weakened to satisfy them.
- A translation inventory false positive treated a comparison operand inside `setActionNotice` as display text. Extracting the repeated hide-action condition removes that ambiguity without translating a technical field name or suppressing real strings.

## Remaining boundaries

1. **Next concrete local defect:** `lib/settings/localPreferences.ts` swallows read/parse errors and can replace corrupt storage while updating one field. A fresh in-memory probe of `updateLocalUserPreferences` confirmed one write replacing malformed JSON. The safe-callback tests model surfaced read failures; they do not assert this parser is safe. Next package should add strict read-for-write validation, preserve unknown/other-account data, serialize updates in one runtime and test concurrency, corruption and failed acknowledgements. No real device/browser storage was touched by this probe.
2. Synthetic activity mutations and remaining private engagement/list readers still need expected-owner binding. Follow/save/photo-request/dating UI lifecycles are not comprehensively covered merely because their shared synthetic mutation transport is pinned. Real dating transport and its uncertain undo path remain separate work.
3. An unknown hide/block acknowledgement is not claimed saved, but may already have reached the server. Explicit desired-state setters can be repeated; no durable intent journal or cross-device ordering guarantee is added here. Refresh/staging acceptance must verify the resulting state.
4. Local/live preference helpers, independent runtimes and backend authorization remain separate boundaries. This package does not change SQL/RLS/RPC, auth/MFA, provider settings, admins or payment configuration.
5. Durable support/private report recovery, shared journal scope/limits, server cleanup, approved Dating design, broader UI/RTL/admin work and physical iPhone/Android tests remain in the canonical plan.
6. No real-content writes, deployment, native build order, commit or push. Existing unrelated working-tree changes are preserved.

## Final evidence

Base HEAD: `69f658380854e2dad909d1345e044c22c5ed9fb8`. Results apply to the local dirty working tree, not that base commit alone or remote CI.

Final normal export: `entry-d1bba0fa7a843c2c4fcdf1717d1a29a0.js`, 8,156,111 bytes, SHA256 `2739F56B594ED8B9E6D437D4579ECB0DC176D717AE433CDB8835156164314AD4`. Demo/E2E access is disabled and authentication required. The existing Sentry organization/project configuration warning remains open; source-map upload was disabled only for local builds.

Normal export and **71/71 explicitly selected signed-out routes PASS** at 390x844: no captured page errors or horizontal overflow. These are access-entry checks, not signed-in/native acceptance. Existing Metro 8098/PID 18836 remains running; `/welcome` returned HTTP 200. It serves development source, not the recorded static artifact. Supabase and web API trees have no diff. Whitespace checks passed.

Final default local master scan completed: **89/89 stages PASS**, **34 other stages unrun by the runner**. Evidence: `tmp/master-scan/2026-09-13T21-29-23-465Z-48a642d4/results.json`. This includes the final artifact, TypeScript/lint, catalog checks, existing regressions and the new synthetic-profile suite. Native/staging and the confirmed local-preferences defect remain open; a green default scan is not proof that all app behavior is correct.

A final whitespace invocation with automatic CRLF normalization disabled produced line-ending false positives. Rechecking with CR-at-EOL explicitly accepted passed; no bulk line-ending rewrite was performed. Temporary test port 8094 is closed; existing Metro 8098 remains untouched.

## Historical handoff

The corrupt local-preferences overwrite documented above is addressed by the
[eighteenth local package](kurdlove-local-preferences-storage-2026-09-13.md).
Its remaining multi-runtime, stale-list and read-error boundaries still apply.
