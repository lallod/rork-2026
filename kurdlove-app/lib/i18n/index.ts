import { soraniLegacyTranslations } from "@/lib/i18n/soraniLegacy.generated";
import { soraniManualTranslations } from "@/lib/i18n/soraniManual";
import { translateSoraniDynamic } from "@/lib/i18n/soraniDynamic";
import { createAppDateFormatter, createAppNumberFormatter } from "@/lib/i18n/formatters";
import { appLanguagePacks } from "./appLanguagePacks";

export const APP_LANGUAGE_STORAGE_KEY = "app_language";
export const APP_LANGUAGES = [
  { code: "en", label: "English", nativeLabel: "English", shortLabel: "EN", direction: "ltr", htmlLanguage: "en", locale: "en-US", aliases: ["en", "english"] },
  { code: "ckb", label: "Kurdish (Sorani)", nativeLabel: "کوردی (سۆرانی)", shortLabel: "کوردی", direction: "rtl", htmlLanguage: "ckb", locale: "ckb-IQ", aliases: ["ckb", "ku-sorani", "kurdish_sorani", "kurdish (sorani)", "sorani"] },
] as const;

export type AppLanguage = (typeof APP_LANGUAGES)[number]["code"];
export type AppLanguageDefinition = (typeof APP_LANGUAGES)[number];

let activeLanguage: AppLanguage = "en";

function normalizeLookup(value: string) {
  return value
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("en")
    .replace(/[’‘]/g, "'")
    .replace(/\.{3}|…/g, "")
    .replace(/[^\p{L}\p{N}{}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const exactSoraniTranslations = {
  ...soraniLegacyTranslations,
  ...soraniManualTranslations,
};

let normalizedSoraniTranslations: Map<string, string> | undefined;

function lookupNormalizedSorani(source: string) {
  // English, hosted packs and exact Sorani matches do not need this index.
  if (!normalizedSoraniTranslations) {
    const translations = new Map<string, string>();
    for (const [key, translation] of Object.entries(exactSoraniTranslations)) {
      translations.set(normalizeLookup(key), translation);
    }
    normalizedSoraniTranslations = translations;
  }
  return normalizedSoraniTranslations.get(normalizeLookup(source));
}

const languageTranslationResolvers: Partial<Record<AppLanguage, (source: string, includeDynamic: boolean) => string | undefined>> = {
  ckb: (source, includeDynamic) => {
    const direct = exactSoraniTranslations[source];
    const normalized = direct ?? lookupNormalizedSorani(source);
    return normalized ?? (includeDynamic ? translateSoraniDynamic(source) : undefined);
  },
};

export function getAppLanguageDefinition(language: AppLanguage): AppLanguageDefinition {
  return APP_LANGUAGES.find((definition) => definition.code === language) ?? APP_LANGUAGES[0];
}

export function getAppLanguageLocale(language = activeLanguage) {
  return getAppLanguageDefinition(language).locale;
}

export function formatAppDate(value: Date | string | number, options: Intl.DateTimeFormatOptions = {}, language = activeLanguage) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return createAppDateFormatter(getAppLanguageLocale(language), options).format(date);
}

export function formatAppTime(value: Date | string | number, options: Intl.DateTimeFormatOptions = {}, language = activeLanguage) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return createAppDateFormatter(getAppLanguageLocale(language), options).format(date);
}

export function formatAppNumber(value: number, options: Intl.NumberFormatOptions = {}, language = activeLanguage) {
  return createAppNumberFormatter(getAppLanguageLocale(language), options).format(value);
}

export function normalizeAppLanguage(value: string | null | undefined): AppLanguage {
  const normalized = String(value ?? "").trim().toLocaleLowerCase("en");
  return APP_LANGUAGES.find((definition) => definition.aliases.some((alias) => alias === normalized))?.code ?? APP_LANGUAGES[0].code;
}

export function setActiveLanguage(language: AppLanguage) {
  activeLanguage = language;
}

export function getActiveLanguage() {
  return activeLanguage;
}

function interpolate(value: string, params?: Record<string, string | number>) {
  if (!params) return value;
  return value.replace(/\{\{?([a-zA-Z0-9_]+)\}?\}/g, (match, key) => (
    Object.prototype.hasOwnProperty.call(params, key) ? String(params[key]) : match
  ));
}

export function translate(source: string, params?: Record<string, string | number>, language = activeLanguage) {
  const packed = appLanguagePacks.lookup(getAppLanguageLocale(language), source);
  if (packed !== undefined) return interpolate(packed, params);
  if (!source || language === "en") return interpolate(source, params);
  const localized = languageTranslationResolvers[language]?.(source, true);
  return interpolate(localized ?? source, params);
}

export function translateStatic(source: string, params?: Record<string, string | number>, language = activeLanguage) {
  const packed = appLanguagePacks.lookup(getAppLanguageLocale(language), source);
  if (packed !== undefined) return interpolate(packed, params);
  if (!source || language === "en") return interpolate(source, params);
  const localized = languageTranslationResolvers[language]?.(source, false);
  return interpolate(localized ?? source, params);
}

export function translateTextNode(source: string, language = activeLanguage, includeDynamic = true) {
  if (!source) return source;
  const leading = source.match(/^\s*/)?.[0] ?? "";
  const trailing = source.match(/\s*$/)?.[0] ?? "";
  const core = source.slice(leading.length, source.length - trailing.length || undefined);
  if (!core) return source;
  const translated = includeDynamic
    ? translate(core, undefined, language)
    : translateStatic(core, undefined, language);
  return `${leading}${translated}${trailing}`;
}

export function isRtlLanguage(language = activeLanguage) {
  return getAppLanguageDefinition(language).direction === "rtl";
}
