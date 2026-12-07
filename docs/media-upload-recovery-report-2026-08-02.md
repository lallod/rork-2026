# Media Upload Recovery Report

Verified: 2026-08-02

## Scope

The active Expo app now uses one recoverable upload path for profile photos, posts, stories, services, events, message images/audio, report evidence, and profile-verification selfies. This covers the Storage object and `media_assets` metadata boundary. It does not replace final camera, photo-picker, background suspension, and process-kill testing on physical iOS and Android devices.

## Recovery Contract

- Every upload is journaled in `AsyncStorage` before its Storage request starts.
- A metadata failure after a successful Storage upload immediately removes the uploaded object.
- If the metadata commit succeeded but its response was lost, the client reconciles the exact owner, bucket, and path and reuses the committed row instead of deleting valid media.
- A cleanup failure preserves both the original error and cleanup error and leaves the journal entry for a later recovery attempt.
- Recovery runs on app start, app resume, and browser `online` events.
- Recovery queries the exact owner, bucket, and path before deleting anything.
- If active metadata exists, recovery retains the object and clears only the stale journal entry.
- If metadata does not exist, recovery removes the orphaned object with the authenticated owner's Storage policy.
- In-flight paths are protected in memory so an app-resume event cannot race an upload that is still running.
- The journal deduplicates bucket/path identities and is bounded to 100 unfinished uploads.
- Signed URL creation retries three times with bounded backoff before showing an error.

## Executable Proof

`pnpm active-app:media-upload-check` passes these controlled scenarios:

- successful upload plus metadata persistence without rollback;
- upload failure before an object exists without incorrect rollback;
- metadata failure after upload with exactly one object rollback;
- simultaneous metadata and rollback failure with neither error hidden;
- recovery-queue deduplication, removal, active-upload protection, and capacity enforcement;
- all eight production media modules using the shared helper;
- startup, resume, and online recovery hooks remaining connected.

## Live Supabase Proof

The disposable lifecycle uploaded a real object to `post-media` without creating metadata, verified the orphan state in SQL, removed the object with the ordinary authenticated user's Storage delete policy, and verified a final object count of zero. The same run then passed the complete 14-account product lifecycle and removed all 21 ordinary lifecycle objects.

Independent post-run scans reported:

- lifecycle auth users: 0
- lifecycle profiles: 0
- orphaned lifecycle storage objects: 0
- all Storage bucket objects: 0
- Storage objects without an Auth owner: 0
- duplicate or cross-owner message attachments: 0

Release verification also passed `pnpm app:check` and all 77 registered browser interaction scenarios with zero route failures, console errors, page errors, or horizontal-overflow failures.

## Remaining Native Proof

Physical-device QA must still interrupt an actual large camera/photo upload by backgrounding, force-closing, switching networks, and enabling airplane mode on both iOS and Android. The automated contract and live backend policy now exist to make those tests recoverable and diagnosable.
