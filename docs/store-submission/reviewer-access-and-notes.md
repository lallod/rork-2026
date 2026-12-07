# Reviewer Access And Notes

Status: Template ready. Credentials and permanent public URLs are external release values and must not be committed.

## Dedicated Reviewer Accounts

Create two release-only accounts in the production project:

| Account | Purpose | Requirements |
| --- | --- | --- |
| `[STORE_REVIEW_EMAIL]` | Main Apple/Google functional review | Existing account, no invitation step, no OTP/MFA, onboarding complete, 18+, approved rights-cleared profile photo, populated discovery/feed/event/service data, must not expire. |
| `[DELETION_REVIEW_EMAIL]` | Account-deletion review | Separate disposable account, no invitation step, onboarding complete, safe to delete without breaking the main review path. |

Store passwords in the approved private secret manager or store-console credential field. Never place them in Git, screenshots, issue comments or public documentation.

Before every submission, sign in from a clean physical device using exactly the supplied credentials. Confirm that beta-invite enforcement does not block these existing accounts.

## Apple App Review Notes

Paste and complete this text in App Store Connect:

```text
KurdLove is an adults-only Kurdish dating and community app. The supplied account is already registered and does not require an invitation, email confirmation, one-time code or paid subscription.

Main review account
Email: [STORE_REVIEW_EMAIL]
Password: [STORE_REVIEW_PASSWORD]

Account-deletion test account
Email: [DELETION_REVIEW_EMAIL]
Password: [DELETION_REVIEW_PASSWORD]

Suggested review path:
1. Sign in with the main account.
2. Open Discover to review dating preferences and profiles.
3. Open Messages to review message requests and an existing conversation.
4. Open Community to review posts, stories, comments and reactions.
5. Open Q&A, Events and Services from the main navigation.
6. Open a member or content overflow menu to review Report and Block controls.
7. Open Settings > Privacy and Settings > Legal for policy and safety controls.
8. Use only the separate deletion account for Settings > Delete Account.

Paid memberships and in-app purchases are disabled in this version. Events and services are discovery/contact listings; KurdLove does not process ticket or service payments. The app is restricted to users aged 18 and older.

Support: [SUPPORT_EMAIL]
Privacy policy: [PUBLIC_ORIGIN]/privacy
```

Add concise notes for any permission that is difficult to reach. Do not ask reviewers to contact KurdLove for credentials or wait for manual approval.

## Google Play App Access Instructions

Create one access instruction named `Main KurdLove review account`:

```text
The app is access-restricted. Use the permanent account below. It requires no beta invitation, email confirmation, OTP, MFA or subscription.

Email: [STORE_REVIEW_EMAIL]
Password: [STORE_REVIEW_PASSWORD]

After sign-in, the account opens the normal member experience. Discover contains dating profiles; Messages contains an existing review-safe conversation; Community contains posts and comments; Q&A, Events and Services contain review-safe examples. Report and Block are available from member/content menus. Settings contains Privacy, Legal and Account Data controls.

For account deletion, use this separate disposable account:
Email: [DELETION_REVIEW_EMAIL]
Password: [DELETION_REVIEW_PASSWORD]

Do not delete the main review account.
```

Mark the instruction as valid for every country and every release track that receives the build.

## Review-Safe Seed State

The main account should have:

- at least four discovery profiles across realistic preference results
- one mutual match and one message request
- one conversation containing text, image and voice-message states
- two posts with comments and reactions
- one active story
- one question with at least one answer
- one future event with an available RSVP
- one service listing with a provider profile and a review
- one blocked test member and one resolved example report visible to admin only

All people, images and text must be rights-cleared and clearly designated QA content in internal records. Do not fabricate testimonials, verification or real-world attendance.

## Submission-Day Verification

- Credentials work on a clean iPhone and Android device.
- Accounts are active, not suspended, not hidden and not pending onboarding.
- Main account cannot be consumed by the deletion test.
- No feature requires an unavailable push, payment or synthetic-profile service.
- Every supplied URL opens without authentication over HTTPS.
- Reviewer notes match the exact submitted version and environment.
