import type { UserProfile } from "@/types/domain";

export type DiscoveryFilters = {
  language: string;
  dialect: string;
  education: string;
  smoking: "" | "never" | "occasionally" | "regularly";
};

export const EMPTY_DISCOVERY_FILTERS: DiscoveryFilters = {
  language: "", dialect: "", education: "", smoking: "",
};

const text = (value: unknown) => typeof value === "string" && value.length <= 120 ? value.trim() : "";
const key = (value: string) => value.normalize("NFKC").trim().toLowerCase();

export function readDiscoveryFilters(value: unknown): DiscoveryFilters {
  const row = value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
  return {
    language: text(row.language),
    dialect: text(row.dialect),
    education: text(row.education),
    smoking: ["never", "occasionally", "regularly"].includes(String(row.smoking))
      ? row.smoking as DiscoveryFilters["smoking"] : "",
  };
}

export function matchesDiscoveryFilters(profile: UserProfile, filters: DiscoveryFilters): boolean {
  if (filters.language && !(profile.kurdishCulture.otherLanguages ?? []).some(value => key(value) === key(filters.language))) return false;
  if (filters.dialect && !(profile.kurdishCulture.dialect ?? "").split(",").some(value => key(value) === key(filters.dialect))) return false;
  if (filters.education && key(profile.education ?? "") !== key(filters.education)) return false;
  // An unanswered smoking field must never become a positive "never" match.
  if (filters.smoking && profile.dating.smoking !== filters.smoking) return false;
  return true;
}
