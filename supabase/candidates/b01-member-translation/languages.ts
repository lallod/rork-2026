export type MemberTranslationLanguage = "en" | "ckb" | "kmr" | "nb" | "ar";
export type MemberTranslationProvider = "azure-standard" | "google-nmt";

const providerCodes: Readonly<Record<MemberTranslationProvider, Readonly<Record<MemberTranslationLanguage, string>>>> = {
  "azure-standard": { en: "en", ckb: "ku", kmr: "kmr", nb: "nb", ar: "ar" },
  "google-nmt": { en: "en", ckb: "ckb", kmr: "ku", nb: "no", ar: "ar" },
};

function normalized(value: unknown): string | null {
  return typeof value === "string" && value.length <= 40 ? value.trim().toLowerCase() : null;
}

function provider(value: unknown): MemberTranslationProvider | null {
  return value === "azure-standard" || value === "google-nmt" ? value : null;
}

/** Internal codes stay provider-neutral: bare `ku` is intentionally ambiguous. */
export function canonicalMemberTranslationLanguage(value: unknown): MemberTranslationLanguage | null {
  const match = /^(en|ckb|kmr|nb|ar)(?:-(?:[a-z]{2}|[0-9]{3}))?$/.exec(normalized(value) ?? "");
  return match ? match[1] as MemberTranslationLanguage : null;
}

export function resolveMemberTranslationTarget(input: {
  contentLanguage: unknown;
  appLanguage: unknown;
  kurdishVariant: unknown;
}): MemberTranslationLanguage | null {
  switch (normalized(input.contentLanguage)) {
    case "same as app": return canonicalMemberTranslationLanguage(input.appLanguage);
    case "english": return "en";
    case "norwegian": return "nb";
    case "arabic": return "ar";
    case "kurdish": {
      const variant = normalized(input.kurdishVariant);
      return variant === "sorani" ? "ckb" : variant === "kurmanji" ? "kmr" : null;
    }
    default: return null;
  }
}

/** A language match is not consent, authorization or permission to call a provider. */
export function memberTranslationProviderCode(providerValue: unknown, languageValue: unknown): string | null {
  const selected = provider(providerValue);
  const language = canonicalMemberTranslationLanguage(languageValue);
  return selected && language ? providerCodes[selected][language] : null;
}

export function memberTranslationLanguageFromProvider(providerValue: unknown, languageValue: unknown): MemberTranslationLanguage | null {
  const selected = provider(providerValue);
  const code = normalized(languageValue);
  if (!selected || !code) return null;
  const match = Object.entries(providerCodes[selected]).find(([, value]) => value === code);
  return match ? match[0] as MemberTranslationLanguage : null;
}
