# Supabase-only migration

KurdLove uses Supabase as the production backend:

- Supabase Auth for mobile and admin sign-in.
- Supabase Postgres as the source of truth.
- Supabase Storage for user and product media.
- Row Level Security on every app table.
- Edge Functions for admin, moderation, payment, push, and other sensitive actions.

## Current implementation boundary

This repo contains the source-of-truth Supabase structure under `supabase/`.
Do not reset or push migrations to the hosted project until the local migration has been reviewed.

## Safe local flow

```bash
supabase link --project-ref wufxbhlxtocleksbvvho
supabase db reset
supabase db push --dry-run
```

## Hosted flow

Only after review:

```bash
supabase db push
supabase functions deploy complete-onboarding
supabase functions deploy delete-account-soft
supabase functions deploy admin-update-user-status
supabase functions deploy admin-auth-user-action
supabase functions deploy admin-update-profile-data
supabase functions deploy admin-update-content-data
supabase functions deploy admin-update-safety-data
supabase functions deploy admin-upsert-master-data
supabase functions deploy admin-moderate-content
supabase functions deploy moderate-report
```

## Required public env

Mobile and admin web need only public Supabase values:

```bash
EXPO_PUBLIC_SUPABASE_URL=https://wufxbhlxtocleksbvvho.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=...
NEXT_PUBLIC_SUPABASE_URL=https://wufxbhlxtocleksbvvho.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
```

## Required server-only env

These values must never be placed in Expo, Rork frontend, or public web env:

```bash
SUPABASE_SERVICE_ROLE_KEY=...
```
