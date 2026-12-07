# Production Data Readiness Scan

Last scan: 2026-07-10

Linked Supabase project: `wufxbhlxtocleksbvvho`

Repeatable check: `pnpm supabase:data-readiness-check`

Supabase-native app/admin launch gate: `pnpm production:check`

Detailed Supabase-native app/admin launch status: `pnpm production:app-status`

Focused active app/admin build gate: `pnpm app:check`

Supabase live app surface check: `pnpm supabase:live-surface-check`

Real activity notification trigger check: `pnpm supabase:activity-notifications-check`

Full monorepo status, including the separate Prisma API and legacy mobile tracks: `pnpm production:status`

## Latest Production Gate Result

Latest run on 2026-07-10: `pnpm production:app-status`

Technical gates are passing for the active Supabase-native app/admin launch path:

- Frontend production env
- Frontend live data path
- Supabase production architecture
- Supabase live app surface
- Supabase real activity notifications
- Admin release gate
- Active app/admin build and integrity

Latest hardening from this scan:

- Server-side account deletion now rejects synthetic profiles, is idempotent for already-deleted profiles, immediately closes profile visibility, disables active push devices, and requests global Supabase Auth session revocation.
- The account-deletion guard is covered by `pnpm implementation:check` so future edits cannot silently drop the synthetic-profile, visibility, idempotency, push-device, or session-revoke behavior.
- The admin smoke test now locks the full smoke run, not only the Next build command, so parallel production checks do not delete or reuse the same temporary admin build/port at the same time.
- Synthetic generation, synthetic photo upload, and synthetic create/import Edge Functions no longer contain dormant creation/upload code. In production they only return disabled responses, except the existing-batch hide path, which remains available for cleanup.
- The synthetic deploy readiness check now fails if generator, storage upload, create-hidden, dry-run, or auth-user creation code is reintroduced into those production Edge Functions.
- The hardened synthetic Edge Functions were deployed to the linked Supabase project `wufxbhlxtocleksbvvho`, and `pnpm synthetic:deploy-check:strict` passed after deploy.
- `admin-upsert-master-data` is now registered in `supabase/config.toml`, and the architecture check now automatically fails if the active app/admin invokes a Supabase Edge Function that is missing from config or from `supabase/functions`.
- The disabled legacy onboarding function, hardened account deletion function, and active admin/moderation Edge Functions were redeployed to the linked Supabase project so live uses the same active-real-admin gate and disabled legacy paths as the repo.
- Live premium access and swipe limits now use real `memberships` rows only. Legacy/local `currentUser.premium` can still support local mode, but it no longer unlocks premium profile visibility or paid dating limits in the Supabase production path.
- Feature-gate copy now matches launch reality: story uploads remain image-only while `story_video_uploads` is disabled, service profiles stay `pending_payment` unless a real payment provider activates the listing, and the notification test is labeled as a local push preview instead of production push delivery.
- Settings detail copy is now driven by admin-managed `app_content_blocks` areas such as `settings-help`, `settings-privacy`, `settings-terms`, `settings-guidelines`, and `settings-legal`; existing local copy remains only as a non-live fallback.
- Dating gender filters now round-trip `Everyone` and `Non-binary` correctly. Supabase stores no gender filter as an empty `gender_preferences` array, and the app now reads that back as `Everyone` instead of incorrectly showing `Women`; `Non-binary` now persists as `non-binary`.
- Settings policy/help content blocks are now populated in production through `202607100040_settings_policy_content_blocks.sql`. The linked Supabase project has active content areas for `settings-help`, `settings-guidelines`, `settings-privacy`, `settings-terms`, and `settings-legal`, and admin can edit those blocks from master data.
- Admin live preview now uses a stable `.next-admin-live` build directory for `pnpm admin:dev`, so the port 3000 admin server cannot point at smoke-test assets or an incomplete default `.next` directory. `pnpm admin:status`, `pnpm admin:release-check`, and `pnpm app:check` pass with the live admin CSS markers present.

The only blocked gate is `supabase production data readiness`. The blocker is missing real production data/activity, not demo data, mock data, or a broken admin/app build.

Do not solve this with synthetic public activity. Synthetic profiles are hidden and production synthetic creation paths are disabled. Launch readiness must be satisfied by real accounts, real approved content, real native devices, and real user actions.

## Exact Real Data Still Needed

Minimum missing rows from the latest production gate:

| Production requirement | Current | Minimum |
| --- | ---: | ---: |
| Launch-ready real active profiles | 1 | 10 |
| Approved photos on launch-ready real profiles | 3 | 10 |
| Dating actions / swipes | 0 | 1 |
| Active mutual matches | 0 | 1 |
| Conversations | 0 | 1 |
| Messages | 0 | 1 |
| Pending message requests | 0 | 1 |
| Approved feed posts | 0 | 5 |
| Approved post comments | 0 | 1 |
| Post reactions | 0 | 1 |
| Active unexpired stories | 0 | 1 |
| Approved questions | 0 | 1 |
| Approved answers | 0 | 1 |
| Upcoming approved events | 0 | 1 |
| Event RSVPs | 0 | 1 |
| Approved service providers | 0 | 1 |
| Approved services | 0 | 1 |
| Active service listings | 0 | 1 |
| Service contact requests | 0 | 1 |
| Approved service reviews | 0 | 1 |
| Notifications | 0 | 1 |
| Enabled native push devices | 0 | 1 |

External provider work still needed if paid launch features are in scope:

- Configure a real payment provider for paid memberships and service listing activation.
- Wire provider checkout/webhook confirmation before enabling paid plans or paid listing promotion.
- Register at least one real native push device before enabling push delivery.

## Current Production Data

The active app/admin production path uses the Supabase schema with snake_case tables such as `profiles`, `posts`, `messages`, and `service_providers`.

Current counts from the linked production database:

| Area | Production count |
| --- | ---: |
| Launch-ready real active profiles | 1 |
| Real incomplete profiles | 2 |
| Real approved profile photos on launch-ready profiles | 3 |
| Hidden synthetic profiles | 6,900 |
| Public synthetic profile leaks | 0 |
| Dating actions | 0 |
| Active matches | 0 |
| Conversations | 0 |
| Messages | 0 |
| Pending message requests | 0 |
| Approved posts | 0 |
| Approved post comments | 0 |
| Post reactions | 0 |
| Active approved stories | 0 |
| Approved questions | 0 |
| Approved answers | 0 |
| Upcoming approved events | 0 |
| Event RSVPs | 0 |
| Approved services | 0 |
| Approved service providers | 0 |
| Live service listings | 0 |
| Live listing payment/provider guard problems | 0 |
| Service contacts | 0 |
| Approved service reviews | 0 |
| Paid memberships | 0 |
| Paid membership profile problems | 0 |
| Premium visibility without paid membership | 0 |
| Open payment transactions | 0 |
| Open payment profile problems | 0 |
| Notifications | 0 |
| Notification entity/link problems | 0 |
| Active media owner/link problems | 0 |
| Active post media link problems | 0 |
| Active message attachment link problems | 0 |
| Service gallery link problems | 0 |
| Active privacy edge problems | 0 |
| Unsafe unavailable-profile settings | 0 |
| Unavailable-profile account detail rows | 0 |
| Story view link problems | 0 |
| Answer reaction link problems | 0 |
| Message read receipt link problems | 0 |
| Saved items | 0 |
| Orphan saved items | 0 |
| Pending reports | 0 |
| Orphan pending reports | 0 |
| Pending reports with invalid evidence media | 0 |
| Pending moderation queue items | 0 |
| Orphan pending moderation queue items | 0 |
| Enabled push devices | 0 |
| Push devices for unavailable profiles | 0 |
| Service categories | 5 |
| Active profile option groups | 28 |
| Active profile options | 173 |
| Active service category options | 5 |
| Active event categories | 5 |
| Active question categories | 5 |
| Active report categories | 7 |
| Active safety content pages | 3 |
| Active membership plans | 1 |
| Active preview/demo membership plans | 0 |
| Active paid plans without live provider metadata | 0 |
| Unsafe feature flags enabled | 0 |
| Active app content blocks | 9 |
| Active settings policy/help content areas | 5 |
| Active admin sessions | 0 |
| Admin session/admin actor problems | 0 |
| Review/moderation actor problems | 0 |
| Pending profile photo reviews | 0 |
| Orphan pending profile photo reviews | 0 |
| Invalid admin role permissions | 0 |
| Admin actions | 1,414 |

## Synthetic Data Status

Synthetic creation/import/upload functions are disabled in production and return `410` for creation paths.

Existing synthetic profiles were cleaned so they are not public:

- `profiles.status = hidden`
- `profiles.profile_visibility = none`
- `user_settings.profile_visibility = none`

No synthetic rows were deleted in this pass.

## Real Data Needed Before Launch

The app needs real production activity in these areas:

- More real active user profiles with completed onboarding and approved profile photos.
- Real swipe activity in `dating_actions`.
- Real matches in `matches`.
- Real conversations and messages.
- Real feed posts, comments, and reactions.
- Real stories that are still inside their expiry window.
- Real questions and answers.
- Real upcoming events and RSVPs.
- Real service providers, services, live listings, contact requests, and reviews.
- Real notification events generated by user actions.
- Real push device registrations from native app installs.
- Real payment provider/listing flow if paid listings or premium plans are part of launch. Active paid service listings now require a succeeded provider-owner payment.

## API Schema Compatibility

The linked Supabase production database uses the app/admin snake_case schema.

`apps/api/prisma/schema.prisma` currently expects a different Prisma schema with PascalCase table names such as `User`, `Profile`, `Message`, and `ServiceProvider`.

The active Expo app is configured with `EXPO_PUBLIC_AUTH_PROVIDER=supabase`, so the launch path is Supabase-native. Feed comments, post likes, and comment likes now use Supabase directly in that mode.

`pnpm supabase:live-surface-check` now verifies the active app live surface across auth, profiles, feed, stories, messages, dating actions, saved items, events, questions, services, notifications, settings, reports, push devices, and membership boundaries. It currently checks 75 production app functions and is included in `pnpm production:app-status` and the root `pnpm check`.

The live profile surface now uses the same launch-ready public profile standard as the admin readiness panel and data gate: profiles must be active, completed, not deleted, and have a completion score of at least 70 before they appear in live profile lists, direct public profile fetches, social summaries, match previews, conversations, or message request previews. Public profile photos are filtered to approved photos only.

Public content surfaces now use the same owner/reviewer/organizer standard. Live feed posts, direct post fetches, post comments, stories, direct story fetches, questions, direct question fetches, question answers, events, direct event fetches, and service reviews are hidden if their author, reviewer, or organizer is no longer launch-ready. Public answers and service reviews are restricted to approved rows. This prevents incomplete, hidden, deleted, suspended, or synthetic profiles from leaking through community, event, and service content even when the parent content row is still present.

Direct deep links now match list visibility. Direct post fetches require approved posts, direct stories require approved and unexpired stories with non-deleted media, direct public questions/events require approved rows, and direct service-provider fetches require approved active listings with launch-ready real owners. Newly created live questions and events can still open for their own author/organizer while they are pending review, but those pending rows are not publicly available by ID.

Live report target validation now includes stories. Reporting a live story validates the same approved, unexpired, launch-ready story surface before accepting the target, so story reports are not treated as missing just because local story cache is unavailable.

The app detail and shared-context surfaces are now aligned with the Supabase-native launch path. Post detail, question detail, event detail, public profile detail, report target validation, chat shared service/profile/event context, and hidden-post summaries treat Supabase as a valid live backend even when no Prisma API URL is configured. The social matches list also uses real Supabase `matches` rows in live mode instead of local compatibility fallback profiles.

Live UI filtering now respects the boundary between Supabase-validated rows and local cache. Inbox conversations, message requests, request badges, chat recipient/shared-profile resolution, notifications, stories, comments, search results, liked posts, and question views no longer require the related profile to also exist in local app state after Supabase has returned launch-ready live data. Hidden/blocked profile preferences still apply in the live surfaces that use those preferences, while local mode keeps local public-profile checks.

Identity-bound live actions now use the authenticated Supabase user as the owner instead of trusting a `userId` passed from the screen. This covers membership lookup, user preferences, hidden posts, conversations, matches, message requests, notifications, comments, likes, saved items, dating actions, push device removal, own event/service lists, and owner-scoped deletes for posts, stories, events, questions, answers, service profiles, and service reviews while keeping the existing screen APIs compatible.

Live self-interaction guards now block impossible or misleading actions in the app layer before they reach Supabase. Users cannot follow, connect with, message, swipe on, contact, or review their own profile/service in live mode.

Live access activation is now separated from data-source mode selection. The app only marks a live session as active after login, signup, Google auth, or stored-session validation returns a real authenticated user, so a mode switch alone cannot bypass the production auth gate.

Real activity notification triggers are now part of the linked Supabase production schema. New real rows can create in-app notifications for follows, connections, post comments, post likes, comment likes, story likes, message requests, messages, matches, answers, event RSVPs, service contacts, and service reviews. Message and match notifications use distinct `message` and `match` types so app filters and routing can send them to chat correctly. The triggers and frontend type handling are covered by `pnpm supabase:activity-notifications-check` and are included in `pnpm production:app-status` and the root `pnpm check`.

Real activity notifications are gated to active, non-synthetic recipients. `pnpm supabase:data-readiness-check` also fails if notifications point to unavailable profiles, posts, questions, events, or service providers, or if enabled push devices belong to hidden, deleted, or synthetic profiles.

The linked Supabase schema also hides dependent notifications and disables push devices when their profile, post, question, event, or service provider becomes unavailable. The readiness check runs its SQL through a temporary file so the Windows command-line length limit does not break the production gate as the scan grows.

Profile relationship cleanup is now part of the linked Supabase schema. When a profile is deleted, hidden, or marked synthetic, active follows, connections, dating actions, matches, conversations, messages, pending message requests, service contacts, and active service reviews tied to that profile are removed from the active production surface. The readiness check fails if any of those active relationship rows still involve unavailable profiles.

Public content cleanup is now part of the linked Supabase schema. When a profile is deleted, hidden, or marked synthetic, its active public posts, comments, reactions, stories, questions, answers, events, RSVPs, service providers, services, offerings, listings, provider-side contacts, and provider-side reviews are removed from the active production surface. The readiness check fails if public content, engagement rows, event rows, or service rows still point to unavailable profiles or unavailable parent content.

Saved item and moderation target cleanup is now part of the linked Supabase schema. Saved items must belong to active real profiles and point to active visible profiles, posts, questions, events, or service targets. Pending reports and pending content moderation queue items must point to active visible moderation targets; otherwise they are hidden out of the active queue while admin history remains available. New saved items and pending reports are also blocked at insert/update time if they target unavailable content.

Report evidence and target guards are now part of the linked Supabase schema. Pending report evidence media must be owned by the reporting profile, stored in the report media bucket, and remain pending or approved. The app can now attach up to three real evidence photos to a report, reports a conversation with the real conversation id instead of the other user's profile id, looks up message reports inside the real conversation, and the moderation function accepts both `comment` and `post_comment` report targets. The admin report queue now shows evidence counts, renders private `reports-media` evidence through signed preview URLs, loads parent context for comments, answers, service reviews, messages, and conversations, and can open supported report targets directly from the report detail drawer.

User activity write guards are now part of the linked Supabase schema. New active dating actions, follows, connections, message requests, matches, conversation members, messages, post comments, post reactions, comment reactions, story reactions, event RSVPs, service contacts, and service reviews are rejected if the actor, recipient, or target content is unavailable. This keeps hidden, deleted, and synthetic profiles from creating fresh active activity rows after cleanup has run.

Content write guards are now part of the linked Supabase schema. New active media assets, profile photos, verification submissions, posts, post media, stories, questions, answers, events, service providers, services, service offerings, service listings, and service gallery rows are rejected if their owner, author, organizer, provider, parent content, or media target is unavailable. This prevents hidden, deleted, and synthetic profiles from creating fresh public or reviewable content after cleanup has run.

Media visibility cleanup is now part of the linked Supabase schema. When a profile becomes unavailable, active profile photos, verification rows, post media, service gallery rows, and media assets tied to that profile are removed from active surfaces. The readiness check also fails if media rows point to unavailable owners, unavailable parent content, or unavailable media assets.

Privacy edge cleanup is now part of the linked Supabase schema. Active blocks, profile hides, and post hides are removed from active surfaces if they involve unavailable profiles or unavailable posts. New active privacy edges are also rejected if the profile or post target is not available.

Billing and membership cleanup is now part of the linked Supabase schema. Paid membership state is reset when a profile becomes hidden, deleted, or synthetic. Open payment transactions tied to unavailable or missing profiles are cancelled, while completed payment rows remain as history. Active service listings now require a succeeded payment from the provider owner, and pending/active listing payment links are rejected if they point to the wrong or unavailable payer.

Secondary activity and account-state cleanup is now part of the linked Supabase schema. Suspended profiles are treated as unavailable for cleanup. Unavailable profiles are forced to private/offline settings and lose discovery/onboarding detail rows. Story views, answer reactions, message read receipts, and active message attachments are removed or blocked when they point to unavailable users, hidden content, unavailable conversations, or unavailable media assets.

Master-data release guards are now part of the linked Supabase schema. Active profile options must belong to active option groups, report categories must use valid severities, active safety/app content needs real body copy, and preview/demo/test/sample/fake membership plans cannot be active. The seeded `premium-preview` membership plan is inactive in production; only the free plan remains active until a real live payment provider is configured. Payment, push delivery, and story video feature flags cannot be enabled unless their metadata explicitly marks them production-ready.

Feature-gated app surfaces now avoid promising inactive launch capabilities. The shared image picker stays image-only, story-video remains disabled by the admin feature flag, service provider creation saves a pending provider/listing until real payment confirmation exists, and the notification settings screen labels device-only testing as a local push preview. `pnpm implementation:check` covers the story photo-only and local push-preview wording so those launch decisions do not regress quietly.

Settings detail pages now also read admin-managed `app_content_blocks` in live mode. Each section maps to `settings-${sectionKey}`, so admin can publish live help, guidelines, privacy, terms, legal, safety, dating, display, language, location, data, and notification copy without a mobile release. If a section has no active blocks yet, the app keeps the existing local fallback copy.

Dating filter preferences now include real `Everyone` and `Non-binary` options in both Swipe Filters and Settings Detail. This matches the Supabase schema where an empty `dating_preferences.gender_preferences` array means no gender filter and `non-binary` is a supported profile gender. The app no longer converts an empty array back to `Women`, and non-binary users default to open discovery instead of a forced binary preference.

Admin audit and review guards are now part of the linked Supabase schema. Active admin sessions must belong to active non-synthetic admin or super-admin profiles. New admin actions and moderation timeline rows must use active real admin actors, while old rows from unavailable admins are anonymized instead of deleted. Report resolutions, content moderation reviews, profile photo reviews, profile photo rows, and verification review rows cannot keep unavailable reviewer IDs. Pending profile photo review rows are hidden if the target photo or profile is no longer available.

The admin Real Data Readiness panel now mirrors the Supabase production data gate instead of showing a smaller dashboard-only sample. It includes launch-ready real profiles and approved photos on those profiles, dating activity, matches, conversations, messages, pending message requests, feed activity, stories, questions, events, active service listings, service contacts, notifications, push devices, active master data, safety/app content, memberships, and admin audit rows. A launch-ready profile must be active, real, completed, and have a completion score of at least 70. Missing or unverifiable items include a direct action to the relevant admin section and are grouped into production work categories such as real users, dating/chat, community content, events/services, configuration, and native/audit. This keeps the admin view aligned with `pnpm supabase:data-readiness-check`.

The admin dashboard now keeps empty live distributions visibly empty instead of substituting data from another category. For example, an empty payment-status chart no longer falls back to report status, so admin review cannot mistake unrelated live rows for payment activity.

The latest production hardening migrations are now pushed to the linked Supabase database through `202607100038_premium_visibility_membership_guard.sql`. The final push initially exposed a saved-items schema mismatch in the activity immutability migration; `saved_items` uses `item_type` and `item_id`, not `target_type` and `target_id`, and the migration was corrected before the remaining database rules were applied. A final dry-run reports that the remote database is up to date.

Premium-only profile visibility is now protected in both the app and database. The live app only lets users select premium profile visibility when they have an active paid membership, settings writes sync `user_settings.profile_visibility` back to `profiles.profile_visibility`, and Supabase rejects or cleans premium visibility for profiles without an active `premium` or `gold` membership. The production data gate now fails if any profile or user setting keeps premium visibility without a paid membership; the current linked production count is `0`.

Admin was restarted after the database push and now verifies cleanly at `http://127.0.0.1:3000/admin`. `pnpm app:check` passes, `pnpm admin:status` passes, and `pnpm production:app-status` now blocks only on real production data/usage, not on code, build, admin isolation, Supabase architecture, live app surface, or notification wiring.

Additional live-product scan fixes were applied after the production gates went green. Live account deletion no longer promises or permits a local deletion-request fallback; if the connected account service cannot delete the account, the account remains active and the user sees an error. Live post deletion now asks for confirmation before deleting from Supabase and no longer references a legacy feed API in error copy. The own-events and own-services screens also use backend-neutral connection copy instead of telling users to wait for an events/service API. The create-post Quick Draft autofill is hidden and guarded in live mode so production feed posts must be written by the user rather than filled with generic text. These behaviors are now covered by `pnpm implementation:check`.

The next scan pass tightened live conversation and admin status copy. Live dating chats no longer show generic quick replies or the canned gift-message inserter, so real message counts must come from user-written messages. Live service chats keep practical service question prompts because those support transactional provider contact rather than dating activity inflation. The admin synthetic readiness panel no longer claims the paginated migration still needs to be pushed; if paginated search fails it now clearly labels the full readiness RPC as a fallback. These guards are also covered by `pnpm implementation:check`, and admin was restarted so `http://127.0.0.1:3000/admin` is serving the latest build.

The latest scan pass closed two destructive-action gaps in the owner's production surfaces. Removing an owned event or service profile now requires an explicit confirmation before the app deletes the live Supabase row, matching the safer post/story/question patterns already used elsewhere. `pnpm implementation:check` now guards these confirmations so event and service removals cannot silently regress back to one-tap live deletion.

The follow-up scan closed two more live-product gaps. Post comments and service feedback now require explicit confirmation before live deletion, so user-generated content is not removed by a stray tap. Live saved-items now drop unresolved rows whose target no longer resolves through the launch-ready public surface, preventing old or hidden saved targets from rendering as empty live items in the profile saved list. Both behaviors are covered by `pnpm implementation:check`.

The next admin/app connection pass found that Q&A, event, and service categories were still partly hardcoded in the mobile app while admin already manages `question_categories`, `event_categories`, and `service_category_options` as production master data. The live question list, create-question screen, live event list, create-event screen, service discovery, and create-service-profile screen now read active categories from Supabase in production mode, with the old static lists kept only as local/API fallbacks and icon fallbacks. Service categories now read `service_category_options` first and fall back to the base `service_categories` table only if the admin-managed option table is empty. This means admin category edits can drive the real app surface instead of becoming disconnected configuration.

The follow-up master-data scan connected report reasons to admin-managed `report_categories`. The live report screen now reads active report categories from Supabase, shows those labels as the selectable reasons, and sends the selected category slug and severity into new Supabase reports. The old static report reasons remain only as local/API fallback data when live master data is unavailable.

The same pass connected Safety Center guidance to admin-managed `safety_content_pages`. The safety screen now renders active Supabase safety content in live mode, with local fallback copy only for non-live/local runs. Admin safety copy edits now reach the app instead of staying dashboard-only.

The latest message/privacy scan separated private read state from public read receipts. Opening a live conversation now marks incoming messages as read through `message_read_receipts`, and the live conversation list calculates unread counts from the current user's own receipts instead of the legacy `messages.read_at` field. Sender-side "read" state is still limited by the recipient's `read_receipts` privacy setting through Supabase RLS, so clearing your unread badge does not force a public seen receipt.

Premium plan display now follows admin-managed `membership_plans`. The Premium screen reads active plans from Supabase, uses admin price/copy when a real paid plan is active, and shows a clear "No paid plans active" state instead of hardcoded Premium/Gold prices when production only has the free plan. Checkout stays disabled until both an active paid plan and a live payment provider are configured.

Welcome/product function copy now follows admin-managed `app_content_blocks` for the `welcome` area. The app reads active Supabase content blocks for the Dating, Services, Events, and Safety cards while keeping local image/icon mapping as presentation assets. Admin content-block edits now reach the public welcome surface.

Onboarding and edit-profile option lists now read admin-managed `profile_option_groups` and `profile_options` for occupation, education, dialect, tribe, languages, Kurdish culture lists, dating intent/status, body type, religion, children preference, love language, green flags, dealbreakers, and interest groups. Enum-backed fields keep storing enum values, while list/free-text profile traits keep storing user-facing labels so existing profile display remains readable. Region, hometown, and height keep their local specialist lists for now because they have separate search/normalization behavior.

Before the API can be a production dependency, choose one path:

- Map Prisma models and fields to the existing Supabase schema with `@@map` and `@map`, then run the API production gates.
- Or keep the active production app/admin path Supabase-native and treat the Prisma API as a separate future migration, not a launch blocker for the current mobile/admin product.

## Remaining Secret/Env Blocker

`apps/api/.env` is still not production-aligned:

- `SUPABASE_URL`, `DATABASE_URL`, and `DIRECT_URL` point to `cfkcbwbhsydujpakewep`, not `wufxbhlxtocleksbvvho`.
- `SUPABASE_SERVICE_ROLE_KEY` is empty.

Do not expose service role keys in frontend or Expo public environment variables.
