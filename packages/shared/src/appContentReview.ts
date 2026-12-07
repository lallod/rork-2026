import { languageTemplateIssue, languageTemplateParameters } from "./languageTemplateRules";

export const APP_CONTENT_FORMAT = "kurdlove.app-content-review.v1";
export const APP_CONTENT_FIELDS = [
  { table: "app_content_blocks", column: "title", storage: "text", nullable: false, use: "heading-preserve-source-visual-classifier" },
  { table: "app_content_blocks", column: "body", storage: "text", nullable: false, use: "body-text" },
  { table: "app_content_blocks", column: "cta_label", storage: "text", nullable: true, use: "button-label-preserve-source-action" },
] as const;
export const APP_CONTENT_SOURCE_FILES = [
  "docs/i18n/backend-text-field-register.csv",
  "supabase/migrations/202606280012_admin_dashboard_v2.sql",
  "supabase/migrations/202607100016_master_data_release_guards.sql",
  "supabase/migrations/202607100040_settings_policy_content_blocks.sql",
  "supabase/migrations/202608190013_public_content_read_boundary.sql",
  "rork-2026-main/expo/lib/api/content.ts",
  "rork-2026-main/expo/app/welcome.tsx",
  "rork-2026-main/expo/app/settings-detail.tsx",
] as const;

type Column = typeof APP_CONTENT_FIELDS[number]["column"];
type Locale = "en-US" | "ckb-IQ";
type Block = { id: string; slug: string; area: string; title: string; body: string; cta_label: string | null;
  cta_target: string | null; image_key: string | null; locale: "en" | "en-US"; active: boolean; sort_order: number };
export type AppContentSnapshot = {
  format: "kurdlove.app-content-source.v1";
  scope: { environment: "local-fixture" | "staging" | "production"; project: string; sourceLocale: "en-US" };
  capturedAt: string;
  blocks: Block[];
};
export type AppContentProposal = {
  format: typeof APP_CONTENT_FORMAT;
  sourceFingerprint: string;
  locale: Locale;
  changes: Array<{ id: string; sourceHash: string; translation: string }>;
};
const encoder = new TextEncoder();
const sha256 = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))),
  byte => byte.toString(16).padStart(2, "0")).join("");
const hashPattern = /^[a-f0-9]{64}$/;

function record(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    || Reflect.ownKeys(value).length !== keys.length
    || !keys.every(key => { const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return descriptor?.enumerable && Object.hasOwn(descriptor, "value"); })) {
    throw new Error("Unexpected app-content source shape.");
  }
  return value as Record<string, unknown>;
}
function array(value: unknown, maximum: number): unknown[] {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || value.length > maximum
    || Reflect.ownKeys(value).length !== value.length + 1) throw new Error("Invalid or oversized app-content list.");
  for (let index = 0; index < value.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, index);
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor, "value")) throw new Error("Invalid app-content list entry.");
  }
  return value;
}
function text(value: unknown, allowEmpty = false, template = true): string {
  if (typeof value !== "string" || (!allowEmpty && !value.trim()) || value.length > 32767
    || /[\u007f-\u009f]/.test(value)
    || languageTemplateParameters(template ? value : value.replace(/[{}]/g, "")) === null) {
    throw new Error("Invalid app-content text.");
  }
  return value;
}

export function checkedAppContentSource(value: unknown): AppContentSnapshot {
  const input = record(value, ["format", "scope", "capturedAt", "blocks"]);
  const scope = record(input.scope, ["environment", "project", "sourceLocale"]);
  if (input.format !== "kurdlove.app-content-source.v1"
    || !["local-fixture", "staging", "production"].includes(scope.environment as string)
    || typeof scope.project !== "string" || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(scope.project) || scope.sourceLocale !== "en-US"
    || typeof input.capturedAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(input.capturedAt)
    || !Number.isFinite(Date.parse(input.capturedAt)) || new Date(input.capturedAt).toISOString() !== input.capturedAt) {
    throw new Error("Invalid app-content snapshot identity.");
  }
  let size = 0;
  const bounded = (value: unknown, allowEmpty = false, template = true) => {
    const result = text(value, allowEmpty, template); size += result.length;
    if (size > 1_000_000) throw new Error("App-content source exceeds the local review bound.");
    return result;
  };
  const ids = new Set<string>(), slugs = new Set<string>();
  const blocks = array(input.blocks, 2000).map((value): Block => {
    const row = record(value, ["id", "slug", "area", "title", "body", "cta_label", "cta_target", "image_key", "locale", "active", "sort_order"]);
    if (typeof row.id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(row.id)
      || typeof row.active !== "boolean" || typeof row.sort_order !== "number" || !Number.isInteger(row.sort_order)
      || row.sort_order < -2147483648 || row.sort_order > 2147483647 || (row.locale !== "en" && row.locale !== "en-US")) {
      throw new Error("Invalid app-content identity, state or source locale.");
    }
    const slug = bounded(row.slug, false, false), area = bounded(row.area, false, false);
    if (ids.has(row.id) || slugs.has(slug)) throw new Error("Duplicate app-content identity or globally unique slug.");
    ids.add(row.id); slugs.add(slug);
    return { id: row.id, slug, area, title: bounded(row.title, true), body: bounded(row.body, true),
      cta_label: row.cta_label === null ? null : bounded(row.cta_label, true),
      cta_target: row.cta_target === null ? null : bounded(row.cta_target, true, false),
      image_key: row.image_key === null ? null : bounded(row.image_key, true, false),
      locale: row.locale, active: row.active, sort_order: row.sort_order };
  });
  return { format: input.format, scope: { environment: scope.environment as AppContentSnapshot["scope"]["environment"],
    project: scope.project, sourceLocale: "en-US" }, capturedAt: input.capturedAt, blocks };
}

async function catalogFor(source: AppContentSnapshot, locale: Locale) {
  if (locale !== "en-US" && locale !== "ckb-IQ") throw new Error("Unsupported registered app-content locale.");
  const sourceFingerprint = await sha256(JSON.stringify(source));
  const rows: Array<{ id: string; table: "app_content_blocks"; recordId: string; column: Column; source: string;
    sourceHash: string; slug: string; area: string; active: boolean; use: string; review: "human-required" }> = [];
  const omittedFields: Array<{ recordId: string; column: Column; reason: "null" | "blank" }> = [];
  for (const block of source.blocks) for (const spec of APP_CONTENT_FIELDS) {
    const value = block[spec.column];
    if (value === null || !value.trim()) {
      omittedFields.push({ recordId: block.id, column: spec.column, reason: value === null ? "null" : "blank" });
      continue;
    }
    rows.push({ id: `app-content.${await sha256(JSON.stringify([spec.table, block.id, spec.column]))}`,
      table: spec.table, recordId: block.id, column: spec.column, source: value, sourceHash: await sha256(value),
      slug: block.slug, area: block.area, active: block.active, use: spec.use, review: "human-required" });
  }
  return { format: APP_CONTENT_FORMAT, sourceFingerprint, locale, direction: locale === "ckb-IQ" ? "rtl" : "ltr",
    sourceScope: source.scope, capturedAt: source.capturedAt, rows, omittedFields,
    approval: "not-granted", activation: "not-requested", sourceCompleteness: "not-proven-by-snapshot",
    boundary: "Local review only. Snapshot labels do not prove current live rows, authorization, completeness or language approval. Policy and safety wording still requires human review." };
}

export async function createAppContentCatalog(input: unknown, locale: Locale) {
  return catalogFor(checkedAppContentSource(input), locale);
}

export async function previewAppContentProposal(input: unknown, proposal: unknown) {
  const source = checkedAppContentSource(input);
  const value = record(proposal, ["format", "sourceFingerprint", "locale", "changes"]);
  if (value.format !== APP_CONTENT_FORMAT || typeof value.sourceFingerprint !== "string" || !hashPattern.test(value.sourceFingerprint)) {
    throw new Error("Invalid app-content proposal.");
  }
  // Capture untrusted caller input before hashing; later caller mutation cannot change the review.
  let size = 0;
  const changes = array(value.changes, 6000).map(change => {
    const row = record(change, ["id", "sourceHash", "translation"]);
    if (typeof row.id !== "string" || !/^app-content\.[a-f0-9]{64}$/.test(row.id)
      || typeof row.sourceHash !== "string" || !hashPattern.test(row.sourceHash)) throw new Error("Invalid app-content proposal identity.");
    const translation = text(row.translation); size += translation.length;
    if (size > 2_000_000) throw new Error("App-content proposal exceeds the local review bound.");
    return { id: row.id, sourceHash: row.sourceHash, translation };
  });
  const fingerprint = value.sourceFingerprint, locale = value.locale as Locale;
  const catalog = await catalogFor(source, locale);
  if (catalog.sourceFingerprint !== fingerprint) throw new Error("App-content source changed. Review a fresh snapshot.");
  const byId = new Map(catalog.rows.map(row => [row.id, row])), translated = new Map<string, string>();
  for (const change of changes) {
    const row = byId.get(change.id);
    if (!row || translated.has(row.id) || row.sourceHash !== change.sourceHash || languageTemplateIssue(row.source, change.translation)) {
      throw new Error("Unknown, duplicate, stale or invalid app-content translation.");
    }
    translated.set(row.id, change.translation);
  }
  const rows = catalog.rows.map(row => ({ ...row, translation: translated.get(row.id) ?? null,
    status: translated.has(row.id) ? "unapproved-proposal" : "missing-translation" }));
  const byField = new Map(rows.map(row => [JSON.stringify([row.recordId, row.column]), row]));
  const blocks = source.blocks.map(block => {
    const displayField = (column: Column) => {
      const row = byField.get(JSON.stringify([block.id, column]));
      return { source: block[column], proposed: row?.translation ?? null,
        display: row?.translation ?? block[column], status: row?.status ?? "no-source-text" };
    };
    return { source: { ...block },
      // These exact trimmed originals match today's mobile API and must never be translated.
      behavior: { slug: block.slug.trim(), area: block.area.trim(), visualTitle: block.title.trim(),
        actionLabel: block.cta_label?.trim() || null },
      display: { title: displayField("title"), body: displayField("body"), ctaLabel: displayField("cta_label") },
      currentAppEligibility: block.active && Boolean(block.slug.trim() && block.title.trim() && block.body.trim()),
      targetUsage: "not-fetched-by-current-app-do-not-execute",
      review: "human-required" };
  });
  return { ...catalog, rows, blocks, missing: rows.filter(row => row.translation === null).map(row => row.id),
    previewOnly: true, runtimeReady: false, approval: "not-granted", activation: "not-requested",
    integrationBoundary: "Do not pass translated fields into the existing welcome visual classifier or settings action dispatcher. Targets and image keys are preserved as opaque source evidence, not executable links. The app reads only English source rows (en/en-US), and SQL makes slug globally unique. This adapter does not authorize insertion, rendering or activation of proposals." };
}
