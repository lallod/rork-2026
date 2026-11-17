import type { UserProfile } from "@/types/domain";
import { isLocalQaArtifactText } from "@/lib/dev/localQaArtifacts";
import { createLocalProfileStore, isLocalProfileRecord, type LocalProfileGuard } from "./localProfileStorage";

const LOCAL_CURRENT_USER_STORAGE_KEY = "kurdlove_local_current_user";
const LOCAL_CURRENT_USER_FALLBACK: UserProfile = {
  id: "me",
  name: "Current user",
  age: 18,
  gender: "female",
  location: "",
  region: "",
  bio: "",
  avatar: "",
  photos: [],
  verified: false,
  premium: false,
  online: false,
  lastActive: "Now",
  interests: [],
  distance: "0 km",
  compatibility: 0,
  occupation: "",
  education: "",
  profileVisibility: "none",
  accountStatus: "incomplete",
  kurdishCulture: {
    dialect: "",
    traditionalDance: [],
    favoriteKurdishFood: [],
    favoriteKurdishMusic: [],
    kurdishValues: [],
    motherTongueLevel: "learning",
    otherLanguages: [],
  },
  dating: {
    lookingFor: "open",
    relationshipStatus: "single",
    smoking: "never",
    drinking: "never",
    religion: "",
    religiousLevel: "cultural",
    wantsChildren: "maybe",
    familyOriented: false,
    loveLanguage: "",
  },
};

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function normalizeLocalCurrentUser(value: unknown): UserProfile | null {
  if (!isLocalProfileRecord(value)) {
    return null;
  }

  const profile = value as Partial<UserProfile>;
  if (typeof profile.id !== "string" || typeof profile.name !== "string") {
    return null;
  }

  const normalizedProfile = {
    ...LOCAL_CURRENT_USER_FALLBACK,
    ...profile,
    photos: isStringArray(profile.photos) ? profile.photos : LOCAL_CURRENT_USER_FALLBACK.photos,
    interests: isStringArray(profile.interests) ? profile.interests : LOCAL_CURRENT_USER_FALLBACK.interests,
    kurdishCulture: {
      ...LOCAL_CURRENT_USER_FALLBACK.kurdishCulture,
      ...(profile.kurdishCulture ?? {}),
    },
    dating: {
      ...LOCAL_CURRENT_USER_FALLBACK.dating,
      ...(profile.dating ?? {}),
    },
  };

  return {
    ...normalizedProfile,
    name: sanitizeRequiredLocalProfileText(normalizedProfile.name, LOCAL_CURRENT_USER_FALLBACK.name),
    location: sanitizeRequiredLocalProfileText(normalizedProfile.location, LOCAL_CURRENT_USER_FALLBACK.location),
    hometown: sanitizeOptionalLocalProfileText(normalizedProfile.hometown, LOCAL_CURRENT_USER_FALLBACK.hometown),
    region: sanitizeRequiredLocalProfileText(normalizedProfile.region, LOCAL_CURRENT_USER_FALLBACK.region),
    bio: sanitizeRequiredLocalProfileText(normalizedProfile.bio, LOCAL_CURRENT_USER_FALLBACK.bio),
    aboutMe: sanitizeOptionalLocalProfileText(normalizedProfile.aboutMe, LOCAL_CURRENT_USER_FALLBACK.aboutMe),
    occupation: sanitizeRequiredLocalProfileText(normalizedProfile.occupation, LOCAL_CURRENT_USER_FALLBACK.occupation),
    education: sanitizeRequiredLocalProfileText(normalizedProfile.education, LOCAL_CURRENT_USER_FALLBACK.education),
  };
}

function sanitizeRequiredLocalProfileText(value: string | undefined | null, fallback: string) {
  if (!value || isLocalQaArtifactText(value)) {
    return fallback;
  }
  return value;
}

function sanitizeOptionalLocalProfileText(value: string | undefined | null, fallback: string | undefined | null) {
  if (!value || isLocalQaArtifactText(value)) {
    return fallback ?? undefined;
  }
  return value;
}

const store = createLocalProfileStore(LOCAL_CURRENT_USER_STORAGE_KEY, 512_000, normalizeLocalCurrentUser,
  (previous, next) => previous.id === next.id);

export async function fetchLocalCurrentUser(isCurrent?: LocalProfileGuard): Promise<UserProfile> {
  const profile = await store.read(isCurrent);
  return profile ?? normalizeLocalCurrentUser(LOCAL_CURRENT_USER_FALLBACK)!;
}

export async function saveLocalCurrentUser(user: UserProfile, isCurrent?: LocalProfileGuard) {
  await store.write(user, isCurrent);
}
