# KurdLove Full-Spectrum Production Scan Report

Date: 2026-07-10

Scope: active KurdLove launch path, including the Rork/Expo app, the web admin dashboard, Supabase schema/functions/storage, launch scripts, beta tooling, release housekeeping, configuration, UX/design, safety, data readiness, and app/admin connectivity.

Instruction followed: scan and report only. No production fixes or feature changes were made in this pass.

## Executive Verdict

KurdLove is technically close to a launchable beta, but it is not production-ready today.

The active app/admin path is mostly wired together: the app uses Supabase-native live data, the admin dashboard reaches the same production project, launch gating exists, synthetic public activity is blocked, admin guard checks exist, beta invitation tooling exists, and the local preflight passed.

The remaining production blocker is not primarily UI code. It is the lack of real launch data and verified real-user activity:

- Real beta testers are not fully onboarded.
- Placeholder/test invite emails remain in the beta tracker.
- Consent is 0/10 in the launch tracker.
- Real launch-ready profiles, approved photos, swipes, matches, messages, posts, stories, comments, questions, answers, events, RSVPs, service listings, service contacts, reviews, notifications, and push devices are still missing or insufficient.
- Push and payment/provider-backed premium flows still require external setup and live verification.
- A final production verification run must be executed outside the current Codex sandbox because several child-process checks failed here with `spawn EPERM`.

Short version: the product frame is there. The launch needs real people, real content, final external service setup, and one clean outside-sandbox production gate run.

## Evidence Sources

Primary local checks performed:

- `pnpm launch:local-preflight`: passed.
- `pnpm scripts:check`: passed.
- `pnpm implementation:check`: passed.
- `pnpm production:app-status`: partially passed, but failed on local execution restrictions and real data checks.

Important scan documents reviewed:

- `docs/kurdlove-master-scan-prompt.md`
- `docs/production-data-readiness-scan.md`
- [PLAN.md](../PLAN.md#evidence), consolidated status and evidence index
- `docs/launch-operator-report.md`
- [PLAN.md](../PLAN.md#testing), consolidated test requirements
- `docs/latest-launch-data-report.md`
- `docs/production-env-template.md`
- `docs/environment-and-deployment.md`

Important app/admin/database areas reviewed:

- `rork-2026-main/expo`
- `apps/web/app/admin`
- `supabase/migrations`
- `supabase/functions`
- `scripts`
- `apps/api`
- `apps/mobile`

## Architecture Map

Active launch path:

- Mobile app: `rork-2026-main/expo`
- Admin dashboard: `apps/web/app/admin`
- Backend/data: Supabase project `wufxbhlxtocleksbvvho`
- Launch control: beta tracker scripts, operator reports, production readiness scripts, Supabase RPCs, and admin launch widgets.

Secondary or legacy paths:

- `apps/api`: separate Prisma/API track, not the active launch path.
- `apps/mobile`: separate mobile track, not the active launch path.

Production implication:

The active Rork/Expo + Supabase + web admin path can continue toward launch. The API/Prisma track should either be explicitly retired from launch gates or upgraded to match the active Supabase schema before it is treated as production-critical.

## Critical Blockers

| Priority | Blocker | Status | Evidence | Required action |
|---|---|---:|---|---|
| P0 | Real beta launch round is not complete | Blocked | `docs/launch-operator-report.md`, `docs/beta-launch-tracker.csv` | Replace placeholder emails, invite real testers, collect consent, complete onboarding |
| P0 | Real production activity/data is missing | Blocked | `docs/production-data-readiness-scan.md` | Generate real user activity through test users, not fake public activity |
| P0 | Final production gate could not fully run in this sandbox | Blocked for verification | `pnpm production:app-status` output showed `spawn EPERM` | Run final checks in a normal terminal/outside sandbox |
| P1 | Push device readiness is missing | Not ready | `enabled_push_devices` requirement | Install native app, register real device tokens, verify push |
| P1 | Payment/premium/service paid flows require external provider setup | Not ready | membership/payment docs and env templates | Connect provider, webhook, transaction reconciliation |
| P1 | Remote synthetic-function verification still needs clean strict check | Needs verification | `synthetic:deploy-check` warning in production status | Verify/redeploy remote Supabase functions in strict mode |
| P2 | Root/API env examples contain dev defaults that can confuse operators | Risk | `.env.example`, `apps/api/.env.example` | Keep launch docs clear or split active launch env from legacy env |

## What Is Working

The following areas are in relatively good shape for a beta launch:

- App is designed for Supabase live data, not static demo data.
- Auth gating exists in the active app path.
- App waits for live authenticated user state before exposing live data surfaces.
- Admin dashboard is reachable locally at `/admin`.
- Admin guard checks exist.
- Admin doctor returned HTTP 200 and expected markers during scan.
- Beta invite tooling exists.
- Beta next-action guidance exists.
- Launch runbook exists.
- Operator report generation exists.
- Local release housekeeping check exists.
- Script integrity check passed.
- Implementation integrity check passed.
- Synthetic public activity creation is blocked/disabled for production.
- Many app surfaces use pagination/range/limits.
- Media upload paths exist for profiles, posts, stories, events, services, reports, and messages.
- Private media storage policies exist for app media and message media.
- Public visibility appears gated around launch-ready profile/content concepts.
- Reporting/safety flows exist in the app.
- Admin has broad sections for users, reports, safety, photos, beta invites, posts, stories, events, questions, services, master data, and ops status.

## Real Data Readiness

Current production readiness is blocked by missing real data.

From the prior production readiness scan, the strongest current real-data evidence is:

- Launch-ready real active profiles: 1/10.
- Approved profile photos: 3/10.
- Swipes: missing.
- Matches: missing.
- Conversations: missing.
- Messages: missing.
- Posts: missing.
- Comments: missing.
- Stories: missing.
- Questions: missing.
- Answers: missing.
- Events: missing.
- RSVPs: missing.
- Service listings: missing.
- Service contacts: missing.
- Service reviews: missing.
- Notifications: missing.
- Enabled push devices: missing.

The newest `production:app-status` run could not query Supabase properly inside this environment because child-process execution was blocked with `spawn EPERM`. That run printed zeros after query failure, so it should not override the dedicated readiness document. The correct next step is a clean live data refresh outside this sandbox.

## Beta Launch Tracker

Current beta launch state:

- 10 tester rows exist.
- Placeholder/test emails remain.
- Consent is 0/10.
- Invites sent are 0/10.
- Signups are 0/10.
- Onboarding completion is 0/10.
- Photo approval is 0/10.
- Required activity completion is 0/10.
- Admin review completion is 0/10.

Immediate next action from the operator report:

Replace placeholder/test emails with real tester emails.

After that, the launch test round should proceed as:

1. Invite 10 real beta testers.
2. Collect explicit consent.
3. Have every tester complete onboarding.
4. Approve at least one real profile photo per tester.
5. Run real swipes.
6. Create real matches.
7. Exchange real messages.
8. Create posts and comments.
9. Create stories.
10. Ask and answer questions.
11. Create events and RSVPs.
12. Create service listings and service contact requests.
13. Create reviews where appropriate.
14. Trigger notifications.
15. Register at least one real push device.
16. Admin reviews every resulting object.

## App Scan

### Authentication and Access

Findings:

- The active app path uses Supabase auth.
- `EXPO_PUBLIC_REQUIRE_AUTH` is enabled in production-oriented Expo config.
- App access context is live-mode oriented.
- The app blocks live access until user/session state is available.
- Beta invite validation and acceptance functions exist.

Risk:

- Root-level `.env.example` still contains development defaults that could be copied accidentally.
- If an operator uses the wrong env file, app access/auth behavior could differ from launch intent.

Recommended next action:

Keep the active launch env source explicit: Rork/Expo `.env.example`, EAS env, and production env docs should be treated as source of truth.

### Onboarding/Profile

Findings:

- App supports user profile data, photos, preferences, and launch-ready concepts.
- Admin can inspect user/profile data.
- Photo approval flow exists.

Production gap:

- Real user onboarding is not complete.
- Real photo approval volume is too low.

Recommended next action:

Run the 10-account launch-test round and require profile/photo/admin review completion before launch.

### Dating/Swipe/Match

Findings:

- Swipe surface uses live dating actions.
- Hidden/blocked filtering exists.
- Swipe undo/remove behavior exists.
- Error states are present.

Production gap:

- Real swipes and matches are missing.
- Match/message chain must be exercised by real test users.

Recommended next action:

Create a tester matrix where every tester must swipe on multiple profiles, create at least two mutual matches, and start at least one conversation.

### Messages

Findings:

- Chat has blocked-user handling.
- Safety/report actions exist.
- Media upload flow exists.
- Conversation/member logic is backed by Supabase policies.

Production gap:

- Real conversations and message rows are missing.
- Push notification behavior from messages is not fully verified.

Recommended next action:

Require each beta tester to send and receive messages, including at least one media message if allowed by policy.

### Feed, Posts, Comments, Stories

Findings:

- Create-post hides quick demo draft behavior in live mode.
- Media upload path exists.
- Comment deletion confirmation exists.
- Story creation/viewing path exists.

Production gap:

- Real posts, comments, and stories are missing.

Recommended next action:

Require every launch tester to create one post or story, and require comments across multiple users.

### Questions and Answers

Findings:

- Question creation uses live categories.
- App/admin appear wired to questions and answers.

Production gap:

- Real questions and answers are missing.

Recommended next action:

Require at least five real questions and ten real answers across beta testers.

### Events and RSVPs

Findings:

- Event creation uses live categories.
- Event image upload exists.
- RSVP-related data appears supported.

Production gap:

- Real events and RSVPs are missing.
- Event deletion confirmation should be manually verified; the scan did not conclusively prove the same confirmation pattern used elsewhere.

Recommended next action:

Create two real beta events and at least five RSVPs. Verify create/edit/delete/report/admin review paths.

### Services

Findings:

- Service profile creation exists.
- Service images and offered services exist.
- Service review deletion confirmation exists.
- Admin service review/contact visibility exists.

Production gap:

- Real service listings, contacts, and reviews are missing.
- Paid service listing flow depends on provider/payment readiness if monetized.

Recommended next action:

Create at least two real service profiles, submit contact requests, and verify review moderation in admin.

### Safety, Reporting, Blocking

Findings:

- Report categories are loaded from Supabase.
- Report target validation exists.
- Evidence media can be attached.
- Hide/block shortcuts exist.
- Safety content appears live-admin managed.
- Chat and swipe surfaces account for blocked/hidden users.

Production gap:

- A real end-to-end moderation drill is still needed.

Recommended next action:

Run one controlled report test for profile, post/comment, message, event, and service content. Admin must review and resolve each case.

### Account Deletion and Privacy

Findings:

- Delete-account flow exists.
- Soft-delete function is referenced.
- Push device cleanup is referenced.
- Delete-account confirmation copy exists.

Production gap:

- Legal/privacy copy needs final human approval.
- Data retention behavior should be verified with a real beta account.

Recommended next action:

Run one controlled deletion test with a beta account and verify profile/content visibility, auth state, push devices, and admin audit trail.

## Admin Scan

### Admin Dashboard

Findings:

- Admin is reachable locally at `/admin`.
- Admin doctor found expected markers.
- Admin sections include dashboard, case center, reports, safety, photo verification, users, beta invites, posts, stories, events, questions, services, master data, and ops status.
- Admin production readiness cards show blockers and next actions.

Production gap:

- Final admin build/smoke could not run in this sandbox because Next build hit `spawn EPERM`.

Recommended next action:

Run admin smoke/build in a normal terminal before launch.

### Admin User Management

Findings:

- User pagination/search exists.
- User details drawer loads related data across reports, services, events, questions, posts, and stories.
- Admin can inspect beta-related status.

Known limitation:

- Direct email/password changes are not available from admin.

Production implication:

This is acceptable for beta if support workflow is documented. It becomes a support limitation after public launch.

### Admin Moderation

Findings:

- Reports/case center exist.
- Audit and review guard migrations exist.
- Photo verification exists.
- Public content moderation appears represented across admin sections.

Production gap:

- Real moderation data is missing.
- Admin resolution workflow must be tested against real reports from the app.

Recommended next action:

Perform a moderation drill with real beta-generated content.

### Admin Launch Checklist

Findings:

- Launch checklist/runbook exists.
- Operator report exists.
- Admin shows next-action style launch guidance.

Production gap:

- The checklist points at the correct bottleneck, but the beta round is still empty.

Recommended next action:

Make the launch checklist operationally strict: no launch until all 10 tester rows are complete and admin-reviewed.

## App/Admin Connectivity Matrix

| Flow | App creates/updates | Admin can inspect/moderate | Production data exists | Status |
|---|---|---|---:|---|
| Profile/onboarding | Yes | Yes | Partial | Needs real users |
| Profile photos | Yes | Yes | Partial | Needs approvals |
| Swipes | Yes | Some readiness visibility | No | Needs activity |
| Matches | Yes | Some readiness visibility | No | Needs activity |
| Conversations/messages | Yes | Related visibility/moderation path | No | Needs activity |
| Posts | Yes | Yes | No | Needs activity |
| Comments | Yes | Yes | No | Needs activity |
| Stories | Yes | Yes | No | Needs activity |
| Questions/answers | Yes | Yes | No | Needs activity |
| Events/RSVPs | Yes | Yes | No | Needs activity |
| Services | Yes | Yes | No | Needs activity |
| Reports | Yes | Yes | Missing real drill | Needs moderation test |
| Notifications | App receives/records | Admin/readiness visibility | No | Needs triggers |
| Push devices | App registration path | Readiness visibility | No | Needs native token |
| Payments/premium | Partial/provider dependent | Limited | No | Needs external provider |

## Supabase and Data Layer

Findings:

- Active app/admin surfaces are Supabase-native.
- Migrations include launch-ready visibility gates.
- Migrations include write guards for user activity and content.
- Migrations include admin audit/review guards.
- Migrations include report evidence and target guards.
- Notification write boundary migration exists.
- Media storage policies distinguish public/private areas.
- Message media is private to conversation members.

Risks:

- A live Supabase data refresh could not be completed from this sandbox.
- Remote function verification was not fully proven by the newest local run.
- API/Prisma schema does not align with active Supabase snake_case schema.

Recommended next action:

Run one outside-sandbox Supabase verification pass that checks migrations, RPCs, functions, storage buckets, RLS policies, admin access, app access, and launch data counts.

## API/Prisma Track

Finding:

The `apps/api` Prisma/API track appears to use a different model naming/schema style than the active Supabase app/admin path.

Production implication:

This is not a blocker if the launch path is explicitly Supabase-native and the API is excluded from production gates. It is a blocker if `apps/api` is expected to be part of launch.

Recommended decision:

Either:

1. Mark `apps/api` as non-launch legacy/secondary in release docs and scripts.
2. Or migrate/map it properly to the active Supabase schema before launch.

## Configuration and Environment

Good:

- Rork/Expo `.env.example` is production-oriented.
- EAS config points at Supabase and requires auth.
- Production env docs exist.

Risk:

- Root `.env.example` and API `.env.example` still contain local/dev defaults such as local API URLs, preview checkout allowance, and relaxed auth settings.

Production implication:

This is a human-operator risk more than a runtime bug. Someone could copy the wrong file and deploy with unintended settings.

Recommended next action:

Make the active launch environment path unmistakable in launch docs and deployment checklist.

## Design and UX Scan

Strengths:

- Admin appears dense and operational rather than decorative.
- Admin exposes launch status and next actions.
- App has safety/report/block affordances in relevant places.
- Live mode avoids visible quick-demo drafting in at least the post creation path.
- Error copy exists across important live actions.

Risks:

- No automated accessibility/contrast test was found in the scan.
- A full mobile visual QA pass is still needed on real devices.
- Empty states must be reviewed with real beta data, because most production surfaces currently have little/no real content.

Recommended next action:

Run a visual QA pass on:

- iPhone small screen.
- iPhone large screen.
- Android small screen.
- Android large screen.
- Admin desktop.
- Admin narrow laptop.

Focus especially on onboarding, swipe cards, chat, media upload, report flow, admin tables, admin drawers, and launch checklist cards.

## Safety and Abuse Controls

Present controls:

- Report flow.
- Report categories.
- Report evidence media.
- Block/hide actions.
- Admin case/report sections.
- Photo verification.
- Safety content page.
- Content write guards.
- Notification boundary.
- Admin audit/review guards.

Still needed before public launch:

- Abuse drill with real beta data.
- Admin response SLA/process.
- Final policy copy review.
- Data retention/deletion verification.
- Escalation procedure for severe reports.
- Manual review path for profile photos and public content.

## Notifications and Push

Findings:

- Notification boundaries and activity notification concepts exist.
- App/admin readiness checks include notification and push expectations.

Production gap:

- Real notifications have not been triggered through live user behavior.
- No enabled push device is verified.

Recommended next action:

Use a real native build and real device:

1. Install app.
2. Sign in as beta user.
3. Register push token.
4. Trigger match/message/comment/activity notification.
5. Confirm notification delivery.
6. Confirm admin/readiness count updates.
7. Confirm device removal on logout/delete where applicable.

## Payments, Memberships, and Monetization

Findings:

- Membership/premium surfaces exist.
- Preview checkout behavior is intentionally not production payment.
- Service listing monetization may depend on external payment status.

Production gap:

- External payment provider and webhook reconciliation are not fully verified in this scan.

Recommended next action:

Do not enable paid flows publicly until provider setup, webhooks, refunds, disputes, admin reconciliation, and customer support flow are verified.

## Performance and Scale

Good:

- App APIs commonly use range/limit/order.
- Admin user pagination exists.
- Admin detail fetches are scoped by selected user.

Watch:

- Some admin/master-data and readiness checks use high limits such as 1000 or 10000, which is acceptable for launch but should be monitored as data grows.
- Admin dashboard should be checked with realistic data volume before public launch.

Recommended next action:

After the 10-account beta round, run admin with seeded-but-private load or anonymized test volume to verify table speed, drawer load time, and readiness calculations.

## Accessibility

Findings:

- Some accessibility labels and structured actions exist.
- No dedicated automated accessibility report was found.

Production gap:

- Manual screen-reader, keyboard/focus, contrast, and tap-target QA is still needed.

Recommended next action:

Add accessibility to the launch runbook as a required manual gate.

## Legal and Trust

Findings:

- Safety and settings surfaces exist.
- Delete-account flow exists.
- Admin-managed safety/content pages appear supported.

Production gap:

- Final legal review is still needed for privacy policy, terms, community guidelines, consent, deletion, retention, and moderation language.

Recommended next action:

Before launch, freeze the legal text and have it reviewed by the product owner/legal reviewer.

## Release Housekeeping

Findings:

- Local housekeeping check passed.
- Generated build directory protection is covered by `.gitignore` checks.
- Git inspection inside Node was blocked by sandbox `spawnSync ... EPERM`, so it should be rechecked normally.

Recommended next action:

Before commit/release:

1. Run housekeeping check outside sandbox.
2. Confirm generated build folders are ignored.
3. Confirm no private beta tracker with real emails is committed.
4. Confirm no secrets are committed.
5. Commit only intentional docs/code.

## Troubleshooting Findings

The most important troubleshooting finding is environmental:

`pnpm production:app-status` could not fully complete inside this Codex sandbox because child processes failed with `spawn EPERM`.

Affected areas:

- Supabase live data query.
- Next/admin build smoke.
- Some Git inspections through Node.

Interpretation:

This does not prove the product code is broken. It proves the current execution environment cannot complete every production check. A final verification must be done in a normal terminal or CI environment.

## Exact Real Data Still Needed

Minimum launch-test target:

- 10 real beta accounts.
- 10 explicit consents.
- 10 completed onboarding flows.
- 10 launch-ready profiles.
- 10 approved real profile photos.
- At least 30 real swipes.
- At least 10 real mutual matches.
- At least 10 conversations.
- At least 30 real messages.
- At least 5 real posts.
- At least 10 real comments.
- At least 5 real stories.
- At least 5 real questions.
- At least 10 real answers.
- At least 2 real events.
- At least 5 RSVPs.
- At least 2 real service listings.
- At least 2 service contact requests.
- At least 2 service reviews, if review policy allows during beta.
- At least 5 notification-triggering actions.
- At least 1 enabled push device.
- At least 5 moderation/admin review actions.

These must be created by real testers or internal QA accounts clearly understood as test accounts, not by fake public synthetic users pretending to be real people.

## Readiness Producer Matrix

| Gate | Can Codex create it alone? | Correct producer |
|---|---:|---|
| Real beta testers | No | Product owner imports/invites real testers |
| Consent | No | Each tester |
| Launch-ready profiles | Partly guide only | Testers through app, admin review |
| Approved photos | No | Testers upload, admin approves |
| Swipes/matches | Partly with test accounts, but should be real QA behavior | Testers |
| Conversations/messages | Partly with test accounts, but should be real QA behavior | Testers |
| Posts/stories/comments | Partly with test accounts, but should be real QA behavior | Testers |
| Questions/answers | Partly with test accounts, but should be real QA behavior | Testers |
| Events/RSVPs | Partly with test accounts, but should be real QA behavior | Testers |
| Services/contact/reviews | Partly, depends policy | Testers/admin |
| Notifications | No, needs real triggers | App activity plus backend |
| Push device | No | Native app on real device |
| Payment | No | External provider setup |
| Admin review | Yes after data exists | Admin/operator |

## Prioritized Production Plan

### Phase 1: Fix the launch data bottleneck

1. Replace placeholder/test emails in beta tracker.
2. Invite 10 real beta users.
3. Collect consent.
4. Complete onboarding.
5. Approve profile photos.
6. Refresh launch operator report.

Exit condition:

All 10 beta rows have real emails, consent, signup, onboarding, profile, and photo review.

### Phase 2: Create real app activity

1. Swipes.
2. Matches.
3. Messages.
4. Posts.
5. Comments.
6. Stories.
7. Questions.
8. Answers.
9. Events.
10. RSVPs.
11. Services.
12. Contacts.
13. Reviews.
14. Notifications.

Exit condition:

Production readiness report shows every required activity category as present.

### Phase 3: Admin and safety drill

1. Review all new profiles/photos/content.
2. Create controlled reports.
3. Resolve moderation cases.
4. Verify audit log.
5. Verify deleted/blocked/hidden behavior.

Exit condition:

Admin can inspect and resolve every beta-created object type.

### Phase 4: Native/push/payment

1. Install native build.
2. Register push device.
3. Trigger push.
4. Verify delivery.
5. Connect/verify payment provider if paid flows are enabled.
6. Keep paid flows disabled if provider is not production-ready.

Exit condition:

Push and payment decisions are explicit and verified.

### Phase 5: Final outside-sandbox gate

Run all production checks in a normal terminal or CI, including:

- local preflight
- script integrity
- implementation integrity
- data readiness
- admin smoke/build
- app status
- synthetic deploy strict check
- housekeeping check

Exit condition:

All launch gates pass without sandbox-only `spawn EPERM` failures.

## Do Not Do

Do not fill production with synthetic users pretending to be real people.

Do not launch public dating activity with fake matches, fake messages, fake stories, fake posts, or fake reviews that users can mistake as real community activity.

Do not enable paid flows until external payment/provider setup is verified.

Do not treat the old API/Prisma path as launch-ready unless it is explicitly brought into alignment with the active Supabase schema.

Do not launch from this sandbox-only verification result; run the final gate outside sandbox.

## Final Production Readiness Decision

Status: not ready for public production launch.

Ready for: controlled real beta launch preparation.

Next best action:

Start the 10-account real launch-test round. The first operational task is to replace placeholder beta emails with real tester emails, collect consent, and push those testers through onboarding, photo approval, app activity, and admin review.

After that, run the full production status checks outside the Codex sandbox and only launch if the real data readiness report and admin/app gates are green.
