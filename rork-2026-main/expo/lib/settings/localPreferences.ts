import AsyncStorage from "@react-native-async-storage/async-storage";
import type { LiveUserPreference } from "@/lib/api/settings";
import { getActiveLanguage, normalizeAppLanguage, type AppLanguage } from "@/lib/i18n";
import { needsDraftEncryption, readDraftRecord, writeDraftRecord } from "@/lib/onboarding/draftEncryption";

const LOCAL_PREFERENCES_STORAGE_KEY = "kurdlove_local_user_preferences";
const MAX_PREFERENCES_CHARACTERS = 2_000_000;

const DEFAULT_LOCAL_LANGUAGE_EXTRAS = {
  kurdishVariant: "Sorani",
  contentLanguage: "Same as app",
  autoTranslate: true,
};

const DEFAULT_LOCAL_PREFERENCES: Omit<LiveUserPreference, "userId" | "updatedAt"> = {
  language: "en",
  languageExtras: DEFAULT_LOCAL_LANGUAGE_EXTRAS,
  city: "",
  profileVisibility: "everyone",
  ageRange: "24-34",
  distance: "80 km",
  genderPreference: "Everyone",
  intent: "Any",
  region: "All",
  verifiedOnly: false,
  onlineOnly: false,
  withPhotosOnly: true,
  showOnlineStatus: true,
  showReadReceipts: true,
  messagePermission: "public_complete",
  notifications: {
    Push: false,
    Email: false,
    Sounds: true,
    "Read receipts": true,
    "Online status": true,
  },
  privacyPreferences: {},
  hiddenProfileIds: [],
  blockedProfileIds: [],
};

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isNotificationMap(value: unknown): value is Record<string, boolean> {
  return isRecord(value) && Object.values(value).every((item) => typeof item === "boolean");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function booleanOrDefault(value: unknown, fallback: boolean) {
  return typeof value === "boolean" ? value : fallback;
}

function normalizeLanguageExtras(value: unknown) {
  const item = isRecord(value) ? value : {};
  return {
    kurdishVariant: typeof item.kurdishVariant === "string" ? item.kurdishVariant : DEFAULT_LOCAL_LANGUAGE_EXTRAS.kurdishVariant,
    contentLanguage: typeof item.contentLanguage === "string" ? item.contentLanguage : DEFAULT_LOCAL_LANGUAGE_EXTRAS.contentLanguage,
    autoTranslate: typeof item.autoTranslate === "boolean" ? item.autoTranslate : DEFAULT_LOCAL_LANGUAGE_EXTRAS.autoTranslate,
  };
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
    language: normalizeAppLanguage(preference.language),
    languageExtras: normalizeLanguageExtras(preference.languageExtras),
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
    showOnlineStatus: booleanOrDefault(preference.showOnlineStatus, DEFAULT_LOCAL_PREFERENCES.showOnlineStatus ?? true),
    showReadReceipts: booleanOrDefault(preference.showReadReceipts, DEFAULT_LOCAL_PREFERENCES.showReadReceipts ?? true),
    messagePermission: preference.messagePermission === "matches_only" || preference.messagePermission === "nobody" ? preference.messagePermission : "public_complete",
    notifications: {
      ...DEFAULT_LOCAL_PREFERENCES.notifications,
      ...(isNotificationMap(preference.notifications) ? preference.notifications : {}),
    },
    privacyPreferences: isRecord(preference.privacyPreferences) ? preference.privacyPreferences : {},
    hiddenProfileIds: isStringArray(preference.hiddenProfileIds) ? preference.hiddenProfileIds : [],
    blockedProfileIds: isStringArray(preference.blockedProfileIds) ? preference.blockedProfileIds : [],
    updatedAt: typeof preference.updatedAt === "string" ? preference.updatedAt : new Date().toISOString(),
  };
}

type StoredPreference = Record<string, unknown> & { userId: string };

function assertOwner(userId: unknown): asserts userId is string {
  if (typeof userId !== "string" || !userId.trim() || userId !== userId.trim()) {
    throw new Error("LOCAL_PREFERENCES_OWNER_INVALID");
  }
}

function assertPreference(value: unknown): asserts value is StoredPreference {
  if (!isRecord(value)) throw new Error("LOCAL_PREFERENCES_INVALID");
  assertOwner(value.userId);
  const strings = ["language", "city", "ageRange", "distance", "genderPreference", "intent", "region", "updatedAt"];
  const booleans = ["verifiedOnly", "onlineOnly", "withPhotosOnly", "showOnlineStatus", "showReadReceipts"];
  if (strings.some((key) => key in value && typeof value[key] !== "string")
    || booleans.some((key) => key in value && typeof value[key] !== "boolean")
    || ("profileVisibility" in value && (typeof value.profileVisibility !== "string" || !["everyone", "premium", "none"].includes(value.profileVisibility)))
    || ("messagePermission" in value && (typeof value.messagePermission !== "string" || !["public_complete", "matches_only", "nobody"].includes(value.messagePermission)))
    || ("notifications" in value && !isNotificationMap(value.notifications))
    || ("privacyPreferences" in value && !isRecord(value.privacyPreferences))
    || ("hiddenProfileIds" in value && !isStringArray(value.hiddenProfileIds))
    || ("blockedProfileIds" in value && !isStringArray(value.blockedProfileIds))) {
    throw new Error("LOCAL_PREFERENCES_INVALID");
  }
  if ("languageExtras" in value) {
    const extras = value.languageExtras;
    if (!isRecord(extras)
      || ("kurdishVariant" in extras && typeof extras.kurdishVariant !== "string")
      || ("contentLanguage" in extras && typeof extras.contentLanguage !== "string")
      || ("autoTranslate" in extras && typeof extras.autoTranslate !== "boolean")) {
      throw new Error("LOCAL_PREFERENCES_INVALID");
    }
  }
}

function parseStoredPreferences(decoded: string): StoredPreference[] {
  if (decoded.length > MAX_PREFERENCES_CHARACTERS) throw new Error("LOCAL_PREFERENCES_INVALID");
  const parsed: unknown = JSON.parse(decoded);
  const items = Array.isArray(parsed) ? parsed : [parsed];
  const owners = new Set<string>();
  for (const item of items) {
    assertPreference(item);
    if (owners.has(item.userId)) throw new Error("LOCAL_PREFERENCES_DUPLICATE_OWNER");
    owners.add(item.userId);
  }
  return items as StoredPreference[];
}

async function assertStoredSnapshot(expected: string | null) {
  if (await AsyncStorage.getItem(LOCAL_PREFERENCES_STORAGE_KEY) !== expected) {
    throw new Error("LOCAL_PREFERENCES_CHANGED");
  }
}

async function readStoredPreferences() {
  const raw = await AsyncStorage.getItem(LOCAL_PREFERENCES_STORAGE_KEY);
  if (raw === null) return { raw, decoded: null, items: [] as StoredPreference[] };
  let decoded: string;
  try { decoded = await readDraftRecord(LOCAL_PREFERENCES_STORAGE_KEY, raw, MAX_PREFERENCES_CHARACTERS); }
  catch { throw new Error("LOCAL_PREFERENCES_UNAVAILABLE"); }
  const items = parseStoredPreferences(decoded);
  await assertStoredSnapshot(raw);
  return { raw, decoded, items };
}

async function writeStoredPreferences(expected: string | null, decoded: string) {
  parseStoredPreferences(decoded);
  try {
    await writeDraftRecord(LOCAL_PREFERENCES_STORAGE_KEY, expected, decoded,
      MAX_PREFERENCES_CHARACTERS, () => assertStoredSnapshot(expected), false);
  } catch { throw new Error("LOCAL_PREFERENCES_UNAVAILABLE"); }
}

// Reads may migrate the shared device-local record, so they join the same write queue.
let preferenceWriteQueue: Promise<void> = Promise.resolve();

function enqueuePreferenceWrite<T>(write: () => Promise<T>): Promise<T> {
  const operation = preferenceWriteQueue.then(write);
  preferenceWriteQueue = operation.then(() => undefined, () => undefined);
  return operation;
}

function snapshotUpdates(updates: Partial<LiveUserPreference>, userId: string): StoredPreference {
  assertOwner(userId);
  if (!isRecord(updates) || ("userId" in updates && updates.userId !== userId)) {
    throw new Error("LOCAL_PREFERENCES_OWNER_INVALID");
  }
  const snapshot: unknown = JSON.parse(JSON.stringify({ ...updates, userId }, (_key, value: unknown) => {
    if (value === undefined || typeof value === "function" || typeof value === "symbol"
      || (typeof value === "number" && !Number.isFinite(value))) {
      throw new Error("LOCAL_PREFERENCES_INVALID");
    }
    return value;
  }));
  assertPreference(snapshot);
  return snapshot;
}

async function writePreferencePatch(updates: StoredPreference): Promise<LiveUserPreference> {
  const { raw, items } = await readStoredPreferences();
  const index = items.findIndex((item) => item.userId === updates.userId);
  const current = index < 0 ? { ...buildDefaultLocalPreferences(updates.userId) } : items[index];
  const next: StoredPreference = { ...current, ...updates, updatedAt: new Date().toISOString() };
  if (typeof updates.language === "string") next.language = normalizeAppLanguage(updates.language);
  for (const key of ["notifications", "privacyPreferences", "languageExtras"]) {
    if (isRecord(updates[key])) {
      next[key] = { ...(isRecord(current[key]) ? current[key] : {}), ...updates[key] };
    }
  }
  if (isRecord(updates.languageExtras)) {
    const privacy = isRecord(next.privacyPreferences) ? next.privacyPreferences : {};
    next.privacyPreferences = {
      ...privacy,
      languageExtras: {
        ...(isRecord(privacy.languageExtras) ? privacy.languageExtras : {}),
        ...normalizeLanguageExtras(next.languageExtras),
        ...updates.languageExtras,
      },
    };
  }
  assertPreference(next);
  const result = normalizePreference(next, updates.userId)!;
  if (index < 0) items.push(next);
  else items[index] = next;
  // An ambiguous setItem rejection stays a failure; do not roll back or retry blindly.
  await writeStoredPreferences(raw, JSON.stringify(items));
  return result;
}

function buildDefaultLocalPreferences(
  userId: string,
  fallbackLanguage: AppLanguage = getActiveLanguage(),
): LiveUserPreference {
  return {
    userId,
    ...DEFAULT_LOCAL_PREFERENCES,
    language: fallbackLanguage,
    languageExtras: { ...DEFAULT_LOCAL_LANGUAGE_EXTRAS },
    notifications: { ...DEFAULT_LOCAL_PREFERENCES.notifications },
    privacyPreferences: {},
    hiddenProfileIds: [],
    blockedProfileIds: [],
    updatedAt: new Date().toISOString(),
  };
}

export async function fetchLocalUserPreferences(
  userId: string,
  fallbackLanguage: AppLanguage = getActiveLanguage(),
): Promise<LiveUserPreference> {
  assertOwner(userId);
  return enqueuePreferenceWrite(async () => {
    const { raw, decoded, items } = await readStoredPreferences();
    if (raw !== null && decoded !== null && needsDraftEncryption(raw, MAX_PREFERENCES_CHARACTERS)) {
      // Preserve legacy single-row shape and unknown fields until an explicit patch is saved.
      await writeStoredPreferences(raw, decoded);
    }
    const preference = items.find((item) => item.userId === userId);
    return preference ? normalizePreference(preference, userId)! : buildDefaultLocalPreferences(userId, fallbackLanguage);
  });
}

export async function saveLocalUserPreferences(preference: LiveUserPreference) {
  const snapshot = snapshotUpdates(preference, preference?.userId);
  await enqueuePreferenceWrite(() => writePreferencePatch(snapshot));
}

export async function updateLocalUserPreferences(updates: Partial<LiveUserPreference>, userId: string): Promise<LiveUserPreference> {
  const snapshot = snapshotUpdates(updates, userId);
  return enqueuePreferenceWrite(() => writePreferencePatch(snapshot));
}
