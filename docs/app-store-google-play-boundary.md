# App Store And Google Play Boundary

This document defines the minimum release boundary before KurdLove is submitted to App Store Connect or Google Play Console.

The prepared metadata, privacy answers, reviewer notes, screenshot plan and ordered console steps live in `docs/store-submission/master-store-submission-package-2026-08-02.md`. Validate them with `pnpm store:submission-package-check`.

The app can continue local development without these external items, but a real store submission must not happen until this checklist is complete.

## Store Submission Must Have

- Public privacy policy URL.
- Public terms of service URL.
- Support/contact URL or support email.
- Account deletion path and user-facing explanation.
- Data safety answers for App Store and Google Play.
- Content moderation explanation for user generated content.
- Block and report flows available in the app.
- Safety guidance visible in the app.
- Photo upload purpose documented.
- Location purpose documented.
- Push notification purpose documented before push is enabled.

The source routes are:

- `/privacy`
- `/terms`
- `/community-guidelines`
- `/support`
- `/account-deletion`

They are indexed by `/legal`. Source presence is not the same as publication: the production deployment must provide a permanent HTTPS origin, real operator identity and country, a monitored support mailbox, and final legal approval. The active app receives the origin through `EXPO_PUBLIC_PUBLIC_SITE_URL`.

## Data Safety Categories

KurdLove may collect or process:

- Account data: email, display name, authentication identity, account status.
- Profile data: birthday, gender, Kurdish origin, hometown, languages, interests, bio, dating preferences, profile completion state.
- Photos and media: profile photos, post media, story media, event media, service media, report media where enabled.
- Location data: city, country, latitude, longitude for nearby matching and distance filters.
- User generated content: posts, stories, comments, questions, answers, messages, reports, service listings, reviews, and event content.
- Safety data: reports, blocks, moderation actions, account status, verification state.
- Payment data: membership/payment status and transaction references when payment is enabled. Raw card data must stay with the payment provider.
- Push notification data: device push token and notification preferences when native push is enabled.

## In-App Requirements

The active Rork/Expo app must keep these screens available:

- `/settings-detail?section=legal`
- `/settings-detail?section=privacy`
- `/settings-detail?section=terms`
- `/settings-detail?section=delete-account`
- `/settings-detail?section=blocked`
- `/safety`
- `/report`

These screens must explain privacy, safety, block/report behavior, and platform expectations without requiring admin access.

## Account Deletion

KurdLove immediately hides the profile, revokes active sessions, and disables push devices when deletion is confirmed. Before store release, the user-facing account area and published policy must clearly explain:

- how to request or perform account deletion
- what happens to public profile visibility
- what happens to media and user generated content
- what may be retained for legal, fraud, payment, or safety reasons
- the retention period and how queued data is deleted or anonymized

Permanent deletion/anonymization processing and its retention period must be verified before submission. Admin/legal hard-delete tooling is not part of normal mobile UX.

## User Generated Content And Moderation

Because KurdLove includes dating, community posts, stories, services, events, questions, answers, messages, reports, and reviews, store submission must be able to explain:

- users can report content or users
- users can block other users
- admins can review reports
- harmful content can be hidden, suspended, or removed
- incomplete, hidden, suspended, deleted, blocked, and reported profiles are not treated as normal public profiles

## Native Permission Copy

Photo access is used for profile photos, posts, stories, services, and events.

Location is used for city/country display, nearby matching, event discovery, service relevance, and distance filters. Exact coordinates should not be displayed publicly.

Push notifications are used for matches, messages, reports, service updates, event reminders, and account/safety updates after native token registration is enabled.

## Release Rule

Do not submit native builds to App Store Connect or Google Play Console unless:

- `pnpm check` passes
- `pnpm store:release-check` passes
- `pnpm public:legal-smoke` passes against the release build
- `pnpm native:readiness-check` passes
- `pnpm native:assets-check` passes
- physical iPhone and Android QA passes
- public privacy policy and terms URLs are final
- App Store / Google Play data safety answers match the current database and app behavior
