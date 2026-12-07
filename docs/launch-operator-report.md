# KurdLove Launch Operator Report

Generated: 2026-09-04T19:03:21.619Z

This report is safe to share inside the project repo: it does not print tester email addresses or invite codes.
It is an action guide only; it does not create users, activity, or database rows.
Beta status source: Linked Supabase.

## Immediate Next Action

- Replace alias-only intake with 9 additional consenting adult tester contact(s).
- Command: `pnpm beta:intake-check -- --intake docs/beta-tester-intake.csv`

## Synthetic Photo Pool

- Pool: combined realistic + coherent hosted pool
- Local pool images: 280
- Local pool size: 6.26 MB
- Manifest rows: 280
- Assignment capacity: 68000/27600
- Hosted base URL: https://kurdlove-synthetic-photo-pool.autoviken.chatgpt.site/synthetic-pool-realistic-pilot, https://kurdlove-synthetic-photo-pool.autoviken.chatgpt.site/synthetic-pool-coherent-30
- Local package status: ready
- Next action: Verify Supabase photo pool status after assignment/sync.
- Command: `pnpm synthetic:photo-pool:status -- --photos-per-profile 4`
- Cleanup check after finalize: `pnpm synthetic:photo-pool:cleanup-legacy-storage`

## Beta Round

- Source: linked Supabase beta_launch_status
- Invite rows: 10/10
- Accepted accounts: 10/10
- Launch-ready profiles: 2/10
- Profiles with approved photo: 2/10
- Assigned activity complete: 2/10
- Human sessions verified: 0/10

## Local Tracker Snapshot

This file is operational history only and is not used as the current production truth.
- Tracker file: docs/beta-launch-tracker.csv
- Tester rows: 10/10
- Consent confirmed: 10/10
- Invites sent: 10/10
- Signups: 10/10
- Onboarding done: 2/10
- Photos uploaded: 0/10
- Photos approved: 2/10
- Assigned actions done: 2/10
- Admin review done: 0/10

## Private Tester Intake

- Intake file: docs/beta-tester-intake.csv
- Intake rows: 10/10
- Valid email rows: 10/10
- Unique receiving mailboxes: 1/10
- Consent confirmed: 10/10

## Beta Tester Next Actions

| Tester | Role | Next action |
| --- | --- | --- |
| QA-01 | Dating flow A | Record audited human test session in admin |
| QA-02 | Dating flow B | Record audited human test session in admin |
| QA-03 | Community author | Complete onboarding and make profile launch-ready |
| QA-04 | Community responder | Complete onboarding and make profile launch-ready |
| QA-05 | Q&A author | Complete onboarding and make profile launch-ready |
| QA-06 | Event organizer | Complete onboarding and make profile launch-ready |
| QA-07 | Event attendee | Complete onboarding and make profile launch-ready |
| QA-08 | Service provider | Complete onboarding and make profile launch-ready |
| QA-09 | Service customer | Complete onboarding and make profile launch-ready |
| QA-10 | Native push and safety QA | Complete onboarding and make profile launch-ready |

## Production Data Blockers

Source: `docs/latest-launch-data-report.md`

Total blockers: 24

### Real users

| Area | Current | Minimum | Next action |
| --- | ---: | ---: | --- |
| `real_active_profiles` | 2 | 10 | Create and complete more launch-ready real user profiles. |
| `real_profiles_with_current_legal_consents` | 2 | 10 | Have at least 10 real launch users accept every current legal policy version. |
| `real_profile_photos_approved` | 2 | 10 | Approve at least one real profile photo for each launch-ready profile. |
| `human_verified_beta_sessions` | 0 | 10 | Have 10 consenting adults complete assigned tests on their own devices, then record device, build, and evidence in admin. |

### Dating and chat

| Area | Current | Minimum | Next action |
| --- | ---: | ---: | --- |
| `dating_actions` | 0 | 1 | Have real users perform swipes/likes/passes through the app. |
| `active_matches` | 0 | 1 | Create at least one real mutual match. |
| `conversations` | 0 | 1 | Create at least one real conversation. |
| `messages` | 0 | 1 | Send at least one real message. |
| `pending_message_requests` | 0 | 1 | Create at least one real pending message request. |

### Community

| Area | Current | Minimum | Next action |
| --- | ---: | ---: | --- |
| `approved_posts` | 3 | 5 | Publish more real feed posts. |
| `approved_post_comments` | 0 | 1 | Add real comments on posts. |
| `post_reactions` | 0 | 1 | Add real post reactions. |
| `active_stories` | 0 | 1 | Add a real story that has not expired. |
| `approved_questions` | 0 | 1 | Publish at least one real question. |
| `approved_answers` | 0 | 1 | Publish at least one real answer. |

### Events and services

| Area | Current | Minimum | Next action |
| --- | ---: | ---: | --- |
| `upcoming_events` | 0 | 1 | Publish at least one real upcoming event. |
| `event_rsvps` | 0 | 1 | Add at least one real event RSVP. |
| `approved_service_providers` | 0 | 1 | Approve at least one real service provider. |
| `approved_services` | 0 | 1 | Publish at least one real service. |
| `live_service_listings` | 0 | 1 | Activate at least one real service listing. |
| `service_contacts` | 0 | 1 | Create at least one real service contact request. |
| `approved_service_reviews` | 0 | 1 | Add at least one real service review. |

### Native and notifications

| Area | Current | Minimum | Next action |
| --- | ---: | ---: | --- |
| `notifications` | 0 | 1 | Trigger at least one real notification event. |
| `enabled_push_devices` | 0 | 1 | Register at least one native push device. |
