# Completed local/demo message request cleanup

Date: 27 September 2026.

## Scope

The local/demo Delete Account screen now has a separate, explicit review for
completed message requests. This is not account deletion, whole-message cleanup,
or a live/backend operation. No automatic retention expiry was introduced.

- Review counts only validated requests whose exact recipient is the current
  canonical account and whose decision is completed.
- Confirm removes those request records only. Accepted conversations, pending and
  prepared decisions, drafts, send journals, foreign accounts/projects, unlinked
  rows and seed markers stay intact.
- The entire shared request store must still match the reviewed bytes. Changes
  by any owner invalidate consent; unrelated rows cannot be overwritten.
- Review and confirmation share the existing request queue and project lock.
  Unsupported/busy web locks block operations without unsafe fallback.
- Confirmation is single-use once a write is attempted. A failed or uncertain
  write requires fresh review; verified read-back precedes success feedback.
- Corrupt stores and projectless legacy requests block cleanup. Legacy payloads
  are not opened, assigned to a user, migrated or deleted.
- Account, screen-focus and foreground changes invalidate the UI session and
  suppress late feedback. The demo `me` alias is converted to `u1` only for the
  message store; existing moderation cleanup retains its original owner binding.
- English and Sorani copy explains the boundary. Buttons retain 48-point minimum
  height and wrap on narrow screens. The existing moderation flow is reused with
  separate state, review and test identifiers.

## Verification

- 40 new source-executed checks pass: exact ownership, preserved metadata,
  pending recovery, stale acceptance, changed stores, failures, uncertain writes,
  account departure, duplicate confirmation, competing runtimes and actual UI
  action logic. Source: `scripts/local-message-request-cleanup-check.cjs`.
- 16 selected scan groups pass, including existing moderation and message-store
  regressions, account safety, translation coverage, typecheck and lint.
  Evidence: `tmp/master-scan/2026-09-27T03-19-28-471Z-7168e3d9/results.json`.
  A final five-group run also passes navigation, route authentication, buttons and
  script/runner checks: `tmp/master-scan/2026-09-27T03-29-26-621Z-0d0f698c/results.json`.
  There are 19 distinct passing groups across the two runs; 195 other groups were
  not run in this focused continuation.
- Five isolated actual-app browser contexts pass review/cancel/confirm,
  changed-store refusal, a real second-tab lock, silently ignored storage writes,
  corrupt/legacy refusal, untouched unrelated stores and the previous moderation
  flow. All external requests were blocked; no network writes or page errors.
  Evidence: `tmp/completed-request-cleanup-mobile-2026-09-27/results.json`.
- Contexts: WebKit English 390x844 light, Chromium Sorani 360x800 light,
  Chromium English 320x568 midnight, WebKit Sorani 430x932 midnight,
  WebKit English 568x320 landscape. Screenshots manually inspected at 360x800
  Sorani, 320x568 dark and 568x320 landscape.
- Normal local preview on port 8099 still navigates welcome to sign-in with no
  JavaScript errors and disabled empty submission. No login was submitted.
- Diagnostic web export passes with process-local test flags only:
  `tmp/completed-request-cleanup-demo-export-2026-09-27`.
- Normal web/iOS/Android export passes without diagnostic flags:
  `tmp/completed-request-cleanup-export-2026-09-27`.
  Web entry `b836fd35ea214f9c8ec87e39da73e8d1`, iOS Hermes
  `a9009f396f37ea10a7cd9d2ea6129330`, Android Hermes
  `b860088012932c520f993021f21c494b`. The existing Sentry organization/project
  configuration warning remains; JavaScript exports are not signed native builds.
- Scoped tracked-file whitespace validation passes. Existing unrelated edits and
  generated artifacts were preserved.

## Remaining Boundaries

This does not resolve legacy ownership, damaged-data repair/export, whole-demo
reset, local conversation/draft/send-journal deletion or their retention policy.
Those stores must not be cleared independently while recoverable sends can
recreate their content. New cooperating web clients use locks; older clients and
independent native processes do not share the same guarantee.

Physical iOS/Android process death, accessibility and OS behavior still need
device testing. Staging database/RLS/concurrency checks, prepared SQL activation
and broader app/admin release gates remain open. No backend data, real account,
administrator, production configuration, commit/push or publication was changed.
