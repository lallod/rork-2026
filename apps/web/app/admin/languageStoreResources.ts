import catalog from "./language-catalog.generated.json";
import mapping from "./language-export.generated.json";
import source from "./language-source.generated.json";
import metadata from "../../../../docs/store-submission/store-metadata.json";
import { RESOURCE_TEXT_LIMITS, reviewLengthIssue, textReviewRules } from "./languageTextRules";
import type { WorkbookReview } from "./languageImportTypes";

export const STORE_REVIEW_FORMAT = "kurdlove.store-text-review.v1";
export const STORE_FIELDS = [
  { key: "store.apple.name", store: "apple", field: "name", label: "Name", section: "App Information" },
  { key: "store.apple.subtitle", store: "apple", field: "subtitle", label: "Subtitle", section: "App Information" },
  { key: "store.apple.promotionalText", store: "apple", field: "promotionalText", label: "Promotional Text", section: "Platform Version" },
  { key: "store.apple.description", store: "apple", field: "description", label: "Description", section: "Platform Version" },
  { key: "store.apple.keywords", store: "apple", field: "keywords", label: "Keywords", section: "Platform Version" },
  { key: "store.google.appName", store: "google", field: "appName", label: "App name", section: "Main store listing" },
  { key: "store.google.shortDescription", store: "google", field: "shortDescription", label: "Short description", section: "Main store listing" },
  { key: "store.google.fullDescription", store: "google", field: "fullDescription", label: "Full description", section: "Main store listing" },
] as const;
export const STORE_LOCALE_SOURCES = {
  apple: "https://developer.apple.com/help/app-store-connect/reference/app-information/app-store-localizations",
  google: "https://support.google.com/googleplay/android-developer/answer/9844778?hl=en",
  checkedAt: "2026-10-07",
} as const;
const sourceFile = "docs/store-submission/store-metadata.json";
const encoder = new TextEncoder();
const digest = async (text: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text))),
  byte => byte.toString(16).padStart(2, "0")).join("");

function storeText(value: string, optional = false) {
  if (optional && value === "") return null;
  if (typeof value !== "string" || !value.trim() || value.length > 32767
    || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffe\uffff]/.test(value)) throw new Error("Invalid store review text.");
  for (let index = 0; index < value.length; index++) {
    const unit = value.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(++index);
      if (!(next >= 0xdc00 && next <= 0xdfff)) throw new Error("Invalid store review Unicode.");
    } else if (unit >= 0xdc00 && unit <= 0xdfff) throw new Error("Invalid store review Unicode.");
  }
  return value;
}

export function hasStoreTextChanges(review: WorkbookReview) {
  return review.valid && review.changes.some(change => change.sheet === "Resources" && change.field === "Proposed translation"
    && mapping.resources.some(row => row.id === change.id && STORE_FIELDS.some(field => field.key === row.key)));
}

export async function createStoreTextReview(review: WorkbookReview) {
  if (!hasStoreTextChanges(review) || review.issueCount !== 0 || review.issues.length !== 0 || !/^[a-f0-9]{64}$/.test(review.fingerprint)) {
    throw new Error("A valid workbook with store text changes is required.");
  }
  const language = catalog.languages.find(row => row.code === review.locale);
  const supportedRegistry = { en: "en-US", ckb: "ckb-IQ" };
  if (!language || !Object.hasOwn(supportedRegistry, language.code)
    || supportedRegistry[language.code as keyof typeof supportedRegistry] !== language.locale
    || mapping.catalogHash !== catalog.sourceHash || catalog.sourceAppVersion !== metadata.app.version) {
    throw new Error("Store source or language identity mismatch.");
  }
  // Snapshot the proposal before async checks. This artifact cannot authorize a store upload.
  const fingerprint = review.fingerprint, locale = language.locale;
  const changes = review.changes.map(change => ({ ...change }));
  const selected = changes.filter(change => change.sheet === "Resources" && change.field === "Proposed translation"
    && mapping.resources.some(row => row.id === change.id && STORE_FIELDS.some(field => field.key === row.key)));
  if (new Set(selected.map(change => change.id)).size !== selected.length) throw new Error("Duplicate store proposal.");
  const resources: Array<{ id: string; key: string; store: string; field: string; label: string; section: string;
    sourceHash: string; text: string | null; origin: string; used: number; limit: number; unit: string; file: string | null }> = [];
  const files: Array<{ name: string; content: string }> = [];
  for (const field of STORE_FIELDS) {
    const matches = mapping.resources.filter(row => row.key === field.key), row = matches[0];
    const current = (metadata[field.store] as Record<string, unknown>)[field.field];
    if (matches.length !== 1 || row.source !== current || row.sourceHash !== await digest(row.source)
      || row.id !== `resource.${await digest(field.key)}` || row.file !== sourceFile
      || row.delivery !== "store-portal-required-draft-copy-H07-review" || row.status !== "requires-review-not-active") {
      throw new Error("Store text source has changed. Refresh its resource mapping first.");
    }
    const baseline = language.code === "en" ? row.source : row.translation;
    const change = selected.find(value => value.id === row.id);
    if (change && (change.source !== row.source || change.before !== baseline || !change.reviewOnly || change.after === baseline)) {
      throw new Error("Store proposal does not match the checked source.");
    }
    const text = storeText(change ? change.after : baseline, !change);
    const rules = textReviewRules("resource", row.source, [], field.key), limit = RESOURCE_TEXT_LIMITS[field.key];
    if (!limit || (text !== null && reviewLengthIssue(rules, text))) throw new Error(`Store text exceeds its documented limit: ${field.key}`);
    const target = text === null ? null : `review/${locale}/${field.store}/${field.field}.txt`;
    if (target !== null && text !== null) files.push({ name: target, content: text });
    files.push({ name: `source/en-US/${field.store}/${field.field}.txt`, content: storeText(row.source)! });
    resources.push({ ...field, id: row.id, sourceHash: row.sourceHash, text,
      origin: change ? "workbook-proposal" : text === null ? "missing-translation" : "existing-review-draft",
      used: text === null ? 0 : limit.unit === "utf8" ? encoder.encode(text).byteLength : text.length,
      limit: limit.limit, unit: limit.unit, file: target });
  }
  const artifacts = [];
  for (const file of files) artifacts.push({ name: file.name, bytes: encoder.encode(file.content).byteLength, sha256: await digest(file.content) });
  const missing = resources.filter(row => row.text === null).map(row => row.key);
  const manifest = {
    format: STORE_REVIEW_FORMAT, status: "review-only-not-uploaded", locale, direction: language.direction,
    sourceAppVersion: catalog.sourceAppVersion, sourceMetadataStatus: metadata.status,
    proposalFingerprint: fingerprint, catalogHash: catalog.sourceHash, mappingHash: mapping.sourceHash, currentSourceHash: source.sourceHash,
    storeSourceHash: await digest(JSON.stringify(resources.map(({ key, sourceHash }) => ({ key, sourceHash })))),
    approval: "not-granted", upload: "not-requested", publication: "not-requested", publishReady: false,
    portalLocale: language.code === "en" ? { apple: "en-US", google: "en-US" } : { apple: null, google: null },
    localeStatus: language.code === "en" ? "listed-in-provider-documentation-not-portal-verified" : "not-listed-in-provider-documentation-review-only",
    localeEvidence: STORE_LOCALE_SOURCES,
    requiredReview: ["human-language-review", "H07-payment-and-feature-claims", "safety-and-legal-copy", "current-portal-locale-and-limits"],
    completeness: { present: resources.length - missing.length, total: resources.length, missing },
    lengthBasis: "Existing repository limits, including UTF-8 bytes for Apple keywords. Portal acceptance is still required.",
    boundary: "Text review only, not an upload package. No screenshots, URLs, privacy declarations, reviewer accounts or credentials are included. Missing translations are never replaced with English. Store language availability is separate from in-app language support.",
    excludedChanges: changes.length - selected.length,
    resources: resources.map(({ text: _text, ...row }) => row), artifacts,
  };
  return { manifest, files, filename: `kurdlove-store-texts-${language.code}-${fingerprint.slice(0, 12)}-review.zip` };
}

export async function storeTextReviewZip(review: WorkbookReview) {
  const result = await createStoreTextReview(review);
  const { ZipWriter, BlobWriter, TextReader } = await import("@zip.js/zip.js");
  const writer = new ZipWriter(new BlobWriter("application/zip"), { useWebWorkers: false, level: 0 });
  for (const file of [...result.files, { name: "review-manifest.json", content: JSON.stringify(result.manifest, null, 2) + "\n" }]) {
    await writer.add(file.name, new TextReader(file.content));
  }
  return { blob: await writer.close(), filename: result.filename };
}
