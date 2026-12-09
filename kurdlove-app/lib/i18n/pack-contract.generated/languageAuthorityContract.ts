// Generated from packages/shared/src/languageAuthorityContract.ts. Do not edit; run scripts/language-pack-build.cjs.
import { validateLanguageRelease, type LanguagePackBuild, type TrustedLanguageRelease } from "./languagePackContract";

export const LANGUAGE_AUTHORITY_FORMAT = "kurdlove.language-authority.v1";
export const LANGUAGE_AUTHORITY_LIMITS = Object.freeze({ bytes: 8192, timeoutMs: 5000, leaseMs: 60000, refreshMs: 30000 });
export type LanguageAuthorityLease = { format: typeof LANGUAGE_AUTHORITY_FORMAT; nonce: string; sequence: number;
  issuedAt: number; expiresAt: number; release: TrustedLanguageRelease };
export const validLanguageNonce = (value: string) => /^[a-f0-9]{64}$/.exec(value)?.[0] === value;
export function languageAuthorityUrl(build: LanguagePackBuild, nonce: string) {
  if (!validLanguageNonce(nonce)) throw new Error("INVALID_AUTHORITY");
  return `${build.publicOrigin}/language-releases/${build.scope}.json?nonce=${nonce}`;
}
export function decodeLanguageAuthority(raw: string, build: LanguagePackBuild, nonce: string, now: number): LanguageAuthorityLease {
  if (typeof raw !== "string" || raw.length > LANGUAGE_AUTHORITY_LIMITS.bytes ||
    new TextEncoder().encode(raw).byteLength > LANGUAGE_AUTHORITY_LIMITS.bytes || !validLanguageNonce(nonce)) throw new Error("INVALID_AUTHORITY");
  const value = JSON.parse(raw) as LanguageAuthorityLease;
  if (!value || Array.isArray(value) || value.format !== LANGUAGE_AUTHORITY_FORMAT || value.nonce !== nonce ||
    !Number.isSafeInteger(value.sequence) || value.sequence < 0 || value.sequence >= Number.MAX_SAFE_INTEGER ||
    !Number.isSafeInteger(value.issuedAt) || !Number.isSafeInteger(value.expiresAt) || !Number.isSafeInteger(now) ||
    value.issuedAt < 0 || value.issuedAt > now + LANGUAGE_AUTHORITY_LIMITS.leaseMs ||
    value.expiresAt <= now || value.expiresAt <= value.issuedAt ||
    value.expiresAt - value.issuedAt > LANGUAGE_AUTHORITY_LIMITS.leaseMs) throw new Error("INVALID_AUTHORITY");
  const release = validateLanguageRelease(build, value.release);
  if (!release) throw new Error("INVALID_AUTHORITY");
  const checked: LanguageAuthorityLease = { format: LANGUAGE_AUTHORITY_FORMAT, nonce, sequence: value.sequence,
    issuedAt: value.issuedAt, expiresAt: value.expiresAt, release };
  // Canonical bytes exclude duplicate keys and unrecognized metadata.
  if (JSON.stringify(checked) !== raw) throw new Error("INVALID_AUTHORITY");
  return Object.freeze(checked);
}
