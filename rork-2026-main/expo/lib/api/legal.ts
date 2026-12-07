import Constants from "expo-constants";
import { Platform } from "react-native";
import { CURRENT_LEGAL_POLICY_LOCALE, CURRENT_LEGAL_POLICY_VERSIONS } from "@/lib/legal/policies";
import { isSupabaseAuthEnabled, supabase } from "@/lib/supabase/client";

export type LegalConsentStatus = {
  requiresConsent: boolean;
  missingPolicyTypes: string[];
  currentVersions: Record<string, string>;
  acceptedVersions: Record<string, string>;
};

function firstRow(value: unknown): Record<string, unknown> | null {
  if (Array.isArray(value)) return (value[0] as Record<string, unknown> | undefined) ?? null;
  return value && typeof value === "object" ? value as Record<string, unknown> : null;
}

export async function fetchMyLegalConsentStatus(client = supabase): Promise<LegalConsentStatus> {
  if (!isSupabaseAuthEnabled()) {
    return { requiresConsent: false, missingPolicyTypes: [], currentVersions: {}, acceptedVersions: {} };
  }

  const { data, error } = await client.rpc("my_legal_consent_status");
  if (error) throw error;
  const row = firstRow(data);
  if (!row || typeof row.requires_consent !== "boolean") throw new Error("Could not verify legal consent.");
  return {
    requiresConsent: row?.requires_consent === true,
    missingPolicyTypes: Array.isArray(row?.missing_policy_types) ? row.missing_policy_types.filter((item): item is string => typeof item === "string") : [],
    currentVersions: row?.current_versions && typeof row.current_versions === "object" ? row.current_versions as Record<string, string> : {},
    acceptedVersions: row?.accepted_versions && typeof row.accepted_versions === "object" ? row.accepted_versions as Record<string, string> : {},
  };
}

export async function acceptCurrentLegalPolicies(source: "email_registration" | "google_registration" | "apple_registration" | "reconsent", client = supabase): Promise<void> {
  if (!isSupabaseAuthEnabled()) return;
  const { error } = await client.rpc("accept_current_legal_policies", {
    accepted_policy_versions: CURRENT_LEGAL_POLICY_VERSIONS,
    acceptance_locale: CURRENT_LEGAL_POLICY_LOCALE,
    acceptance_source: source,
    client_platform: Platform.OS,
    client_app_version: Constants.expoConfig?.version ?? null,
  });
  if (error) throw error;
}
