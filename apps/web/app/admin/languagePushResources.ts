import catalog from "./language-catalog.generated.json";
import mapping from "./language-export.generated.json";
import source from "./language-source.generated.json";
import { PRIVATE_PUSH_FIELDS, PRIVATE_PUSH_SOURCE_FILE, renderPrivatePushReview } from "../../../../packages/shared/src/privatePushReview";
import type { WorkbookReview } from "./languageImportTypes";

export const PUSH_REVIEW_FORMAT = "kurdlove.private-push-review.v1";
const encoder = new TextEncoder();
const digest = async (text: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text))),
  byte => byte.toString(16).padStart(2, "0")).join("");

export function hasPrivatePushChanges(review: WorkbookReview) {
  return review.valid && review.changes.some(change => change.sheet === "Resources" && change.field === "Proposed translation"
    && mapping.resources.some(row => row.id === change.id && PRIVATE_PUSH_FIELDS.some(field => field.key === row.key)));
}

export async function createPrivatePushReview(review: WorkbookReview) {
  if (!hasPrivatePushChanges(review) || review.issueCount !== 0 || review.issues.length !== 0 || !/^[a-f0-9]{64}$/.test(review.fingerprint)) {
    throw new Error("A valid workbook with private notification text changes is required.");
  }
  const language = catalog.languages.find(row => row.code === review.locale);
  const registry = { en: "en-US", ckb: "ckb-IQ" };
  const workerSources = mapping.sources.filter(row => row.file === PRIVATE_PUSH_SOURCE_FILE);
  if (!language || !Object.hasOwn(registry, language.code) || registry[language.code as keyof typeof registry] !== language.locale
    || mapping.catalogHash !== catalog.sourceHash || mapping.sourceAppVersion !== catalog.sourceAppVersion
    || workerSources.length !== 1 || !/^[a-f0-9]{64}$/.test(workerSources[0].sha256)) {
    throw new Error("Private notification source or language identity mismatch.");
  }
  const fingerprint = review.fingerprint, locale = language.locale, direction = language.direction;
  const changes = review.changes.map(change => ({ ...change }));
  const selected = changes.filter(change => change.sheet === "Resources" && change.field === "Proposed translation"
    && mapping.resources.some(row => row.id === change.id && PRIVATE_PUSH_FIELDS.some(field => field.key === row.key)));
  if (new Set(selected.map(change => change.id)).size !== selected.length) throw new Error("Duplicate private notification proposal.");
  const resources = [];
  for (const spec of PRIVATE_PUSH_FIELDS) {
    const matches = mapping.resources.filter(row => row.key === spec.key), row = matches[0];
    if (matches.length !== 1 || row.source !== spec.source || row.id !== `resource.${await digest(spec.key)}`
      || row.sourceHash !== await digest(spec.source) || row.file !== PRIVATE_PUSH_SOURCE_FILE
      || row.delivery !== "server-template-adapter-required" || row.status !== "requires-review-not-active") {
      throw new Error("Private notification source changed. Refresh its resource mapping first.");
    }
    const baseline = language.code === "en" ? row.source : row.translation;
    const change = selected.find(value => value.id === row.id);
    if (change && (change.source !== row.source || change.before !== baseline || !change.reviewOnly || change.after === baseline)) {
      throw new Error("Private notification proposal does not match the checked source.");
    }
    resources.push({ id: row.id, key: spec.key, field: spec.field, source: spec.source, sourceHash: row.sourceHash,
      text: change ? change.after : baseline, origin: change ? "workbook-proposal" : "existing-review-draft",
      limit: spec.limit, unit: "utf16" });
  }
  // Both fields are checked as one pair. Missing/invalid copy cannot silently mix languages.
  const preview = renderPrivatePushReview({ title: resources[0].text, body: resources[1].text });
  const sourcePreview = renderPrivatePushReview({ title: PRIVATE_PUSH_FIELDS[0].source, body: PRIVATE_PUSH_FIELDS[1].source });
  const document = {
    format: PUSH_REVIEW_FORMAT, status: "review-only-not-connected", locale, direction,
    sourceAppVersion: catalog.sourceAppVersion, proposalFingerprint: fingerprint,
    catalogHash: catalog.sourceHash, mappingHash: mapping.sourceHash, currentSourceHash: source.sourceHash,
    workerSource: { file: PRIVATE_PUSH_SOURCE_FILE, sha256: workerSources[0].sha256, basis: "recorded-normalized-source-not-live-proof" },
    approval: "not-granted", activation: "not-requested", delivery: "not-requested", runtimeReady: false,
    requiredReview: ["human-language-review", "literal-copy-privacy-review", "trusted-recipient-locale-integration", "physical-lock-screen-fit"],
    boundary: "Static text review only. No sender, message, device token, routing data, recipient or language guessing is used. This file cannot authorize notification delivery. Literal copy still requires privacy review.",
    lengthBasis: "Conservative local review bounds reuse the worker's public title/body bounds; not a provider payload or device fit guarantee.",
    excludedChanges: changes.length - selected.length, resources, preview, sourcePreview,
    previewSha256: await digest(JSON.stringify(preview)),
  };
  return { document, filename: `kurdlove-private-push-${language.code}-${fingerprint.slice(0, 12)}-review.json` };
}
