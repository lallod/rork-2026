import type { UserProfile } from "@/types/domain";
import { getProfileCompletionReport } from "@/lib/profiles/profileCompletion";

export interface ProfileHealthIssue {
  key: string;
  label: string;
  severity: "info" | "warning";
}

export interface ProfileHealthReport {
  completionScore: number;
  issues: ProfileHealthIssue[];
  hasIssues: boolean;
}

export function getProfileHealthReport(profile: UserProfile): ProfileHealthReport {
  const completion = getProfileCompletionReport(profile);
  const issues: ProfileHealthIssue[] = [
    ...completion.missingRequiredFields.map((field) => ({
      key: field.key,
      label: `Missing ${field.label.toLowerCase()}`,
      severity: "warning" as const,
    })),
    ...completion.missingRecommendedFields.map((field) => ({
      key: field.key,
      label: `Missing ${field.label.toLowerCase()}`,
      severity: "info" as const,
    })),
  ];

  return {
    completionScore: completion.completionScore,
    issues,
    hasIssues: issues.length > 0,
  };
}
