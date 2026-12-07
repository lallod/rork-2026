# Mobile Layout and Sorani Shaping Follow-up

Date: 2026-09-12. Scope: iOS/Android layout and the reported contextual form of
U+0626 (ئ). Frontend only; no backend, account, database or provider changes.
Nothing was submitted to an app store or deployed for this request.

## Font Diagnosis

The inactive Rudaw Bold file reproduces a real shaping defect. Its Arabic
default language system exposes `fina`, `init`, `isol`, `liga` and `medi`, while
its Kurdish `KUR ` language system exposes only `aalt`. HarfBuzz shaping of
`ئێمە` with language `ckb` consequently differs from the default Arabic-script
shaping. Rudaw Regular does not reproduce this defect.

The requested Rudaw Regular remains the standard face. Emphasized text uses a
local, static Noto Sans Arabic Bold face in Expo and the admin web stylesheet.
English typography is unchanged. Text inputs and nested emphasis use the same
shared font selection; loading or font errors preserve the system fallback.
There are no replacements of user text, presentation-form code points or fake
language tags. Zero letter spacing is preserved for connected script.

The Noto file is a static weight-700, width-100 instance of the official Google
Fonts source. Its OFL license is included alongside both copies. Original
Rudaw Bold remains inactive as a binary regression fixture. Neither native
export nor the web JavaScript export includes that old face.

Sources: [Arabic shaping](https://learn.microsoft.com/en-us/typography/script-development/arabic),
[Noto Sans Arabic source and license](https://github.com/google/fonts/tree/main/ofl/notosansarabic).
Font provenance, hashes and the unresolved **Rudaw Regular redistribution
permission** release gate are recorded in `rork-2026-main/expo/assets/fonts/README.md`.
Noto's license does not grant rights to the separate Rudaw file.

## Mobile Changes

- Shared safe-area and native keyboard state replaces repeated fixed bottom
  margins. Bottom navigation reserves the home/gesture area and hides when the
  keyboard opens. Existing tab screens no longer reserve its height twice.
- Chat and creation forms measure their actual window offset for iOS keyboard
  avoidance instead of assuming a 100-point header. Android explicitly uses
  keyboard resize. Onboarding no longer combines two keyboard inset systems.
- Feed comments, edit profile, search and relevant detail forms receive iOS
  keyboard-aware scrolling. Drafts, submit logic and data access are unchanged.
- Headerless detail and creation routes place controls below the actual top
  inset. This covers events, questions, photos, services, social lists and the
  not-found screen. Native action menus reserve top and bottom safe areas.
- Native swipe cards use measured remaining space rather than a forced minimum
  height. Compact cards omit secondary bio/interests while retaining identity,
  location, synthetic-profile disclosure and the full-profile action.
- The match dialog can scroll on short screens and with larger text. Its close
  control remains outside the scrollable content and below the top inset.
- Small mobile-browser swipe cards also respect the remaining height; their
  actions no longer fall behind navigation at 320 x 568. Event sharing is a
  compact icon action, leaving room for the longer Sorani RSVP label to wrap
  inside its own button on both native and web.

## Verification

| Check | Result |
| --- | --- |
| Expo TypeScript and lint | Passed, no warnings |
| Translation inventory and runtime checks | Passed, 0 missing classified active sources |
| Shared font component/asset contracts | 12 passed |
| Binary contextual shaping checks | 42 passed; old bold defect reproduced |
| Native layout geometry and source contracts | 63 geometry cases passed |
| Actual browser font selection | Verified with Chromium platform-font inspection |
| Sorani local interaction suite, 360 x 800 | 80 passed, 0 failed, 0 skipped |
| Sorani route/state captures, 360 x 800 | 85 captured; no document horizontal overflow |
| Additional small-screen captures, 320 x 568 | 10 captured; swipe actions fit above navigation |
| Sorani dark theme, 430 x 932 | 10 captured |
| English, 390 x 844 | 6 captured |
| Fresh normal web export after clearing Metro cache | Passed; demo and E2E access disabled |
| Normal-build signed-out Sorani route smoke | 7 passed; no page errors or horizontal overflow |
| iOS JavaScript export | Passed; bundle and 43 assets verified |
| Android JavaScript export | Passed; bundle and 47 assets verified |
| Exported fonts | Regular and replacement bold hashes verified; old bold absent |

The shaping checks cover isolated, initial, medial and final forms with `ckb`,
`ku`, `ar` and default `en` metadata, plus decomposed keyboard input. They are
strong evidence of the font fix, not a claim that every word or native text
engine has been visually verified.

Local evidence (ignored test output):

- `tmp/mobile-sorani-review/font-comparison.png`: before/after font specimen.
- `tmp/mobile-sorani-review/font-rendering.json`: actual rendered-font evidence.
- `tmp/mobile-sorani-review/index.html`: route/state screenshot gallery.
- `tmp/mobile-sorani-review/after-ckb-360.json`: route, scroll panels and geometry.
- `tmp/mobile-sorani-review/after-ckb-320.json`: small-screen review.
- `tmp/mobile-sorani-review/after-ckb-430-dark.json`: larger dark-theme review.
- `tmp/mobile-sorani-review/after-en-390.json`: English regression samples.
- `tmp/mobile-sorani-native-export/metadata.json`: both native export manifests.

## Limits and Physical Checks

Browser screenshots use isolated local fixtures with external APIs blocked.
They are not iOS/Android screenshots and do not certify live data workflows.
The map and service-profile routes encounter known sandboxed external-map
iframe/localStorage errors in that fixture setup. Photo access is captured in
its unavailable-data state; these do not certify successful map/photo loading.
Fixture/user-authored English content is not treated as translated UI copy.

The native exports are JavaScript/assets only (`--no-bytecode`), not signed
device builds, simulator runs, installation tests or store acceptance checks.
Android keyboard configuration takes effect in a new native build; Expo Go
alone is not proof that the standalone configuration works.

The 80 interaction cases ran before the final native-only `collapsable={false}`
measurement guard; the subsequent web export and screenshot refresh include it.
It does not change web layout, event handlers or data operations.
The final native exports and TypeScript/lint checks include that guard as well.

Still test on a physical small iPhone and Android phone, then a larger phone:

1. Reload the updated app and switch English/Sorani both ways. Check `ئێمە`,
   `ئەم`, words with a medial ئ, and final ئ in labels, bold headings and inputs.
2. Open chat, comments, profile editing and each creation form. Focus the first
   and last input, type multiline text, dismiss the keyboard and return. Verify
   the submit control, draft and navigation remain usable.
3. Check notch/Dynamic Island, home indicator, Android gesture navigation and
   three-button navigation. Rotate if supported by the app's orientation policy.
4. Increase system text size and display zoom. Check tabs, swipe notices, full
   profile actions, the match dialog and long Sorani labels without overlap.
5. Use VoiceOver/TalkBack for navigation and form focus. Check native photo,
   camera and location permission dialogs, including denial and cancellation.

These are remaining acceptance checks, not reasons to claim the app is already
100 percent verified on every device.
