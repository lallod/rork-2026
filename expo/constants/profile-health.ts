import { UserProfile } from "@/mocks/users";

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
  const issues: ProfileHealthIssue[] = [];

  if (!profile.aboutMe?.trim()) {
    issues.push({ key: "aboutMe", label: "Missing about section", severity: "warning" });
  }

  if (!profile.bio.trim()) {
    issues.push({ key: "bio", label: "Missing short bio", severity: "warning" });
  }

  if (profile.photos.length < 2) {
    issues.push({ key: "photos", label: "Needs more profile photos", severity: "warning" });
  }

  if (profile.interests.length < 3) {
    issues.push({ key: "interests", label: "Too few interests listed", severity: "info" });
  }

  if (!profile.kurdishCulture.connectionToHomeland?.trim()) {
    issues.push({ key: "culture_connection", label: "Missing homeland connection story", severity: "info" });
  }

  if (!profile.kurdishCulture.otherLanguages.length) {
    issues.push({ key: "other_languages", label: "No additional languages listed", severity: "info" });
  }

  if (!profile.dating.idealDate?.trim()) {
    issues.push({ key: "ideal_date", label: "Missing ideal date answer", severity: "info" });
  }

  if (!profile.dating.greenFlags?.length) {
    issues.push({ key: "green_flags", label: "Missing green flags", severity: "info" });
  }

  if (!profile.dating.dealbreakers?.length) {
    issues.push({ key: "dealbreakers", label: "Missing dealbreakers", severity: "info" });
  }

  const totalChecks = 9;
  const completionScore = Math.max(0, Math.round(((totalChecks - issues.length) / totalChecks) * 100));

  return {
    completionScore,
    issues,
    hasIssues: issues.length > 0,
  };
}
