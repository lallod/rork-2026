export const CURRENT_LEGAL_POLICY_VERSION = "2026-08-02";
// The published documents are English even when the surrounding UI is translated.
export const CURRENT_LEGAL_POLICY_LOCALE = "en";

export type LegalPolicyType = "terms" | "privacy" | "community_guidelines" | "safety" | "sensitive_data";

export const CURRENT_LEGAL_POLICIES: ReadonlyArray<{
  type: LegalPolicyType;
  title: string;
  summary: string;
  version: string;
}> = [
  { type: "terms", title: "Terms of Service", summary: "Use accurate information, act lawfully, respect other members, and follow moderation decisions.", version: CURRENT_LEGAL_POLICY_VERSION },
  { type: "privacy", title: "Privacy Policy", summary: "Account, profile, location preference, messaging, service, event, payment, and safety data are used to operate and protect KurdLove.", version: CURRENT_LEGAL_POLICY_VERSION },
  { type: "community_guidelines", title: "Community Guidelines", summary: "Harassment, hate, threats, scams, spam, impersonation, and unsafe services or events are not allowed.", version: CURRENT_LEGAL_POLICY_VERSION },
  { type: "safety", title: "Safety Policy", summary: "Use reporting, blocking, verification, privacy controls, and safe offline meeting practices.", version: CURRENT_LEGAL_POLICY_VERSION },
  { type: "sensitive_data", title: "Sensitive Profile Data", summary: "Kurdish identity, religion, dating preferences, and related profile data are processed for matching and community features.", version: CURRENT_LEGAL_POLICY_VERSION },
] as const;

export const CURRENT_LEGAL_POLICY_VERSIONS = Object.fromEntries(
  CURRENT_LEGAL_POLICIES.map((policy) => [policy.type, policy.version]),
) as Record<LegalPolicyType, string>;
