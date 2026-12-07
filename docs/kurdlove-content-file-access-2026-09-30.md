# A06: Direct Content-File Access In Staging

Date: 2026-09-30. Target: existing staging `jajzwkfwuoxkvisvznet`.
Scope: the uncovered content-file access boundary identified in the
[evidence reconciliation](kurdlove-storage-coverage-reconciliation-2026-09-30.md).
The working tree is not a frozen release candidate. No product code, SQL policy,
function deployment, administrator, MFA, flag, schedule or production setting changed.

## Actual File Results

[Final HTTP results](verification/a06-content-file-access-2026-09-30/http-results.json):
run `142108b3-ff3d-4554-ba08-aebb83eaed3b`, **227/227 checks pass**.
Two ordinary disposable accounts obtained real Auth JWTs. Five actual 68-byte PNG
files cover posts, stories, events, provider covers and service galleries.
Service credentials were restricted to exact fixture identity creation/deletion and
file cleanup; all access/signing probes used ordinary or anonymous credentials.
SQL prepared and varied only the disposable content, not real users' content.
The listing payment row was a zero-value fixture, not a payment-provider request.

Covered file-level behavior:

- Owner and authorized viewer download byte-identical PNGs, obtain a signed URL,
  and retrieve the exact PNG through that URL.
- Unsigned public-bucket endpoints reject these private-bucket files.
- New signing and fresh direct downloads reject pending, rejected and deleted
  assets and parent records, for both the viewer and anonymous requests.
- Private posts/events reject non-owners and anonymous users; owners retain access.
- Expired stories, deleted gallery providers and inactive listings reject viewers.
- Hidden owners and both directions of blocking reject viewers for all five files.
- Restored public access returns the exact bytes again.
- Independent before/after readback confirms unchanged existing data, Storage
  object records, relevant schema, administrator/MFA, flags, queues and jobs.

Fresh direct requests use a run-scoped `cacheNonce`. They test current server
authorization, not immediate invalidation of a previously cached response.
The initial warm-cache result is retained below, not silently relabeled as passing.

## Cache Finding And Diagnostic Correction

[Initial result](verification/a06-content-file-access-2026-09-30/warm-cache-diagnostic.json):
run `27d3fa90-34fe-4f2d-8241-208dc67a0c8b`. New signing was denied in restricted states,
but 51 warmed authenticated downloads still returned HTTP 200. The initial probe
incorrectly treated these reads as fresh authorization checks. Its failed
before/after comparison also reflected incomplete fixture cleanup at that moment.

A separate [cache observation](verification/a06-content-file-access-2026-09-30/cache-observation.json),
run `86f55f44-56bf-4cc0-ab15-4e27672727b9`, records **9/9 diagnostic checks** and:

| Request | Observation |
| --- | --- |
| First authorized post image download | HTTP 200, CDN MISS, exact PNG |
| Repeated authorized download | HTTP 200, CDN HIT, exact PNG |
| Same authenticated URL after making the post private | HTTP 200, CDN HIT, exact PNG |
| New cache key after making it private | HTTP 400, current access denied |
| New signed URL after making it private | HTTP 400, denied |

The fixture's stored `cacheControl` was the literal `0`; the response was
`Cache-Control: public, 0`. This is **not** proof of a standards-compliant no-store
configuration or of cache invalidation within a particular duration. The diagnostic
does not establish how long that warmed authenticated response remains available.

Supabase documents CDN routing for Storage requests and `cacheNonce` for forcing
a fresh download: [Storage CDN](https://supabase.com/docs/guides/storage/cdn/fundamentals),
[download options](https://supabase.com/docs/reference/javascript/file-buckets-download).
These support separating cached observations from fresh policy evaluation; the
observations above come from this staging run, not documentation alone.

The app's current [media URL helper](../rork-2026-main/expo/lib/supabase/mediaUrls.ts)
uses newly signed URLs, not the authenticated download endpoint. It requests
300 seconds for profile photos and 3600 seconds for other media. This probe uses
60-second URLs and does not claim to test the app's full TTL or physical cache.
Already issued links and downloaded copies are not instantly revoked by privacy
changes. That existing limitation remains explicit; no immediate-erasure promise
or CDN-setting change was introduced.

## Cleanup And Safeguards

The initial owner's cleanup encountered HTTP 500. A scoped
[cleanup recovery](verification/a06-content-file-access-2026-09-30/cleanup-recovery.json)
removed only its fixture content/files/account and independently recovered the
exact original fingerprint. The other account was already absent. The precise
cause of that HTTP 500 was not established; it is not claimed as a product defect.
The probe now explicitly removes its posts/stories/events before deleting Auth.

Across all three runs: **six ordinary accounts and fifteen PNG files cleaned**.
Final and diagnostic runs confirm zero remaining users, sessions, profiles, assets,
files and consent records. The first run's recovery confirms original state too.
Common original/final fingerprint:
`dbd13b321d312e3890ba6db2a49545330c2518393471cefb17dd64ff7767781e`.

[Probe safeguards](verification/a06-content-file-access-2026-09-30/probe-safety.tap):
**7/7**. Production rejection, exact object/owner/run scope, service-token isolation,
verified cleanup, fixed tiny PNG/TTL, issued-only signed URLs and exact SQL mutation
rows/columns are checked. Source syntax check passes.

## Remaining Boundary

The named file-read/signing scenarios above are delivered; do not rerun them as a
general scan. No server-policy defect was reproduced by their fresh requests.
This does not establish adversarial parent-to-file ownership/reference writes or
the remaining verification-file signing/reference cases. Those are the next A06
boundary. Existing successful upload/verification/lifecycle evidence is retained.
Successful administrator review is C03; scheduled workers are C05; physical media
and cached-device behavior remain the existing T cases. A06/M1 are not complete.
