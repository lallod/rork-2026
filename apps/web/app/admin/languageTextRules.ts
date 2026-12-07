import { LANGUAGE_TEMPLATE_TEXT_LIMIT, languageTemplateParameters } from "../../../../packages/shared/src/languageTemplateRules";

export const LANGUAGE_REVIEW_RULE_VERSION = "kurdlove.text-review.v1";
export type ReviewClass = "auth" | "safety" | "legal" | "billing" | "deletion";
export type RuleOccurrence = { file: string; line: number;
  render: { maxLines: number; ellipsizeMode: string | null } | null;
  quantityBranch: { selector: string; line: number; peerId: string | null } | null };
export type TextReviewRules = {
  version: string; requiredReview: Array<ReviewClass | "unclassified">;
  basis: "located-critical-context" | "unclassified-context" | "resource-adapter";
  length: { limit: number; unit: "utf16" | "utf8"; basis: string } | null;
  layout: Array<{ file: string; line: number; maxLines: number; ellipsizeMode: string | null }>;
  plural: { mode: "code-selected-quantity" | "quantity-parameter-review" | "named-interpolation" | "literal-phrase-review" | "adapter-required";
    parameters: string[]; peerIds: string[] };
  storageLimit: number; approval: "blocked";
};

// Conservative review requirements from the owning source area, never a human approval or general-text exemption.
const criticalAreas: Array<[ReviewClass[], RegExp]> = [
  [["auth"], /\/app\/auth\.tsx$|\/lib\/auth\/|\/lib\/api\/auth\.ts$|\/lib\/supabase\/auth(?:Storage)?\.ts$|\/functions\/admin-auth-user-action\//],
  [["safety"], /\/app\/(?:report|safety|photo-access)\.tsx$|\/lib\/api\/(?:reports|safety)\.ts$|\/lib\/supabase\/reportMedia\.ts$|\/functions\/(?:moderate-report|admin-update-safety-data)\//],
  [["legal", "safety"], /\/app\/legal-consent\.tsx$|\/lib\/privacy\//],
  [["billing", "legal"], /\/app\/premium\.tsx$|\/lib\/(?:payments|membership)\/|\/lib\/api\/membership\.ts$|\/functions\/(?:create-payment-checkout|payment-webhook|service-listing-payment-confirmed)\//],
  [["auth", "safety", "legal", "deletion"], /\/app\/(?:settings-detail|edit-profile|onboarding-profile)\.tsx$|\/app\/\(tabs\)\/profile\/settings\.tsx$/],
  [["deletion", "legal"], /\/functions\/(?:delete-account-soft|process-account-deletions)\//],
];

// Mirrors existing repository submission checks, not a claim about current store-portal rules.
export const RESOURCE_TEXT_LIMITS: Record<string, { limit: number; unit: "utf16" | "utf8"; basis: string }> = Object.fromEntries([
  ["store.apple.name", 30, "utf16"], ["store.apple.subtitle", 30, "utf16"], ["store.apple.promotionalText", 170, "utf16"],
  ["store.apple.description", 4000, "utf16"], ["store.apple.keywords", 100, "utf8"],
  ["store.google.appName", 30, "utf16"], ["store.google.shortDescription", 80, "utf16"], ["store.google.fullDescription", 4000, "utf16"],
].map(([key, limit, unit]) => [key, { limit, unit, basis: "scripts/store-submission-package-check.cjs; portal validation still required" }])) as Record<string, { limit: number; unit: "utf16" | "utf8"; basis: string }>;

export function textReviewRules(kind: "runtime" | "dynamic" | "resource", source: string, occurrences: readonly RuleOccurrence[], resourceKey?: string): TextReviewRules {
  const required = new Set<ReviewClass>();
  for (const occurrence of occurrences) for (const [classes, pattern] of criticalAreas) if (pattern.test(occurrence.file)) for (const value of classes) required.add(value);
  if (kind === "resource") { required.add("legal"); if (resourceKey?.startsWith("native.") || resourceKey?.startsWith("push.") || resourceKey?.startsWith("email.")) required.add("safety"); }
  const parameters = languageTemplateParameters(source) || [];
  const quantity = parameters.filter(value => /^(?:count|total|quantity|amount|age|days?|hours?|minutes?|seconds?|years?|[a-z]+Count|[a-z]+Total)$/i.test(value.replace(/[{}]/g, "")));
  const branches = occurrences.filter(value => value.quantityBranch);
  return { version: LANGUAGE_REVIEW_RULE_VERSION,
    requiredReview: required.size ? [...required].sort() : ["unclassified"],
    basis: kind === "resource" ? "resource-adapter" : required.size ? "located-critical-context" : "unclassified-context",
    length: kind === "resource" && resourceKey ? RESOURCE_TEXT_LIMITS[resourceKey] || null : null,
    layout: occurrences.flatMap(value => value.render ? [{ file: value.file, line: value.line, ...value.render }] : []),
    plural: { mode: kind !== "runtime" ? "adapter-required" : branches.length ? "code-selected-quantity" : quantity.length ? "quantity-parameter-review"
      : parameters.length ? "named-interpolation" : "literal-phrase-review", parameters: quantity,
      peerIds: [...new Set(branches.flatMap(value => value.quantityBranch?.peerId ? [value.quantityBranch.peerId] : []))].sort() },
    storageLimit: LANGUAGE_TEMPLATE_TEXT_LIMIT, approval: "blocked" };
}

export function reviewLengthIssue(rules: TextReviewRules, value: string): string | null {
  if (!rules.length) return null;
  const count = rules.length.unit === "utf8" ? new TextEncoder().encode(value).byteLength : value.length;
  return count > rules.length.limit ? `This text exceeds the documented ${rules.length.limit} ${rules.length.unit === "utf8" ? "UTF-8 byte" : "UTF-16 unit"} limit.` : null;
}

export function pluralRuleLabel(rules: TextReviewRules): string {
  const labels = { "code-selected-quantity": "Code selects quantity wording; review every linked variant. No ICU forms.",
    "quantity-parameter-review": "Quantity parameter: review zero, one, two and larger values. No ICU forms.",
    "named-interpolation": "Preserve named parameters; phrase review required. No ICU forms.",
    "literal-phrase-review": "Literal phrase; quantity use not ruled out. Context review required.",
    "adapter-required": "Separate template/plural adapter required; review material only." };
  return labels[rules.plural.mode];
}
export function lengthRuleLabel(rules: TextReviewRules): string {
  return rules.length ? `${rules.length.limit} ${rules.length.unit === "utf8" ? "UTF-8 bytes" : "UTF-16 units"}; local submission check`
    : rules.layout.length ? `No character cap; ${rules.layout.length} explicit line constraint(s). Visual review required.`
      : "No proven character cap; visual/context review required.";
}
