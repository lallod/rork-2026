# KurdLove translation source inventory

Generated 2026-09-28T19:38:45.292Z by `scripts/i18n-source-inventory.cjs`.

This is a source inventory, not a finished translation catalog. `translate` is high confidence, `review` requires a human decision, and `exclude` remains in the occurrence file so technical text cannot disappear from the audit.

## Totals

- Files scanned: 781
- Human-language occurrences: 64673
- Unique source texts: 24821
- Occurrences marked translate: 13547
- Occurrences marked review: 30550
- Occurrences marked exclude: 20576
- Unique texts marked translate: 7813
- Unique texts marked review: 12331
- Unique texts marked exclude: 4677
- Context candidates marked translate: 11563
- Context candidates marked review: 24489
- Context candidates marked exclude: 14586
- Context candidates requiring translation decision: 36052
- Backend text/JSON fields registered: 456

## By surface

| Surface | Occurrences |
| --- | ---: |
| backend-auth-config | 5 |
| backend-edge | 1310 |
| backend-seed-data | 11 |
| backend-sql | 6960 |
| beta-communications | 88 |
| legacy-api-review | 7314 |
| legacy-mobile-review | 6194 |
| legacy-visible-data-review | 824 |
| mobile-app | 10164 |
| mobile-components | 2037 |
| mobile-constants | 297 |
| mobile-context | 120 |
| mobile-runtime | 19682 |
| mobile-types-review | 104 |
| mobile-web-public-assets | 14 |
| native-config | 43 |
| public-site-generator | 193 |
| shared-contract-review | 83 |
| store-metadata | 409 |
| visible-seed-and-operations-review | 1331 |
| web-admin-public | 7405 |
| web-components | 41 |
| web-runtime | 44 |

## By suggested namespace

| Namespace | Occurrences |
| --- | ---: |
| accessibility | 1432 |
| admin | 5165 |
| auth | 2921 |
| billing | 1232 |
| chat | 3801 |
| comments | 814 |
| common | 18782 |
| dating | 2254 |
| emails | 116 |
| errors | 3795 |
| events | 2641 |
| legal | 501 |
| native | 65 |
| notifications | 1614 |
| onboarding | 1145 |
| profile | 8808 |
| push | 234 |
| questions | 1569 |
| reports | 1142 |
| safety | 1007 |
| services | 2953 |
| settings | 2511 |
| store | 171 |

## Backend text fields by disposition

| Disposition | Fields |
| --- | ---: |
| migrate-to-key-params | 2 |
| place-catalog | 21 |
| preserve-user-content | 97 |
| review-field | 156 |
| system-localize | 26 |
| technical-no-translate | 154 |

## Required human pass

1. Review every row in `translation-review-worklist.csv`; this list is context-based so identical English text on different surfaces is not silently merged.
2. Confirm every row in `translation-exclusion-review.csv`, especially safety-critical, legal, auth, payment and notification surfaces.
3. Keep or merge identical English text only after placeholder, grammar, tone and screen-context review.
4. Merge duplicate occurrences only after placeholder and context review.
5. Add database rows and provider templates that are not present in Git before declaring the catalog complete.
6. Re-run this inventory and require zero unreviewed rows before implementation closes.

## Separately governed datasets

These files are deliberately not converted into translation keys. Place names require original-name preservation plus a CLDR/GeoNames-style localized-name source:

- `rork-2026-main/expo/lib/i18n/format-data/ckb-date.json`
- `rork-2026-main/expo/lib/i18n/format-data/ckb-number.json`
- `rork-2026-main/expo/lib/i18n/format-data/time-zones.json`
- `rork-2026-main/expo/lib/i18n/format-data/manifest.json`
- `apps/web/public/admin-geography/cities.json`
- `apps/web/public/admin-geography/world.json`
- `apps/web/public/admin-geography/sources.json`
