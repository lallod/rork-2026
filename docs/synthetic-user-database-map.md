# Synthetic User Database Map

This document defines the database rows a synthetic KurdLove user must map to.
Synthetic users are not a separate demo model. They use the same tables as real users plus admin-only synthetic metadata.

## Required For Hidden Synthetic User Creation

The admin Edge Function `admin-create-synthetic-users` creates these rows.
The default automatic Edge Function `admin-generate-curated-synthetic-users` generates candidate data and Storage-backed PNG avatars first, then delegates final insertion to `admin-create-synthetic-users`.

| JSON group | Supabase target | Notes |
| --- | --- | --- |
| `profile` | `auth.users` | Created with a random password and `email_confirm: true`. |
| `profile` | `profiles` | Created with `status = hidden`, `role = member`, and synthetic admin metadata. |
| `location` | `user_locations` | Requires city, country, latitude, longitude. Coordinates are used for distance logic, not public display. |
| `kurdish_culture` | `kurdish_culture_info` | Requires `region`, `hometown`, and `dialect`. |
| `dating_preferences` | `dating_preferences` | Required for matching/filter behavior. |
| `user_settings` | `user_settings` | Required for visibility/discovery/settings defaults. |
| `media_assets` | `media_assets` | Must point to real Supabase Storage objects in `profile-photos`. |
| `profile_photos` | `profile_photos` | Must include at least one primary photo before final create can pass. |
| system | `synthetic_user_batches` | Batch tracking and rollback/hide workflow. |
| system | `admin_actions` | Audit log for preflight, upload, create, and hide actions. |

## Automatic Generation Flow

`admin-generate-curated-synthetic-users` is the default one-button admin flow:

1. Verify the caller is a `super_admin`.
2. Generate full candidate JSON from curated KurdLove data pools using the current real-user contract.
3. Generate one or more local PNG profile images per candidate. The 100-user pilot uses 3 images per user.
4. Upload each generated image to Supabase Storage bucket `profile-photos`.
5. Attach matching `media_assets[]` and `profile_photos[]` to each candidate.
6. Call `admin-create-synthetic-users` with `mode = create_hidden`.
7. Return the created hidden batch id and audit the action.

External generator paths are not part of the active production workflow. Any future generator must still delegate final insertion to `admin-create-synthetic-users`.

The automatic generator must never create active/public users directly.

If `content_pack` is present, `admin-create-synthetic-users` imports safe text-only content after the user profile passes completion:

- `content_pack.posts[]` -> `posts` with `status = pending`
- `content_pack.questions[]` -> `questions` with `status = pending`
- `content_pack.stories[]` is skipped until a dedicated story-media flow exists

Generated content is intentionally pending because hidden synthetic users and generated content must be admin-reviewed before public use.

## Required Active-User Contract

A synthetic candidate should include all non-photo required data before photo upload:

- `profile.email`
- `profile.display_name`
- `profile.gender`
- `profile.birthday`
- `profile.bio`
- `profile.about`
- `profile.occupation`
- `profile.education`
- `profile.interests`
- `location.city`
- `location.country`
- `location.latitude`
- `location.longitude`
- `kurdish_culture.region`
- `kurdish_culture.hometown`
- `kurdish_culture.dialect`
- `dating_preferences.min_age`
- `dating_preferences.max_age`
- `dating_preferences.max_distance_km`
- `dating_preferences.gender_preferences`
- `dating_preferences.looking_for`
- `dating_preferences.relationship_status`
- `user_settings.profile_visibility`

Photo requirements are completed by the admin upload tool:

- `media_assets[]`
- `profile_photos[]`
- one `profile_photos[].is_primary = true`
- real object exists in Supabase Storage bucket `profile-photos`

## Status Boundary

Synthetic creation imports users as `hidden`.

Do not create public/active synthetic users directly from generated JSON.
Public activation must be a separate audited admin action after:

- profile completion passes
- public visibility gate passes
- photo objects exist
- moderation state is acceptable
- no deleted/suspended status exists

## Optional User Content

The active dating profile does not require content.

Optional content should be generated/imported as separate packs after the base user exists:

| Feature | Tables |
| --- | --- |
| posts | `posts`, `post_media`, `post_comments`, `post_reactions`, `saved_items`, `hashtags` |
| stories | `stories`, `story_views`, `story_reactions` |
| questions | `questions`, `answers`, `answer_reactions` |
| services | `service_providers`, `services`, `service_offerings`, `service_gallery`, `service_reviews`, `service_contacts`, `service_listings` |
| events | `events`, `event_rsvps` |
| dating activity | `dating_actions`, `matches`, `message_requests`, `conversations`, `conversation_members`, `messages` |

## Fields ChatGPT Must Not Generate Directly

The app/admin system should generate these:

- Supabase Auth `id`
- `user_id`
- `id` primary keys
- `created_at`
- `updated_at`
- `profile_completed_at`
- `completion_score`
- `synthetic_batch_id`
- `created_by_admin_id`
- `media_asset_id`
- payment provider IDs
- membership/payment status
- report/moderation/admin action IDs
- passwords
- service role keys
- SQL

ChatGPT should only generate candidate JSON. Edge Functions translate candidate JSON into database rows.
