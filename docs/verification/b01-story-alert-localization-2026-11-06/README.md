# B01: story acknowledgement localization

Date: 2026-11-06. Existing B01/S05 remainder, not a new task or plan.
Status: **LOCAL_FIX_VERIFIED_NATIVE_PENDING**.

## Reproduced and corrected

The existing story deletion success, failure and ownership-denial alerts
translated their title/message but left the native acknowledgement button to
the platform's default label. The existing Sorani translation of `OK` was not
passed to the native alert.

`lib/ui/alerts.ts` now accepts an optional acknowledgement label. When supplied,
it is passed to the native button and the existing web alert host. Callers that
omit it retain the platform default. The browser fallback and destructive
confirmation behavior are unchanged.

`app/story-viewer.tsx` passes `t("OK")` for its four acknowledgement paths.
No deletion, ownership, reply, publication, expiry, recovery or backend logic
changed. Existing translations are reused; no translation catalogue was edited.

## Focused checks

The refined before-change run had 13 expected failures out of 21 checks because
the explicit label was absent. All 21 pass with the correction. See
[before checks](before-refined-checks.json),
[before details](before-refined-story-delete-localization-check.cjs.log),
[final dialog checks](after-final-checks.json) and
[final dialog details](after-final-story-delete-localization-check.cjs.log).

The other targeted checks also pass: account/deletion boundaries 31,
expiry 22, and reply recovery 36. Total: **110 passing checks**.
[Account/deletion](after-story-account-deletion-check.cjs.log),
[expiry](after-story-expiry-check.cjs.log),
[reply recovery](after-story-reply-recovery-check.cjs.log),
[quality summary](quality.json).

TypeScript `tsc --noEmit` and scoped ESLint both exited zero. This checks local
code and isolated Android/iOS/web adapters, not an actual iOS device or a newly
installed Android build.

Two harness corrections are explicitly retained in the earlier results:
the existing autoplay test needed the already-delivered `isReplyFocused` state;
the new fallback assertion initially expected one newline rather than the
existing two. Neither was an additional product defect. The final dialog run
supersedes those failed assertions, not their historical output.

## Candidate and waiting test preserved

[Postflight](postflight.json) confirms only two product sources changed locally,
with 515 other workspace sources unchanged. The existing Android 121 build tree
at `tmp/b01-map-fix-20261025` still matches all 517 recorded candidate files.
Its installed APK remains
`e4b82f5ccc42fe3b6b88bb9c92787cb7c56aa7aefa16060cd2fff13dab880d4f`.
No build, installation or deployment was performed.

The exact natural-lifetime story and all 119 table fingerprints match the
pending-fixture inventory. Schema, account/admin and security controls remain
unchanged. Its expiry remains **2026-11-07 03:29:39.093616 UTC**; earliest
aftercheck remains **04:29:44.093 Europe/Oslo**. That trial is not passed and
its test rows are not yet cleaned up.

The local acknowledgement correction still needs the next coordinated native
build and an EN/Sorani confirmation after the Android 121 lifetime observation.
Do not replace that installed candidate or restart its fixture merely to test
this small text correction. Use its preserved build inventory when checking
the lifetime candidate; the two intentional workspace changes are not an
unexplained drift or evidence that the running app already has this correction.

## Other examined prerequisite

Location detection is entered from incomplete profile setup when no resolved
location exists. A read-only check found both existing ordinary staging test
profiles complete and with coordinates present; the numeric coordinates were
not output. Neither profile was reset and no native GPS permission action was
taken. GPS, geocoding, approximate-position and map acceptance remain open and
require a controlled relevant test setup. This prerequisite check is not GPS
acceptance and does not replace prior manual-city evidence.

No production, admin, provider MFA, email, purchase, public upload or account
change was made. `PLAN.md` remains the only execution plan.
