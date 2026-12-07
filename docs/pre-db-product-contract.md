# KurdLove Pre-DB Product Contract

This document freezes product rules that must be decided before SQL/Prisma work starts. It is not a database schema. It defines the states, permissions, and lifecycle rules the database must support.

## 1. Profile Completion

### Complete dating profile requirements

A user can use core dating/swipe only when these fields are present:

- `name`
- `age` between 18 and 100
- `gender`
- `location`
- `bio` with meaningful text
- at least 1 profile photo
- at least 3 interests

Recommended but not hard-blocking fields:

- Kurdish dialect
- Kurdish region/origin
- mother tongue level
- tribe/family identity
- other languages
- relationship intent
- relationship status
- height/body type
- religion
- wants children
- ideal date
- green flags
- dealbreakers
- education
- occupation

### Required derived values

The product needs a shared completion helper that returns:

- `isProfileComplete`
- `completionScore`
- `missingRequiredFields`
- `missingRecommendedFields`
- `canUseSwipe`
- `canAppearInSwipe`

### Frontend surfaces using completion

- `/onboarding-profile`
- `/edit-profile`
- `/profile`
- `/user-profile`
- `/swipe`

Admin reads profile completion through the web admin dashboard. Mobile admin routes are boundary screens only and must not expose operator tools.

## 2. Account Lifecycle

Supported account states:

- `active`
- `incomplete_profile`
- `suspended`
- `banned`
- `deleted`

Rules:

- `active` users can use normal app features.
- `incomplete_profile` users can edit profile but should be blocked from full dating discovery.
- `suspended` users can sign in only if the product wants to show appeal/support.
- `banned` users should be blocked from all social/dating/service actions.
- `deleted` users should not appear as active profiles.

Locked DB policy:

- User account deletion is soft delete.
- Soft-deleted users cannot sign in or use app features.
- Soft-deleted profiles are hidden from public discovery, swipe, search, profile links, service contact, messages, and social lists.
- Posts, comments, service reviews, questions, answers, events, and services created by soft-deleted users are hidden publicly.
- Messages from soft-deleted users are hidden from normal users but retained for admin/moderation history.
- Reports against soft-deleted users remain visible to admins.
- Hard delete is not part of the normal user flow. It can only be a later admin/legal maintenance action.

## 3. Visibility And Privacy

Profile visibility values:

- `everyone`
- `premium`
- `none`

Rules:

- `everyone`: profile may appear in swipe, search, user profile, social lists, and messages.
- `premium`: full details are visible only to premium users, matches, or approved contexts.
- `none`: profile should not appear in public discovery.
- Blocked profiles are always hidden regardless of visibility.
- Hidden profiles should not appear in swipe/search, but may remain in moderation/admin history.

Surfaces requiring visibility enforcement:

- `/swipe`
- `/user-profile`
- `/search`
- `/messages`
- `/notifications`
- `/social-list`
- feed author/profile links
- service/provider contact if tied to a user account

Production data rules:

- Demo skip is allowed only in local/dev/review mode.
- Production must require real authentication.
- Production live mode must not merge mock data into real API results.
- Existing demo/mock data should be converted into database seed data, not hardcoded production fallback.
- User-uploaded media should use Supabase Storage.

## 4. Block And Report Rules

### Block

Block must be directional:

- blockerId
- blockedId
- createdAt

Rules:

- blocked user cannot message blocker
- blocked user should not appear in swipe
- blocked user should not appear in search results
- blocked user should not generate notifications for blocker
- existing conversation should become read-only or hidden based on final product decision
- unblock must restore normal visibility only if no other restriction applies

### Report

Reportable entity types:

- `profile`
- `post`
- `comment`
- `story`
- `message`
- `service_provider`
- `service`
- `service_review`
- `event`
- `question`
- `answer`

Report statuses:

- `open`
- `reviewing`
- `resolved`
- `dismissed`

Rules:

- reporting should create a moderation item
- reporting should not automatically hide content from everyone unless severity policy says so
- user should be offered local hide/block after reporting
- admin/moderator actions should be logged

## 5. Content Lifecycle

Shared content statuses:

- `draft`
- `published`
- `hidden`
- `reported`
- `removed`

Objects using these statuses:

- Post
- Comment
- Story
- Question
- Answer
- Event
- Service
- ServiceProvider
- ServiceReview

Required owner actions:

- create
- read
- edit own
- delete or remove own
- hide from own view where relevant

Required admin/moderator actions:

- hide
- restore
- remove
- resolve report
- dismiss report

## 6. Dating Lifecycle

Dating action types:

- `pass`
- `like`
- `superlike`
- `rewind`
- `boost`

Required server-backed behavior:

- persist actions per user/profile
- prevent duplicate active actions where needed
- create match when both sides like
- enforce daily limits by membership
- support undo/rewind within product-defined rules
- remove blocked/reported/unavailable profiles from candidate stack

Required dating states:

- available
- passed
- liked
- matched
- hidden
- blocked
- reported

## 7. Messaging Lifecycle

Message types:

- `text`
- `image`
- `voice`
- `gif`
- shared service
- shared event
- shared profile
- shared post

Required states:

- sent
- delivered
- read
- failed
- deleted_for_me
- removed_by_moderator

Rules:

- blocked users cannot send new messages
- message requests must support pending/accepted/declined
- service provider conversations must link to provider/service context
- reported messages must be available to moderation

## 8. Service Marketplace Lifecycle

### Provider states

- `draft`
- `pending_review`
- `active`
- `paused`
- `expired`
- `rejected`
- `removed`
- `pending_payment`, later payment phase only

### Service states

- `draft`
- `active`
- `paused`
- `removed`

### Required provider fields

- ownerId
- businessName
- profileImage
- coverImage
- category
- subcategories
- location
- bio
- gallery
- servicesOffered
- priceIndication
- listingPeriod
- paidUntil
- verificationStatus
- moderationStatus

### Required provider actions

- create provider profile
- edit provider profile
- add service
- edit service
- pause service
- delete service
- renew listing
- view reviews
- reply to review, optional but recommended

### Review rules

Required fields:

- providerId
- serviceId, optional but recommended
- authorId
- rating
- body
- status

Rules:

- one user should not spam duplicate reviews
- review can be reported
- admin can hide/remove review
- provider cannot edit user review

## 9. Event Lifecycle

Event statuses:

- `draft`
- `published`
- `cancelled`
- `hidden`
- `reported`
- `removed`

Required organizer actions:

- create event
- edit event
- cancel event
- view attendees
- manage attendee list, optional for first DB phase

Required attendee actions:

- RSVP going
- RSVP not going/cancel
- save event
- share event
- report event

Required event fields:

- organizerId
- title
- description
- category
- city
- country
- location
- startsAt
- endsAt, optional
- coverImage
- capacity
- attendeeCount
- status

## 10. Questions And Answers Lifecycle

Question statuses:

- `published`
- `hidden`
- `reported`
- `removed`

Answer statuses:

- `published`
- `hidden`
- `reported`
- `removed`

Required actions:

- create question
- edit own question
- delete own question
- answer question
- edit own answer
- delete own answer
- mark best answer, optional but recommended
- save question
- report question/answer

## 11. Notifications Lifecycle

Notification categories:

- match
- message
- like
- comment
- follow
- event
- service
- question
- system
- moderation

Required states:

- unread
- read
- archived, optional

Rules:

- notifications must respect block/hide/privacy
- service notifications must link to provider/service
- event notifications must link to event
- push token must be tied to user/device
- logout/delete should remove or deactivate push token

## 12. Premium And Payment Lifecycle

Membership plans:

- `free`
- `premium`
- `gold`

Membership statuses:

- `inactive`
- `active`
- `cancelled`
- `expired`
- `restored`
- `payment_failed`

Required entitlement checks:

- swipe like limit
- superlike limit
- premium filters
- profile visibility premium mode
- boost/featured placement if included

Payment rules:

- frontend must never trust local premium state in production
- membership must be server-confirmed
- payment webhook must update membership status
- cancel and restore must be explicit states

## 13. Admin And Moderation Lifecycle

Roles:

- `member`
- `provider`
- `organizer`
- `moderator`
- `admin`
- `super_admin`

Admin actions requiring audit log:

- verify user
- suspend user
- ban user
- change role
- hide/remove content
- approve/reject service provider
- publish/hide event
- resolve/dismiss report

Audit log fields:

- actorId
- action
- targetType
- targetId
- reason
- createdAt

## 14. Database Readiness Checklist

Do not start SQL/Prisma until these are decided:

- profile required fields
- profile completion formula
- account delete/anonymization policy: soft delete, public content hidden, messages retained for admin only
- block enforcement rules
- report/moderation statuses
- service provider ownership and listing states
- premium/payment status model
- content owner edit/delete rules
- admin roles and audit log requirements
- live mode no-demo fallback behavior: production must use real auth/API data only
- media storage provider: Supabase Storage

## 15. Recommended First Database Models

Start with these models in this order:

1. User
2. Profile
3. ProfilePhoto
4. KurdishCultureInfo
5. DatingPreference
6. Block
7. Report
8. AdminAction
9. Post
10. Comment
11. Conversation
12. Message
13. ServiceProvider
14. Service
15. ServiceReview
16. Event
17. EventRSVP
18. Question
19. Answer
20. Notification
21. PremiumMembership
22. PaymentRecord
