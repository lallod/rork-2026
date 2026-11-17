# KurdLove Store Submission Package

Submission-material reference only. The sole task order, current scope and approval
boundary are in [PLAN.md](../../PLAN.md#release), L01-L03. Historical readiness labels
or execution steps below do not authorize submission.

Verified: 2026-08-02

This package converts the active code and product behavior into the materials needed for App Store Connect and Google Play Console. It does not claim that external accounts, legal values, signed devices or store forms are complete.

## Package Contents

| File | Purpose |
| --- | --- |
| `store-metadata.json` | Machine-checked source of truth for app identity and English store copy. |
| `app-store-connect-copy-en-US.md` | Apple fields and copy ready for console entry. |
| `google-play-copy-en-US.md` | Google listing and app-content summary. |
| `apple-app-privacy-answers.md` | App Privacy data-type answers for the current v1 runtime boundary. |
| `google-play-data-safety-answers.md` | Data Safety and deletion answers for the current v1 boundary. |
| `age-rating-and-content-declarations.md` | Adults-only, dating, UGC and content-rating decisions. |
| `reviewer-access-and-notes.md` | Permanent reviewer-account requirements and paste-ready notes. |
| `screenshot-production-matrix.md` | Eight-scene, two-store capture plan and rejection checks. |
| [PLAN.md](../../PLAN.md#release) | Single execution plan, including Apple and Google steps. |

Run the package integrity gate with:

```powershell
pnpm store:submission-package-check
```

## What Is Complete In The Repository

- App name, version and package identifiers are reconciled with active Expo config.
- English store descriptions do not claim payments, ads, identity guarantees or unavailable features.
- Current permissions and data categories are mapped to Apple App Privacy and Google Data Safety.
- Dating, adult audience, UGC, block/report, moderation and account deletion are documented.
- Reviewer access requirements cover invite-gated authentication and a separate deletion account.
- Screenshot scenes cover dating, messaging, community, Q&A, events, services and safety.
- Public legal/support/deletion routes exist in source and have automated route smoke coverage.

## External Release Blockers

1. Choose a final legal entity name, country, monitored support mailbox and permanent HTTPS public origin.
2. Deploy and verify the public legal/support/deletion pages on that origin.
3. Obtain final legal/privacy review for the operator's actual jurisdiction and business model.
4. Create permanent, non-expiring Apple/Google reviewer accounts and store credentials privately.
5. Produce a signed iPhone/TestFlight candidate and complete real-device iOS QA.
6. Put the AAB through Play internal/closed testing and complete required production-access testing.
7. Capture rights-cleared store screenshots from the signed candidates.
8. Complete Apple/Google privacy, content, audience, app-access and account-deletion forms against final network behavior.
9. Complete Apple/Google developer identity, agreements, certificates, signing and regional compliance.
10. Keep payment, outbound push and Sentry disabled until their provider credentials and physical-device gates pass, or update every declaration before enabling them.

## Release Order

1. Finalize public operator/legal values and deploy public pages.
2. Freeze configuration and produce signed iOS/Android candidates.
3. Run complete automated and physical-device QA.
4. Reconcile manifests, SDKs and network traffic with the privacy matrices.
5. Create reviewer accounts and review-safe data.
6. Capture final screenshots and listing assets.
7. Enter Apple/Google forms only under the release steps in [PLAN.md](../../PLAN.md#release).
8. Perform a second-person field review.
9. Submit to testing/review, then use staged production rollout.

## Current Product Boundaries

- v1 is adults-only (18+) and includes dating/matchmaking.
- v1 includes user-generated profiles, posts, stories, messages, Q&A, events, services and reviews.
- v1 does not contain ads.
- v1 does not enable paid memberships or in-app purchases.
- v1 does not process event tickets, service payments or marketplace checkout.
- Current production EAS configuration does not enable Sentry collection.
- Push token registration may collect a device identifier; outbound push remains a separate disabled operational gate.
- Only `en-US` is submission-ready. A language setting or auto-translation preference is not complete app localization.

## Official References

Requirements were checked against these official sources on 2026-08-02:

- Apple app information: https://developer.apple.com/help/app-store-connect/reference/app-information/app-information
- Apple platform version fields and review information: https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information
- Apple screenshot specifications: https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/
- Apple App Privacy: https://developer.apple.com/help/app-store-connect/manage-app-information/manage-app-privacy/
- Apple privacy data types: https://developer.apple.com/app-store/app-privacy-details/
- Apple App Review Guidelines: https://developer.apple.com/app-store/review/guidelines/
- Google store listing: https://support.google.com/googleplay/android-developer/answer/9859152?hl=en
- Google preview assets: https://support.google.com/googleplay/android-developer/answer/9866151?hl=en
- Google Data Safety: https://support.google.com/googleplay/android-developer/answer/10787469?hl=en
- Google account deletion: https://support.google.com/googleplay/android-developer/answer/13327111?hl=en-EN
- Google UGC policy: https://support.google.com/googleplay/android-developer/answer/9876937?hl=en-GB
- Google dating and minor access: https://support.google.com/googleplay/android-developer/answer/16838200?hl=en
- Google content rating: https://support.google.com/googleplay/android-developer/answer/9859655?hl=en-EN
- Google app access/review: https://support.google.com/googleplay/android-developer/answer/9859455?hl=en-EN
