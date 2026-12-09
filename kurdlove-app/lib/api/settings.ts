import { suspendPostAccess } from "@/lib/feed/postAccess";
import { apiClient } from "@/lib/api/client";
import { fetchProfileSafetyIds, syncProfileSafetyIds } from "@/lib/api/profileSafetyPreferences";
import { isSupabaseAuthEnabled, supabase, verifySupabaseAccessToken } from "@/lib/supabase/client";
import { captureSupabaseAccount } from "@/lib/supabase/accountScope";
import { normalizeAppLanguage } from "@/lib/i18n";

export interface LiveUserPreference {
  userId: string;
  language: string;
  languageExtras?: LiveLanguagePreferenceExtras;
  city: string;
  profileVisibility: "everyone" | "premium" | "none";
  ageRange: string;
  distance: string;
  genderPreference?: string;
  intent: string;
  region?: string;
  verifiedOnly?: boolean;
  onlineOnly?: boolean;
  withPhotosOnly?: boolean;
  showOnlineStatus?: boolean;
  showReadReceipts?: boolean;
  messagePermission?: "public_complete" | "matches_only" | "nobody";
  notifications: Record<string, boolean>;
  privacyPreferences?: Record<string, unknown>;
  hiddenProfileIds?: string[];
  blockedProfileIds?: string[];
  updatedAt: string;
}

export type LiveLanguagePreferenceExtras = {
  kurdishVariant: string;
  contentLanguage: string;
  autoTranslate: boolean;
};

interface UserPreferenceResponse {
  data: LiveUserPreference;
}

const DEFAULT_LANGUAGE_EXTRAS: LiveLanguagePreferenceExtras = {
  kurdishVariant: "Sorani",
  contentLanguage: "Same as app",
  autoTranslate: true,
};

const DEFAULT_NOTIFICATIONS: LiveUserPreference["notifications"] = {
  Push: true,
  Email: false,
  Sounds: true,
  "Read receipts": true,
  "Online status": true,
};

const DEFAULT_PREFERENCES: LiveUserPreference = {
  userId: "",
  language: "en",
  languageExtras: DEFAULT_LANGUAGE_EXTRAS,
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
  notifications: DEFAULT_NOTIFICATIONS,
  privacyPreferences: {},
  hiddenProfileIds: [],
  blockedProfileIds: [],
  updatedAt: new Date(0).toISOString(),
};

async function getSupabasePreferenceUserId(expectedUserId: string) {
  const account = await captureSupabaseAccount(expectedUserId);
  try {
    const { data, error } = await verifySupabaseAccessToken(account.accessToken);
    account.assertCurrent();
    if (error || !data.user?.id || data.user.id !== expectedUserId) {
      throw new Error("You must be signed in to manage preferences");
    }
    return data.user.id;
  } finally {
    account.dispose();
  }
}

function ageRangeToBounds(ageRange?: string) {
  const match = String(ageRange ?? "").match(/(\d+)\s*-\s*(\d+)/);
  if (match) {
    return {
      minAge: Math.max(18, Number(match[1])),
      maxAge: Math.min(100, Number(match[2])),
    };
  }
  if (ageRange === "18-24") return { minAge: 18, maxAge: 24 };
  if (ageRange === "24-34") return { minAge: 24, maxAge: 34 };
  if (ageRange === "35-45") return { minAge: 35, maxAge: 45 };
  if (ageRange === "45+") return { minAge: 45, maxAge: 100 };
  return { minAge: 24, maxAge: 34 };
}

function boundsToAgeRange(minAge?: number, maxAge?: number) {
  if (typeof minAge === "number" && typeof maxAge === "number") return `${minAge}-${maxAge}`;
  if (minAge === 18 && maxAge === 24) return "18-24";
  if (minAge === 35 && maxAge === 45) return "35-45";
  if (minAge === 45) return "45+";
  return "24-34";
}

function distanceToKm(distance?: string) {
  const match = String(distance ?? "").match(/\d+/);
  if (match) return Number(match[0]);
  if (distance === "10 km") return 10;
  if (distance === "25 km") return 25;
  if (distance === "50 km") return 50;
  return 10000;
}

function kmToDistance(km?: number) {
  if (typeof km === "number") return `${Math.min(500, Math.max(1, km))} km`;
  if (km === 10) return "10 km";
  if (km === 25) return "25 km";
  if (km === 50) return "50 km";
  return "80 km";
}

function normalizeRegion(value?: string | null) {
  const normalized = String(value ?? "").trim().toLowerCase();
  return ["bakur", "bashur", "rojhalat", "rojava"].includes(normalized) ? normalized : null;
}

function regionLabel(value?: string | null) {
  const normalized = normalizeRegion(value);
  if (normalized === "bakur") return "Bakur";
  if (normalized === "bashur") return "Bashur";
  if (normalized === "rojhalat") return "Rojhalat";
  if (normalized === "rojava") return "Rojava";
  return "All";
}

function genderArray(label?: string) {
  if (label === "Women") return ["female"];
  if (label === "Men") return ["male"];
  if (label === "Non-binary") return ["non-binary"];
  return [];
}

function genderLabel(values?: string[] | null) {
  const first = Array.isArray(values) ? values[0] : "";
  if (first === "female") return "Women";
  if (first === "male") return "Men";
  if (first === "non-binary") return "Non-binary";
  return "Everyone";
}

function intentValue(label?: string) {
  return label && label !== "Any" ? label.toLowerCase() : "open";
}

function intentLabel(value?: string | null) {
  if (!value || value === "open") return "Any";
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function discoveryLocationToColumns(value?: string | null) {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) {
    return { city: null, country: null };
  }

  const [cityPart, ...countryParts] = trimmed.split(",").map((part) => part.trim()).filter(Boolean);
  return {
    city: cityPart ?? trimmed,
    country: countryParts.join(", ") || null,
  };
}

function hasOwnKey(value: object | undefined, key: string) {
  return Boolean(value && Object.prototype.hasOwnProperty.call(value, key));
}

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function normalizeLanguageExtras(value: unknown): LiveLanguagePreferenceExtras {
  const item = recordValue(value);
  return {
    kurdishVariant: typeof item.kurdishVariant === "string" ? item.kurdishVariant : DEFAULT_LANGUAGE_EXTRAS.kurdishVariant,
    contentLanguage: typeof item.contentLanguage === "string" ? item.contentLanguage : DEFAULT_LANGUAGE_EXTRAS.contentLanguage,
    autoTranslate: typeof item.autoTranslate === "boolean" ? item.autoTranslate : DEFAULT_LANGUAGE_EXTRAS.autoTranslate,
  };
}

function validatePreference(payload: UserPreferenceResponse): LiveUserPreference {
  if (!payload.data?.userId) {
    throw new Error("Invalid settings preference payload");
  }

  return {
    ...payload.data,
    language: normalizeAppLanguage(payload.data.language),
    languageExtras: normalizeLanguageExtras(payload.data.languageExtras),
    notifications: {
      ...DEFAULT_NOTIFICATIONS,
      ...payload.data.notifications,
    },
    privacyPreferences: recordValue(payload.data.privacyPreferences),
    hiddenProfileIds: payload.data.hiddenProfileIds ?? [],
    blockedProfileIds: payload.data.blockedProfileIds ?? [],
  };
}

const fetchSupabaseBlockedProfileIds = (userId: string) => fetchProfileSafetyIds(userId, "block");
const fetchSupabaseHiddenProfileIds = (userId: string) => fetchProfileSafetyIds(userId, "hide");
const syncSupabaseBlockedProfiles = (userId: string, ids: string[]) => syncProfileSafetyIds(userId, "block", ids);
const syncSupabaseHiddenProfiles = (userId: string, ids: string[]) => syncProfileSafetyIds(userId, "hide", ids);

export async function fetchLiveUserPreferences(userId: string): Promise<LiveUserPreference> {
  if (isSupabaseAuthEnabled()) {
    const currentUserId = await getSupabasePreferenceUserId(userId);
    const [settingsResult, datingResult, hiddenProfileIds, blockedProfileIds] = await Promise.all([
      supabase.from("user_settings").select("*").eq("user_id", currentUserId).maybeSingle(),
      supabase.from("dating_preferences").select("*").eq("user_id", currentUserId).maybeSingle(),
      fetchSupabaseHiddenProfileIds(currentUserId),
      fetchSupabaseBlockedProfileIds(currentUserId),
    ]);
    if (settingsResult.error) throw settingsResult.error;
    if (datingResult.error) throw datingResult.error;
    await getSupabasePreferenceUserId(currentUserId);

    const settings = settingsResult.data;
    const dating = datingResult.data;
    const privacyPreferences = recordValue(settings?.privacy_preferences);
    return {
      ...DEFAULT_PREFERENCES,
      userId: currentUserId,
      language: normalizeAppLanguage(settings?.app_language),
      languageExtras: normalizeLanguageExtras(privacyPreferences.languageExtras),
      city: [settings?.city, settings?.country].filter(Boolean).join(", "),
      profileVisibility: settings?.profile_visibility ?? "everyone",
      ageRange: boundsToAgeRange(dating?.min_age ?? settings?.age_min, dating?.max_age ?? settings?.age_max),
      distance: kmToDistance(dating?.max_distance_km ?? settings?.distance_km),
      genderPreference: genderLabel(dating?.gender_preferences ?? (settings?.gender_preference ? [settings.gender_preference] : [])),
      intent: intentLabel(dating?.relationship_intent ?? settings?.relationship_intent),
      region: regionLabel(Array.isArray(dating?.region_preferences) ? dating.region_preferences[0] : settings?.region_preference),
      verifiedOnly: Boolean(settings?.verified_only),
      onlineOnly: Boolean(settings?.online_only),
      withPhotosOnly: settings?.with_photos_only ?? true,
      showOnlineStatus: settings?.show_online_status ?? true,
      showReadReceipts: settings?.show_read_receipts ?? true,
      messagePermission: settings?.message_permission ?? "public_complete",
      notifications: {
        ...DEFAULT_NOTIFICATIONS,
        ...(settings?.notification_preferences && typeof settings.notification_preferences === "object" ? settings.notification_preferences : {}),
        "Online status": settings?.show_online_status ?? true,
        "Read receipts": settings?.show_read_receipts ?? true,
      },
      privacyPreferences,
      hiddenProfileIds,
      blockedProfileIds,
      updatedAt: settings?.updated_at ?? dating?.updated_at ?? new Date().toISOString(),
    };
  }

  const payload = await apiClient.get<UserPreferenceResponse>("/api/settings/preferences");
  return validatePreference(payload);
}

const pendingPreferenceUpdates = new Map<string, Promise<void>>();

export function updateLiveUserPreferences(updates: Partial<LiveUserPreference>, userId: string): Promise<LiveUserPreference> {
  const resumePostAccess = isSupabaseAuthEnabled() && updates.blockedProfileIds ? suspendPostAccess(userId) : () => undefined;
  const snapshot = {
    ...updates,
    ...(updates.notifications ? { notifications: { ...updates.notifications } } : {}),
    ...(updates.privacyPreferences ? { privacyPreferences: { ...updates.privacyPreferences } } : {}),
    ...(updates.languageExtras ? { languageExtras: { ...updates.languageExtras } } : {}),
    ...(updates.hiddenProfileIds ? { hiddenProfileIds: [...updates.hiddenProfileIds] } : {}),
    ...(updates.blockedProfileIds ? { blockedProfileIds: [...updates.blockedProfileIds] } : {}),
  };
  // JSON preference columns need read/merge/write ordering within this session.
  const operation = (pendingPreferenceUpdates.get(userId) ?? Promise.resolve())
    .then(() => persistLiveUserPreferences(snapshot, userId));
  const completion = operation.then(() => {}, () => {});
  pendingPreferenceUpdates.set(userId, completion);
  void completion.then(() => {
    if (pendingPreferenceUpdates.get(userId) === completion) pendingPreferenceUpdates.delete(userId);
  });
  return operation.finally(resumePostAccess);
}

async function persistLiveUserPreferences(updates: Partial<LiveUserPreference>, userId: string): Promise<LiveUserPreference> {
  if (isSupabaseAuthEnabled()) {
    const currentUserId = await getSupabasePreferenceUserId(userId);
    const current = await fetchLiveUserPreferences(currentUserId);
    const nextNotifications = {
      ...DEFAULT_NOTIFICATIONS,
      ...(current.notifications ?? {}),
      ...(updates.notifications ?? {}),
    };
    const nextPrivacyPreferences = {
      ...(current.privacyPreferences ?? {}),
      ...(updates.privacyPreferences ?? {}),
      ...(updates.languageExtras ? { languageExtras: normalizeLanguageExtras(updates.languageExtras) } : {}),
    };
    const next = {
      ...current,
      ...updates,
      language: normalizeAppLanguage(updates.language ?? current.language),
      languageExtras: normalizeLanguageExtras(updates.languageExtras ?? current.languageExtras),
      notifications: nextNotifications,
      privacyPreferences: nextPrivacyPreferences,
    };
    const notificationUpdates = updates.notifications ?? {};
    const nextShowOnlineStatus = hasOwnKey(updates, "showOnlineStatus") && typeof updates.showOnlineStatus === "boolean"
      ? updates.showOnlineStatus
      : hasOwnKey(notificationUpdates, "Online status")
        ? nextNotifications["Online status"] ?? true
        : next.showOnlineStatus ?? nextNotifications["Online status"] ?? true;
    const nextShowReadReceipts = hasOwnKey(updates, "showReadReceipts") && typeof updates.showReadReceipts === "boolean"
      ? updates.showReadReceipts
      : hasOwnKey(notificationUpdates, "Read receipts")
        ? nextNotifications["Read receipts"] ?? true
        : next.showReadReceipts ?? nextNotifications["Read receipts"] ?? true;
    const { minAge, maxAge } = ageRangeToBounds(next.ageRange);
    const maxDistanceKm = distanceToKm(next.distance);
    const region = normalizeRegion(next.region);
    const genderPreferences = genderArray(next.genderPreference);
    const relationshipIntent = intentValue(next.intent);
    const discoveryLocation = discoveryLocationToColumns(next.city);
    const changed = (key: keyof LiveUserPreference) => hasOwnKey(updates, key) && updates[key] !== undefined;
    const settingsPatch = {
      user_id: currentUserId,
      ...(changed("language") ? { app_language: next.language } : {}),
      ...(changed("city") ? discoveryLocation : {}),
      ...(changed("profileVisibility") ? { profile_visibility: next.profileVisibility } : {}),
      ...(changed("ageRange") ? { age_min: minAge, age_max: maxAge } : {}),
      ...(changed("distance") ? { distance_km: maxDistanceKm } : {}),
      ...(changed("genderPreference") ? { gender_preference: genderPreferences[0] ?? null } : {}),
      ...(changed("intent") ? { relationship_intent: relationshipIntent } : {}),
      ...(changed("region") ? { region_preference: region } : {}),
      ...(changed("verifiedOnly") ? { verified_only: Boolean(next.verifiedOnly) } : {}),
      ...(changed("onlineOnly") ? { online_only: Boolean(next.onlineOnly) } : {}),
      ...(changed("withPhotosOnly") ? { with_photos_only: next.withPhotosOnly ?? true } : {}),
      ...(changed("showOnlineStatus") || hasOwnKey(notificationUpdates, "Online status") ? { show_online_status: nextShowOnlineStatus } : {}),
      ...(changed("showReadReceipts") || hasOwnKey(notificationUpdates, "Read receipts") ? { show_read_receipts: nextShowReadReceipts } : {}),
      ...(changed("messagePermission") ? { message_permission: next.messagePermission ?? "public_complete" } : {}),
      ...(changed("notifications") ? { notification_preferences: next.notifications } : {}),
      ...(changed("privacyPreferences") || changed("languageExtras") ? { privacy_preferences: nextPrivacyPreferences } : {}),
    };
    const datingPatch = {
      user_id: currentUserId,
      ...(changed("ageRange") ? { min_age: minAge, max_age: maxAge } : {}),
      ...(changed("distance") ? { max_distance_km: maxDistanceKm } : {}),
      ...(changed("genderPreference") ? { gender_preferences: genderPreferences } : {}),
      ...(changed("region") ? { region_preferences: region ? [region] : [] } : {}),
      ...(changed("intent") ? { relationship_intent: relationshipIntent } : {}),
    };

    await getSupabasePreferenceUserId(currentUserId);
    const [settingsResult, profileVisibilityResult, datingResult] = await Promise.all([
      Object.keys(settingsPatch).length > 1
        ? supabase.from("user_settings").upsert(settingsPatch, { onConflict: "user_id" })
        : Promise.resolve({ error: null }),
      changed("profileVisibility")
        ? supabase.from("profiles").update({ profile_visibility: next.profileVisibility ?? "everyone" }).eq("user_id", currentUserId)
        : Promise.resolve({ error: null }),
      Object.keys(datingPatch).length > 1
        ? supabase.from("dating_preferences").upsert(datingPatch, { onConflict: "user_id" })
        : Promise.resolve({ error: null }),
    ]);

    if (settingsResult.error) throw settingsResult.error;
    if (profileVisibilityResult.error) throw profileVisibilityResult.error;
    if (datingResult.error) throw datingResult.error;
    await getSupabasePreferenceUserId(currentUserId);
    if (updates.hiddenProfileIds) {
      await syncSupabaseHiddenProfiles(currentUserId, updates.hiddenProfileIds);
    }
    if (updates.blockedProfileIds) {
      await syncSupabaseBlockedProfiles(currentUserId, updates.blockedProfileIds);
    }
    return fetchLiveUserPreferences(currentUserId);
  }

  const payload = await apiClient.patch<UserPreferenceResponse>("/api/settings/preferences", updates);
  return validatePreference(payload);
}
