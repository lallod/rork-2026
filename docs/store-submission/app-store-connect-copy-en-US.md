# App Store Connect Copy - en-US

Status: Copy-ready, externally blocked.

Canonical machine-readable values are in `store-metadata.json`. Enter those exact values so the automated character-limit check remains authoritative.

## App Information

- Name: `KurdLove`
- Bundle ID: `com.kurdlove.app`
- SKU: `kurdlove-ios-001`
- Primary language: English (U.S.)
- Primary category: Social Networking
- Secondary category: Lifestyle
- Made for Kids: No
- Minimum KurdLove account age: 18
- Content rights: Yes, KurdLove must confirm it owns or has permission for every image and all third-party content shown by the app and store listing.
- License agreement: Use Apple's standard EULA for v1 unless counsel supplies a custom EULA.

## Version 1.0.0

- Subtitle: `Kurdish dating & community`
- Promotional text: use `apple.promotionalText` from `store-metadata.json`.
- Description: use `apple.description` from `store-metadata.json`.
- Keywords: use `apple.keywords` from `store-metadata.json`.
- What's New: Not available for the first version. Do not invent release notes for v1.
- Version release: Manual release after App Review, final launch gate, and operator approval.

## URLs

- Privacy Policy URL: `[PUBLIC_ORIGIN]/privacy`
- User Privacy Choices URL: `[PUBLIC_ORIGIN]/account-deletion`
- Support URL: `[PUBLIC_ORIGIN]/support`
- Marketing URL: leave blank for v1. The current root route is an admin redirect, not a public product page.

The placeholders are release blockers. Replace them only with the permanent HTTPS origin after public deployment. The support page must contain the real legal entity and monitored support contact.

## Commercial Fields

- Price: Free download.
- In-App Purchases: Do not submit products with v1 while `EXPO_PUBLIC_PAYMENTS_ENABLED=false`.
- Subscriptions: Not offered in v1.
- Ads: None.
- Tracking: None.
- Encryption export compliance: app declares `ITSAppUsesNonExemptEncryption=false`; confirm this remains accurate for the final binary.

## Localization Boundary

Submit only en-US metadata for the first review. The app stores a preference for English, Kurdish, Norwegian, or Arabic, but the current UI source has no complete localization framework and legal acceptance is recorded as `en`. Do not publish localized store listings that imply a fully localized app. Add each language only after a route-wide UI and policy translation audit passes.

## Do Not Claim

- Do not claim every profile is verified.
- Do not claim background location.
- Do not claim end-to-end encrypted messaging.
- Do not claim purchases, refunds, subscriptions, or premium access work in v1.
- Do not claim real-time translation works across the entire app.
- Do not claim KurdLove guarantees identity, compatibility, events, services, transactions, or offline safety.
