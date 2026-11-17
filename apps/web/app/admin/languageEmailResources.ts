import catalog from "./language-catalog.generated.json";
import mapping from "./language-export.generated.json";
import source from "./language-source.generated.json";
import { providerEmailTextPreview } from "../../../../packages/shared/src/providerEmailText";
import type { WorkbookReview } from "./languageImportTypes";

const digest = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))),
  byte => byte.toString(16).padStart(2, "0")).join("");

export function hasProviderEmailChanges(review: WorkbookReview) {
  return review.valid && review.changes.some(change => change.sheet === "Resources" && change.field === "Proposed translation"
    && mapping.resources.some(row => row.id === change.id && row.key.startsWith("email.")));
}

export async function createProviderEmailReview(review: WorkbookReview) {
  if (!hasProviderEmailChanges(review) || review.issueCount !== 0 || review.issues.length !== 0 || !/^[a-f0-9]{64}$/.test(review.fingerprint)) {
    throw new Error("A valid workbook with email text changes is required.");
  }
  // Snapshot before async hashing so a replaced workbook cannot alter this preview.
  const changes = review.changes.map(change => ({ ...change })), code = review.locale, fingerprint = review.fingerprint;
  const language = catalog.languages.find(row => row.code === code);
  const registry = { en: "en-US", ckb: "ckb-IQ" };
  const capture = structuredClone(mapping.providerEmails), rows = mapping.resources.filter(row => row.key.startsWith("email.")).map(row => ({ ...row }));
  const candidates = structuredClone(mapping.providerEmailSubjects);
  const sources = mapping.sources.filter(row => row.file === capture.sourceFile);
  const candidateSources = mapping.sources.filter(row => row.file === candidates.sourceFile);
  if (!language || !Object.hasOwn(registry, code) || registry[code as keyof typeof registry] !== language.locale
    || language.direction !== (code === "ckb" ? "rtl" : "ltr") || mapping.catalogHash !== catalog.sourceHash
    || mapping.sourceAppVersion !== catalog.sourceAppVersion || sources.length !== 1 || sources[0].sha256 !== capture.sourceHash
    || !/^[a-f0-9]{64}$/.test(capture.sourceHash) || capture.configurationVerified || capture.editingAvailable
    || capture.sourceBasis !== "supabase-dashboard-subject-input-and-preview-iframe-body"
    || candidates.configurationVerified || candidates.status !== "human-review-required-not-active"
    || candidates.sourceBasis !== "upstream-default-candidate-not-effective-config" || candidateSources.length !== 1
    || candidateSources[0].sha256 !== candidates.sourceHash || !/^[a-f0-9]{64}$/.test(candidates.sourceHash)
    || candidates.rows.length !== 5 || JSON.stringify(candidates.rows.map(row => row.template).sort()) !== JSON.stringify([...capture.missingSubjects].sort())
    || capture.templates.length !== 13 || rows.length !== capture.rows.length + candidates.rows.length || new Set(rows.map(row => row.key)).size !== rows.length) {
    throw new Error("Email source or language identity mismatch.");
  }
  const selected = changes.filter(change => change.sheet === "Resources" && change.field === "Proposed translation" && rows.some(row => row.id === change.id));
  if (new Set(selected.map(row => row.id)).size !== selected.length) throw new Error("Duplicate email proposal.");
  const resources: Array<{ id: string; key: string; sourceHash: string; source: string; text: string; previewText: string;
    htmlText: string; origin: string }> = [];
  const specs = [...capture.rows.map(row => ({ ...row, file: capture.sourceFile,
    delivery: "provider-preview-only; SMTP/locale/delivery integration and human review required" })),
    ...candidates.rows.map(row => ({ ...row, file: candidates.sourceFile,
      delivery: "upstream-subject-candidate-only; effective provider configuration and human review unverified" }))];
  for (const spec of specs) {
    const row = rows.find(row => row.key === spec.key);
    if (!row || row.source !== spec.source || row.id !== `resource.${await digest(row.key)}` || row.sourceHash !== await digest(spec.source)
      || row.file !== spec.file || row.status !== "requires-review-not-active"
      || row.delivery !== spec.delivery) throw new Error("Email resource identity mismatch.");
    const before = code === "en" ? row.source : row.translation, change = selected.find(change => change.id === row.id);
    if (change && (change.before !== before || change.source !== row.source || !change.reviewOnly || change.after === before)) throw new Error("Stale email proposal.");
    const text = change?.after ?? before;
    if (row.key.endsWith(".subject-candidate") && text.length > 200) throw new Error("Email subject candidate is too long.");
    const previewText = providerEmailTextPreview(row.source, text, false);
    resources.push({ id: row.id, key: row.key, sourceHash: row.sourceHash, source: row.source, text, previewText,
      htmlText: providerEmailTextPreview(row.source, text), origin: change ? "workbook-proposal" : "existing-review-draft" });
  }
  const get = (key: string) => { const row = resources.find(row => row.key === key); if (!row) throw new Error("Missing email text"); return row; };
  const templates = capture.templates.map(template => {
    const subjectCandidate = candidates.rows.find(row => row.template === template.id);
    const blocks = template.blocks.map(block => {
      if (block.tag === "token" && block.key === null) return { tag: "token", text: "{{ .Token }}", html: '<p><bdi dir="ltr">{{ .Token }}</bdi></p>' };
      if (!block.key || !["h2", "p", "link"].includes(block.tag)) throw new Error("Unsupported email block");
      const row = get(block.key);
      const body = row.htmlText.replace(/\{\{ \.([A-Za-z]+) \}\}/g, match => `<bdi dir="auto">${match}</bdi>`);
      return { tag: block.tag, text: row.previewText, html: block.tag === "link" ? `<p><a href="{{ .ConfirmationURL }}">${body}</a></p>` : `<${block.tag}>${body}</${block.tag}>` };
    });
    return { id: template.id, subject: template.subjectKey ? get(template.subjectKey).previewText : null,
      subjectCandidate: subjectCandidate ? { text: get(subjectCandidate.key).previewText,
        resourceKey: subjectCandidate.key, status: "human-review-required-not-active", sourceBasis: candidates.sourceBasis } : null,
      subjectStatus: template.subjectStatus, noticeEnabled: template.noticeEnabled, sourcePreviewBodyHash: template.previewBodyHash,
      blocks: blocks.map(({ tag, text }) => ({ tag, text })),
      previewHtml: `<div lang="${language.locale}" dir="${language.direction}">\n${blocks.map(block => block.html).join("\n")}\n</div>` };
  });
  const document = { format: "kurdlove.provider-email-review.v1", status: "review-only-not-connected", locale: language.locale,
    direction: language.direction, proposalFingerprint: fingerprint, catalogHash: catalog.sourceHash, mappingHash: mapping.sourceHash,
    currentSourceHash: source.sourceHash, sourceCaptureHash: capture.sourceHash, sourceBasis: capture.sourceBasis, capturedOn: capture.capturedOn,
    approval: "not-granted", activation: "not-requested", delivery: "not-requested", runtimeReady: false,
    configurationVerified: false, missingSubjects: capture.missingSubjects,
    subjectCandidateSource: candidates,
    requiredReview: ["human-language-and-security-copy", "provider-effective-template-confirmation", "missing-subject-resolution", "trusted-recipient-locale-integration", "SMTP-configuration", "physical-email-and-deep-link-test"],
    boundary: "Preview capture and local review only, not provider configuration or a deployable email package. No delivered messages, recipients or token values are included. Notice flags are observations only. No email sent, saved, approved or activated.",
    excludedChanges: changes.length - selected.length, resources, templates, previewSha256: await digest(JSON.stringify(templates)) };
  return { document, filename: `kurdlove-email-${code}-${fingerprint.slice(0, 12)}-review.json` };
}
