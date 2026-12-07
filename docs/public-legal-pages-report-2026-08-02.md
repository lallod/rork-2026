# Public Legal And Support Pages

Verified: 2026-08-04

## Implemented

- `/legal` public index
- `/privacy` with account, sensitive profile, location, media, user-content, safety, payment, push, retention, rights, and security disclosures
- `/terms` with 18+ eligibility, user content, dating safety, events, services, transactions, store payments, moderation, and termination boundaries
- `/community-guidelines` covering dating, messages, posts, stories, comments, Q&A, events, services, reviews, reporting, blocking, and enforcement
- `/support` with signed-in, safety, emergency, payment, technical, and data-rights paths
- `/account-deletion` matching immediate profile hiding, session revocation, push disablement, the 30-day hard-deletion queue, storage/Auth cleanup, anonymized completion evidence, and legal holds
- Native Settings links to the matching public page when `EXPO_PUBLIC_PUBLIC_SITE_URL` is configured
- Admin Launch Center link to `/legal`
- Store release source guard for all pages and critical claims
- Permanent Cloudflare Pages origin at `https://kurdlove-public.pages.dev`
- Six live HTML routes with restrictive CSP, frame denial, no-referrer policy, and a five-minute browser cache
- Reproducible `pnpm public-site:build`, `pnpm public-site:deploy`, and `pnpm public-site:verify` operations

## Final External Values

These are intentionally not invented in source control:

```text
NEXT_PUBLIC_KURDLOVE_SUPPORT_EMAIL
NEXT_PUBLIC_KURDLOVE_LEGAL_ENTITY
NEXT_PUBLIC_KURDLOVE_LEGAL_COUNTRY
EXPO_PUBLIC_PUBLIC_SITE_URL=https://kurdlove-public.pages.dev
```

Until the identity and mailbox values are configured, the deployed public pages show a pre-release warning. Store submission remains blocked until the support mailbox is monitored and final operator/legal details are approved.

## Verification

Run:

```powershell
pnpm store:release-check
pnpm env:check
pnpm web:build
pnpm public:legal-smoke
pnpm public-site:verify
pnpm rork:check
```

The responsive smoke opens all six public routes at 390 x 844 and 1440 x 1000, verifies the primary heading and HTTP response, rejects page or navigation overflow, rejects heading/footer overlap, records browser runtime errors, and writes disposable screenshots under `.tmp/public-legal-smoke`.
