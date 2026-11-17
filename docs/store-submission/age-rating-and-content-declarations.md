# Age Rating And Content Declarations

Status: Prepared for the current KurdLove v1 scope. Final ratings are assigned by Apple and Google from their current questionnaires.

## Product Audience

- KurdLove is an adults-only dating and community product.
- Minimum account age: 18.
- Apple Kids Category: No.
- Google target audience: adults aged 18 and over only.
- Google dating declaration: Yes, the app includes dating and matchmaking.
- Google Restrict Minor Access: Must be enabled before production release.
- The product age gate remains 18 even if a store questionnaire produces a lower content-rating badge.

The current birthday check and database age rule are product controls. They must not be represented as government-ID verification or strong age assurance.

## Apple Age Rating Questionnaire

Answer from the worst content a normal user can reasonably encounter, including user-generated content, not only content KurdLove publishes itself.

| Topic | Recommended answer / handling | Evidence and caution |
| --- | --- | --- |
| User-generated content | Yes | Profiles, posts, stories, comments, Q&A, events, services, reviews, messages and media. |
| Messaging and chat | Yes | Message requests, private conversations, images and voice messages. |
| Social networking | Yes | Community feed, following-style interactions, reactions and member discovery. |
| Dating or matchmaking | Yes | Swipes/preferences, mutual interest, matches and conversations. |
| Location sharing | No for public exact-location sharing; Yes where the form asks whether location is used | Exact coordinates are not public, but city, country and calculated distance can be shown. |
| Unrestricted web access | No | Public legal/support links are controlled destinations, not a general browser. |
| Gambling or simulated gambling | No | No gambling product. |
| Contests | No | No contest feature in v1. |
| Medical or treatment information | No | No medical feature. |
| Sexual content or nudity | User-generated exposure is possible but prohibited/filtered | Answer frequency from real moderation evidence and reviewer guidance at submission time. Never answer No merely because policy prohibits it. |
| Profanity or crude humor | User-generated exposure is possible and moderated | Use the observed frequency in the release candidate. |
| Violence, drugs, alcohol or weapons | User-generated exposure is possible and moderated | Use the observed frequency in the release candidate. Do not invent a frequency before the final content audit. |

Do not pre-state a numeric Apple rating in marketing copy. Save the questionnaire result as release evidence and ensure it is compatible with the 18+ product gate.

## Google Play Content And Audience

- Complete the IARC content-rating questionnaire using the same UGC, chat, dating and location boundaries above.
- Select only the 18-and-over target age group.
- Declare that the app facilitates dating or matchmaking.
- Enable Restrict Minor Access before production rollout.
- Do not select Designed for Families or make child-directed claims.
- Provide the privacy policy, Terms and Community Guidelines during app-content setup.
- Treat profile discovery, messages and community content as user interaction in the questionnaire.
- Record the final IARC certificate and rating result in the release evidence folder.

## UGC And Safety Declaration

The submitted release must preserve all of these controls:

1. Users accept Terms and Community Guidelines before account creation is completed.
2. Users can report a member or a piece of content from the relevant surface.
3. Users can block another member.
4. Blocked members are excluded from normal discovery and interaction paths.
5. Reports reach an authenticated admin moderation queue.
6. Admins can hide/remove content and suspend or close accounts with an audit trail.
7. Safety guidance and support contact are available without admin access.
8. A monitored operational process handles urgent safety reports and appeals.

The code proves the controls exist; it does not prove a human response time. Before submission, record the responsible operator, escalation channel, response targets and emergency procedure in the private launch runbook.

## Commerce And Offline Activity

- Events and services are member listings and contact surfaces.
- KurdLove does not process event tickets, service payments, escrow, shipping or marketplace checkout in v1.
- KurdLove does not guarantee a member, event, service, transaction or offline meeting.
- Paid memberships and in-app purchases are disabled in v1.
- Ads are not present in v1.

If any of these boundaries changes, re-answer App Privacy, Data Safety, content rating, payments and store listing claims before submitting the changed binary.

## Synthetic And AI Content Boundary

- The consumer app does not generate content from user prompts.
- Internal synthetic-profile tooling must remain disabled in production unless every synthetic profile is clearly disclosed, legally approved and compliant with dating-platform rules.
- AI-generated or licensed profile photos must never be presented as verified real members.
- Store screenshots and reviewer content must use rights-cleared QA data and must not imply synthetic accounts are real people.
