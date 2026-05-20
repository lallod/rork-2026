# KurdLove Demo QA Checklist

## Goal

Use this checklist before showing the demo externally or handing it to testers.

## 1. Launcher and demo setup

- Open the auth launcher.
- Verify featured scenario loads correctly.
- Verify `Community Tour`, `Events Tour`, and `Services Tour` start correctly.
- Verify presenter quick start enters presenter mode.
- Verify quick presets apply without errors.
- Verify launcher preview updates after reset or preset changes.

## 2. Onboarding

- Complete onboarding from a clean reset.
- Verify language selection works.
- Verify location selection works.
- Verify interests can be toggled.
- Verify purpose selection updates app context.
- Verify onboarding routes into the main app cleanly.

## 3. Home

- Verify local question card opens correctly.
- Verify question save and answer CTA work from Home.
- Verify recommended services open and save correctly.
- Verify events open and save correctly.
- Verify feed cards support like, comment, and open.
- Verify Home filters change the visible sections.

## 4. Ask

- Verify category chips filter questions.
- Verify question cards support save and answer.
- Verify question detail loads answers.
- Verify answer submission succeeds and shows success feedback.
- Verify best answer and saved badges display correctly.

## 5. Services

- Verify service cards open correctly.
- Verify save actions work from list and detail.
- Verify create service flow works and shows success state.
- Verify created services appear in list views.

## 6. Events

- Verify event cards open correctly.
- Verify save actions work from list and detail.
- Verify create event flow works and shows success state.
- Verify created events appear in list views.

## 7. People

- Verify person cards open correctly.
- Verify follow, connect, and save work from list and detail.
- Verify status badges reflect follow/connect/saved state.

## 8. Feed and posts

- Verify create post flow works and shows success state.
- Verify new post appears in Home and Profile activity.
- Verify post detail loads comments.
- Verify comment submission works.
- Verify like and comment counts update after interaction.

## 9. Search

- Verify search works for questions, services, events, and people.
- Verify search results support inline actions.
- Verify recent searches can be tapped and reused.
- Verify empty search state offers a clear next step.

## 10. Saved

- Save one question, service, event, and person.
- Verify all appear in Saved.
- Verify open and remove actions work.
- Verify saved items also appear in Profile saved.

## 11. Notifications

- Trigger notifications via likes, comments, follows, connects, or created content.
- Verify unread state and badges.
- Verify notification CTA text matches type.
- Verify `Mark read` and `Mark all as read` work.
- Verify navigation opens the correct destination.

## 12. Profile

- Verify activity stats reflect recent actions.
- Verify Recent Activity cards open correctly.
- Verify Signals cards open correctly where applicable.
- Verify Saved tab matches the Saved screen.
- Verify Preferences tab updates language and theme mode.
- Verify profile edit saves correctly and shows success feedback.

## 13. Moderation and safety

- Open report flow from question, event, service, and person detail.
- Verify reason selection works.
- Verify report success state appears.
- Verify block flow works and shows success state.

## 14. Demo tooling

- Verify Settings demo status shows API/fallback state.
- Verify reset demo data works.
- Verify backend reseed works.
- Verify sync from backend works.
- Verify inspector opens and can navigate to content.
- Verify snapshot opens, shares, and resumes scenario correctly.

## 15. Presenter mode

- Start a presenter tour from launcher.
- Verify technical demo tooling is hidden where expected.
- Verify `End demo` / launcher return flow works.
- Verify last demo summary appears on launcher after ending.

## 16. Regression checks

- Run:

```bash
pnpm --filter @kurdconnect/mobile typecheck
pnpm web:smoke
cd apps/api
pnpm build
```

- Confirm no TypeScript errors.
- Confirm the web bundle exports cleanly without runtime syntax issues.
- Confirm demo routes, detail screens, and create flows still open.
