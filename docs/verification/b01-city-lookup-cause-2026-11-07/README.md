# B01: manual Oslo lookup root cause and staging aftertest

Date: 2026-11-07. Scope: the existing B01 manual-city acceptance criterion.

## Reproduced Cause

The provider returned HTTP 200 with Oslo classified as an administrative county
boundary. Its address had `county: Oslo`, not `city`, `town`, `village`, or
`municipality`. The old normalizer consequently returned null and the app showed
the service-unavailable message. This was not an authentication or network failure.

Requesting extra metadata exposes the provider's explicit `linked_place: city`
relationship. A city filter alone did not change the county-shaped response.
See [original response](provider-oslo.json), [enriched response](provider-oslo-city-filter.json),
and [old-normalizer reproduction](reproduction.json).

## Scoped Correction

The existing worker now requests `extratags=1`. Its fallback accepts an
administrative boundary only when the provider explicitly links it to a city,
town, or village and the canonical name matches its classified address field.
County names or a capital flag alone are insufficient. Existing settlement fields
retain precedence. Only normalized city, country, latitude, and longitude are
returned and cached; no provider metadata or user identity is added to responses.

The provider documents these fields in its [search API](https://nominatim.org/release-docs/latest/api/Search/)
and [JSON output reference](https://nominatim.org/release-docs/latest/api/Output/).
The decision is supported by the captured response above, not a hard-coded Oslo exception.

## Verification

- [143 focused tests](tests.json): 61 location boundaries, 18 normalization,
  19 confirmation/UI, and 45 draft-safety tests passed.
- The new normalization check is included in `pnpm active-app:location-check`.
- [Staging readback](readback.json) confirms unchanged bindings, secret binding,
  allowed origin, authentication target, Durable Object namespace, and migration.
- [Four hosted rejection checks](hosted-boundaries.json) passed: no token 401,
  forged token 401, foreign origin 403, invalid address 400.
- Installed Android 122 submitted the exact text `Oslo, Norway` through its
  existing ordinary-member session. It displayed `Oslo, Norway` in the resolved
  city panel and closed the manual fallback. See [native result](native-success.json)
  and [after screenshot](native-lookup-result.png).
- Only the new local test draft was removed through the app's existing UI.
  [Cleanup receipt](native-draft-cleanup.json) and [empty-draft check](native-cleanup-no-draft.json)
  establish that an earlier user draft was not deleted.
- [Postflight](native-postflight.json) compares all 119 staging tables and security
  state, app permissions, settings, timezone, network modes, and installed APK.
  No profile was submitted. City-worker cache and rate counters may advance as
  expected from the authorized lookup; they are not claimed to be unchanged.

## Deployment And Boundaries

Only `kurdlove-city-staging` was deployed. Version:
`7af49427-9207-42df-bd8e-e91c61a0b868`.
Worker SHA-256:
`2e2f113137bb895ccbbf9dab1b241ac449b588c3bcdfdb24d3e99279e1bcfe62`.
The prior version `c24a4b6b-50c3-4045-bd06-7f6305578e49` remains the recorded rollback
target; the existing deployment procedure applies if rollback is needed.
See [preflight](preflight.json) and [deployment receipt](deployment.json).

No new mobile build, OTA release, production change, account creation, MFA change,
email, or purchase occurred. Android 122 and its installed APK remain unchanged.
The UI was returned to the ordinary member's English feed.

## Remaining Within B01

The manual Oslo failure and successful manual-lookup requirement are closed by
this evidence, superseding the earlier unknown-cause note in the
[previous location test](../b01-location122-resolution-2026-11-07/README.md).
The previously implemented local inline-error placement still needs native
aftertesting in a candidate containing that mobile-source change. It is not
included in installed Android 122. The other named B01 remainders and physical
mobile acceptance remain open; previous GPS, Sorani, and story results are not reset.

Authoritative status: [PLAN.md](../../../PLAN.md). This report is evidence, not a new plan.
