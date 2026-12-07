# A06: Already-Issued Profile Photo Links

Delivery evidence for the existing locked `PLAN.md`, not a new work queue.

## Result

**22/22 uncached HTTP checks and 18/18 cached-upload checks pass in staging.**
The 60-second Storage link and the resolver's actual 300-second link were tested
after real wall-clock expiry, without modifying their tokens. No product defect
was reproduced in these named origin-access checks; no app, SQL, deployment or
feature-flag change was needed. The only correction was a probe expectation.

Staging remains at 191 migrations. Production, existing administrator/MFA,
feature flags, schedules and workers were not changed or activated.

## Evidence

| Run | Outcome | Evidence |
| --- | --- | --- |
| ae1329b0-226f-496b-bd85-ba2d7a07c281 | 22/22; actual 60s and 300s expiry | [Uncached HTTP](verification/a06-signed-link-lifetime-2026-09-30/uncached-http-results.json) |
| 75d2e350-00c6-44a7-a405-8f6c3dc24a40 | 17/18; response-header expectation incorrect; cleanup passed | [Historical probe](verification/a06-signed-link-lifetime-2026-09-30/cached-probe-expectation-results.json) |
| 038ea8e2-dceb-473d-bb65-09b374b698df | 18/18; stored cache metadata verified | [Cached HTTP](verification/a06-signed-link-lifetime-2026-09-30/cached-http-results.json) |

[Probe safeguards](verification/a06-signed-link-lifetime-2026-09-30/lifetime-safety.tap)
pass 4/4; reused
[staging/media safeguards](verification/a06-signed-link-lifetime-2026-09-30/shared-media-safety.tap)
pass 11/11. The
[source manifest](verification/a06-signed-link-lifetime-2026-09-30/source-manifest.json)
records the final probe and relevant client/resolver sources. Each run also
records its own historical probe hash; the first run predates the cached mode.
These overlapping checks are not a count of independent bugs or a readiness score.

## Observed Contract

1. Two newly created ordinary accounts obtained real Auth sessions. Ten tiny PNG
   objects per round supplied a legacy original and V2 variants.
2. An owner approved the viewer's real access request. The deployed resolver
   issued a full-image URL with a 300-second lifetime. The legacy probe requested
   a 60-second Storage URL. Anonymous bearer downloads returned the exact bytes.
3. After owner revocation, the resolver returned only the blurred variant and
   direct legacy signing was denied. Already-issued full-image URLs still worked.
4. After owner blocking, no new resolver URL or legacy signed URL was issued.
   Already-issued URLs still worked before their expiry.
5. After the real expiry plus a three-second margin, both original unmodified
   uncached URLs returned HTTP 400 and no fixture bytes. The owner's authenticated
   download still returned the exact image, excluding deletion as the cause.
6. A separate round used stored `max-age=3600`, matching the legacy upload default.
   CDN `HIT` responses occurred before expiry. After the 60-second link expired,
   the same URL and a cache-nonce origin check both returned HTTP 400, `BYPASS`,
   and no image bytes in this staging run.

The 60-second value is a test request, not a claim of a server-enforced maximum.
The app currently requests 300 seconds for profile-photo URLs; V2 profile uploads
specify cache lifetime 300 seconds, while the shared legacy upload default is
3600 seconds. Other buckets' link lifetimes are not closed by this test.

Blur settings were applied only to disposable fixture rows. Disabled rollout
flags stayed disabled; this is not permission to activate the blur feature.

## Cache Boundary

Do not promise immediate revocation of an already-issued URL or recovery of a
previously downloaded image. This test proves the observed staging transport
behavior, not global cache eviction or physical iOS/Android image-cache behavior.

Supabase distinguishes token expiry from CDN/browser caching: cached responses
can outlive a token, and object deletion can take time to propagate. Its signing
key is also independent of Auth-key rotation. Therefore neither a passing
origin-expiry test nor rotating an Auth key proves all old copies inaccessible.
Sources: [Smart CDN](https://supabase.com/docs/guides/storage/cdn/smart-cdn),
[Serving private assets](https://supabase.com/docs/guides/storage/serving/downloads).

The historical cache round expected `Cache-Control` in the HTTP response. This
environment omitted that header although Storage metadata contained the requested
`max-age=3600`. The probe now checks that metadata on a separate read-only
connection and records response/cache headers as observations. This was a test
expectation correction, not a product security failure. No historical result was
rewritten as passing.

## Cleanup And Scope

All three rounds removed their six ordinary accounts and 30 fixture objects.
Residue checks found zero fixture Auth users/sessions, profiles, assets, variants,
photos, privacy rows, requests, grants, matches, blocks, legal consents and files.
Fixture consents were removed before Auth deletion to avoid retained anonymized
test consent rows. Cleanup used validated run identities and exact object paths.

Every round independently compared existing state before and after. Core hash:
`cb87e60d545c4075c3350419785ccf3327a36272a3d5e93c662ec343e74068d7`.
Media policy/function/bucket/flag/history hash:
`c0e01386e8796a53cb7b6148e6355f31a27c65f094dc7bef123d686266241ec8`.
Both were unchanged in all rounds. No credentials or signed URL tokens are saved
in the evidence.

Only this named profile-link lifecycle boundary is delivered. Do not repeat the
earlier 154/154 private-media package or this test without a relevant change.
Privileged RPCs, other uncovered Storage boundaries, deployed worker access and
schedules remain in A06/C05. Physical cache behavior remains device acceptance,
not something this Node/HTTP test can certify.
