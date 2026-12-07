# KurdLove translation gap audit

Date: 1 September 2026

## Result after the second independent pass

The first inventory was not complete enough for implementation. Four concrete defects were found and corrected:

1. The legacy `apps/mobile` KurdLove client was outside the inventory even though it remains in the monorepo. It is now included as `legacy-mobile-review`, clearly separated from the active release app.
2. Identical English source text was grouped globally. That could hide different grammatical meanings on different screens. The authoritative worklist is now context-based by surface, file and usage context.
3. Potentially visible machine values in fields such as `status`, `action`, `kind`, `type`, `code` and `provider` could be excluded as technical. They now require a human decision unless they are unambiguously structural UI attributes.
4. Human labels embedded inside backend JSON were not split out. `Push`, `Email`, `Sounds`, `Read receipts` and `Online status` are now independently registered.

Additional scanner coverage was added for shared contracts, JSX expression text, more accessibility/UI properties, more user-message calls and visible HTML attributes.

## Verified inventory

| Measurement | Result |
| --- | ---: |
| Files scanned | 647 |
| Governed source files expected from declared roots | 629 |
| Governed source files missed | 0 |
| Human-language occurrences | 47,731 |
| Unique source texts | 15,692 |
| Context candidates | 33,719 |
| Contexts requiring translation or a human decision | 23,652 |
| Proposed exclusions still requiring approval | 10,067 |
| Backend text/JSON fields registered | 456 |

The 18 files beyond the 629 governed root files are explicit native configuration, seed data, public-site generation, beta communication and visible seed/operations sources.

## Authoritative files

- `translation-review-worklist.csv`: every context that must be translated or explicitly classified.
- `translation-exclusion-review.csv`: every proposed exclusion. Nothing in this file is permanently excluded until approved.
- `translation-context-catalog-draft.csv`: all context candidates, including proposed exclusions.
- `translation-source-occurrences.csv`: every detected occurrence with source file and line.
- `backend-text-field-register.csv`: backend ownership and localization treatment by field.
- `translation-scanned-files.csv`: evidence of file coverage.

The unique-source catalog is a glossary aid only. It is not the final key list because the same English text can require different Sorani translations in different contexts.

Complete messages are kept as translation units. Words inside `Could not upload photos` are not split into four isolated dictionary rows because Sorani grammar and word order require sentence context. A word is a separate row when the interface displays that word by itself.

## Scope boundary

Included:

- active Expo app and all active screens, components, constants, contexts and runtime libraries;
- admin dashboard, public web and shared contracts;
- Supabase Edge Functions, every migration and seed data;
- native app configuration and permission copy;
- public/legal generators, store submission content and beta invite communication;
- legacy KurdLove mobile and API code as separate review surfaces;
- visible synthetic/seed content that can reach app or admin UI.

Not converted to ordinary translation keys:

- user-generated bios, posts, comments, messages, service descriptions and other private/free text;
- machine IDs, routes, bucket names, database identifiers and protocol values;
- developer-only test output and internal command-line diagnostics;
- city/country datasets, which require original names plus a governed place-name localization source;
- dates, numbers, currency, plural rules and relative time, which require locale formatters rather than copied phrases.

## Sources that still require an authorized manual/live pass

Source control cannot prove these texts. They must be imported before the catalog can be declared final:

1. active system-owned rows in Supabase master/content/legal/plan tables;
2. hosted Supabase Auth email templates and provider-owned authentication text;
3. live push, email, payment, support and CMS templates;
4. App Store Connect and Google Play metadata for each supported locale;
5. active release settings and feature flags containing visible descriptions;
6. third-party errors that reach users, which must be mapped to KurdLove-owned error keys;
7. OS-generated permission and billing wording that cannot be overridden, documented by platform and locale.

Private user content must not be exported during this pass. Only system-owned text and schema metadata may enter the translation workbook.

## Completion gate

The source inventory is considered technically covered when the regression test passes. The translation catalog is not complete until:

- all 23,652 translation-decision rows have an approved decision;
- all 10,067 proposed exclusions have an approved reason;
- live/provider/store sources have been imported and classified;
- duplicate contexts have been deliberately merged or given separate stable keys;
- every final key has English, Sorani, direction, placeholders, owner, review status and screen context;
- a final source scan reports zero new unreviewed user-facing text.

Verification command: `node scripts/i18n-source-inventory-test.cjs`.
