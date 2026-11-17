# Synthetic User Contract

Synthetic users use KurdLove's real user schema with internal admin metadata. They are fictional QA records, must never be counted as real people, and must not use a separate simplified demo-user model.

## Required Principle

Synthetic users must use the same data model, validation rules, profile completion logic, storage flow, RLS policies, and public visibility rules as real users.

The only allowed difference is internal admin/safety metadata on `profiles`:

- `is_synthetic_user`
- `synthetic_source`
- `created_by_admin_id`
- `created_from_admin_tool`
- `synthetic_batch_id`
- `synthetic_metadata`

Normal users must not be able to set or change these fields.

## Required Rows

Any synthetic user generator or importer must create the same row set a complete real user needs:

- Supabase Auth user, if the target flow requires login-capable users.
- `profiles`
- `user_locations`
- `kurdish_culture_info`
- `dating_preferences`
- `user_settings`
- `profile_photos`
- `media_assets` for each photo
- audit rows in `admin_actions`

Optional rows may be created only when the same app feature would create them for real users:

- `posts`
- `stories`
- `dating_actions`
- `matches`
- `conversations`
- `messages`
- `notifications`
- `memberships`
- service/event/question rows

The automatic synthetic generator currently supports text-only optional content:

- posts are inserted as `pending`
- questions are inserted as `pending`
- stories are skipped until generated story media can use the same `media_assets` and Storage path structure as real story uploads

Generated optional content must not be inserted as `approved` by default.

## Required Profile Data

Before generating users, inspect the current onboarding/profile schema and include every field required by the active app version. At minimum, complete synthetic users need:

- email
- display name
- gender
- birthday
- bio
- about
- occupation
- education
- interests
- city/country
- latitude/longitude
- Kurdish region/origin
- hometown
- dialects/languages
- culture interests
- relationship intent
- lifestyle/dating fields
- height fields if enabled
- privacy/settings defaults
- at least one valid uploaded profile photo
- `profile_completed_at`
- `completion_score`
- `status = hidden` during admin import

Synthetic users may only become `active` through a later audited public-activation flow after the same real-user public gate has passed.

If a required field cannot be generated safely, stop and report the missing field or configuration instead of inserting incomplete synthetic users.

## Photo Rule

Real users always upload their own photos through Supabase Storage. Synthetic QA profiles may instead reference a reviewed static HTTPS pool to avoid storing thousands of duplicate generated files, but their database rows must still use `media_assets` and `profile_photos` consistently.

Every hosted synthetic photo row must include:

- `identity_key`, shared by all photos of one fictional person
- `image_slot`, using unique slots `0..3` for the four-photo set
- one consistent presentation gender per identity
- an explicit synthetic/QA tag and reviewed status

Assignment must select one complete identity and attach only that identity's four ordered photos. It must never mix faces from different `identity_key` values in one profile.

All profile photo rows must:

- create `media_assets`
- create `profile_photos`
- set one primary photo
- use the same moderation status expected by public profile queries

The hosted URL exception is synthetic-only. A synthetic batch must stay blocked if a hosted URL is unavailable, an identity set is incomplete, or its identity metadata is inconsistent.

## Automatic Generation Rule

Default automatic generation must run server-side through `admin-generate-curated-synthetic-users`.
The browser/admin UI must never receive provider API keys or `SUPABASE_SERVICE_ROLE_KEY`.

The automatic generator must:

- require a signed-in `super_admin`
- generate full real-user candidate data
- generate local fictional adult profile-photo PNGs without external AI APIs
- upload generated photos to Supabase Storage bucket `profile-photos`
- attach matching `media_assets` and `profile_photos`
- create users through `admin-create-synthetic-users`
- keep all generated users `hidden`
- write audit rows in `admin_actions`

The 100-user pilot uses 10 chunks of 10 users and 3 Storage-backed profile photos per user. If Storage, Supabase function invocation, or required fields are unavailable, the generator must stop and return a clear unavailable/error response. It must not insert partial synthetic users.

External API-based generation is not part of the active admin workflow. If enabled later, it must remain server-side only and must still delegate final insertion to `admin-create-synthetic-users`.

If a per-candidate database write fails after the Supabase Auth user has been created, the create function must roll back that candidate by deleting the Auth user. Profile-related rows cascade from `profiles`, and the rollback must be recorded in `admin_actions`.

## Public Gate

Synthetic users must pass the same public gate as real users:

- complete profile
- resolved city/country
- coordinates
- required photos
- visibility rules
- no deleted/suspended status
- not blocked by the viewing user

Synthetic users that do not pass this gate must remain hidden exactly like incomplete real users.

The current admin generator creates hidden batches only. Public activation is intentionally unavailable until there is a dedicated audited activation flow.
