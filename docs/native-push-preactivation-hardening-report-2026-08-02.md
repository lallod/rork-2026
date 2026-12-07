# Native Push Pre-activation Hardening

Verified: 2026-08-02

## Decision

Native push remains intentionally disabled. The hardened Edge Function is deployed and the database is prepared for a controlled provider rollout, but KurdLove must not enable public delivery until provider credentials, authenticated schedules, and the complete iOS/Android physical-device matrix pass.

## Implemented

- Expo token registration now uses the fixed EAS project ID, creates a private installation ID in SecureStore, records app/device metadata, handles token rotation, and deactivates the server registration when permission is denied or the user disables push.
- Android creates its notification channel before token acquisition.
- Notification taps and cold-start responses use a strict route mapper. Only validated UUID parameters and known KurdLove destinations are accepted; unknown payloads open the in-app notification center.
- Tapping a push marks the matching notification read through the authenticated owner boundary.
- Message lock-screen content is intentionally generic and does not expose private chat text or sender content.
- Push registration moved behind authenticated `register_push_device` and `disable_push_device` functions. One active installation cannot retain stale tokens across account changes.
- The queue now has two-minute processing leases, bounded exponential retry with jitter, a five-attempt limit, terminal dead-letter state, and completion timestamps.
- Expo send tickets are stored as `accepted`, not falsely reported as delivered. Receipt lookup is claimed separately after 15 minutes, with bounded leases and the provider's 24-hour receipt window respected.
- `DeviceNotRegistered` disables the exact device. Temporary provider failures retry; permanent provider/configuration failures become visible instead of looping.
- Previously delivered or permanently failed devices are excluded from a retry, avoiding duplicate delivery to successful devices.
- Message sending and receipt requests have a 15-second timeout.
- The database feature flag and server environment switch must both be enabled. The current database flag is false and there are zero queued rows.
- Admin now has a read-only Push Health section showing queue state, attempts, accepted tickets, delivered receipts, pending receipts, dead letters, and provider errors, with a link to the affected user.

## Live proof

`pnpm supabase:target:push-lifecycle-smoke` passed against project `eauapgyhgzzasibwfxpp` without contacting Expo. It proved:

- disabled delivery does not auto-enqueue notifications;
- claim increments the attempt and creates a lease;
- the fifth attempt is the last claim;
- exhausted work becomes a completed dead letter;
- eligible tickets are claimed for receipt lookup;
- receipt attempts and leases are recorded;
- Push Health exposes pending receipt state;
- all test writes are rolled back.

The active database has 107 of 107 local migrations. The live test also proves that an ordinary authenticated user can register through the RPC while direct `push_devices` writes are denied. `push_delivery_enabled` remains false and the delivery queue is empty.

On 2026-08-04, `send-push-notification` was deployed as active remote version 6 with JWT verification enabled. A signed-in admin fail-closed probe returned the expected `503` while delivery was disabled, before any Expo provider request. The rollback lifecycle then passed again with the database feature flag false and zero external requests.

## Remaining external work

1. Configure Apple APNs credentials in EAS. A paid Apple Developer account is required.
2. Configure Firebase FCM v1 credentials and `google-services.json` for Android, then upload the service-account key to EAS without committing the private key.
3. Configure managed server secrets: a random `PUSH_DELIVERY_SECRET` of at least 32 characters and `EXPO_PUSH_ACCESS_TOKEN` if Expo push security is enabled. Keep `PUSH_DELIVERY_ENABLED=false`.
4. Configure an authenticated schedule for send processing and a separate receipt pass. The schedule must carry a valid Supabase JWT plus the internal secret and must alert on repeated failures.
5. Build signed preview candidates and register at least one iPhone and one Android device from real, consenting QA accounts.
6. Verify receive/open/routing in foreground, background, and terminated state on both platforms; verify permission denial, re-enable, logout, account switch, token rotation, reinstall, quiet preferences, blocked users, and deleted users.
7. Verify ticket and receipt evidence in Push Health, including a controlled invalid token. Confirm that invalid tokens disable automatically and dead letters raise an operator alert.
8. Enable the server environment switch first for a tightly controlled QA run. Enable database metadata `production_ready=true` and the feature flag only after the provider/device evidence is attached to the launch checklist.
9. Turn both gates off immediately if delivery receipts, routing, privacy, queue age, or dead-letter rate fail the acceptance threshold.

## Commands

```powershell
pnpm active-app:push-check
pnpm supabase:target:push-lifecycle-smoke
pnpm app:check
pnpm rork:web:release-smoke
```

Provider guidance used for the implementation:

- https://docs.expo.dev/push-notifications/push-notifications-setup/
- https://docs.expo.dev/push-notifications/sending-notifications/
- https://docs.expo.dev/push-notifications/fcm-credentials/
- https://docs.expo.dev/push-notifications/receiving-notifications/
