# Screenshot Production Matrix

Status: Capture plan ready. Final images require the signed release candidate, physical-device QA and rights-cleared review data.

## Required Asset Set

| Store asset | Production target | Notes |
| --- | --- | --- |
| Apple iPhone screenshots | 1290 x 2796 portrait, 8 scenes | Accepted 6.9-inch candidate size. Confirm current App Store Connect slots when uploading. Apple permits 1-10 screenshots. |
| Google phone screenshots | 1080 x 1920 portrait, same 8 scenes | Use actual app UI. Google requires at least two phone screenshots; the full set gives functional coverage. |
| Google feature graphic | 1024 x 500 | Brand-led, no fake UI, pricing, rankings or time-sensitive claims. |
| Google high-resolution icon | 512 x 512 PNG | Derive from the approved app icon without screenshots or promotional text. |
| Apple app icon | Supplied through the native asset catalog | Validate transparency and rendered corners in the signed archive. |

Do not stretch screenshots between aspect ratios. Capture each store target from a matching emulator/device configuration.

## Eight-Scene Storyboard

| # | Surface and state | Suggested caption | Data required | Safety check |
| --- | --- | --- | --- | --- |
| 1 | Welcome or completed-home entry | `Kurdish connections, in one community` | Clean release start state | No setup warning, localhost URL or beta copy. |
| 2 | Discover profile | `Discover people who share what matters` | Rights-cleared adult QA profile with complete photos and bio | No real private data; no synthetic person presented as verified. |
| 3 | Mutual match and conversation | `Match, then talk privately` | Existing match plus realistic text/image/voice states | Hide email, IDs, precise location and timestamps that identify testers. |
| 4 | Community feed and story rail | `Share moments with the community` | Posts, story, comments and reactions | No placeholder, unsafe content or fabricated popularity claims. |
| 5 | Questions and answers | `Ask, answer and help each other` | One useful question with multiple concise answers | No medical/legal guarantee or unsupported expert claim. |
| 6 | Event detail | `Find events and manage your RSVP` | Future event with organizer and capacity | Do not imply ticket sales or guaranteed attendance. |
| 7 | Service detail | `Find services from community members` | Complete provider listing and review | Do not imply KurdLove processes payment, vets quality or guarantees providers. |
| 8 | Safety and privacy | `Control who can reach you` | Safety/Settings surface showing report, block, privacy or deletion controls | Avoid showing an actual report victim or sensitive support case. |

## Capture Procedure

1. Freeze the exact release commit, version and production configuration.
2. Install the signed candidate, not the web preview or development client.
3. Use a dedicated screenshot account populated only with rights-cleared adult QA content.
4. Resolve camera, photo, microphone, location and notification prompts before capture unless a permission prompt itself is the subject.
5. Set a consistent status-bar time, appearance, locale and text size.
6. Capture each scene at the native target size without browser chrome, debug overlays or editing handles.
7. Add only modest captions outside the captured UI; do not cover controls or misrepresent behavior.
8. Export PNG/JPEG within each console's current size limits and visually inspect at 100%.
9. Compare every caption with the submitted binary and store description.
10. Archive the source capture, final asset, device profile, app version and commit SHA.

## Rejection Checks

- No admin screens, dashboards or moderation evidence appear in consumer screenshots.
- No lorem ipsum, stock ratings, impossible match counts or invented endorsements.
- No child or ambiguous-age profile imagery.
- No private email, password, push token, UUID, exact coordinate or internal project name.
- No payment/subscription UI while payments are disabled.
- No Apple device frame in Google assets or Android frame in Apple assets.
- No language-specific screenshot is uploaded to a locale the app UI does not support.
- No image claims that all profiles are verified, all events are safe or all services are trusted.

## Localization Boundary

Submit only `en-US` metadata and screenshots for v1 unless the entire visible flow, permission text, policy text, error handling and reviewer path are translated and device-tested. A language preference or auto-translation option is not equivalent to a localized app binary.
