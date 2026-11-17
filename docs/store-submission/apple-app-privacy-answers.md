# Apple App Privacy Answers

Status: Prepared for the v1 binary with payments and Sentry disabled.

These answers must describe the exact submitted binary and all enabled third-party SDK behavior. Re-run the store package and inspect the archived app before submission.

## Top-Level Answers

- Does this app collect data: Yes.
- Is any data used to track users: No.
- Does KurdLove or a third party link app data with third-party data for advertising or advertising measurement: No.
- Does KurdLove share app data with data brokers: No.

Most collected data is linked to the member because it is stored under an authenticated account. Do not mark account-backed content as unlinked.

## Data Types To Select

| Apple data type | Collected | Linked | Tracking | Purposes | Evidence / boundary |
| --- | --- | --- | --- | --- | --- |
| Name | Yes | Yes | No | App Functionality, Personalization | Display name and profile identity. |
| Email Address | Yes | Yes | No | App Functionality, Account Management, Fraud Prevention and Security | Supabase authentication and account recovery. |
| Precise Location | Yes, optional | Yes | No | App Functionality, Personalization | Foreground latitude/longitude can support city and distance discovery. Exact coordinates are not public. |
| Sensitive Info | Yes | Yes | No | App Functionality, Personalization | Kurdish identity, religion, gender, dating preferences, and related profile characteristics. Explicit consent is required. |
| Photos or Videos | Yes, optional | Yes | No | App Functionality | Profiles, verification, posts, stories, events, services, reports, and chat images. |
| Audio Data | Yes, optional | Yes | No | App Functionality | Voice messages recorded only after microphone permission and user action. |
| Emails or Text Messages | Yes, optional | Yes | No | App Functionality | Private in-app conversations and message requests. |
| Customer Support | Yes, optional | Yes | No | App Functionality | In-app support request topic and details. |
| Other User Content | Yes, optional | Yes | No | App Functionality | Posts, stories, comments, questions, answers, events, services, reviews, reports, and biographies. |
| Search History | Yes, optional | Yes | No | App Functionality, Personalization | In-app searches when persisted by the submitted release. Verify final database behavior; remove this row if searches remain device-only and are never transmitted. |
| User ID | Yes | Yes | No | App Functionality, Account Management, Fraud Prevention and Security | Supabase Auth and profile user ID. |
| Device ID | Yes, optional | Yes | No | App Functionality | Expo push token or installation-scoped notification registration after permission. |
| Product Interaction | Yes | Yes | No | App Functionality, Personalization | Swipes, matches, reactions, views, saved items, RSVPs, contacts, and other account activity. |
| Purchase History | No in v1 | N/A | No | N/A | Payments are disabled and RevenueCat must not initialize. Change before enabling paid products. |
| Payment Info | No | N/A | No | N/A | Raw payment-card data would remain with Apple or the payment provider. |
| Crash Data | No in current v1 config | N/A | No | N/A | Sentry has no production DSN in the current EAS profile and is disabled. Change before enabling Sentry. |
| Performance Data | No in current v1 config | N/A | No | N/A | Same Sentry boundary as Crash Data. |

## Collection Semantics

- Required account data: email, display name, birthday/age proof, gender, legal acceptance, sensitive-data consent, and authentication identifiers according to the current signup flow.
- Optional feature data: location permission, photos beyond required launch profile completeness, voice messages, community content, service/event activity, support requests, push registration, and most interactions.
- User-visible content is disclosed as collected even when the member deliberately publishes or sends it.
- Supabase and other infrastructure processors do not turn a data type into tracking.
- If a future SDK uses data for analytics, marketing, advertising, or cross-app tracking, the nutrition label and privacy policy must be updated before that binary is submitted.

## SDK Review Before Submission

| SDK / service | V1 state | Required final action |
| --- | --- | --- |
| Supabase | Enabled | Include all account, profile, content, activity, security, and storage data processed through Supabase. |
| Expo Notifications | Client registration available; server delivery disabled | Keep Device ID disclosure if a push token can be registered. |
| RevenueCat | Library present; runtime gated off | Confirm no initialization in release logs. Add Purchase History before enabling it. |
| Sentry | Library present; disabled without DSN | Confirm archived build has no active DSN. Add Crash/Performance Data before activation. |
| Apple Authentication | Code and capability present | When provider is enabled, Apple user ID and relay email remain User ID and Email Address. |

## Public URLs

- Privacy Policy URL: `[PUBLIC_ORIGIN]/privacy`
- User Privacy Choices URL: `[PUBLIC_ORIGIN]/account-deletion`

Both must be publicly reachable without authentication and contain final operator details before submission.
