// Generated from packages/shared/src/languagePackContract.ts. Do not edit; run scripts/language-pack-build.cjs.
import { LANGUAGE_TEMPLATE_RULE_VERSION, languageTemplateIssue } from "./languageTemplateRules";

export const LANGUAGE_PACK_FORMAT = "kurdlove.language-pack.v1";
export const LANGUAGE_PACK_LIMITS = Object.freeze({ bytes: 2 * 1024 * 1024, messages: 10000, timeoutMs: 10000 });
export type LanguagePackBuild = { scope: string; sourceHash: string; appVersion: string; locale: string;
  direction: "ltr" | "rtl"; fallbackLocale: string; fontId: string; publicOrigin: string; sources: readonly string[] };
export type LanguagePackPin = { sha256: string; bytes: number; version: number };
// Trust must come from a reviewed build or independently authenticated release authority, never a cache or the downloaded body.
export type TrustedLanguageRelease = { scope: string; active: LanguagePackPin | null; fallback: LanguagePackPin | null };
export type LanguagePack = { format: typeof LANGUAGE_PACK_FORMAT; sourceHash: string; appVersion: string;
  templateVersion: typeof LANGUAGE_TEMPLATE_RULE_VERSION; locale: string; direction: "ltr" | "rtl";
  fallbackLocale: string; fontId: string; version: number; messages: Array<{ source: string; value: string }> };
export class LanguagePackError extends Error {
  constructor(public readonly code: "INVALID_PACK" | "INCOMPATIBLE_PACK" | "INVALID_RELEASE" | "PACK_TOO_LARGE" | "HASH_MISMATCH") {
    super(code); this.name = "LanguagePackError";
  }
}
const validHash = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.exec(value)?.[0] === value;
const positive = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0 && (value as number) < Number.MAX_SAFE_INTEGER;
const validLocale = (value: unknown): value is string => {
  try { return typeof value === "string" && value.length <= 64 && Intl.getCanonicalLocales(value)[0] === value; } catch { return false; }
};
function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new LanguagePackError("INVALID_PACK");
  const record = value as Record<string, unknown>;
  if (Object.keys(record).length !== keys.length || keys.some(key => !Object.hasOwn(record, key))) throw new LanguagePackError("INVALID_PACK");
  return record;
}
export function languagePackByteLength(raw: string) {
  return new TextEncoder().encode(raw).byteLength;
}
export function validateLanguagePackBuild(build: LanguagePackBuild): LanguagePackBuild {
  let origin: URL;
  try { origin = new URL(build.publicOrigin); } catch { throw new LanguagePackError("INVALID_RELEASE"); }
  if (!validHash(build.scope) || !validHash(build.sourceHash) || !validLocale(build.locale) || !validLocale(build.fallbackLocale) ||
    !["ltr", "rtl"].includes(build.direction) || typeof build.appVersion !== "string" ||
    !/^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$/.test(build.appVersion) || build.appVersion.length > 80 ||
    typeof build.fontId !== "string" || !/^[A-Za-z0-9_+-]{1,100}$/.test(build.fontId) ||
    origin.protocol !== "https:" || origin.origin !== build.publicOrigin || origin.username || origin.password ||
    !Array.isArray(build.sources) || !build.sources.length || build.sources.length > LANGUAGE_PACK_LIMITS.messages ||
    build.sources.some(source => typeof source !== "string" || !source.trim() || source.length > 32767) ||
    new Set(build.sources).size !== build.sources.length) throw new LanguagePackError("INVALID_RELEASE");
  return Object.freeze({ ...build, sources: Object.freeze([...build.sources]) });
}
export function validateLanguageRelease(build: LanguagePackBuild, release: TrustedLanguageRelease | null): TrustedLanguageRelease | null {
  if (release === null) return null;
  try {
    object(release, ["scope", "active", "fallback"]);
    if (release.scope !== build.scope || release.active === null && release.fallback !== null) throw new Error();
    const pin = (value: LanguagePackPin | null) => {
      if (value === null) return null;
      object(value, ["sha256", "bytes", "version"]);
      if (!validHash(value.sha256) || !positive(value.bytes) || value.bytes > LANGUAGE_PACK_LIMITS.bytes || !positive(value.version)) throw new Error();
      return Object.freeze({ sha256: value.sha256, bytes: value.bytes, version: value.version });
    };
    const active = pin(release.active), fallback = pin(release.fallback);
    if (active && fallback?.sha256 === active.sha256) throw new Error();
    return Object.freeze({ scope: release.scope, active, fallback });
  } catch { throw new LanguagePackError("INVALID_RELEASE"); }
}

export function decodeLanguagePack(raw: string, build: LanguagePackBuild, pin: LanguagePackPin): LanguagePack {
  if (typeof raw !== "string" || raw.length > LANGUAGE_PACK_LIMITS.bytes) throw new LanguagePackError("PACK_TOO_LARGE");
  const bytes = languagePackByteLength(raw);
  if (bytes > LANGUAGE_PACK_LIMITS.bytes) throw new LanguagePackError("PACK_TOO_LARGE");
  if (bytes !== pin.bytes) throw new LanguagePackError("INVALID_PACK");
  let row: Record<string, unknown>;
  try { row = object(JSON.parse(raw), ["format", "sourceHash", "appVersion", "templateVersion", "locale", "direction", "fallbackLocale", "fontId", "version", "messages"]); }
  catch { throw new LanguagePackError("INVALID_PACK"); }
  if (row.format !== LANGUAGE_PACK_FORMAT || row.templateVersion !== LANGUAGE_TEMPLATE_RULE_VERSION ||
    row.sourceHash !== build.sourceHash || row.appVersion !== build.appVersion || row.locale !== build.locale ||
    row.direction !== build.direction || row.fallbackLocale !== build.fallbackLocale || row.fontId !== build.fontId ||
    row.version !== pin.version) throw new LanguagePackError("INCOMPATIBLE_PACK");
  if (!Array.isArray(row.messages) || !row.messages.length || row.messages.length > LANGUAGE_PACK_LIMITS.messages) throw new LanguagePackError("INVALID_PACK");
  const sources = new Set(build.sources); let previous: string | null = null;
  const messages = row.messages.map(value => {
    const item = object(value, ["source", "value"]);
    if (typeof item.source !== "string" || !sources.has(item.source) || previous !== null && item.source <= previous ||
      typeof item.value !== "string" || !item.value.trim() || languageTemplateIssue(item.source, item.value)) throw new LanguagePackError("INVALID_PACK");
    previous = item.source; return { source: item.source, value: item.value };
  });
  const result: LanguagePack = { format: LANGUAGE_PACK_FORMAT, sourceHash: build.sourceHash, appVersion: build.appVersion,
    templateVersion: LANGUAGE_TEMPLATE_RULE_VERSION, locale: build.locale, direction: build.direction,
    fallbackLocale: build.fallbackLocale, fontId: build.fontId, version: pin.version, messages };
  // One canonical byte representation also rejects duplicate JSON keys and hidden extra fields.
  if (JSON.stringify(result) !== raw) throw new LanguagePackError("INVALID_PACK");
  return result;
}

export function languagePackCacheKey(build: LanguagePackBuild, pin: LanguagePackPin) {
  return `kurdlove.language-pack.v1.${build.scope}.${build.sourceHash}.${build.locale}.${pin.sha256}`;
}
export function languagePackUrl(build: LanguagePackBuild, pin: LanguagePackPin) {
  return `${build.publicOrigin}/language-packs/${pin.sha256}.json`;
}
