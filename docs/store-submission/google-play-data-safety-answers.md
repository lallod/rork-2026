# Google Play Data Safety Answers

Status: Prepared for v1 with payments and Sentry disabled.

## Data Collection And Security

- Does the app collect or share required user data types: Yes, collects.
- Is all user data encrypted in transit: Yes, provided every final endpoint remains HTTPS/TLS and no insecure exception is added.
- Can users request data deletion: Yes.
- In-app deletion path: `Settings > Delete Account > Delete Account`.
- Web deletion resource: `[PUBLIC_ORIGIN]/account-deletion`.
- Independent security review badge: No. Automated and internal testing is not the Google-approved independent review badge.
- Does the app contain ads: No.
- Is data sold: No.
- Is data shared: Answer No only if final vendor contracts keep Supabase, Expo, Sentry, and RevenueCat as service providers processing on KurdLove's behalf and there is no advertising/data-broker transfer. User-directed display or messaging should be documented as user action, not hidden from the form.

## Data Types

| Google Play type | Collected | Required or optional | Shared | Purposes |
| --- | --- | --- | --- | --- |
| Personal info - Name | Yes | Required for account/profile | No under processor boundary | App functionality, Personalization, Account management |
| Personal info - Email address | Yes | Required | No under processor boundary | App functionality, Account management, Fraud prevention/security |
| Personal info - User IDs | Yes | Required | No under processor boundary | App functionality, Account management, Fraud prevention/security |
| Personal info - Address | No | N/A | No | Do not treat city/country discovery as a postal address. |
| Personal info - Phone number | No | N/A | No | Not present in active authentication. |
| Personal info - Other info | Yes | Mixed | No under processor boundary | Birthday, gender, Kurdish identity, religion, hometown, languages, interests, biography, dating intent/preferences, consent and verification state. |
| Location - Precise location | Yes | Optional | No under processor boundary | App functionality, Personalization |
| Location - Approximate location | Yes | Optional | No under processor boundary | City/country and distance discovery may derive approximate location. |
| Financial info - Purchase history | No in v1 | N/A | No | Add before payments or RevenueCat are enabled. |
| Financial info - Payment information | No | N/A | No | Raw card data remains with the store/payment provider. |
| Messages - Other in-app messages | Yes | Optional | No under processor boundary | App functionality |
| Photos and videos - Photos | Yes | Optional after account setup | No under processor boundary | App functionality |
| Audio files - Voice or sound recordings | Yes | Optional | No under processor boundary | App functionality |
| App activity - App interactions | Yes | Optional/feature-dependent | No under processor boundary | App functionality, Personalization, Fraud prevention/security |
| App activity - In-app search history | Verify final binary | Optional | No under processor boundary | App functionality, Personalization. Select only if transmitted or retained server-side. |
| App activity - Other user-generated content | Yes | Optional | No under processor boundary | App functionality |
| App info and performance - Crash logs | No in current v1 config | N/A | No | Add before Sentry is activated. |
| App info and performance - Diagnostics | No in current v1 config | N/A | No | Add before diagnostic collection is activated. |
| Device or other IDs | Yes | Optional | No under processor boundary | App functionality for push device registration and security. |
| Contacts | No | N/A | No | The app does not upload the device address book. |
| Health and fitness | No | N/A | No | No health/fitness feature. |
| Web browsing | No | N/A | No | In-app links do not constitute collected browsing history unless logged. |
| Files and documents | No | N/A | No | Media uploads are declared separately. |
| Calendar | No | N/A | No | Events are KurdLove records, not device calendar collection. |

## Account Deletion Answers

- Does the app allow account creation: Yes.
- Does the app provide an in-app account deletion path: Yes.
- Does the app provide a web deletion path: Source page exists; answer Yes only after final support contact and production deployment make the request path functional.
- Does deletion remove associated user data: Yes, subject to the disclosed 30-day queue, anonymized completion proof, and limited legal/fraud/payment/safety holds.
- Can users request deletion of some data without deleting the account: Profile editing, visibility, content deletion, blocking, and notification controls exist, but do not claim a broad partial-erasure workflow unless the final support process accepts and completes it.

## Final Binary Reconciliation

Before submitting Data Safety, compare this matrix with:

1. EAS production environment values.
2. The final Android manifest and runtime permissions.
3. Supabase tables, storage buckets, and deployed Edge Functions.
4. Every active SDK and its current Google Play SDK Index guidance.
5. Real network traffic from a clean install through signup, onboarding, posting, chat, support, export, and deletion.

Any difference must be resolved in the app, privacy policy, and this form before review.
