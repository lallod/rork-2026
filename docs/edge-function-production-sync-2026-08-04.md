# Edge Function Production Sync

Verified: 2026-08-04

## Scope

The local function history, shared authentication modules, Supabase function catalog, JWT settings, and live behavior were compared against project `eauapgyhgzzasibwfxpp`. Public features remained fail-closed throughout the sync.

## Drift Found

- `dating-action`, `delete-account-soft`, and `create-payment-checkout` had production-lifecycle updates from 2026-07-31 after their previous remote bundle.
- `payment-webhook` and `send-push-notification` had provider-security and delivery-lifecycle updates from 2026-08-02 after their previous remote bundle.
- `_shared/supabase.ts` added the `ADMIN_REQUIRE_MFA` and JWT `aal2` boundary on 2026-07-31. Every older function that bundles the shared module needed redeployment even when its own entrypoint had not changed.

## Deployment Result

- All 20 expected Edge Functions are active.
- Nineteen functions require Supabase JWT verification.
- `payment-webhook` intentionally uses `verify_jwt=false` because RevenueCat cannot provide a Supabase user JWT; the function fails closed behind long shared authorization, raw-body HMAC verification, timestamp freshness, and app/environment allowlists.
- Nineteen functions are remote version 6. `process-account-deletions` is the separately activated current version 5 used by the verified Vault-backed daily schedule.
- Synthetic production creation and upload endpoints remain permanently disabled and returned `410` in the live admin smoke.
- Payment and push provider gates remain disabled. Deployment did not create a charge, contact Expo, or enable a public feature.

## Live Evidence

- The complete disposable lifecycle passed with 14 authenticated accounts across onboarding, current legal consent, approved media, relationships, dating, match, message requests, chat and attachments, community, stories, Q&A, events, services, push-device registration, reporting, privacy, authorization, and immediate account closure.
- Dating used the deployed `/functions/v1/dating-action` endpoint for pass, undo, like, superlike, concurrency, idempotency, self-swipe denial, and single-match enforcement.
- Cleanup removed all 14 Auth users and 21 Storage objects, reported zero stale objects, and found no test-data residue.
- The admin Edge smoke passed with disabled synthetic endpoints, an authorized master-data mutation, and an audit record.
- The admin role matrix passed missing, invalid, member, admin, super-admin, suspended, deleted, and synthetic-admin boundaries. Runtime AAL2 remains a physical-device task because the real admin has not enrolled a factor yet.
- The account-deletion worker retained an active `03:17 UTC` schedule, fresh successful heartbeat, and no failure after the function sync.
- Payment fail-closed probes and the disposable ledger lifecycle passed; push fail-closed probes and the rollback queue lifecycle passed.

## Remaining External Boundary

No additional Edge Function source deployment is currently required. Remaining work is provider and physical-device evidence: Apple/Google identity, APNs/FCM, RevenueCat/store products and sandbox behavior, real admin MFA/AAL2 and recovery, and signed iOS/Android device testing.
