# KurdLove: chat voice and text safety

Package 56, 22 September 2026. Focused local verification, not release approval.

## Implemented

- Voice recording uses a serialized audio-mode owner. Permission, preparation, stop and audio-mode reset all check the initiating account/conversation lifetime. Navigation/account changes and app backgrounding request cancellation.
- An old recorder cannot reset a newer recorder's audio mode. A failed reset retains ownership until cleanup retries, rather than allowing competing recording sessions.
- Supabase and alternate-API audio uploads keep the initiating account credentials and check ownership after asynchronous work.
- Chat text sending and story replies reject same-render duplicate submissions. Late responses cannot clear or update another conversation/story; new typing is preserved after the previous text is sent.
- Story replies keep the draft when the recipient is unavailable or sending fails.
- Registered the new behavioral suite in package scripts and the master scan runner.

## Fresh verification

All completed on this candidate:

| Check | Result |
| --- | --- |
| Voice/text/story safety | 43 passed |
| Chat image/account safety | 61 passed |
| Local event/message visibility | 94 passed |
| Local story/comment/like storage | 148 passed |
| Focused behavioral total | 346 passed |
| Active-app TypeScript and Expo lint | Passed, no lint warnings |
| Implementation and media upload integrity | Passed |
| Sorani active coverage and source review | Passed; 3,120 active visible sources, zero missing in measured catalog |
| Package script integrity | Passed; 318 scripts across 10 packages |
| Master runner self-test | Passed; not a full master scan |
| Web/iOS/Android JavaScript export | Passed, bytecode disabled for this local check |

Export: `tmp/chat-voice-text-final`.

- Web entry: `0fed7edfb5f8f8f0baa1a507a42efed0`
- iOS entry: `1ca99742ee38b42f066a49dfddee785e`
- Android entry: `53265cfcac53196509cd81e1f206ac75`

Sentry organization/project configuration warning remains. JavaScript exports are not signed native installation builds.

## Still open

- Native microphone interruption, system permission UI, background transitions, hook disposal and recorder-file cleanup require physical tests. Tests here use injected native ports, not an actual microphone.
- If audio-mode reset repeatedly fails, recording stays blocked; recovery UX and native behavior need verification. Do not claim guaranteed hardware release.
- Durable story-reply recovery after an ambiguous server response is not implemented. Retrying such a reply may create a new message ID.
- Concurrent outbox/cache operations, optimistic rollback races, offline/restart drafts and transferred-image ownership remain in Part 1.
- Other mounted forms still need navigation-focus checks. Sorani coverage is not visual or linguistic acceptance.
- No fresh full master scan, browser acceptance, physical acceptance, backend/provider change, commit, push or publication in this package.

Continue with [the three-part plan](../PLAN.md#execution). Parts 1, 2 and 3 are not complete.
