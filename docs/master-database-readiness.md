# KurdLove Master Database Readiness

This document is the handoff checklist before applying the Supabase schema to the real project.

## Current Database Source Of Truth

- Base schema: `supabase/migrations/202606260001_initial_platform.sql`
- Master gap schema: `supabase/migrations/202606270002_master_data_gaps.sql`
- Seed data: `supabase/seed.sql`

## What Is Covered

### Auth And Profiles

- Supabase Auth users are linked to `profiles`.
- Profile status supports incomplete, active, hidden, suspended, and deleted.
- Incomplete profiles can be blocked from public reads.
- Full birthday is stored; age should be derived in queries/views, not stored as user input.
- Profile completion state, current onboarding step, profile visibility, verification state, online state, and last active state are represented.

### Onboarding Data

- Device location can be stored with city, country, latitude, longitude, and PostGIS geography.
- Kurdish region/origin is represented as Bakur, Bashur, Rojhalat, and Rojava.
- Hometown, dialects, culture interests, tribe, Kurdish values, food/music/dance, language level, diaspora generation, and homeland connection are represented.
- Dating profile fields such as intent, relationship status, height, lifestyle, children, religion, love language, dealbreakers, ideal date, and green flags are represented.
- Multiple profile photos are supported through Supabase Storage plus `media_assets` and `profile_photos`.

### Dating And Social

- Dating actions, matches, blocks, reports, social follows, social connections, and hidden profiles are represented.
- Swipe visibility can exclude incomplete, hidden, suspended, deleted, or blocked users.

### Feed, Stories, And Saved Items

- Posts, post media, hashtags, comments, post reactions, hidden posts, comment reactions, stories, story views, story reactions, and saved items are represented.
- Feed filtering can use city, country, language, hashtags, and PostGIS location.

### Messages

- Conversations, members, message requests, text/image/voice/gif/shared messages, attachments, shared entity metadata, and read receipts are represented.

### Services

- Service providers, categories, subcategories, services, service offerings, gallery media, reviews, contacts, listing periods, listing status, and listing payment activation guards are represented.
- Provider location and service tags are indexed.

### Events And Questions

- Events include organizer, category, language, city/country, location, venue/address, cover media, capacity, links, RSVP, and moderation status.
- Questions include category, city/country, language, anonymous mode, answers, answer reactions, and best answer state.

### Admin, Moderation, Payments

- Reports, report evidence, moderation status events, admin actions, memberships, payment transactions, payment webhook events, and service listing payment guards are represented.
- Sensitive admin/payment work should go through Supabase Edge Functions or service-role server code.

## Must Verify Before Real DB Push

1. Install or run Supabase CLI.
2. Link project `wufxbhlxtocleksbvvho`.
3. Run migrations in a disposable/local database first.
4. Confirm RLS policies do not expose incomplete profiles.
5. Confirm Storage policies allow users to upload only under their own folder.
6. Confirm service listing cannot become active unless payment transaction succeeded.
7. Confirm preview service listing payments stay pending.
8. Confirm membership restore transactions use supported statuses.
9. Confirm seed data creates only controlled demo rows.

## Commands

```bash
supabase link --project-ref wufxbhlxtocleksbvvho
supabase db reset
supabase db push
```

Use `db reset` only when you intentionally want to wipe dev data. Do not use it against production user data.

## Remaining Product Work After Schema

The schema is now broad enough for the product, but app code still needs to migrate local modules to Supabase one feature at a time:

1. Auth/session/profile/photos.
2. Onboarding completion gate.
3. Swipe/dating actions/matches.
4. Feed/posts/comments/reactions/stories.
5. Search/hashtags/location filters.
6. Services/providers/reviews/contact/listing activation.
7. Events/RSVP.
8. Questions/answers.
9. Messages/message requests/read receipts.
10. Notifications/push devices.
11. Membership/payment state.
12. Admin web moderation.

