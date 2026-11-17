import type { UserProfile } from "@/types/domain";
import { isValidBirthDate } from "@/lib/profile/birthday";

export interface ProfileCompletionField {
  key: string;
  label: string;
}

export interface ProfileCompletionReport {
  isProfileComplete: boolean;
  canUseSwipe: boolean;
  canAppearInSwipe: boolean;
  completionScore: number;
  missingRequiredFields: ProfileCompletionField[];
  missingRecommendedFields: ProfileCompletionField[];
}

function hasText(value?: string | null, minLength = 1) {
  return Boolean(value?.trim() && value.trim().length >= minLength);
}

function hasValidAge(age: number) {
  return Number.isFinite(age) && age >= 18 && age <= 100;
}

function hasValidBirthday(profile: UserProfile) {
  if (!profile.birthDate) {
    return hasValidAge(profile.age);
  }
  return isValidBirthDate(profile.birthDate);
}

function hasCityCountryLocation(profile: UserProfile) {
  const location = profile.location.trim();
  const looksLikeCoordinates = /^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(location);
  if (looksLikeCoordinates) {
    return false;
  }
  const parts = location.split(",").map((part) => part.trim()).filter(Boolean);
  return parts.length >= 2 && hasText(parts[0], 2) && hasText(parts[1], 2);
}

function hasCoordinates(profile: UserProfile) {
  return typeof profile.latitude === "number" && typeof profile.longitude === "number"
    && Number.isFinite(profile.latitude) && Number.isFinite(profile.longitude)
    && Math.abs(profile.latitude) <= 90 && Math.abs(profile.longitude) <= 180;
}

function hasPhotos(profile: UserProfile) {
  return profile.photos.some((photo) => hasText(photo));
}

const REQUIRED_PROFILE_FIELDS: Array<{
  key: string;
  label: string;
  isMissing: (profile: UserProfile) => boolean;
}> = [
  { key: "name", label: "Name", isMissing: (profile) => !hasText(profile.name, 2) },
  { key: "birthDate", label: "Valid birthday / age 18-100", isMissing: (profile) => !hasValidBirthday(profile) },
  { key: "gender", label: "Gender", isMissing: (profile) => !hasText(profile.gender) },
  { key: "location", label: "City and country", isMissing: (profile) => !hasCityCountryLocation(profile) },
  { key: "coordinates", label: "Private location coordinates", isMissing: (profile) => !hasCoordinates(profile) },
  { key: "bio", label: "Short bio", isMissing: (profile) => !hasText(profile.bio, 12) },
  { key: "aboutMe", label: "About me", isMissing: (profile) => !hasText(profile.aboutMe, 24) },
  { key: "lookingFor", label: "Dating intent", isMissing: (profile) => !hasText(profile.dating.lookingFor) },
  { key: "relationshipStatus", label: "Relationship status", isMissing: (profile) => !hasText(profile.dating.relationshipStatus) },
  { key: "photos", label: "At least 1 profile photo", isMissing: (profile) => !hasPhotos(profile) },
  { key: "interests", label: "At least 3 interests", isMissing: (profile) => profile.interests.filter((interest) => hasText(interest)).length < 3 },
];

const RECOMMENDED_PROFILE_FIELDS: Array<{
  key: string;
  label: string;
  isMissing: (profile: UserProfile) => boolean;
}> = [
  { key: "occupation", label: "Occupation", isMissing: (profile) => !hasText(profile.occupation, 2) },
  { key: "education", label: "Education", isMissing: (profile) => !hasText(profile.education, 2) },
  { key: "region", label: "Kurdish region / origin", isMissing: (profile) => !hasText(profile.region, 2) },
  { key: "dialect", label: "Kurdish dialect", isMissing: (profile) => !hasText(profile.kurdishCulture.dialect, 2) },
  { key: "idealDate", label: "Ideal date", isMissing: (profile) => !hasText(profile.dating.idealDate, 12) },
];

export function getProfileCompletionReport(profile: UserProfile): ProfileCompletionReport {
  const missingRequiredFields = REQUIRED_PROFILE_FIELDS
    .filter((field) => field.isMissing(profile))
    .map(({ key, label }) => ({ key, label }));
  const missingRecommendedFields = RECOMMENDED_PROFILE_FIELDS
    .filter((field) => field.isMissing(profile))
    .map(({ key, label }) => ({ key, label }));

  const requiredWeight = REQUIRED_PROFILE_FIELDS.length * 2;
  const recommendedWeight = RECOMMENDED_PROFILE_FIELDS.length;
  const completedRequiredWeight = (REQUIRED_PROFILE_FIELDS.length - missingRequiredFields.length) * 2;
  const completedRecommendedWeight = RECOMMENDED_PROFILE_FIELDS.length - missingRecommendedFields.length;
  const completionScore = Math.round(((completedRequiredWeight + completedRecommendedWeight) / (requiredWeight + recommendedWeight)) * 100);
  const isProfileComplete = missingRequiredFields.length === 0;

  return {
    isProfileComplete,
    canUseSwipe: isProfileComplete,
    canAppearInSwipe: isProfileComplete && profile.profileVisibility !== "none" && profile.accountStatus !== "suspended",
    completionScore,
    missingRequiredFields,
    missingRecommendedFields,
  };
}
