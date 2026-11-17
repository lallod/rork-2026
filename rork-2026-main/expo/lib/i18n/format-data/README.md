# Sorani formatting data

Generated from the exact FormatJS package versions in `manifest.json`. The upstream
MIT licenses are retained beside the data. FormatJS supplies CLDR locale patterns
and IANA time-zone data; these are not application translations or user content.

From the repository root:

```sh
node scripts/i18n-format-data.cjs
node scripts/i18n-format-data.cjs --check
```

The generator captures upstream registration scripts in an isolated VM. The app
registers these data with private formatter constructors, without replacing native
`Intl` or `Date` methods. All time zones are retained: using only popular zones or
the polyfill's UTC default would incorrectly format some users' local times.

Review and regenerate these data when the locked FormatJS dependencies change.
