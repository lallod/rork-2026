# Payment Pre-Activation Hardening Report

Verified: 2026-08-02

## Scope

This pass hardened the native Premium/Gold subscription path without enabling public payments or charging a store account. Service-listing checkout remains a separate inactive boundary.

## Findings Fixed

1. The app trusted RevenueCat `CustomerInfo` immediately after purchase/restore and temporarily cached an active membership before the Supabase webhook ledger confirmed it.
2. Premium prices came from editable database labels instead of the localized App Store or Google Play product price.
3. The webhook authenticated only a shared Authorization value and did not verify RevenueCat HMAC signatures over the raw body.
4. The webhook accepted events without explicit RevenueCat app/environment allowlists.
5. `PRODUCT_CHANGE` could activate a future plan before its effective renewal, and `SUBSCRIPTION_PAUSED` was treated as a billing retry instead of retaining access only until expiration.
6. Duplicate and delayed out-of-order events could be processed again or overwrite newer entitlement state.
7. Admin did not distinguish safely ignored stale provider events.

## Implementation

- Native purchase and restore now wait for the authoritative `memberships` row written by the verified server webhook. A client SDK result cannot independently unlock Premium features.
- The paywall uses RevenueCat offering packages for localized `priceString` values when the provider is enabled.
- The Edge Function requires a long shared Authorization value, HMAC-SHA256 verification through `X-RevenueCat-Webhook-Signature`, a five-minute signature-age boundary, exact app-ID allowlisting, and explicit sandbox/production allowlisting.
- HMAC is computed from the untouched request body before JSON parsing.
- Actionable events require RevenueCat's stable event ID and `event_timestamp_ms`.
- `PRODUCT_CHANGE` and unknown future event types are acknowledged without changing entitlement state; the effective purchase/renewal event performs the actual transition. Paused subscriptions retain their cancelled-until-expiry state; `EXPIRATION` removes access. `REFUND_REVERSED` can restore a verified entitlement.
- The RevenueCat RPC serializes each original transaction with a transaction-scoped advisory lock, returns duplicates idempotently, and records stale events as ignored without changing membership, entitlement, transaction, or receipt state.
- Admin payment health and payment detail now expose ignored event evidence and reasons alongside receipts, entitlements, and provider events.
- `EXPO_PUBLIC_PAYMENTS_ENABLED=false` remains mandatory in the current production gate.

## Live Evidence

- On 2026-08-04, `create-payment-checkout`, `payment-webhook`, and `service-listing-payment-confirmed` were deployed as active remote version 6 with their intended JWT settings. The live membership boundary returned `410`, the inactive service-payment boundary returned `501`, and the unconfigured RevenueCat webhook returned fail-closed `503`. No provider request or charge was created.
- The active Supabase project reports 104 local and 104 applied migrations with zero remaining.
- A disposable launch-ready real profile and random sandbox store product passed initial purchase, duplicate delivery, newer expiration, delayed older renewal rejection, exactly-one receipt, and admin reconciliation evidence.
- The test then removed the Auth user, profile, membership, entitlement, transaction, receipt, all three provider events, and store product. Independent post-cleanup reads found no test residue.
- The complete app gate passes with 246 package scripts checked, including Expo TypeScript/lint, admin production build, secrets, runtime, Supabase live surfaces, and the payment integrity contract.
- The browser release smoke passes all 77 interaction scenarios with zero failures or skipped scenarios; registered routes report no page errors, console errors, or horizontal overflow.

## External Boundary

Public payments are still blocked until Apple App Store Connect, Google Play Console, and RevenueCat contain matching products, offerings, entitlements, public SDK keys, app IDs, webhook authorization, and HMAC signing secrets. Purchase, restore, renewal, cancellation, billing grace, pause, upgrade/downgrade, refund, refund reversal, transfer policy, localized tax/price display, and store receipt behavior must pass on signed physical-device sandbox builds before the feature flag is enabled. The remaining boundary is external configuration and physical-device evidence, not an undeployed server implementation.

Official implementation references:

- RevenueCat webhooks and HMAC: https://www.revenuecat.com/docs/integrations/webhooks
- RevenueCat event types and fields: https://www.revenuecat.com/docs/integrations/webhooks/event-types-and-fields
- RevenueCat event flows: https://www.revenuecat.com/docs/integrations/webhooks/event-flows
- RevenueCat offerings and product display: https://www.revenuecat.com/docs/getting-started/displaying-products
