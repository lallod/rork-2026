# KurdLove Launch Data Report

Generated: 2026-09-04T19:03:05.938Z

This report is generated from the configured Supabase production data readiness check.
It is only an action list; it does not create demo data, fake users, or synthetic public activity.

Status: BLOCKED by 24 real-data requirement(s).

## Real users

| Area | Current | Minimum | Next action |
| --- | ---: | ---: | --- |
| `real_active_profiles` | 2 | 10 | Create and complete more launch-ready real user profiles. |
| `real_profiles_with_current_legal_consents` | 2 | 10 | Have at least 10 real launch users accept every current legal policy version. |
| `real_profile_photos_approved` | 2 | 10 | Approve at least one real profile photo for each launch-ready profile. |
| `human_verified_beta_sessions` | 0 | 10 | Have 10 consenting adults complete assigned tests on their own devices, then record device, build, and evidence in admin. |

## Dating and chat

| Area | Current | Minimum | Next action |
| --- | ---: | ---: | --- |
| `dating_actions` | 0 | 1 | Have real users perform swipes/likes/passes through the app. |
| `active_matches` | 0 | 1 | Create at least one real mutual match. |
| `conversations` | 0 | 1 | Create at least one real conversation. |
| `messages` | 0 | 1 | Send at least one real message. |
| `pending_message_requests` | 0 | 1 | Create at least one real pending message request. |

## Community

| Area | Current | Minimum | Next action |
| --- | ---: | ---: | --- |
| `approved_posts` | 3 | 5 | Publish more real feed posts. |
| `approved_post_comments` | 0 | 1 | Add real comments on posts. |
| `post_reactions` | 0 | 1 | Add real post reactions. |
| `active_stories` | 0 | 1 | Add a real story that has not expired. |
| `approved_questions` | 0 | 1 | Publish at least one real question. |
| `approved_answers` | 0 | 1 | Publish at least one real answer. |

## Events and services

| Area | Current | Minimum | Next action |
| --- | ---: | ---: | --- |
| `upcoming_events` | 0 | 1 | Publish at least one real upcoming event. |
| `event_rsvps` | 0 | 1 | Add at least one real event RSVP. |
| `approved_service_providers` | 0 | 1 | Approve at least one real service provider. |
| `approved_services` | 0 | 1 | Publish at least one real service. |
| `live_service_listings` | 0 | 1 | Activate at least one real service listing. |
| `service_contacts` | 0 | 1 | Create at least one real service contact request. |
| `approved_service_reviews` | 0 | 1 | Add at least one real service review. |

## Native and notifications

| Area | Current | Minimum | Next action |
| --- | ---: | ---: | --- |
| `notifications` | 0 | 1 | Trigger at least one real notification event. |
| `enabled_push_devices` | 0 | 1 | Register at least one native push device. |

## Passed Launch Requirements

| Area | Current | Minimum |
| --- | ---: | ---: |
| `service_categories` | 5 | 1 |
| `active_profile_option_groups` | 25 | 10 |
| `active_profile_options` | 262 | 50 |
| `active_service_category_options` | 5 | 1 |
| `active_event_categories` | 5 | 1 |
| `active_question_categories` | 5 | 1 |
| `active_report_categories` | 7 | 1 |
| `active_safety_content_pages` | 3 | 1 |
| `active_membership_plans` | 1 | 1 |
| `active_app_content_blocks` | 9 | 1 |
| `active_settings_policy_content_blocks` | 5 | 5 |
| `admin_actions` | 82 | 1 |

## Data Integrity

94 of 94 zero-tolerance integrity checks pass. Any failure is listed above as a blocker.

## Recommended Next Step

Open admin Real Tester Round and clear `real_active_profiles` first (2/10). Create and complete more launch-ready real user profiles.
Then regenerate this report and continue with the next remaining blocker.
