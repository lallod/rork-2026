import AsyncStorage from "@react-native-async-storage/async-storage";
import { currentUser as mockCurrentUser, type UserProfile } from "@/mocks/users";

const LOCAL_CURRENT_USER_STORAGE_KEY = "kurdlove_local_current_user";

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function normalizeLocalCurrentUser(value: unknown): UserProfile | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const profile = value as Partial<UserProfile>;
  if (typeof profile.id !== "string" || typeof profile.name !== "string") {
    return null;
  }

  return {
    ...mockCurrentUser,
    ...profile,
    photos: isStringArray(profile.photos) ? profile.photos : mockCurrentUser.photos,
    interests: isStringArray(profile.interests) ? profile.interests : mockCurrentUser.interests,
    kurdishCulture: {
      ...mockCurrentUser.kurdishCulture,
      ...(profile.kurdishCulture ?? {}),
    },
    dating: {
      ...mockCurrentUser.dating,
      ...(profile.dating ?? {}),
    },
  };
}

export async function fetchLocalCurrentUser(): Promise<UserProfile> {
  const rawValue = await AsyncStorage.getItem(LOCAL_CURRENT_USER_STORAGE_KEY);
  if (!rawValue) {
    return mockCurrentUser;
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    return normalizeLocalCurrentUser(parsed) ?? mockCurrentUser;
  } catch {
    return mockCurrentUser;
  }
}

export async function saveLocalCurrentUser(user: UserProfile) {
  await AsyncStorage.setItem(LOCAL_CURRENT_USER_STORAGE_KEY, JSON.stringify(user));
}
