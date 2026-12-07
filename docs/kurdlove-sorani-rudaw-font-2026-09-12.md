# Kurdish Sorani Rudaw Font

Date: 2026-09-12. Scope: the user's requested default Sorani typeface.

## Follow-up: Contextual Shaping

The implementation and test record below describe the initial font integration.
A subsequent user-reported joining defect exposed an important missing check:
Rudaw Bold does not apply all joining features with Kurdish `ckb`/OpenType `KUR`
metadata. It is now inactive. Rudaw Regular remains the default; Noto Sans Arabic
Bold supplies the emphasized face in both app and web. No user text is rewritten.
See `docs/kurdlove-mobile-sorani-follow-up-2026-09-12.md` for the follow-up results.

## Implementation

- Bundled unchanged [Rudaw Regular](https://www.kurdfonts.com/font-info/407) and
  [Rudaw Bold](https://www.kurdfonts.com/font-info/406) in the active Expo app and
  the admin's separate public font directory.
- The existing language provider loads both local faces with `expo-font`.
  Font loading does not block startup; the existing system font is the fallback
  if loading has not completed or fails.
- Shared localized text, nested text, navigation titles and text inputs use
  Rudaw for the Sorani interface. Sorani content in an English interface also
  receives the font. English-only text in the English interface is unchanged.
- Weights below 600 use Regular; weights 600 and above use the actual Bold face.
  Native font aliases use normal weight to avoid requesting an unavailable
  weight variant. Letter spacing is zero for the connected script.
- Admin uses local `@font-face` declarations with `font-display: swap` and an
  Arabic-script `unicode-range`. Existing Latin and monospace stacks remain.
- No backend, authentication, database, account, API or provider settings changed.
  No publication, commit or push was performed for this request.

## Verification

| Check | Result |
| --- | --- |
| Expo TypeScript and lint (`pnpm rork:check`) | Pass |
| Translation checks (`pnpm i18n:check`) | Pass, including 12 new font regression cases |
| Package scripts (`pnpm scripts:check`) | Pass, 290 scripts across 10 packages |
| Fresh Expo fixture web export | Pass |
| Subsequent normal Expo web export | Pass, test access disabled |
| Normal-build signed-out Sorani entry routes | 7 passed, including protected admin entry points |
| Sorani mobile interaction suite | 80 passed, 0 failed, 0 skipped |
| Admin production build | Pass, isolated output `.tmp/rudaw-font-next` |
| Rendered-font browser checks | 13 passed, no page errors or horizontal overflow in sampled app views |
| iOS JavaScript export | Pass; bundle and all 43 referenced assets exist |
| Android JavaScript export | Pass; bundle and all 47 referenced assets exist |
| Font asset identity | Both original SHA-256 hashes match on both native exports and both source locations |

The 12 font regression cases cover regular/bold selection, nested emphasis,
text inputs, user content, unchanged English typography, loading/error fallback,
zero letter spacing, source hashes and admin script-specific font declarations.

The rendered-font check uses Chromium's `CSS.getPlatformFontsForNode`, not just
computed CSS, to confirm that custom Rudaw glyphs actually render. It covers
notification settings, edit profile and feed in English and Sorani at 360px and
1280px, plus an admin login-page font specimen injected only for that test.
No admin login or data mutation was necessary. Screenshots were inspected for
connected letters, clipped text, input styling and placement.

Evidence (local, ignored test output):

- `tmp/rudaw-font-browser/results.json`
- `tmp/rudaw-font-browser/ckb-360-settings.png`
- `tmp/rudaw-font-browser/ckb-360-edit-profile.png`
- `tmp/rudaw-font-browser/ckb-1280-feed.png`
- `tmp/rudaw-font-browser/admin-font-specimen.png`
- `tmp/rudaw-native-export-20260912/metadata.json`

Native bundles:

- iOS: `entry-b801f7995d61d7e0c795047067358592.js`
- Android: `entry-a58d8818fdf3857a7c88cdc68729e69c.js`

The fixture export was replaced with the normal web export after browser
verification: `entry-d19f0c96be82a86db9ce2f1b376cf6bc.js`. The signed-out route
check confirmed RTL rendering, no page/console errors and the expected access
gates. The user's existing Expo development server on port 8098 was left intact.

## Limits and Release Gate

These are local source, export and browser checks, not signed mobile builds or
physical-device acceptance. OS-managed keyboards, permission dialogs and native
system alerts use platform typography. Coverage checks do not replace a human
review of the Sorani wording.

**Before publishing:** verify and record the font's app/web redistribution rights
with the rights holder. A free download is not an explicit distribution license;
the embedded metadata does not establish that permission. See the font asset
[provenance and copyright notes](../rork-2026-main/expo/assets/fonts/README.md).

Earlier release blockers and prior uncommitted fixes remain separate from this
font request. This result does not certify the entire product for release.

## H05: Rights Enquiry 12 October 2026

This is progress on the existing H05 redistribution-rights remainder, not a new
plan, typography change or repetition of the completed shaping tests.

The original [Rudaw Regular download page](https://www.kurdfonts.com/font-info/407)
still exposes TTF/webfont downloads without an explicit app/web redistribution
grant in the retrieved page. The lack of a grant on that page is not proof that
permission cannot be obtained. Other font archives and similarly named domains
are not treated as the rights holder or as a licence for these exact files.

[Rudaw's official contact page](https://rudaw.net/english/categories/contact-us)
lists `portal@rudaw.net`. This is a verified general contact, not a verified
licensing authority. The enquiry therefore asks for the authorised rights contact
and applicable terms instead of assuming Rudaw alone can license files credited
to M&C Saatchi MENA / Brand Central.

### Sending Evidence

- Existing project Gmail account: `kurdish.designer@gmail.com`; no new sign-in,
  credential entry, account or permission change.
- A targeted existing-correspondence search found two old 2012 threads, no recent
  KurdLove font enquiry. The unrelated old messages were not opened or changed.
- One plain-text message sent to `portal@rudaw.net` on 12 October 2026 at 11:35
  Europe/Oslo. No CC, BCC or attachments.
- Subject: `Rudaw font licensing enquiry for KurdLove (iOS, Android and web)`.
- Gmail displayed `Meldingen er sendt`; the resulting sent thread showed the
  project sender, recipient and complete message. This verifies submission, not
  recipient delivery, a reply or distribution permission.
- Existing-account thread reference:
  [Sent enquiry](https://mail.google.com/mail/u/1/#search/in%3Aanywhere+%7Bfrom%3Arudaw.net+to%3Arudaw.net%7D+%7Bfont+Rudaw+KurdLove%7D/KtbxLxGPqDklPQfMNBDssSDMmGgBltdRxB).
  The Gmail account number is session-dependent; use the exact subject and
  project account if the link opens a different account.

### Exact Message

> Hello Rudaw team,
>
> Could you please direct this enquiry to the person responsible for licensing the Rudaw Regular and Rudaw Bold typefaces?
>
> We are preparing KurdLove, a Kurdish community and dating app for adults, with iOS, Android and web interfaces. We would like to clarify permission to bundle the unchanged font files in the apps and self-host them for the web and administration interface. The intended scope includes internal testing, app-store distribution and potential commercial use.
>
> The fonts are listed here:
> https://www.kurdfonts.com/font-info/407
> https://www.kurdfonts.com/font-info/406
>
> The font metadata credits M&C Saatchi MENA / Brand Central. Please confirm who is authorised to license these exact fonts, whether an existing licence covers the uses above, and any required attribution, restrictions, fees or separate app/web terms. If another organisation handles these rights, please share the appropriate contact.
>
> This is a non-binding information request only, not an order or acceptance of licence terms. No font files or user data are attached.
>
> Thank you,
> KurdLove project

### Remaining Acceptance

H05 is partially delivered, not verified. A reply must establish the sender's
authority and identify the exact fonts plus permitted app bundling, self-hosted
web use, testing, commercial distribution, attribution, limitations and fees.
Any proposed purchase or binding licence needs separate owner acceptance. An
acknowledgement, silence or a download link does not close this gate.

Human Sorani proofreading and physical/native accessibility acceptance remain
separate. Rudaw Regular, the inactive diagnostic Bold and the active Noto Bold
fallback are unchanged in both source locations; their SHA-256 values match the
existing provenance record. No font, rendering code, backend, admin deployment,
mobile build or production setting changed. No commit/push or new publication.
Do not resend the same enquiry on an unchanged `Neste`; resume this part with a
reply or a concrete corrected contact.

<a id="h05-rights-thread-check-14-october-2026"></a>
## H05 Rights Thread Check, 14 October 2026

The exact retained enquiry thread was opened in the existing project Gmail
account. It still displayed only the project's message sent on 12 October,
with the same subject and recipient; no reply was visible in that thread.
This is a thread-scoped observation, not proof that no other email has arrived.
No message was sent again, no unrelated correspondence opened, and no account,
attachment, licence, payment or font setting changed. The temporary tab was
closed. Distribution permission and human Sorani proofreading remain open;
the existing technical font/shaping delivery is not reopened.

### Scoped Readback, 21 October 2026

After the owner approved the specific existing-thread read with `fortsett/neste`,
the same enquiry was opened directly in the project Gmail account. The visible
account and thread title matched the recorded enquiry. The thread contained only
the project's message dated 12 October 2026 at 11:35; no reply was visible.

This is a thread-scoped result, not a search of other correspondence or proof
that no separate response exists. No other message or mailbox folder was opened,
no new message was sent, and no licence, payment, account or font setting changed.
The temporary mail tab was closed. Distribution permission remains unverified;
the completed technical font work and the H05 human/native acceptance boundaries
are unchanged. Do not repeat this same read on an unchanged `Neste`; resume with
a new response or another concrete change in the available evidence.
