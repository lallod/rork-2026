import { parseLanguageReview, type LanguageReviewInput } from "../../../../packages/shared/src/languageDraftContract";
import type { WorkbookReview } from "./languageImportTypes";
import { LANGUAGE_REVIEW_RULE_VERSION } from "./languageTextRules";

export const REVIEW_RECORD_FORMAT = "kurdlove.language-review-preparation.v1";
export const REVIEW_FILE_LIMIT = 10 * 1024 * 1024;
export type ReviewFile = { name: string; size: number; sha256: string };
export type ReviewBinding = { locale: string; proposalFingerprint: string; catalogHash: string; mappingHash: string;
  sourceHash: string; ruleVersion: string };
export type PreparedReviewRecord = { format: typeof REVIEW_RECORD_FORMAT; status: "local-preparation";
  binding: ReviewBinding; file: ReviewFile; review: LanguageReviewInput; preparedAt: string;
  approval: "not-granted"; activation: "not-requested" };
export type ReviewFormInput = { kind: LanguageReviewInput["kind"]; reviewer: string; reviewedAt: string;
  confirmations: { linguistic: boolean; context: boolean; critical: boolean } };
const hash = /^[a-f0-9]{64}$/;

export function reviewFileError(name: string, size: number): string | null {
  if (!name || name.length > 240 || /[\u0000-\u001f\u007f/\\\u202a-\u202e\u2066-\u2069]/.test(name) ||
    !/\.(pdf|txt|xlsx|png|jpe?g)$/i.test(name)) return "Choose a PDF, TXT, XLSX, PNG or JPG review document with a plain filename.";
  if (!Number.isSafeInteger(size) || size < 1 || size > REVIEW_FILE_LIMIT) return "The review document must be between 1 byte and 10 MB.";
  return null;
}

// Evidence stays opaque: no parser, preview, executable content or upload is involved.
export async function identifyReviewFile(name: string, size: number, bytes: ArrayBuffer): Promise<ReviewFile> {
  const error = reviewFileError(name, size);
  if (error || bytes.byteLength !== size) throw new Error(error || "The document size changed. Select it again.");
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return { name, size, sha256: Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("") };
}

export function prepareReviewRecord(binding: ReviewBinding, proposal: WorkbookReview, file: ReviewFile,
  input: ReviewFormInput, now = new Date()): PreparedReviewRecord {
  if (!proposal.valid || proposal.issueCount !== 0 || proposal.issues.length || !proposal.changes.length ||
    proposal.locale !== binding.locale || proposal.fingerprint !== binding.proposalFingerprint ||
    ![binding.proposalFingerprint, binding.catalogHash, binding.mappingHash, binding.sourceHash, file.sha256].every(value => typeof value === "string" && value.length === 64 && hash.test(value)) ||
    !["en", "ckb"].includes(binding.locale) || binding.ruleVersion !== LANGUAGE_REVIEW_RULE_VERSION) {
    throw new Error("The proposal or source identity is unavailable. Check a fresh workbook first.");
  }
  const error = reviewFileError(file.name, file.size);
  if (error) throw new Error(error);
  let review: LanguageReviewInput;
  try { review = parseLanguageReview({ ...input, evidenceHash: file.sha256 }); }
  catch { throw new Error("Enter the reviewer, a valid review time, and all three confirmations."); }
  if (!Number.isFinite(now.getTime()) || Date.parse(review.reviewedAt) > now.getTime()) {
    throw new Error("The review time cannot be in the future.");
  }
  // Project explicit fields; a local preparation is never a server receipt or approval command.
  return { format: REVIEW_RECORD_FORMAT, status: "local-preparation",
    binding: { locale: binding.locale, proposalFingerprint: binding.proposalFingerprint, catalogHash: binding.catalogHash,
      mappingHash: binding.mappingHash, sourceHash: binding.sourceHash, ruleVersion: binding.ruleVersion },
    file: { name: file.name, size: file.size, sha256: file.sha256 }, review, preparedAt: now.toISOString(),
    approval: "not-granted", activation: "not-requested" };
}
