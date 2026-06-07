import AsyncStorage from "@react-native-async-storage/async-storage";
import type { LiveUserPreference } from "@/lib/api/settings";

const LOCAL_PREFERENCES_STORAGE_KEY = "kurdlove_local_user_preferences";

const DEFAULT_LOCAL_PREFERENCES: Omit<LiveUserPreference, "userId" | "updatedAt"> = {
  language: "English",
  city: "Oslo, Norway",
  profileVisibility: "everyone",
  ageRange: "24-34",
  distance: "Worldwide",
  genderPreference: "Everyone",
  intent: "Any",
  region: "All",
  verifiedOnly: false,
  onlineOnly: false,
  withPhotosOnly: true,
  notifications: {
    Push: false,
    Email: false,
    Sounds: true,
    "Read receipts": true,
    "Online status": true,
  },
  hiddenProfileIds: [],
  blockedProfileIds: [],
};

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isNotificationMap(value: unknown): value is Record<string, boolean> {
  return Boolean(value && typeof value === "object" && Object.values(value as Record<string, unknown>).every((item) => typeof item === "boolean"));
}

function booleanOrDefault(value: unknown, fallback: boolean) {
  return typeof value === "boolean" ? value : fallback;
}

function normalizePreference(value: unknown, userId: string): LiveUserPreference | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const preference = value as Partial<LiveUserPreference>;
  if (typeof preference.userId !== "string" || preference.userId !== userId) {
    return null;
  }

  return {
    userId,
    language: typeof preference.language === "string" ? preference.language : DEFAULT_LOCAL_PREFERENCES.language,
    city: typeof preference.city === "string" ? preference.city : DEFAULT_LOCAL_PREFERENCES.city,
    profileVisibility: preference.profileVisibility === "premium" || preference.profileVisibility === "none" ? preference.profileVisibility : "everyone",
    ageRange: typeof preference.ageRange === "string" ? preference.ageRange : DEFAULT_LOCAL_PREFERENCES.ageRange,
    distance: typeof preference.distance === "string" ? preference.distance : DEFAULT_LOCAL_PREFERENCES.distance,
    genderPreference: typeof preference.genderPreference === "string" ? preference.genderPreference : DEFAULT_LOCAL_PREFERENCES.genderPreference,
    intent: typeof preference.intent === "string" ? preference.intent : DEFAULT_LOCAL_PREFERENCES.intent,
    region: typeof preference.region === "string" ? preference.region : DEFAULT_LOCAL_PREFERENCES.region,
    verifiedOnly: booleanOrDefault(preference.verifiedOnly, DEFAULT_LOCAL_PREFERENCES.verifiedOnly ?? false),
    onlineOnly: booleanOrDefault(preference.onlineOnly, DEFAULT_LOCAL_PREFERENCES.onlineOnly ?? false),
    withPhotosOnly: booleanOrDefault(preference.withPhotosOnly, DEFAULT_LOCAL_PREFERENCES.withPhotosOnly ?? true),
    notifications: {
      ...DEFAULT_LOCAL_PREFERENCES.notifications,
      ...(isNotificationMap(preference.notifications) ? preference.notifications : {}),
    },
    hiddenProfileIds: isStringArray(preference.hiddenProfileIds) ? preference.hiddenProfileIds : [],
    blockedProfileIds: isStringArray(preference.blockedProfileIds) ? preference.blockedProfileIds : [],
    updatedAt: typeof preference.updatedAt === "string" ? preference.updatedAt : new Date().toISOString(),
  };
}

function normalizeStoredPreference(value: unknown): LiveUserPreference | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const preference = value as Partial<LiveUserPreference>;
  return typeof preference.userId === "string"
    ? normalizePreference(preference, preference.userId)
    : null;
}

function buildDefaultLocalPreferences(userId: string): LiveUserPreference {
  return {
    userId,
    ...DEFAULT_LOCAL_PREFERENCES,
    notifications: { ...DEFAULT_LOCAL_PREFERENCES.notifications },
    hiddenProfileIds: [],
    blockedProfileIds: [],
    updatedAt: new Date().toISOString(),
  };
}

export async function fetchLocalUserPreferences(userId: string): Promise<LiveUserPreference> {
  const rawValue = await AsyncStorage.getItem(LOCAL_PREFERENCES_STORAGE_KEY);
  if (!rawValue) {
    return buildDefaultLocalPreferences(userId);
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    const items = Array.isArray(parsed) ? parsed : [parsed];
    const preference = items
      .map((item) => normalizePreference(item, userId))
      .find((item): item is LiveUserPreference => Boolean(item));
    return preference ?? buildDefaultLocalPreferences(userId);
  } catch {
    return buildDefaultLocalPreferences(userId);
  }
}

export async function saveLocalUserPreferences(preference: LiveUserPreference) {
  const rawValue = await AsyncStorage.getItem(LOCAL_PREFERENCES_STORAGE_KEY);
  let existingPreferences: LiveUserPreference[] = [];
  if (rawValue) {
    try {
      const parsed = JSON.parse(rawValue) as unknown;
      existingPreferences = (Array.isArray(parsed) ? parsed : [parsed])
        .map((item) => normalizeStoredPreference(item))
        .filter((item): item is LiveUserPreference => Boolean(item));
    } catch {
      existingPreferences = [];
    }
  }

  const nextPreferences = [
    preference,
    ...existingPreferences.filter((item) => item.userId !== preference.userId),
  ];
  await AsyncStorage.setItem(LOCAL_PREFERENCES_STORAGE_KEY, JSON.stringify(nextPreferences));
}

export async function updateLocalUserPreferences(updates: Partial<LiveUserPreference>, userId: string): Promise<LiveUserPreference> {
  const currentPreferences = await fetchLocalUserPreferences(userId);
  const nextPreferences: LiveUserPreference = {
    ...currentPreferences,
    ...updates,
    userId,
    notifications: {
      ...currentPreferences.notifications,
      ...(updates.notifications ?? {}),
    },
    hiddenProfileIds: updates.hiddenProfileIds ?? currentPreferences.hiddenProfileIds ?? [],
    blockedProfileIds: updates.blockedProfileIds ?? currentPreferences.blockedProfileIds ?? [],
    updatedAt: new Date().toISOString(),
  };
  await saveLocalUserPreferences(nextPreferences);
  return nextPreferences;
}
