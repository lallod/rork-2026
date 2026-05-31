# Admin dashboard phase - build a real control center

## Functions

- Build the admin dashboard around events, users, and moderation.
- Give admins one place for key metrics, status, and alerts.
- Make each lane open a dedicated subpage with clear actions.
- Prepare moderation queue, user management, and content control with clear states.
- Keep demo and live modes working with explicit fallback states.
- Preserve a premium mobile feel: fast navigation, clear hierarchy, and small interactions.

## Design

- Dedicated admin area with a consistent top bar, status cards, and calm control colors.
- Each lane should have its own icon and accent while sharing the same rhythm and typography.
- Status pills, notices, and empty states should always explain the next step.
- Use small animations and haptics for important admin actions.

## Pages / Screens

- **Admin - Events**: event overview with RSVP, capacity, publishing, and alerts.
- **Admin - Users**: user/profile list with role, completion, and visibility.
- **Admin - Moderation**: moderation queue with reports, status, and actions.

## Plan

### Phase 1 - Admin route and structure

- [x] Create `app/admin/` with `_layout.tsx` and shared top line.
- [x] Add admin stack to root `_layout.tsx`.
- [x] Protect routes for non-admin users with a clear locked state.

### Phase 2 - Admin subpages

- [x] Build `admin/events.tsx` with RSVP/capacity overview and actions.
- [x] Build `admin/users.tsx` with role, profile quality, and visibility.
- [x] Build `admin/moderation.tsx` with queue, category, and actions.

### Phase 3 - Connect dashboard to subpages

- [x] Replace audit lanes in the main dashboard with real navigation to admin subpages.
- [x] Add alert badges for open cases and incomplete profiles.
- [x] Ensure quick actions go directly to the correct admin lane.

### Phase 4 - Content, state, and quality

- [x] Fill all admin pages with meaningful content for demo and live modes.
- [x] Add clear empty states and error states.
- [x] Add small interactions and haptics for important actions.

### Phase 5 - Validation

- [x] Run checks and fix all errors.
- [x] Verify navigation from profile, settings, services, and events still works.

## Result

- The admin dashboard is now a real control center, not only an overview.
- Each admin lane has a clear page ready for live data and backend actions.
- The app is ready for continued backend integration and production hardening.
