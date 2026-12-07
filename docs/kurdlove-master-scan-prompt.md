# KurdLove Master Full-Spectrum Scan Prompt

Use this prompt when you want a deep expert scan of the entire KurdLove product before beta, production launch, or major release work.

```text
You must perform a full expert scan of the entire KurdLove project before production.

This is not a normal code review. This is a complete product, architecture, data, security, UX, admin, launch, operations, QA, and post-launch risk scan of a real dating/community/service product.

Core rules:
- Do not implement changes until the full scan report is complete.
- Do not assume something works because a file, route, table, script, or UI label exists.
- Verify with code, scripts, Supabase contracts, migrations, UI, docs, or runtime behavior.
- Do not propose fake users, synthetic public activity, fake profiles, fake swipes, fake matches, fake messages, fake posts, fake stories, fake reviews, or demo data as a production solution.
- Separate every finding into one of these fix types:
  - Can be fixed with code
  - Requires real tester/data
  - Requires admin action
  - Requires external setup/provider
  - Requires manual QA
  - Must be verified
- Every finding must include evidence: file, function, route, script, table, RPC, storage bucket, UI section, command, or doc.
- If something looks correct but is not proven, mark it as "Must be verified".
- The goal is launch-ready KurdLove, not only "no TypeScript errors".

Project context:
- KurdLove has a Rork/Expo mobile app as the active app experience.
- KurdLove has a web admin dashboard at /admin.
- Supabase is the active production data path.
- The launch path uses a 10 real-user beta round.
- Admin includes real data readiness, beta invites, moderation, master data, safety/app content, memberships, audit, and launch guidance.
- App features include auth, beta invite signup, onboarding, profiles, photos, swipe, matches, messages, posts, comments, stories, questions, answers, events, services, reviews, notifications, push, safety, settings, and account lifecycle.
- Production readiness requires real users, real photos, real activity, real admin review, and real launch data.

PHASE 1: ORIENTATION AND SOURCE OF TRUTH

Find and document:
- Which app is the active launch path.
- Which folders are legacy, demo, or not active.
- Which backend the app uses.
- Which backend the admin uses.
- Which env vars control live/demo/local mode.
- Which scripts define production readiness.
- Which docs describe the launch path.
- Which database migrations, RPCs, and storage buckets are relevant.
- Which files must not be treated as production even if they exist.

Create a system map:
- App surface
- Admin surface
- Supabase surface
- Scripts/checks
- Docs/runbooks
- Native/EAS/release
- Legacy/API tracks

Output:
- Active launch path
- Inactive/legacy path
- Possible confusion points
- First risk if the wrong path is used

PHASE 2: APP FEATURE SCAN, SCREEN BY SCREEN

Scan every app screen and flow. For each:
- Route/screen
- Data read
- Data written
- Supabase/local/mock/fallback/API usage
- User actions
- What happens after action
- Whether admin sees it
- Whether readiness counts it
- Loading state
- Empty state
- Error state
- Permission/auth behavior
- Privacy/safety behavior
- Mobile layout risk
- Text overflow risk
- Demo/test/fake wording
- Missing launch polish

Minimum app areas:
1. Auth, signup, login, beta invite gate, session restore, logout, deleted/suspended/hidden users.
2. Onboarding, required fields, profile completion score, culture, preferences, location, privacy, QA mode, exit halfway.
3. Profile, own profile, public profile, edit profile, completion, approved photos, blocked/hidden/deleted users, synthetic leakage.
4. Media/photo upload, storage, media assets, pending/approved/rejected states, broken URLs, bucket policy.
5. Swipe/dating, swipe source, launch-ready filtering, like/pass, mutual match, duplicates, blocked users, empty deck.
6. Matches/messages, match list, conversation, message request, send/receive, read state, attachments, notification side effects.
7. Feed/community, posts, comments, reactions, saved/hidden posts, moderation, author visibility, direct links.
8. Stories, create/view, image/video reality, expiration, reactions/views, direct links.
9. Questions/answers, list, detail, create, answer, reactions, categories, moderation.
10. Events, list, create, detail, RSVP, my events, future requirement, cover media, organizer visibility.
11. Services, provider profile, service, listing, payment/pending payment, contact, review, map, admin approval.
12. Notifications/push, list, triggers, push device registration, permissions, local preview vs production delivery.
13. Safety/settings, report, block, hide, delete account, privacy, notification settings, legal/safety content.

For each area output:
- Status: Pass, Partial, Broken, or Unknown
- Evidence
- User impact
- Admin/data impact
- Required fix
- Verification

PHASE 3: ADMIN DASHBOARD SCAN

Scan admin as a real operator tool, not only a data viewer.

For each admin section:
- Which Supabase table/RPC it reads.
- Which actions admin can perform.
- Which actions are missing.
- Whether actions are audit logged.
- Loading, error, empty states.
- Search, filter, sort.
- Dangerous action confirmation.
- Next action guidance.
- Whether it shows real live data or a smaller dashboard subset.
- Whether it matches readiness scripts.
- Whether admin can resolve the blocker directly from UI.

Minimum admin sections:
- Admin auth/access
- Admin shell/navigation
- Real data readiness
- Beta invites
- User management
- Profile/photo verification
- Content moderation
- Reports
- Posts/comments
- Stories
- Questions/answers
- Events/RSVP
- Services/providers/listings/contacts/reviews
- Master data
- Safety content
- App content blocks
- Membership/payment health
- Feature flags
- Notifications/push
- Admin audit
- Admin sessions/actions
- Error boundary
- Admin smoke/release scripts

Create a section named "Admin cannot resolve this directly".
For each item include:
- Blocker
- Where readiness shows it
- Which admin section should solve it
- What is missing in admin
- Recommended admin improvement

PHASE 4: APP TO ADMIN TO DATABASE CONNECTION SCAN

Create a complete flow matrix.

For each user action:
- App action
- DB table/RPC/storage write
- Admin visibility
- Admin action
- App result after admin action
- Readiness count
- Notification/audit side effect
- Status

Must cover:
- Signup via invite
- Complete onboarding
- Upload profile photo
- Admin approve photo
- Swipe like/pass
- Mutual match
- Send message
- Create message request
- Create post
- Comment/react
- Create story
- Create question
- Answer question
- Create event
- RSVP event
- Create service provider
- Create service/listing
- Service contact
- Service review
- Register push device
- Trigger notification
- Report content/user
- Block/hide user
- Delete/deactivate account

Output table:
- Flow
- App write
- Admin read
- Admin action
- App read
- Readiness gate
- Missing/broken link
- Fix priority

PHASE 5: SUPABASE, DATA, RLS, AND STORAGE SCAN

Scan:
- Migrations
- Tables
- Views/RPCs
- RLS policies
- Storage buckets
- Edge functions
- Admin functions
- Launch-ready gates
- Public/private visibility
- Synthetic user isolation
- Deleted/hidden/suspended lifecycle
- Media ownership
- Notification target validation
- Message privacy
- Service/payment/listing guards
- Report/moderation target validity
- Admin audit guards
- Beta invite RPC/status

Find:
- Public data leaks
- Private data exposure
- RLS holes
- Missing insert/update/delete guards
- Missing owner checks
- Missing launch-ready filters
- App query vs admin query mismatch
- Readiness query vs UI reality mismatch
- Tables counted by readiness but not producible from app
- App can produce data that readiness does not count
- Admin can approve data that app does not respect

Output:
- Critical security/data risks
- Data integrity risks
- Visibility mismatch
- Missing policies
- Missing migrations
- Suggested verification SQL or script

PHASE 6: DESIGN AND UX SCAN

Evaluate as a senior product designer.

App:
- Does KurdLove feel like a real dating/community product?
- Is onboarding trust-building?
- Are profile cards attractive and useful?
- Is swipe natural?
- Are messages safe and clear?
- Are service/event/community surfaces coherent?
- Is safety visible enough?
- Are empty states helpful?
- Are errors human?
- Is there too much technical text?
- Is language consistent?
- Are touch targets good?
- Is mobile layout robust?

Admin:
- Is admin an efficient operations tool?
- Can the operator see what is urgent?
- Are blockers grouped correctly?
- Is "Next action" clear enough?
- Are dangerous actions safe?
- Are tables readable?
- Are detail views useful?
- Is there too much noise?
- Is beta/prod/demo/synthetic status clear?

Output:
- Critical UX/design blockers
- Missing product feel
- Admin ergonomics problems
- Copy/text problems
- Mobile layout problems
- Polish before beta
- Polish before public launch

PHASE 7: PRODUCTION, ENV, AND RELEASE SCAN

Scan:
- package.json scripts
- .env.example files
- Supabase env docs
- EAS config
- Admin build/start/stop
- Rork web/native scripts
- Production readiness scripts
- Launch runbooks
- Gitignore/privacy
- Generated folders
- CI/check scripts

Find:
- Localhost in production path
- Missing env vars
- Unsafe default flags
- Demo/test/fake flags
- Active paid features without provider
- Push enabled without provider/device
- Story video enabled without support
- Build output that can be committed
- Private beta files that can be committed
- Docs commands that do not exist
- Package scripts that point wrong
- Checks that do not cover active launch path
- Legacy API tracks that can confuse launch

Output:
- Release blockers
- Env blockers
- External setup blockers
- Housekeeping blockers
- Docs mismatch
- Recommended final release command sequence

PHASE 8: TESTING AND QA SCAN

Scan existing coverage:
- Static/integrity scripts
- Route smoke
- Interaction smoke
- Admin smoke
- Web build
- Rork type/lint
- Supabase data readiness
- Beta toolchain
- Native readiness
- Store readiness
- Manual QA docs

Create a test matrix:
- Feature
- Existing automated coverage
- Manual QA needed
- Missing test
- Launch priority

Must include:
- 10 real beta accounts
- Auth/signup/invite
- Onboarding
- Photo approval
- Swipe/match/message
- Message request
- Posts/comments/reactions
- Story
- Q&A
- Event/RSVP
- Service/contact/review
- Push device
- Notification
- Report/block/hide
- Admin moderation
- Delete account
- Production readiness

PHASE 9: PRODUCT GAP SCAN

Think as a dating-app product lead.

Find missing or weak areas in:
- Trust/safety
- Abuse prevention
- Moderation
- User support
- Privacy controls
- Profile quality
- Discovery quality
- Matching quality
- Messaging safety
- Reporting evidence
- Admin operations
- Beta operations
- Launch analytics
- Retention hooks
- Notifications
- Content quality
- Service marketplace integrity
- Event trust
- Payment readiness
- Legal/compliance

Group into:
- Must have before beta
- Must have before public launch
- Should have after launch
- Nice to have

PHASE 10: TROUBLESHOOTING SCENARIOS

Create troubleshooting guides for:
- /admin does not open
- Admin blank page
- Admin CSS missing
- App points at wrong backend
- Supabase env missing
- RLS blocks expected data
- Signup works but profile missing
- Invite code does not work
- Photo upload works but admin cannot see photo
- Admin approves photo but app does not show it
- Swipe does not create match
- Match does not create conversation
- Message sends but receiver cannot see it
- Message request is not counted
- Post/story/question/event/service is pending but admin cannot find it
- Review/contact is not counted
- Notification is not created
- Push device is not counted
- Readiness says 0 even though data exists
- App shows mock/local data in live mode
- Synthetic users leak publicly
- Deleted/hidden users still show
- Storage URL is broken
- Native push permissions fail

For each:
- Symptom
- Likely cause
- Files/scripts to check
- DB tables/RPCs to check
- Fix
- Verification

PHASE 11: EDGE CASE AND NEGATIVE PATH SCAN

Scan non-happy paths:
- User loses internet during onboarding
- User closes app during image upload
- Storage upload succeeds but DB insert fails
- DB insert succeeds but storage upload fails
- Admin approves content while user deletes it
- Two admins moderate same item at the same time
- User is suspended while in chat
- User deletes account after posts/messages/reviews
- User blocks a match
- User blocks after message request
- User reports already deleted content
- Event is cancelled after RSVP
- Service provider is hidden after review/contact
- Push token becomes invalid
- Invite code is used for wrong email
- Invite code is reused
- Tester starts signup but does not finish
- Admin session expires mid-action
- RLS rejects a query UI expects
- Storage URL expires or returns 403
- App shows stale cached data after admin rejection

For each:
- What should happen?
- What probably happens now?
- Where can it fail?
- How should it be tested?
- Beta blocker, launch blocker, or post-launch?

PHASE 12: ABUSE, FRAUD, AND TRUST/SAFETY SCAN

Think like an attacker.

Scan:
- Fake profile creation
- Spam messages
- Mass likes/swipes
- Harassment
- Screenshot/privacy risks
- Impersonation
- Underage risk
- Inappropriate photos
- Report abuse
- Malicious service listings
- Fake reviews
- Event spam
- Link spam in posts/messages/profile
- Phone/email/social handle leakage
- Stalking through location
- Re-register after ban
- Multiple accounts
- Admin account compromise
- Service/payment fraud
- Push notification abuse

Output:
- Abuse scenario
- Current protection
- Missing protection
- Risk level
- Minimum viable protection before launch

PHASE 13: ROLE, PERMISSION, AND ACCESS CONTROL SCAN

Roles:
- Guest/not logged in
- New invited beta user
- Incomplete user
- Completed user
- Hidden user
- Suspended user
- Deleted user
- Service provider
- Premium/free user
- Admin
- Super admin
- Synthetic/hidden user

For each role:
- What can they read?
- What can they write?
- What can they see in app?
- What can they see in admin?
- What should be blocked?
- Which RLS policies enforce it?
- Which frontend guards enforce it?
- What happens if frontend guard is bypassed?

Output access matrix:
- Role
- App access
- Data access
- Write access
- Admin access
- Risk
- Missing guard

PHASE 14: DATA LIFECYCLE AND CLEANUP SCAN

For each entity:
- User/profile
- Profile photo
- Media asset
- Dating action
- Match
- Conversation
- Message
- Message request
- Post
- Comment
- Reaction
- Story
- Question
- Answer
- Event
- RSVP
- Service provider
- Service
- Listing
- Contact
- Review
- Notification
- Push device
- Report
- Moderation queue item
- Admin action
- Beta invite

Find:
- How it is created
- How it is approved
- How it becomes public
- How it is hidden
- How it is deleted/soft deleted
- What happens when owner is deleted
- What happens when owner is suspended
- What happens when parent is deleted
- What happens to notifications
- What happens to saved items
- What happens to search/discovery
- What happens to audit logs

Output:
- Entity lifecycle matrix
- Orphan risk
- Privacy risk
- Cleanup trigger needed
- Readiness impact

PHASE 15: OBSERVABILITY, LOGGING, AND SUPPORT SCAN

Find:
- Where admin sees errors
- Admin audit logs
- Moderation status events
- Support/contact flow
- User issue reporting
- Ability to find a user quickly
- Ability to see why something is not visible
- Ability to see why readiness is 0
- Last actions per tester
- Error boundaries
- Client-side error reporting
- Server/edge function logging
- Script output clarity
- Runbook for common failures
- Rollback/disable feature flags

Output:
- What operator can see
- What operator cannot see
- What support needs before launch
- Minimum observability before beta
- Minimum observability before public launch

PHASE 16: PERFORMANCE AND SCALE SCAN

Check:
- Large lists without pagination
- Admin queries that fetch too much
- N+1 queries
- Realtime/polling risks
- Image sizes
- Media loading
- Swipe deck performance
- Chat performance
- Feed pagination
- Story loading
- Search performance
- Service map performance
- Admin table performance
- Supabase indexes
- Query filters
- RPC performance
- Mobile startup time
- Bundle size
- Build time
- Large files/assets

Output:
- Performance risk
- Evidence
- Impact
- Suggested fix
- Must fix before beta/public launch?

PHASE 17: ACCESSIBILITY AND INCLUSIVE UX SCAN

Check:
- Touch target sizes
- Screen reader labels
- Button accessibility labels
- Form labels
- Error messages
- Color contrast
- Font scaling
- Keyboard navigation in admin
- Focus states
- Modal focus
- Loading indicators
- Reduced motion
- RTL/language risks
- Long Kurdish/Norwegian/English text overflow
- Gender/culture-sensitive copy
- Safety wording
- Blocking/reporting clarity

Output:
- Accessibility blockers
- Inclusive UX risks
- Copy risks
- Mobile-specific risks
- Admin-specific risks

PHASE 18: CONTENT, COPY, AND BRAND TRUST SCAN

Find:
- Demo/test/preview/fake wording
- Technical language in user app
- Unclear safety language
- Unclear consent language
- Unclear beta language
- Unclear premium/payment language
- Unclear service listing/payment status
- Unclear notification permission text
- Unclear delete account text
- Unclear report/block text
- Empty states that do not guide the user
- Admin text that does not give next action
- Missing KurdLove identity
- Inconsistent tone

Output:
- Text location
- Current issue
- Suggested copy direction
- Priority

PHASE 19: CONFIGURATION DRIFT SCAN

Check:
- .env.example vs actual required env
- App env vs admin env
- Supabase URL/key consistency
- Auth provider flags
- Require auth flags
- Require beta invite flags
- QA mode flags
- Feature flags
- Push flags
- Payment flags
- Story video flags
- Service listing flags
- EAS env
- Local dev env
- Production env docs
- Scripts that assume different envs

Output:
- Config item
- Expected launch value
- Where defined
- Where used
- Drift risk
- Verification

PHASE 20: LEGAL, PRIVACY, AND COMPLIANCE SCAN

Check:
- Privacy policy content
- Terms content
- Safety guidelines
- Community guidelines
- Delete account flow
- Data export request if relevant
- Consent for beta data staying after launch
- Photo/content moderation consent
- Push notification consent
- Location privacy
- Profile visibility controls
- Blocking/reporting
- Underage policy
- User-generated content rules
- Service marketplace terms
- Payment/refund language if relevant
- Admin access to personal data
- Private beta files not committed
- Invite codes/emails protected

Output:
- Compliance gap
- Product risk
- Required copy/flow/admin support
- Before beta or before public launch

PHASE 21: PAYMENTS, PREMIUM, AND SERVICE MARKETPLACE SCAN

If paid features exist, scan:
- Membership plans
- Free vs paid
- Paid feature visibility
- Payment provider metadata
- Checkout disabled/enabled
- Webhook readiness
- Service listing payment
- Pending payment state
- Active listing state
- Failed payment
- Refund/cancel if relevant
- Admin payment health
- User-facing copy
- Readiness gate

Output:
- Payment launch status
- Safe disabled state
- External setup required
- What must not be enabled yet
- Service marketplace risk

PHASE 22: NATIVE APP STORE READINESS SCAN

Check:
- Bundle/package identifiers
- App name
- Icons/splash
- Permissions text
- Push credentials
- Deep links
- Universal links if relevant
- EAS config
- Store screenshots readiness
- Privacy labels
- Data safety form needs
- Delete account requirement
- Report/block safety requirement
- Test account for review
- Production Supabase env in EAS
- No localhost
- No demo-only flow
- Media upload dependencies
- App startup
- Crash/error boundaries

Output:
- Native blocker
- Store review risk
- Required external setup
- Verification

PHASE 23: POST-LAUNCH OPERATIONS SCAN

Think 30 days after launch. Can admin:
- Handle reports daily
- Review photos/content efficiently
- Suspend/delete users
- See suspicious activity
- Respond to support
- Update app content without release
- Update safety/legal content
- Update categories/options
- See growth/activation readiness
- Clean expired stories/events
- Monitor push/notifications
- Monitor service marketplace quality
- Understand why users are stuck
- Run health checks
- Create weekly launch report

Output:
- Missing operational capability
- Risk after launch
- Minimal admin/tooling needed
- Can wait or must have?

PHASE 24: COMPETITIVE PRODUCT EXPECTATION SCAN

Compare against modern dating/community app expectations:
- Simple onboarding
- Strong profile presentation
- Photo quality/trust
- Smooth swipe
- Meaningful match/chat
- Safety/report/block
- Notifications
- Discovery filters
- Community feed
- Events
- Services
- Trust badges or verification if relevant
- Clear settings/privacy
- Delete account
- Support

Output:
- Expected feature
- KurdLove status
- User expectation risk
- Launch priority

PHASE 25: CAN READINESS BE PRODUCED FROM REAL UI?

For every readiness gate, prove it can be produced from real UI without manual DB inserts:
- beta_invites
- real_active_profiles
- approved photos
- dating_actions
- active_matches
- conversations
- messages
- pending_message_requests
- approved_posts
- approved_post_comments
- post_reactions
- active_stories
- approved_questions
- approved_answers
- upcoming_events
- event_rsvps
- approved_service_providers
- approved_services
- live_service_listings
- service_contacts
- approved_service_reviews
- notifications
- enabled_push_devices
- admin_actions

For each:
- Which app/admin action produces it?
- Which table/RPC/storage bucket is updated?
- Which admin action is required?
- Which script verifies it?
- Is it possible from UI today?
- If not, what is missing?

Output:
- Readiness gate
- Real UI producer
- Admin producer
- DB evidence
- Verification
- Status
- Gap

PHASE 26: SINGLE POINT OF FAILURE SCAN

Find anything that stops launch if one thing fails:
- Supabase env
- Admin auth
- Storage
- RLS
- Profile completion
- Photo approval
- Beta invite RPC
- Admin readiness query
- Push provider
- Payment provider
- Build script
- EAS config
- Feature flags
- Runbook/manual process

Output:
- Single point
- Failure impact
- Detection
- Mitigation
- Owner

PHASE 27: MANUAL PROCESS RISK SCAN

Find manual steps that can be done wrong:
- Create tracker
- Enter real emails
- Confirm consent
- Import invites
- Send messages
- Mark invites sent
- Approve photos
- Approve content
- Run readiness
- Avoid committing private files
- Set env correctly
- Start correct app/admin
- Select correct Supabase project

For each:
- Manual risk
- Consequence
- Existing guard/tool
- Missing guard/tool
- Recommended automation or checklist

PHASE 28: IF WE LAUNCHED TOMORROW SCAN

Give a brutal forecast.

If KurdLove launched publicly tomorrow:
- What would users notice first?
- What would admin fail to handle?
- What would create support issues?
- What would be a security/privacy risk?
- What would feel unfinished?
- What would damage trust?
- What would stop growth?
- What would require hotfix within 24 hours?

Output:
- Top 10 launch failure scenarios
- Likelihood
- Impact
- Preventive fix
- Verification

FINAL REPORT FORMAT

Return the report with these sections:

1. Executive Summary
- Is KurdLove production-ready right now?
- Biggest blocker
- Biggest technical risk
- Biggest product/UX risk
- Next best step

2. System Map
- Active launch path
- Legacy/inactive path
- App/admin/backend/data relationship

3. Critical Blockers
Table:
- Severity
- Area
- Problem
- Evidence
- Consequence
- Fix type
- Recommended fix
- Verification

4. App Findings
Grouped by feature:
- Status
- Findings
- Missing links
- UX issues
- Required fixes

5. Admin Findings
Grouped by admin section:
- Status
- Findings
- Missing operator actions
- Missing next actions
- Required fixes

6. App/Admin/DB Flow Matrix
Table covering all important flows and connection status.

7. Supabase/Data/Security Findings
- RLS
- Storage
- Visibility
- Lifecycle
- Synthetic boundary
- Admin guards
- Notification/message/privacy

8. Design/UX Findings
- Critical
- Medium
- Polish

9. Production/Release Findings
- Env
- Scripts
- Docs
- Build
- Gitignore/privacy
- External setup

10. Testing/QA Gaps
- Existing coverage
- Missing automated tests
- Manual QA
- 10-account beta test plan

11. Real Data Needed
For each required real-data item:
- Current count if available
- Required count
- Who should produce it
- Admin action needed
- Verification

12. Troubleshooting Guide
Symptom -> cause -> check -> fix -> verify.

13. Prioritized Production Plan
Step by step until launch-ready. Each step must include:
- Action
- Why
- Files/areas involved
- Verification
- Stop condition

14. Do Not Do
Include:
- Do not fake activity
- Do not use synthetic users as real launch activity
- Do not bypass readiness with manual DB inserts
- Do not approve content without consent
- Do not deploy with demo/test flags
- Do not commit private beta files
- Do not launch with unclear RLS/storage policies
- Do not launch without admin audit and safety flows

15. Edge Case Matrix

16. Abuse and Safety Risk Register

17. Role/Permission Access Matrix

18. Entity Lifecycle Matrix

19. Observability and Support Gaps

20. Performance/Scale Risks

21. Accessibility and Inclusive UX Findings

22. Copy/Brand Trust Findings

23. Configuration Drift Matrix

24. Legal/Privacy/Compliance Gaps

25. Payments/Marketplace Readiness

26. Native App Store Readiness

27. Post-Launch Operations Plan

28. Readiness Gate Producer Matrix

29. Single Points of Failure

30. Manual Process Risk Register

31. If We Launched Tomorrow: Failure Forecast

32. Final Verdict
- Launch status: Ready, Not ready, or Conditionally ready
- Minimum work before beta
- Minimum work before public launch
- What can wait

Important:
If you find something obvious to fix, do not fix it yet. Deliver the whole report first. After the report, create a production implementation queue in recommended order.
```
