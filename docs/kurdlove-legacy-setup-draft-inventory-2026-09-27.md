# Legacy Setup Draft Inventory

Date: 27 September 2026. Scope: registration and profile-setup draft formats in repository history, not every message/media/demo store. No real device payload was inspected, exported, migrated or deleted.

## Evidence

Examined the complete available history of `rork-2026-main/expo/lib/onboarding/onboardingDraft.ts` and its registration/profile call sites at current HEAD `69f65838`.

| Historical revision | Observed change | Provenance consequence |
| --- | --- | --- |
| `88f184e9` | Introduced both unversioned keys below; registration reader accepts `photoUris` and a `photoUrl` fallback | Neither format records its backend project; registration has no account ID |
| `038def03` | Added optional registration `inviteCode` | An invitation is not proof that this device record belongs to the current account/project |
| `410544b7` | Added policy/sensitive-data consent, policy version and pending-email fields | Saved booleans/email are not verified consent or ownership evidence for migration |
| `67fb5b1e` | Removed `inviteCode` from the typed registration draft/reader | Old records may still contain this field; the key/format did not change |
| `2f13ed53` | Added a per-runtime storage queue | No project/mode/version envelope or cross-client provenance was added |

No earlier format with a verified project binding was found in this file's available history. This does not prove that every installed device or uncommitted historical build used these exact formats.

## Formats

### Anonymous Registration

- Exact key: `kurdlove.authRegistrationDraft`.
- Top-level fields observed: `mode`, `displayName`, `gender`, `birthDate`, `photoUris`, `email`, `updatedAt`; later optional `inviteCode`, `acceptedLegalPolicies`, `acceptedSensitiveData`, `acceptedPolicyVersion`, `pendingEmailConfirmation`, `pendingEmailAddress`.
- The old reader also accepted a single `photoUrl`. No separate writer for that alias was found in this file's available history.
- The old writer spread the supplied object. The declared interface was not runtime validation or a guarantee that extra fields were absent.
- Missing timestamps could be replaced by the current time when read. `updatedAt` therefore cannot prove record age or origin.
- There is no verified account ID, mode/environment identity, schema version or backend URL in this address/envelope. A later successful login cannot establish ownership of the old anonymous draft.

### Profile Setup

- Key: `kurdlove.onboardingDraft.${userId}`; supplied by the old screen from `profile.id`.
- Value: `activeStep`, `updatedAt`, `fields`; old writes also spread the supplied draft.
- The old screen included name, birthday, gender, location/coordinates, profile text, interests, photos and cultural/dating selections in `fields`.
- No project or live/local mode binding exists. Matching the current user ID alone is not enough to establish the originating backend/environment.
- Loose parsing/clamping of old data is not a migration validator. Identity fields and temporary/signed photo references must not be restored through a general object spread.

## Current Decision

1. Detect these exact old keys by name only. Do not open their payload merely because a user signs in or completes setup.
2. Keep current version-2 account/project/mode-scoped data separate. Do not rename legacy keys into the new namespace.
3. Preserve the old bytes on save, repair, logout and account cleanup. Keep unresolved cleanup visible where account deletion encounters an unproven related record.
4. Do not infer provenance from email, display name, city, language, policy version, timestamps or the currently configured backend.
5. Do not transfer old consent automatically, restore locked identity fields, dereference old photos or generate a migration timestamp that pretends the original data is verified.

This is a completed code-history inventory, **not completed legacy recovery or erasure**.

## Remaining Implementation Gates

1. Establish independently verifiable origin and ownership for a specific old format/record. The stored fields above cannot provide it on their own. If no evidence exists, keep recovery unavailable rather than silently choosing the current account.
2. Separate content recovery from an explicit device-level disposal policy. A verified account-deletion receipt only authorizes that account's bound records, not all anonymous/legacy device data. No device-wide purge is implemented here.
3. For any approved recovery path, define a strict field allowlist, size limits and explicit confirmation. Re-enter consent and use current verified identity/media flows. Never silently replace a newer version-2 draft.
4. Define coordination with old clients that do not understand modern locks/reset markers. A new client alone cannot prevent an older app or independent native process from recreating a legacy key.
5. Test interrupted migration, changed account/project, duplicate windows, write/read failures, unsupported versions and retries. Native process death, OS backups and restoration still require device acceptance.
6. Keep encryption, backup exclusions and protocol-marker retention as separate work. Unknown data should not be read or rewritten just to claim that encryption migration is complete.

Next local engineering review: inventory current sensitive storage and platform backup configuration before choosing an encryption/migration design. Legacy recovery remains a provenance gate, not a task that can be completed by repeating a scan.
