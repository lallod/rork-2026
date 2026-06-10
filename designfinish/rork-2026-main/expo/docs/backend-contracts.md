# Backend Contracts

The app is still safe to run in demo mode. When `EXPO_PUBLIC_RORK_API_BASE_URL` is set and Settings -> Data & Access is switched to Live DB, the frontend expects these endpoints.

## Local Run

From the monorepo root:

```bash
pnpm api:dev
```

The local API runs on:

```text
http://localhost:4000
```

Optional database setup:

```bash
pnpm api:db:generate
pnpm api:db:push
pnpm api:db:seed
```

The API reads `apps/api/.env`. If Postgres is not running yet, the API keeps using the demo store and `/api/health` reports `databaseReachable: false`.

## Persistence Status

These routes are Prisma-ready and fall back to the demo store when the database is not reachable:

- auth: register, login, auth/me
- current user and profiles
- feed/posts
- questions and answers
- services and service providers
- events and RSVP
- saved items
- notifications
- reports and admin moderation
- admin users and admin events

Still intentionally demo/local-only:

- full service payments
- booking/scheduling
- production password reset/email verification
- real-time chat transport
- production media storage/CDN hardening

Media upload itself is implemented through `POST /api/media` and is used by signup, edit profile, post creation, event creation, service profile creation, image chat attachments and voice chat attachments. The current API stores uploads on local/server disk and exposes them through `/uploads`; production still needs durable object storage, CDN/base URL configuration, cleanup policy and moderation workflow.

In another terminal:

```bash
pnpm rork:web
```

The local Rork web app runs on:

```text
http://localhost:8091
```

To verify the local API contract:

```bash
pnpm api:smoke
```

The Expo app reads:

```text
EXPO_PUBLIC_RORK_API_BASE_URL=http://localhost:4000
```

Then open Settings -> Data & Access -> Live DB to make the app use these endpoints.

## Profiles

`GET /api/current-user`

```json
{
  "user": {}
}
```

`GET /api/profiles`

```json
{
  "profiles": []
}
```

The shape should match `UserProfile` in `mocks/users.ts`.

`PATCH /api/current-user`

```json
{
  "name": "Shilan Amedi",
  "bio": "Updated bio",
  "occupation": "UX Designer",
  "education": "University of Oslo",
  "location": "Oslo, Norway",
  "interests": ["Poetry", "Travel"]
}
```

Response:

```json
{
  "user": {}
}
```

## Posts

`POST /api/posts`

```json
{
  "content": "Post text",
  "tags": ["Kurdistan", "Culture"],
  "visibility": "Public",
  "mood": "Happy"
}
```

Response:

```json
{
  "postId": "post_123"
}
```

## Messages

`POST /api/messages`

```json
{
  "recipientId": "1",
  "text": "Hello",
  "sharedServiceId": "p1"
}
```

Response:

```json
{
  "messageId": "message_123"
}
```

## Services

`GET /api/services/categories`

```json
{
  "categories": [
    {
      "id": "wellness",
      "label": "Wellness",
      "audience": "all",
      "subcategories": ["Facial cleanse", "Self-care"]
    }
  ]
}
```

`GET /api/services/providers`

```json
{
  "providers": []
}
```

`POST /api/services/providers`

```json
{
  "businessName": "Narin Glow Studio",
  "category": "wellness",
  "subcategories": ["Facial cleanse"],
  "location": "Oslo",
  "bio": "Short provider description",
  "priceIndication": "650 - 1200 NOK",
  "listingPeriod": "week"
}
```

Response:

```json
{
  "provider": {
    "id": "service-id",
    "businessName": "Narin Glow Studio",
    "listingPeriod": "week",
    "listingStatus": "pending_payment"
  }
}
```

The provider shape should match `ServiceProvider` in `mocks/services.ts`.

## Events

`GET /api/events`

```json
{
  "events": []
}
```

`PATCH /api/events/:eventId/rsvp`

```json
{
  "isRsvp": true
}
```

Response:

```json
{
  "event": {}
}
```

The event shape should match `Event` in `mocks/events.ts`.

## Admin

`PATCH /api/admin/users/:userId`

```json
{
  "action": "verify"
}
```

Supported actions: `verify`, `role`, `suspend`.

Response:

```json
{
  "user": {}
}
```

`PATCH /api/admin/moderation/:itemId`

```json
{
  "action": "resolve"
}
```

Supported actions: `resolve`, `dismiss`.

Response:

```json
{
  "item": {}
}
```

`PATCH /api/admin/events/:eventId`

```json
{
  "action": "publish"
}
```

Supported actions: `publish`, `hide`.

Response:

```json
{
  "event": {}
}
```

## Frontend Fallback

If the API base URL is missing, the request fails, or the response shape is invalid, the app keeps showing demo data instead of crashing.
