# Sorani Font Assets

The requested Kurdish Sorani default is Rudaw Regular. Heading and emphasized
weights now use the local Noto Sans Arabic Bold fallback. Rudaw Bold is retained
unchanged for diagnosis only, not loaded by Expo or referenced by web CSS: its
KUR language system omits contextual shaping features (reproduced with HarfBuzz).

## Sources

- Regular: https://www.kurdfonts.com/font-info/407
- Bold: https://www.kurdfonts.com/font-info/406
- Retrieved on 2026-09-12. The TTF files are unchanged downloads, renamed only.

| File | SHA-256 |
| --- | --- |
| Rudaw-Regular.ttf | `987ea6a68f06631078e893d8cbe04cdf6230982391a4ee52c9544689ce401fd4` |
| Rudaw-Bold.ttf | `44bfd1f2a10f3cdcc04972b0a0094e1cffea186f6c314d921ee9f74a48066286` |
| NotoSansArabic-Bold.ttf | `4c6cc5ba3ffc975d2c80eb545fc1b5eb2267951d3cb2c0b3ea4d61c411ce655c` |

The Noto fallback was generated as a static `wght=700, wdth=100` instance using
fontTools 4.65.0 from Google's `ofl/notosansarabic/NotoSansArabic[wdth,wght].ttf`.
Source: https://github.com/google/fonts/tree/main/ofl/notosansarabic
The accompanying `NotoSansArabic-OFL.txt` permits use, modification and bundling.
The Rudaw permissions gate below still applies to Rudaw Regular.

Expo loads the two active faces through `expo-font` in `LanguageProvider`.
`lib/i18n/typography.ts` selects the regular or bold face for shared localized
text and input components. System typography remains the loading/error fallback.

The identical copies in `apps/web/public/fonts` are required by the admin's
separate public-asset pipeline. Its `sorani-font.css` restricts Rudaw to
Arabic-script code points so Latin text keeps the existing font stack.
`pnpm i18n:check` verifies both copies against the hashes above.

## Distribution Rights: Release Gate

The source website offers downloads, but that alone does not establish app or
web redistribution rights. Both files contain this copyright notice:

> Copyright (c) 2012 by M&C Saatchi MENA. All rights reserved.

The regular file has no embedded license text or license URL. The bold file's
license metadata says `Rudaw TV` and `rudaw.net`, without a clear redistribution
grant. These files are not being represented as open-source or commercially
licensed. Obtain and record the relevant app/web distribution permission from
the rights holder before publishing a build containing them. Do not replace or
remove their embedded copyright metadata.

See `docs/kurdlove-sorani-rudaw-font-2026-09-12.md` in the repository root for the
implementation checks and their limitations.
