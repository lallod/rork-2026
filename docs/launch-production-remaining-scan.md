# KurdLove Production Remaining Scan

Last updated: 2026-07-10

## Production Rule

Launch readiness must be completed with real users and real app actions. Synthetic users may be hidden and inspected for cleanup, but they must not be used to create public profiles, swipes, matches, messages, posts, stories, reviews, or any activity that appears real.

## Built Now

- Admin readiness now guides each blocker with a `Next:` action.
- Admin readiness explains the recommended 10-account launch-test round.
- Admin Beta Invites now shows per-tester profile, photo, activity, push, and `Next:` status.
- Onboarding has a safe QA mode for real testers when `EXPO_PUBLIC_LAUNCH_QA_MODE=true`.
- Closed beta registration can require invite codes when `EXPO_PUBLIC_REQUIRE_BETA_INVITE=true`.
- Beta invite tracking exists through `public.beta_invites`.
- CSV invite import exists through `pnpm beta:invite-import`.
- Per-tester launch progress exists through `pnpm beta:launch-status`.
- Production data readiness checks `beta_invites` before the 10-account round starts.
- `.next-admin-live` is ignored so live admin build output does not enter the repo.
- Test execution requirements are now consolidated in [PLAN.md](../PLAN.md#testing).

## Remaining Real Data To Produce

These must come from real app usage and admin review:

- 10 pending or accepted beta invites.
- 10 active real launch-ready profiles.
- 10 approved profile photos.
- Swipe/like/pass activity.
- 1 active match.
- 1 conversation.
- 1 message.
- 1 pending message request.
- 5 approved posts.
- 1 approved post comment.
- 1 post reaction.
- 1 active story.
- 1 approved question.
- 1 approved answer.
- 1 future approved event.
- 1 event RSVP.
- 1 approved service provider.
- 1 approved service.
- 1 active service listing.
- 1 service contact.
- 1 approved service review.
- 1 real notification.
- 1 enabled push device.

## Recommended Production Order

1. Import 10 beta invites.
2. Have testers complete onboarding and upload photos.
3. Admin approves eligible photos and verifies profiles.
4. Run dating flow with QA-01 and QA-02.
5. Run community content flow with QA-03, QA-04, and QA-05.
6. Run event flow with QA-06 and QA-07.
7. Run service flow with QA-08 and QA-09.
8. Run native push and safety/report flow with QA-10.
9. Admin reviews and approves every eligible content item.
10. Re-run production readiness and resolve remaining blockers one by one.

## Do Not Do

- Do not create fake beta accounts and call them real.
- Do not generate conversations, swipes, matches, posts, stories, or reviews to make the app look active.
- Do not manually insert database rows to bypass the actual app flows.
- Do not approve photos or content without consent and launch suitability.
