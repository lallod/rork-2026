import { languageTemplateIssue, languageTemplateParameters } from "./languageTemplateRules";

export const PROFILE_CHOICE_FORMAT = "kurdlove.profile-choice-review.v1";
export const PROFILE_CHOICE_FIELDS = [
  { table: "profile_option_groups", column: "label", storage: "text", use: "group-heading", delivery: "display-only", nullable: false },
  { table: "profile_option_groups", column: "description", storage: "text", use: "admin-description-not-fetched-by-app", delivery: "review-only", nullable: true },
  { table: "profile_options", column: "label", storage: "text", use: "option-label-and-accessibility", delivery: "display-only-preserve-original-selection", nullable: false },
  { table: "profile_options", column: "keywords", storage: "text[]", use: "search-aliases-not-visible-labels", delivery: "add-localized-aliases-preserve-originals", nullable: false },
] as const;
export const PROFILE_CHOICE_SOURCE_FILES = [
  "docs/i18n/backend-text-field-register.csv",
  "supabase/migrations/202606280012_admin_dashboard_v2.sql",
  "rork-2026-main/expo/lib/api/profileOptions.ts",
  "rork-2026-main/expo/components/ProfileChoiceControls.tsx",
] as const;

type Group = { id: string; slug: string; label: string; description: string | null; active: boolean; sort_order: number };
type Option = { id: string; group_slug: string; value: string; label: string; keywords: string[]; active: boolean; sort_order: number };
export type ProfileChoiceSnapshot = {
  format: "kurdlove.profile-choice-source.v1";
  scope: { environment: "local-fixture" | "staging" | "production"; project: string; sourceLocale: "en-US" };
  capturedAt: string;
  groups: Group[];
  options: Option[];
};
type ReviewRow = { id: string; table: string; recordId: string; column: string; index: number | null;
  source: string; sourceHash: string; groupSlug: string; active: boolean; use: string; delivery: string };
export type ProfileChoiceProposal = {
  format: typeof PROFILE_CHOICE_FORMAT;
  sourceFingerprint: string;
  locale: "en-US" | "ckb-IQ";
  changes: Array<{ id: string; sourceHash: string; translation: string }>;
};
const encoder = new TextEncoder();
const sha256 = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))),
  byte => byte.toString(16).padStart(2, "0")).join("");
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const slug = /^[a-z][a-z0-9_]{0,127}$/;

function record(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    || Reflect.ownKeys(value).some(key => typeof key !== "string")
    || Object.keys(value).sort().join(",") !== [...keys].sort().join(",")
    || Object.values(Object.getOwnPropertyDescriptors(value)).some(descriptor => !Object.hasOwn(descriptor, "value"))) {
    throw new Error("Unexpected profile-choice source shape.");
  }
  return value as Record<string, unknown>;
}
function text(value: unknown, allowEmpty = false): string {
  if (typeof value !== "string" || (!allowEmpty && !value.trim()) || value.length > 32767 || languageTemplateParameters(value) === null
    || /[\u007f-\u009f]/.test(value)) throw new Error("Invalid profile-choice text.");
  return value;
}
function state(row: Record<string, unknown>) {
  if (typeof row.id !== "string" || !uuid.test(row.id) || typeof row.active !== "boolean"
    || typeof row.sort_order !== "number" || !Number.isSafeInteger(row.sort_order)) throw new Error("Invalid profile-choice identity or state.");
}

export function checkedProfileChoiceSource(value: unknown): ProfileChoiceSnapshot {
  const input = record(value, ["format", "scope", "capturedAt", "groups", "options"]);
  const scope = record(input.scope, ["environment", "project", "sourceLocale"]);
  if (input.format !== "kurdlove.profile-choice-source.v1" || !["local-fixture", "staging", "production"].includes(scope.environment as string)
    || typeof scope.project !== "string" || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(scope.project) || scope.sourceLocale !== "en-US"
    || typeof input.capturedAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(input.capturedAt)
    || !Number.isFinite(Date.parse(input.capturedAt)) || new Date(input.capturedAt).toISOString() !== input.capturedAt
    || !Array.isArray(input.groups) || !Array.isArray(input.options) || input.groups.length > 200 || input.options.length > 5000) {
    throw new Error("Invalid or oversized profile-choice snapshot.");
  }
  let size = 0, fieldCount = 0;
  const boundedText = (value: unknown, optional = false) => {
    const result = text(value, optional); size += result.length;
    if (size > 1_000_000) throw new Error("Profile-choice source exceeds the local review bound.");
    return result;
  };
  const groupIds = new Set(), groupSlugs = new Set<string>(), optionIds = new Set(), optionKeys = new Set();
  const groups = input.groups.map(value => {
    const row = record(value, ["id", "slug", "label", "description", "active", "sort_order"]); state(row);
    if (typeof row.slug !== "string" || !slug.test(row.slug) || groupIds.has(row.id) || groupSlugs.has(row.slug)) throw new Error("Duplicate or invalid group identity.");
    groupIds.add(row.id); groupSlugs.add(row.slug);
    return { id: row.id as string, slug: row.slug, label: boundedText(row.label),
      description: row.description === null ? null : boundedText(row.description, true), active: row.active as boolean, sort_order: row.sort_order as number };
  });
  const options = input.options.map(value => {
    const row = record(value, ["id", "group_slug", "value", "label", "keywords", "active", "sort_order"]); state(row);
    if (typeof row.group_slug !== "string" || !groupSlugs.has(row.group_slug) || optionIds.has(row.id)
      || !Array.isArray(row.keywords) || row.keywords.length > 100) throw new Error("Invalid option identity or group reference.");
    const storedValue = boundedText(row.value), key = JSON.stringify([row.group_slug, storedValue]);
    if (optionKeys.has(key)) throw new Error("Duplicate profile option value within a group.");
    optionIds.add(row.id); optionKeys.add(key);
    return { id: row.id as string, group_slug: row.group_slug, value: storedValue, label: boundedText(row.label),
      keywords: row.keywords.map(keyword => boundedText(keyword)), active: row.active as boolean, sort_order: row.sort_order as number };
  });
  fieldCount = groups.reduce((count, group) => count + 1 + Number(group.description !== null && group.description !== ""), 0)
    + options.reduce((count, option) => count + 1 + option.keywords.length, 0);
  if (fieldCount > 12000) throw new Error("Profile-choice source has too many review fields.");
  // IDs/values are opaque identity, never trimmed, normalized, translated or used as object keys.
  return { format: input.format, scope: { environment: scope.environment as ProfileChoiceSnapshot["scope"]["environment"],
    project: scope.project, sourceLocale: "en-US" }, capturedAt: input.capturedAt, groups, options };
}

async function catalogFor(source: ProfileChoiceSnapshot, locale: "en-US" | "ckb-IQ") {
  if (locale !== "en-US" && locale !== "ckb-IQ") throw new Error("Unsupported registered profile-choice locale.");
  const sourceFingerprint = await sha256(JSON.stringify(source));
  const rows: ReviewRow[] = [];
  const append = async (table: string, recordId: string, column: string, index: number | null, value: string, groupSlug: string, active: boolean) => {
    const spec = PROFILE_CHOICE_FIELDS.find(field => field.table === table && field.column === column)!;
    rows.push({ id: `profile-choice.${await sha256(JSON.stringify([table, recordId, column, index]))}`,
      table, recordId, column, index, source: value, sourceHash: await sha256(value), groupSlug, active, use: spec.use, delivery: spec.delivery });
  };
  for (const group of source.groups) {
    await append("profile_option_groups", group.id, "label", null, group.label, group.slug, group.active);
    if (group.description !== null && group.description !== "") await append("profile_option_groups", group.id, "description", null, group.description, group.slug, group.active);
  }
  for (const option of source.options) {
    const active = option.active && source.groups.find(group => group.slug === option.group_slug)!.active;
    await append("profile_options", option.id, "label", null, option.label, option.group_slug, active);
    for (let index = 0; index < option.keywords.length; index++) await append("profile_options", option.id, "keywords", index, option.keywords[index], option.group_slug, active);
  }
  return { format: PROFILE_CHOICE_FORMAT, sourceFingerprint, locale, direction: locale === "ckb-IQ" ? "rtl" : "ltr",
    sourceScope: source.scope, capturedAt: source.capturedAt, rows,
    approval: "not-granted", activation: "not-requested", sourceCompleteness: "not-proven-by-snapshot",
    boundary: "Local review only. A source snapshot is not proof of current live rows, authorization, completeness or language approval. Identity, selection values and original search aliases must remain unchanged." };
}

export async function createProfileChoiceCatalog(input: unknown, locale: "en-US" | "ckb-IQ") {
  return catalogFor(checkedProfileChoiceSource(input), locale);
}

export async function previewProfileChoiceProposal(input: unknown, proposal: unknown) {
  const source = checkedProfileChoiceSource(input);
  const value = record(proposal, ["format", "sourceFingerprint", "locale", "changes"]);
  if (value.format !== PROFILE_CHOICE_FORMAT || typeof value.sourceFingerprint !== "string" || !/^[a-f0-9]{64}$/.test(value.sourceFingerprint)
    || !Array.isArray(value.changes) || value.changes.length > 12000) throw new Error("Invalid profile-choice proposal.");
  // Capture caller data before any await; partial proposals retain explicit untranslated source.
  let translationSize = 0;
  const changes = value.changes.map(change => {
    const row = record(change, ["id", "sourceHash", "translation"]);
    if (typeof row.id !== "string" || !/^profile-choice\.[a-f0-9]{64}$/.test(row.id)
      || typeof row.sourceHash !== "string" || !/^[a-f0-9]{64}$/.test(row.sourceHash)) throw new Error("Invalid profile-choice proposal identity.");
    const translation = text(row.translation); translationSize += translation.length;
    if (translationSize > 2_000_000) throw new Error("Profile-choice proposal exceeds the local review bound.");
    return { id: row.id, sourceHash: row.sourceHash, translation };
  });
  const fingerprint = value.sourceFingerprint, locale = value.locale as "en-US" | "ckb-IQ";
  const catalog = await catalogFor(source, locale);
  if (catalog.sourceFingerprint !== fingerprint) throw new Error("Profile-choice source changed. Review a fresh snapshot.");
  const byId = new Map(catalog.rows.map(row => [row.id, row])), translated = new Map<string, string>();
  for (const change of changes) {
    const row = byId.get(change.id);
    if (!row || translated.has(row.id) || row.sourceHash !== change.sourceHash || languageTemplateIssue(row.source, change.translation)) {
      throw new Error("Unknown, duplicate, stale or invalid profile-choice translation.");
    }
    translated.set(row.id, change.translation);
  }
  const rows = catalog.rows.map(row => ({ ...row, translation: translated.get(row.id) ?? null,
    status: translated.has(row.id) ? "unapproved-proposal" : "missing-translation" }));
  const byField = new Map(rows.map(row => [JSON.stringify([row.table, row.recordId, row.column, row.index]), row.translation]));
  const lookup = (table: string, recordId: string, column: string, index: number | null = null) =>
    byField.get(JSON.stringify([table, recordId, column, index])) ?? null;
  const groups = source.groups.map(group => ({ id: group.id, slug: group.slug, active: group.active, sort_order: group.sort_order,
    sourceLabel: group.label, displayLabel: lookup("profile_option_groups", group.id, "label") ?? group.label,
    description: { source: group.description, proposed: lookup("profile_option_groups", group.id, "description"), appUsage: "not-fetched" },
    options: source.options.filter(option => option.group_slug === group.slug).map(option => {
      const localizedKeywords = option.keywords.flatMap((_, index) => {
        const translated = lookup("profile_options", option.id, "keywords", index); return translated === null ? [] : [translated];
      });
      const displayLabel = lookup("profile_options", option.id, "label") ?? option.label;
      return { id: option.id, active: option.active && group.active, sort_order: option.sort_order,
        sourceLabel: option.label, displayLabel,
        selection: { valueMode: option.value, legacyLabelMode: option.label },
        originalKeywords: [...option.keywords], localizedKeywords,
        searchTerms: [...new Set([option.label, displayLabel, option.value, ...option.keywords, ...localizedKeywords])] };
    }) }));
  return { ...catalog, rows, groups, missing: rows.filter(row => row.translation === null).map(row => row.id),
    previewOnly: true, approval: "not-granted", activation: "not-requested",
    integrationBoundary: "Display fields are a separate preview model, not replacement input to profileOptionsForGroup or profileInterestGroupsFromMasterData. Those helpers can persist source labels; never replace them with translated labels." };
}
