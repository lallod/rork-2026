import { apiClient, captureApiAuthScope, requestJson, withApiQuery } from "@/lib/api/client";
import type { UserProfile } from "@/types/domain";
import { isSameLiveUserId } from "@/lib/api/userIds";
import { createAccountSupabaseClient, isSupabaseAuthEnabled, supabase } from "@/lib/supabase/client";
import { captureSupabaseAccount } from "@/lib/supabase/accountScope";
import { resolveProfilePhotoReferences } from "@/lib/supabase/profilePhotoMedia";
import type { PublicationAccount } from "./publicationAccount";
import { getProfileCompletionReport } from "@/lib/profiles/profileCompletion";
import { fetchSyntheticProfileEngagement, fetchSyntheticProfileFollowerIds, fetchSyntheticUserProfileIds, setSyntheticProfileInteraction } from "@/lib/api/syntheticInteractions";

interface LiveProfilesResponse {
  profiles: UserProfile[];
}

interface LiveCurrentUserResponse {
  user: UserProfile;
}

interface LiveProfileResponse {
  profile?: UserProfile;
  data?: UserProfile;
}

interface LiveSocialProfilesResponse {
  data: UserProfile[];
}

interface FollowProfileResponse {
  data?: {
    profileId: string;
    following: boolean;
    actorId: string;
  };
}

interface ConnectProfileResponse {
  data?: {
    profileId: string;
    connected: boolean;
    actorId: string;
  };
}

function isUserProfile(value: unknown): value is UserProfile {
  if (!value || typeof value !== "object") {
    return false;
  }

  const candidate = value as Partial<UserProfile>;
  return typeof candidate.id === "string" && typeof candidate.name === "string";
}

function stringArray(value: unknown, fallback: string[] = []) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0) : fallback;
}

function stringValue(value: unknown, fallback = "") {
  return typeof value === "string" && value.trim().length > 0 ? value : fallback;
}

function dialectDisplayValue(value: unknown) {
  if (!value || typeof value !== "object") {
    return "";
  }
  const culture = value as { dialect?: unknown; dialects?: unknown };
  const dialects = stringArray(culture.dialects);
  return dialects.length > 0 ? dialects.join(", ") : stringValue(culture.dialect);
}

interface PrivateProfileRow {
  display_name?: unknown;
  birthday?: unknown;
  gender?: unknown;
  bio?: unknown;
  about?: unknown;
  occupation?: unknown;
  education?: unknown;
  interests?: unknown;
  verified_at?: unknown;
  online?: unknown;
  last_active_at?: unknown;
  profile_visibility?: unknown;
  role?: unknown;
  status?: unknown;
}

interface PublicProfileLocationRow {
  user_id: string;
  city: string | null;
  country: string | null;
  latitude: number | null;
  longitude: number | null;
}

interface PublicProfileAgeRow {
  user_id: string;
  age: number;
}

interface ActiveProfileInterestsRow {
  user_id: string;
  interests?: unknown;
}

interface PublicProfileCultureRow {
  user_id: string;
  region?: unknown;
  hometown?: unknown;
  dialect?: unknown;
  dialects?: unknown;
  tribe?: unknown;
  traditional_dance?: unknown;
  favorite_kurdish_food?: unknown;
  favorite_kurdish_music?: unknown;
  kurdish_values?: unknown;
  kurdish_heroes?: unknown;
  mother_tongue_level?: unknown;
  other_languages?: unknown;
  newroz_celebration?: unknown;
  diaspora_generation?: unknown;
  connection_to_homeland?: unknown;
}

interface PublicProfileDatingRow {
  user_id: string;
  looking_for?: unknown;
  relationship_status?: unknown;
  height_cm?: unknown;
  height_label?: unknown;
  body_type?: unknown;
  smoking?: unknown;
  drinking?: unknown;
  religion?: unknown;
  religious_level?: unknown;
  wants_children?: unknown;
  family_oriented?: unknown;
  love_language?: unknown;
  dealbreakers?: unknown;
  ideal_date?: unknown;
  green_flags?: unknown;
  min_age?: unknown;
  max_age?: unknown;
  max_distance_km?: unknown;
  gender_preferences?: unknown;
  region_preferences?: unknown;
}

interface PublicProfileRow {
  user_id: string;
  display_name?: unknown;
  gender?: unknown;
  bio?: unknown;
  about?: unknown;
  occupation?: unknown;
  education?: unknown;
  role?: unknown;
  status?: unknown;
  profile_visibility?: unknown;
  verified_at?: unknown;
  online?: unknown;
  last_active_at?: unknown;
  is_synthetic_user?: unknown;
}

interface BetaSyntheticProfileRow {
  profile?: unknown;
}

const PUBLIC_PROFILE_COLUMNS = "user_id, display_name, gender, bio, about, occupation, education, role, status, profile_completed_at, completion_score, profile_visibility, verification_status, verified_at, online, last_active_at, zodiac_sign, personality_type, is_synthetic_user, deleted_at";

export async function fetchSupabaseProfileAvatars(userIds: string[], account?: PublicationAccount) {
  account?.assertCurrent();
  const uniqueUserIds = [...new Set(userIds.filter(Boolean))];
  const avatars = new Map<string, string>();
  if (uniqueUserIds.length === 0) return avatars;

  const { data, error } = await (account?.client ?? supabase)
    .from("profile_photos")
    .select("id, user_id, storage_path, external_url, sort_order, is_primary")
    .in("user_id", uniqueUserIds)
    .eq("status", "approved")
    .is("deleted_at", null)
    .order("is_primary", { ascending: false })
    .order("sort_order", { ascending: true });
  account?.assertCurrent();
  if (error) throw error;

  const photoRows = data ?? [];
  if (account && (!Array.isArray(data) || photoRows.some((photo) => !uniqueUserIds.includes(photo.user_id)))) {
    throw new Error("Invalid profile photos payload");
  }
  const resolvedPhotos = await resolveProfilePhotoReferences(photoRows, "avatar", account);
  account?.assertCurrent();
  for (let index = 0; index < photoRows.length; index += 1) {
    const photo = photoRows[index];
    const resolved = resolvedPhotos[index];
    if (!avatars.has(photo.user_id) && resolved?.url) {
      avatars.set(photo.user_id, resolved.url);
    }
  }
  return avatars;
}

function splitListValue(value: unknown) {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim());
  }
  if (typeof value === "string") {
    return value.split(",").map((item) => item.trim()).filter(Boolean);
  }
  return [];
}

function isCoordinateLocationText(value: string) {
  return /^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(value.trim());
}

function cityCountryFromLocation(value: string) {
  if (isCoordinateLocationText(value)) {
    return { city: "", country: "", publicLocation: "" };
  }
  const [city = "", country = ""] = value.split(",").map((part) => part.trim()).filter(Boolean);
  const publicLocation = city.length >= 2 && country.length >= 2 ? `${city}, ${country}` : "";
  return { city: publicLocation ? city : "", country: publicLocation ? country : "", publicLocation };
}

function supabaseErrorMessage(context: string, error: { message?: string; details?: string; hint?: string } | null) {
  if (!error) return context;
  return [context, error.message, error.details, error.hint].filter(Boolean).join(": ");
}

function assertWritableOnboardingProfile(profile: { status?: string | null; deleted_at?: string | null; is_synthetic_user?: boolean | null } | null) {
  if (!profile) return;
  if (profile.deleted_at || profile.status === "deleted" || profile.status === "hidden" || profile.status === "suspended") {
    throw new Error("Unavailable profiles cannot complete onboarding.");
  }
  if (profile.is_synthetic_user === true) {
    throw new Error("Synthetic profiles cannot complete production onboarding.");
  }
}

function normalizeKurdishRegion(value?: string | null) {
  const normalized = String(value ?? "").trim().toLowerCase();
  return ["bakur", "bashur", "rojhalat", "rojava"].includes(normalized) ? normalized : null;
}

function isKurdishRegion(value: string | null): value is "bakur" | "bashur" | "rojhalat" | "rojava" {
  return value === "bakur" || value === "bashur" || value === "rojhalat" || value === "rojava";
}

function booleanValue(value: unknown, fallback = false) {
  return typeof value === "boolean" ? value : fallback;
}

function distanceKmBetween(fromLat?: number, fromLng?: number, toLat?: number, toLng?: number) {
  if (![fromLat, fromLng, toLat, toLng].every((value) => Number.isFinite(value))) {
    return null;
  }
  const earthRadiusKm = 6371;
  const toRadians = (value: number) => (value * Math.PI) / 180;
  const deltaLat = toRadians((toLat as number) - (fromLat as number));
  const deltaLng = toRadians((toLng as number) - (fromLng as number));
  const lat1 = toRadians(fromLat as number);
  const lat2 = toRadians(toLat as number);
  const a = Math.sin(deltaLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) ** 2;
  return Math.round(earthRadiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function profileMatchesViewerPreferences(profile: UserProfile, viewer: UserProfile) {
  if (!getProfileCompletionReport(profile).canAppearInSwipe) {
    return false;
  }

  const minAge = viewer.dating.preferredMinAge ?? 18;
  const maxAge = viewer.dating.preferredMaxAge ?? 100;
  if (profile.age < minAge || profile.age > maxAge) {
    return false;
  }

  const genderPreferences = viewer.dating.genderPreferences ?? [];
  if (genderPreferences.length > 0 && !genderPreferences.includes(profile.gender)) {
    return false;
  }

  const regionPreferences = viewer.dating.regionPreferences ?? [];
  if (regionPreferences.length > 0 && !regionPreferences.includes(profile.region)) {
    return false;
  }

  const maxDistanceKm = viewer.dating.preferredMaxDistanceKm ?? 10000;
  if (maxDistanceKm < 10000) {
    const distanceKm = distanceKmBetween(viewer.latitude, viewer.longitude, profile.latitude, profile.longitude);
    if (distanceKm === null || distanceKm > maxDistanceKm) {
      return false;
    }
  }

  return true;
}

const EMPTY_KURDISH_CULTURE: UserProfile["kurdishCulture"] = {
  dialect: "",
  traditionalDance: [],
  favoriteKurdishFood: [],
  favoriteKurdishMusic: [],
  kurdishValues: [],
  motherTongueLevel: "learning",
  otherLanguages: [],
};

const EMPTY_DATING: UserProfile["dating"] = {
  lookingFor: "open",
  relationshipStatus: "single",
  smoking: "never",
  drinking: "never",
  religion: "",
  religiousLevel: "cultural",
  wantsChildren: "maybe",
  familyOriented: false,
  loveLanguage: "",
  dealbreakers: [],
  greenFlags: [],
  preferredMinAge: 18,
  preferredMaxAge: 60,
  preferredMaxDistanceKm: 80,
  genderPreferences: [],
  regionPreferences: [],
};

function normalizeLiveProfile(profile: UserProfile): UserProfile {
  const rawKurdishCulture = (profile.kurdishCulture ?? {}) as unknown as Record<string, unknown>;
  const rawDating = (profile.dating ?? {}) as unknown as Record<string, unknown>;
  const favoriteFood = stringArray(rawKurdishCulture.favoriteKurdishFood, stringValue(rawKurdishCulture.favoriteFood).split(",").map((item) => item.trim()).filter(Boolean));
  const favoriteMusic = stringArray(rawKurdishCulture.favoriteKurdishMusic, stringValue(rawKurdishCulture.favoriteMusic).split(",").map((item) => item.trim()).filter(Boolean));
  const traditionalDance = stringArray(rawKurdishCulture.traditionalDance, stringValue(rawKurdishCulture.traditionalDance).split(",").map((item) => item.trim()).filter(Boolean));

  return {
    ...profile,
    age: typeof profile.age === "number" ? profile.age : 0,
    gender: profile.gender ?? ("" as UserProfile["gender"]),
    location: stringValue(profile.location),
    region: stringValue(profile.region),
    bio: stringValue(profile.bio),
    avatar: stringValue(profile.avatar),
    photos: stringArray(profile.photos, profile.avatar ? [profile.avatar] : []),
    verified: Boolean(profile.verified),
    premium: Boolean(profile.premium),
    online: Boolean(profile.online),
    lastActive: stringValue(profile.lastActive),
    interests: stringArray(profile.interests),
    distance: stringValue(profile.distance),
    compatibility: typeof profile.compatibility === "number" ? profile.compatibility : 0,
    occupation: stringValue(profile.occupation),
    education: stringValue(profile.education),
    profileVisibility: profile.profileVisibility ?? "everyone",
    isSynthetic: profile.isSynthetic === true,
    syntheticDisclosure: profile.isSynthetic === true
      ? stringValue(profile.syntheticDisclosure, "AI-generated beta test profile. This is not a real person.")
      : undefined,
    kurdishCulture: {
      ...EMPTY_KURDISH_CULTURE,
      ...profile.kurdishCulture,
      dialect: dialectDisplayValue(rawKurdishCulture),
      tribe: stringValue(rawKurdishCulture.tribe) || undefined,
      traditionalDance,
      favoriteKurdishFood: favoriteFood,
      favoriteKurdishMusic: favoriteMusic,
      kurdishValues: stringArray(rawKurdishCulture.kurdishValues, stringArray(rawKurdishCulture.values)),
      kurdishHeroes: stringArray(rawKurdishCulture.kurdishHeroes, stringArray(rawKurdishCulture.heroes)),
      motherTongueLevel: stringValue(rawKurdishCulture.motherTongueLevel) as UserProfile["kurdishCulture"]["motherTongueLevel"],
      otherLanguages: stringArray(rawKurdishCulture.otherLanguages),
      newrozCelebration: stringValue(rawKurdishCulture.newrozCelebration) || undefined,
      diasporaGeneration: stringValue(rawKurdishCulture.diasporaGeneration) as UserProfile["kurdishCulture"]["diasporaGeneration"],
      connectionToHomeland: stringValue(rawKurdishCulture.connectionToHomeland) || undefined,
    },
    dating: {
      ...EMPTY_DATING,
      ...profile.dating,
      lookingFor: stringValue(rawDating.lookingFor) as UserProfile["dating"]["lookingFor"],
      relationshipStatus: stringValue(rawDating.relationshipStatus) as UserProfile["dating"]["relationshipStatus"],
      height: stringValue(rawDating.height, typeof rawDating.heightCm === "number" ? `${rawDating.heightCm} cm` : "") || undefined,
      bodyType: stringValue(rawDating.bodyType) || undefined,
      smoking: stringValue(rawDating.smoking) as UserProfile["dating"]["smoking"],
      drinking: stringValue(rawDating.drinking) as UserProfile["dating"]["drinking"],
      religion: stringValue(rawDating.religion),
      religiousLevel: stringValue(rawDating.religiousLevel) as UserProfile["dating"]["religiousLevel"],
      wantsChildren: stringValue(rawDating.wantsChildren) as UserProfile["dating"]["wantsChildren"],
      familyOriented: booleanValue(rawDating.familyOriented),
      loveLanguage: stringValue(rawDating.loveLanguage),
      dealbreakers: stringArray(rawDating.dealbreakers),
      idealDate: stringValue(rawDating.idealDate) || undefined,
      greenFlags: stringArray(rawDating.greenFlags),
      preferredMinAge: typeof rawDating.preferredMinAge === "number" ? rawDating.preferredMinAge : 18,
      preferredMaxAge: typeof rawDating.preferredMaxAge === "number" ? rawDating.preferredMaxAge : 60,
      preferredMaxDistanceKm: typeof rawDating.preferredMaxDistanceKm === "number" ? rawDating.preferredMaxDistanceKm : 80,
      genderPreferences: stringArray(rawDating.genderPreferences),
      regionPreferences: stringArray(rawDating.regionPreferences),
    },
  };
}

const LIVE_PROFILES_LIMIT = 80;
const DISCLOSED_AI_PROFILES_LIMIT = 200;

function normalizeBetaSyntheticProfiles(rows: BetaSyntheticProfileRow[], viewerProfile?: UserProfile) {
  return rows.flatMap((row) => {
    if (!isUserProfile(row.profile)) return [];
    const profile = normalizeLiveProfile({
      ...row.profile,
      kurdishCulture: {
        ...row.profile.kurdishCulture,
        favoriteKurdishFood: [],
        kurdishValues: [],
        newrozCelebration: "",
      },
      dating: {
        ...row.profile.dating,
        dealbreakers: [],
        greenFlags: [],
      },
      isSynthetic: true,
      verified: false,
      premium: false,
      online: false,
    });
    const distanceKm = viewerProfile
      ? distanceKmBetween(viewerProfile.latitude, viewerProfile.longitude, profile.latitude, profile.longitude)
      : null;
    return [{
      ...profile,
      distance: distanceKm === null ? "" : `${distanceKm} km`,
    }];
  });
}

async function fetchBetaSyntheticProfiles(viewerProfile?: UserProfile, requestedProfileId?: string) {
  const { data, error } = await supabase.rpc("beta_synthetic_dating_profiles", {
    requested_profile_id: requestedProfileId || null,
    result_limit: requestedProfileId ? 1 : DISCLOSED_AI_PROFILES_LIMIT,
  });

  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") return [];
    throw error;
  }

  return normalizeBetaSyntheticProfiles((data ?? []) as BetaSyntheticProfileRow[], viewerProfile);
}

function ageFromBirthDate(birthDate?: string | null) {
  if (!birthDate) return 0;
  const parsed = new Date(birthDate);
  if (Number.isNaN(parsed.getTime())) return 0;
  const today = new Date();
  let age = today.getFullYear() - parsed.getFullYear();
  const monthDiff = today.getMonth() - parsed.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < parsed.getDate())) {
    age -= 1;
  }
  return age;
}

function emptyCurrentProfile(userId: string, email = ""): UserProfile {
  return {
    id: userId,
    name: "",
    age: 0,
    birthDate: "",
    gender: "" as UserProfile["gender"],
    location: "",
    region: "",
    hometown: "",
    bio: "",
    avatar: "",
    photos: [],
    verified: false,
    premium: false,
    online: false,
    lastActive: "",
    interests: [],
    distance: "",
    compatibility: 0,
    occupation: "",
    education: "",
    aboutMe: "",
    profileVisibility: "everyone",
    role: "member",
    accountStatus: "active",
    kurdishCulture: { ...EMPTY_KURDISH_CULTURE },
    dating: { ...EMPTY_DATING },
  };
}

async function getSupabaseSessionUser() {
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session?.user) {
    throw error ?? new Error("Not signed in");
  }
  return data.session.user;
}

async function fetchSupabaseCurrentUserProfile(signal?: AbortSignal): Promise<UserProfile> {
  if (signal?.aborted) {
    throw Object.assign(new Error("Could not load profile"), { name: "AbortError" });
  }
  const user = await getSupabaseSessionUser();
  const scope = await captureSupabaseAccount(user.id, signal);
  try {
    // Keep this parallel read on one account without repeatedly decrypting its session.
    const account: PublicationAccount = {
      userId: scope.userId,
      client: createAccountSupabaseClient(scope.accessToken, signal),
      assertCurrent: scope.assertCurrent,
    };
    account.assertCurrent();
    const client = account.client;
    const baseProfile = emptyCurrentProfile(user.id, user.email ?? "");

    const [
      profileResult,
      activeInterestsResult,
      locationResult,
      cultureResult,
      datingResult,
      photosResult,
    ] = await Promise.all([
      client.rpc("get_my_private_profile").maybeSingle(),
      client.rpc("profile_active_interests", { target_user_ids: [user.id] }).maybeSingle(),
      client.from("user_locations").select("*").eq("user_id", user.id).maybeSingle(),
      client.from("kurdish_culture_info").select("*").eq("user_id", user.id).maybeSingle(),
      client.from("dating_preferences").select("*").eq("user_id", user.id).maybeSingle(),
      client.from("profile_photos").select("id, storage_path, external_url, sort_order, is_primary, status").eq("user_id", user.id).is("deleted_at", null).order("sort_order"),
    ]);
    account.assertCurrent();

    if (profileResult.error) throw profileResult.error;
    if (activeInterestsResult.error) throw activeInterestsResult.error;
    if (locationResult.error) throw locationResult.error;
    if (cultureResult.error) throw cultureResult.error;
    if (datingResult.error) throw datingResult.error;
    if (photosResult.error) throw photosResult.error;

    const profile = profileResult.data as PrivateProfileRow | null;
    const activeInterests = activeInterestsResult.data as ActiveProfileInterestsRow | null;
    const location = locationResult.data;
    const culture = cultureResult.data;
    const dating = datingResult.data;
    const photoRows = photosResult.data ?? [];
    const resolvedPhotos = await resolveProfilePhotoReferences(photoRows, "full", account);
    account.assertCurrent();
    const photoUrls = resolvedPhotos.map((photo) => photo.url).filter(Boolean);
    const primaryPhotoIndex = Math.max(0, photoRows.findIndex((photo) => photo.is_primary));
    const primaryPhotoUrl = resolvedPhotos[primaryPhotoIndex]?.url ?? photoUrls[0] ?? "";

    return normalizeLiveProfile({
      ...baseProfile,
      name: stringValue(profile?.display_name),
      age: ageFromBirthDate(stringValue(profile?.birthday)),
      birthDate: stringValue(profile?.birthday),
      gender: (profile?.gender ?? baseProfile.gender) as UserProfile["gender"],
      location: [location?.city, location?.country].filter(Boolean).join(", "),
      latitude: typeof location?.latitude === "number" ? location.latitude : undefined,
      longitude: typeof location?.longitude === "number" ? location.longitude : undefined,
      region: stringValue(culture?.region),
      hometown: stringValue(culture?.hometown),
      bio: stringValue(profile?.bio),
      aboutMe: stringValue(profile?.about),
      occupation: Array.isArray(profile?.occupation) ? profile.occupation.join(", ") : "",
      education: stringValue(profile?.education),
      interests: stringArray(activeInterests?.interests),
      avatar: primaryPhotoUrl,
      photos: photoUrls,
      verified: Boolean(profile?.verified_at),
      online: Boolean(profile?.online),
      lastActive: stringValue(profile?.last_active_at),
      profileVisibility: (profile?.profile_visibility ?? "everyone") as UserProfile["profileVisibility"],
      role: profile?.role as UserProfile["role"],
      accountStatus: profile?.status === "suspended" ? "suspended" : "active",
      kurdishCulture: {
        ...EMPTY_KURDISH_CULTURE,
        dialect: dialectDisplayValue(culture),
        tribe: stringValue(culture?.tribe) || undefined,
        traditionalDance: Array.isArray(culture?.traditional_dance) ? culture.traditional_dance : [],
        favoriteKurdishFood: Array.isArray(culture?.favorite_kurdish_food) ? culture.favorite_kurdish_food : [],
        favoriteKurdishMusic: Array.isArray(culture?.favorite_kurdish_music) ? culture.favorite_kurdish_music : [],
        kurdishValues: Array.isArray(culture?.kurdish_values) ? culture.kurdish_values : [],
        kurdishHeroes: Array.isArray(culture?.kurdish_heroes) ? culture.kurdish_heroes : [],
        motherTongueLevel: stringValue(culture?.mother_tongue_level, "learning") as UserProfile["kurdishCulture"]["motherTongueLevel"],
        otherLanguages: Array.isArray(culture?.other_languages) ? culture.other_languages : [],
        newrozCelebration: stringValue(culture?.newroz_celebration) || undefined,
        diasporaGeneration: stringValue(culture?.diaspora_generation) as UserProfile["kurdishCulture"]["diasporaGeneration"],
        connectionToHomeland: stringValue(culture?.connection_to_homeland) || undefined,
      },
      dating: {
        ...EMPTY_DATING,
        lookingFor: stringValue(dating?.looking_for, "open") as UserProfile["dating"]["lookingFor"],
        relationshipStatus: stringValue(dating?.relationship_status, "single") as UserProfile["dating"]["relationshipStatus"],
        height: typeof dating?.height_cm === "number" ? `${dating.height_cm} cm` : stringValue(dating?.height_label) || undefined,
        bodyType: stringValue(dating?.body_type) || undefined,
        smoking: stringValue(dating?.smoking, "never") as UserProfile["dating"]["smoking"],
        drinking: stringValue(dating?.drinking, "never") as UserProfile["dating"]["drinking"],
        religion: stringValue(dating?.religion),
        religiousLevel: stringValue(dating?.religious_level, "cultural") as UserProfile["dating"]["religiousLevel"],
        wantsChildren: stringValue(dating?.wants_children, "maybe") as UserProfile["dating"]["wantsChildren"],
        familyOriented: Boolean(dating?.family_oriented),
        loveLanguage: stringValue(dating?.love_language),
        dealbreakers: Array.isArray(dating?.dealbreakers) ? dating.dealbreakers : [],
        idealDate: stringValue(dating?.ideal_date) || undefined,
        greenFlags: Array.isArray(dating?.green_flags) ? dating.green_flags : [],
        preferredMinAge: typeof dating?.min_age === "number" ? dating.min_age : 18,
        preferredMaxAge: typeof dating?.max_age === "number" ? dating.max_age : 60,
        preferredMaxDistanceKm: typeof dating?.max_distance_km === "number" ? dating.max_distance_km : 80,
        genderPreferences: Array.isArray(dating?.gender_preferences) ? dating.gender_preferences : [],
        regionPreferences: Array.isArray(dating?.region_preferences) ? dating.region_preferences : [],
      },
    });
  } finally {
    scope.dispose();
  }
}

async function hydrateSupabasePublicProfiles(rows: PublicProfileRow[], viewerProfile?: UserProfile): Promise<UserProfile[]> {
  const userIds = rows.map((profile) => profile.user_id).filter(Boolean);
  if (userIds.length === 0) return [];

  const [locationsResult, agesResult, interestsResult, cultureResult, datingResult, photosResult, settingsResult] = await Promise.all([
    supabase.rpc("public_profile_locations", { target_user_ids: userIds }),
    supabase.rpc("public_profile_ages", { target_user_ids: userIds }),
    supabase.rpc("profile_active_interests", { target_user_ids: userIds }),
    supabase.rpc("public_profile_culture", { target_user_ids: userIds }),
    supabase.rpc("public_profile_dating", { target_user_ids: userIds }),
    supabase.from("profile_photos").select("id, user_id, storage_path, external_url, sort_order, is_primary, status").in("user_id", userIds).eq("status", "approved").is("deleted_at", null).order("sort_order"),
    supabase.from("user_settings").select("user_id, show_online_status").in("user_id", userIds),
  ]);

  if (locationsResult.error) throw locationsResult.error;
  if (agesResult.error) throw agesResult.error;
  if (interestsResult.error) throw interestsResult.error;
  if (cultureResult.error) throw cultureResult.error;
  if (datingResult.error) throw datingResult.error;
  if (photosResult.error) throw photosResult.error;
  if (settingsResult.error) throw settingsResult.error;

  const publicLocations = (locationsResult.data ?? []) as PublicProfileLocationRow[];
  const publicAges = (agesResult.data ?? []) as PublicProfileAgeRow[];
  const activeInterests = (interestsResult.data ?? []) as ActiveProfileInterestsRow[];
  const publicCulture = (cultureResult.data ?? []) as PublicProfileCultureRow[];
  const publicDating = (datingResult.data ?? []) as PublicProfileDatingRow[];
  const locationsByUserId = new Map(publicLocations.map((location) => [location.user_id, location]));
  const agesByUserId = new Map(publicAges.map((profileAge) => [profileAge.user_id, profileAge.age]));
  const interestsByUserId = new Map(activeInterests.map((profileInterests) => [profileInterests.user_id, stringArray(profileInterests.interests)]));
  const cultureByUserId = new Map(publicCulture.map((culture) => [culture.user_id, culture]));
  const datingByUserId = new Map(publicDating.map((dating) => [dating.user_id, dating]));
  const settingsByUserId = new Map((settingsResult.data ?? []).map((settings) => [settings.user_id, settings]));
  const photosByUserId = new Map<string, string[]>();
  const photoAccessByUserId = new Map<string, "full" | "blur">();
  const requestAccessByUserId = new Map<string, boolean>();

  const photoRows = photosResult.data ?? [];
  const resolvedPhotos = await resolveProfilePhotoReferences(photoRows, "card");
  for (let index = 0; index < photoRows.length; index += 1) {
    const photo = photoRows[index];
    const resolved = resolvedPhotos[index];
    const photoUrl = resolved?.url ?? "";
    if (!photoUrl) continue;
    const nextPhotos = photosByUserId.get(photo.user_id) ?? [];
    photosByUserId.set(photo.user_id, [...nextPhotos, photoUrl]);
    photoAccessByUserId.set(photo.user_id, resolved.accessLevel);
    requestAccessByUserId.set(photo.user_id, resolved.canRequestAccess);
  }

  return rows.map((profile) => {
    const location = locationsByUserId.get(profile.user_id);
    const culture = cultureByUserId.get(profile.user_id);
    const dating = datingByUserId.get(profile.user_id);
    const settings = settingsByUserId.get(profile.user_id);
    const photos = photosByUserId.get(profile.user_id) ?? [];
    const latitude = typeof location?.latitude === "number" ? location.latitude : undefined;
    const longitude = typeof location?.longitude === "number" ? location.longitude : undefined;
    const distanceKm = viewerProfile
      ? distanceKmBetween(viewerProfile.latitude, viewerProfile.longitude, latitude, longitude)
      : null;

    return normalizeLiveProfile({
      id: profile.user_id,
      name: stringValue(profile.display_name),
      age: agesByUserId.get(profile.user_id) ?? 0,
      birthDate: "",
      gender: (profile.gender ?? "") as UserProfile["gender"],
      location: [location?.city, location?.country].filter(Boolean).join(", "),
      latitude,
      longitude,
      region: stringValue(culture?.region),
      hometown: stringValue(culture?.hometown),
      bio: stringValue(profile.bio),
      aboutMe: stringValue(profile.about),
      occupation: Array.isArray(profile.occupation) ? profile.occupation.join(", ") : "",
      education: stringValue(profile.education),
      interests: interestsByUserId.get(profile.user_id) ?? [],
      avatar: photos[0] ?? "",
      photos,
      verified: Boolean(profile.verified_at),
      premium: false,
      online: settings?.show_online_status === true && Boolean(profile.online),
      lastActive: stringValue(profile.last_active_at),
      distance: distanceKm === null ? "" : `${distanceKm} km`,
      compatibility: 0,
      profileVisibility: (profile.profile_visibility ?? "everyone") as UserProfile["profileVisibility"],
      role: profile.role as UserProfile["role"],
      accountStatus: profile.status === "suspended" ? "suspended" : "active",
      photoAccessLevel: photoAccessByUserId.get(profile.user_id) ?? "full",
      canRequestPhotoAccess: requestAccessByUserId.get(profile.user_id) ?? false,
      kurdishCulture: {
        ...EMPTY_KURDISH_CULTURE,
        dialect: dialectDisplayValue(culture),
        tribe: stringValue(culture?.tribe) || undefined,
        traditionalDance: Array.isArray(culture?.traditional_dance) ? culture.traditional_dance : [],
        favoriteKurdishFood: Array.isArray(culture?.favorite_kurdish_food) ? culture.favorite_kurdish_food : [],
        favoriteKurdishMusic: Array.isArray(culture?.favorite_kurdish_music) ? culture.favorite_kurdish_music : [],
        kurdishValues: Array.isArray(culture?.kurdish_values) ? culture.kurdish_values : [],
        kurdishHeroes: Array.isArray(culture?.kurdish_heroes) ? culture.kurdish_heroes : [],
        motherTongueLevel: stringValue(culture?.mother_tongue_level, "learning") as UserProfile["kurdishCulture"]["motherTongueLevel"],
        otherLanguages: Array.isArray(culture?.other_languages) ? culture.other_languages : [],
        newrozCelebration: stringValue(culture?.newroz_celebration) || undefined,
        diasporaGeneration: stringValue(culture?.diaspora_generation) as UserProfile["kurdishCulture"]["diasporaGeneration"],
        connectionToHomeland: stringValue(culture?.connection_to_homeland) || undefined,
      },
      dating: {
        ...EMPTY_DATING,
        lookingFor: stringValue(dating?.looking_for, "open") as UserProfile["dating"]["lookingFor"],
        relationshipStatus: stringValue(dating?.relationship_status, "single") as UserProfile["dating"]["relationshipStatus"],
        height: typeof dating?.height_cm === "number" ? `${dating.height_cm} cm` : stringValue(dating?.height_label) || undefined,
        bodyType: stringValue(dating?.body_type) || undefined,
        smoking: stringValue(dating?.smoking) as UserProfile["dating"]["smoking"],
        drinking: stringValue(dating?.drinking, "never") as UserProfile["dating"]["drinking"],
        religion: stringValue(dating?.religion),
        religiousLevel: stringValue(dating?.religious_level, "cultural") as UserProfile["dating"]["religiousLevel"],
        wantsChildren: stringValue(dating?.wants_children, "maybe") as UserProfile["dating"]["wantsChildren"],
        familyOriented: Boolean(dating?.family_oriented),
        loveLanguage: stringValue(dating?.love_language),
        dealbreakers: [],
        idealDate: stringValue(dating?.ideal_date) || undefined,
        greenFlags: [],
        preferredMinAge: typeof dating?.min_age === "number" ? dating.min_age : 18,
        preferredMaxAge: typeof dating?.max_age === "number" ? dating.max_age : 60,
        preferredMaxDistanceKm: typeof dating?.max_distance_km === "number" ? dating.max_distance_km : 80,
        genderPreferences: Array.isArray(dating?.gender_preferences) ? dating.gender_preferences : [],
        regionPreferences: Array.isArray(dating?.region_preferences) ? dating.region_preferences : [],
      },
    } as UserProfile);
  });
}

export async function fetchLiveProfiles(): Promise<UserProfile[]> {
  if (isSupabaseAuthEnabled()) {
    const user = await getSupabaseSessionUser();
    const { data: profiles, error: profilesError } = await supabase
      .from("profiles")
      .select(PUBLIC_PROFILE_COLUMNS)
      .eq("status", "active")
      .not("profile_completed_at", "is", null)
      .gte("completion_score", 70)
      .eq("is_synthetic_user", false)
      .is("deleted_at", null)
      .neq("user_id", user.id)
      .limit(LIVE_PROFILES_LIMIT);

    if (profilesError) throw profilesError;

    const viewerProfile = await fetchSupabaseCurrentUserProfile();
    const [realProfiles, syntheticProfiles] = await Promise.all([
      hydrateSupabasePublicProfiles((profiles ?? []) as PublicProfileRow[], viewerProfile),
      fetchBetaSyntheticProfiles(viewerProfile),
    ]);
    const seenProfileIds = new Set<string>();
    return [...realProfiles, ...syntheticProfiles]
      .filter((profile) => profile.isSynthetic || profileMatchesViewerPreferences(profile, viewerProfile))
      .filter((profile) => {
        if (seenProfileIds.has(profile.id)) return false;
        seenProfileIds.add(profile.id);
        return true;
      })
      .slice(0, LIVE_PROFILES_LIMIT + DISCLOSED_AI_PROFILES_LIMIT);
  }

  const payload = await apiClient.get<LiveProfilesResponse>(withApiQuery("/api/profiles", { limit: LIVE_PROFILES_LIMIT }));
  if (!Array.isArray(payload.profiles) || payload.profiles.some((profile) => !isUserProfile(profile))) {
    throw new Error("Invalid live profiles payload");
  }

  return payload.profiles.map(normalizeLiveProfile);
}

export async function fetchLiveCurrentUser(signal?: AbortSignal): Promise<UserProfile> {
  if (isSupabaseAuthEnabled()) {
    return fetchSupabaseCurrentUserProfile(signal);
  }

  const payload = await apiClient.get<LiveCurrentUserResponse>("/api/current-user");
  if (!isUserProfile(payload.user)) {
    throw new Error("Invalid live current user payload");
  }

  return normalizeLiveProfile(payload.user);
}

export async function fetchLiveProfile(profileId: string): Promise<UserProfile> {
  if (isSupabaseAuthEnabled()) {
    const user = await getSupabaseSessionUser();
    const requestedProfileId = profileId === "me" ? user.id : profileId;
    if (requestedProfileId === user.id) {
      return fetchSupabaseCurrentUserProfile();
    }

    const [
      profileResult,
      locationResult,
      ageResult,
      activeInterestsResult,
      cultureResult,
      datingResult,
      photosResult,
      settingsResult,
      viewerProfile,
    ] = await Promise.all([
      supabase.from("profiles").select(PUBLIC_PROFILE_COLUMNS).eq("user_id", requestedProfileId).maybeSingle(),
      supabase.rpc("public_profile_locations", { target_user_ids: [requestedProfileId] }).maybeSingle(),
      supabase.rpc("public_profile_ages", { target_user_ids: [requestedProfileId] }).maybeSingle(),
      supabase.rpc("profile_active_interests", { target_user_ids: [requestedProfileId] }).maybeSingle(),
      supabase.rpc("public_profile_culture", { target_user_ids: [requestedProfileId] }).maybeSingle(),
      supabase.rpc("public_profile_dating", { target_user_ids: [requestedProfileId] }).maybeSingle(),
      supabase.from("profile_photos").select("id, storage_path, external_url, sort_order, is_primary, status").eq("user_id", requestedProfileId).eq("status", "approved").is("deleted_at", null).order("sort_order"),
      supabase.from("user_settings").select("show_online_status").eq("user_id", requestedProfileId).maybeSingle(),
      fetchSupabaseCurrentUserProfile(),
    ]);

    if (profileResult.error) throw profileResult.error;
    if (locationResult.error) throw locationResult.error;
    if (ageResult.error) throw ageResult.error;
    if (activeInterestsResult.error) throw activeInterestsResult.error;
    if (cultureResult.error) throw cultureResult.error;
    if (datingResult.error) throw datingResult.error;
    if (photosResult.error) throw photosResult.error;
    if (settingsResult.error) throw settingsResult.error;

    const profile = profileResult.data;
    const completionScore = typeof profile?.completion_score === "number" ? profile.completion_score : 0;
    if (!profile || profile.is_synthetic_user === true) {
      const [syntheticProfile] = await fetchBetaSyntheticProfiles(viewerProfile, requestedProfileId);
      if (syntheticProfile) return syntheticProfile;
      throw new Error("Profile not found");
    }
    if (profile.status !== "active" || !profile.profile_completed_at || completionScore < 70 || profile.deleted_at) {
      throw new Error("Profile not found");
    }

    const location = locationResult.data as PublicProfileLocationRow | null;
    const publicAge = ageResult.data as PublicProfileAgeRow | null;
    const activeInterests = activeInterestsResult.data as ActiveProfileInterestsRow | null;
    const culture = cultureResult.data as PublicProfileCultureRow | null;
    const dating = datingResult.data as PublicProfileDatingRow | null;
    const settings = settingsResult.data;
    const photoRows = photosResult.data ?? [];
    const resolvedPhotos = await resolveProfilePhotoReferences(photoRows, "full");
    const photoUrls = resolvedPhotos.map((photo) => photo.url).filter(Boolean);
    const primaryPhotoIndex = Math.max(0, photoRows.findIndex((photo) => photo.is_primary));
    const primaryPhotoUrl = resolvedPhotos[primaryPhotoIndex]?.url ?? photoUrls[0] ?? "";
    const photoAccessLevel = resolvedPhotos[0]?.accessLevel ?? "full";
    const canRequestPhotoAccess = resolvedPhotos.some((photo) => photo.canRequestAccess);
    const latitude = typeof location?.latitude === "number" ? location.latitude : undefined;
    const longitude = typeof location?.longitude === "number" ? location.longitude : undefined;
    const distanceKm = distanceKmBetween(viewerProfile.latitude, viewerProfile.longitude, latitude, longitude);

    const normalizedProfile = normalizeLiveProfile({
      id: profile.user_id,
      name: stringValue(profile.display_name),
      age: typeof publicAge?.age === "number" ? publicAge.age : 0,
      birthDate: "",
      gender: (profile.gender ?? "") as UserProfile["gender"],
      location: [location?.city, location?.country].filter(Boolean).join(", "),
      latitude,
      longitude,
      region: stringValue(culture?.region),
      hometown: stringValue(culture?.hometown),
      bio: stringValue(profile.bio),
      aboutMe: stringValue(profile.about),
      occupation: Array.isArray(profile.occupation) ? profile.occupation.join(", ") : "",
      education: stringValue(profile.education),
      interests: stringArray(activeInterests?.interests),
      avatar: primaryPhotoUrl,
      photos: photoUrls,
      verified: Boolean(profile.verified_at),
      premium: false,
      online: settings?.show_online_status === true && Boolean(profile.online),
      lastActive: stringValue(profile.last_active_at),
      distance: distanceKm === null ? "" : `${distanceKm} km`,
      compatibility: 0,
      profileVisibility: (profile.profile_visibility ?? "everyone") as UserProfile["profileVisibility"],
      role: profile.role as UserProfile["role"],
      accountStatus: profile.status === "suspended" ? "suspended" : "active",
      photoAccessLevel,
      canRequestPhotoAccess,
      kurdishCulture: {
        ...EMPTY_KURDISH_CULTURE,
        dialect: dialectDisplayValue(culture),
        tribe: stringValue(culture?.tribe) || undefined,
        traditionalDance: Array.isArray(culture?.traditional_dance) ? culture.traditional_dance : [],
        favoriteKurdishFood: Array.isArray(culture?.favorite_kurdish_food) ? culture.favorite_kurdish_food : [],
        favoriteKurdishMusic: Array.isArray(culture?.favorite_kurdish_music) ? culture.favorite_kurdish_music : [],
        kurdishValues: Array.isArray(culture?.kurdish_values) ? culture.kurdish_values : [],
        kurdishHeroes: Array.isArray(culture?.kurdish_heroes) ? culture.kurdish_heroes : [],
        motherTongueLevel: stringValue(culture?.mother_tongue_level, "learning") as UserProfile["kurdishCulture"]["motherTongueLevel"],
        otherLanguages: Array.isArray(culture?.other_languages) ? culture.other_languages : [],
        newrozCelebration: stringValue(culture?.newroz_celebration) || undefined,
        diasporaGeneration: stringValue(culture?.diaspora_generation) as UserProfile["kurdishCulture"]["diasporaGeneration"],
        connectionToHomeland: stringValue(culture?.connection_to_homeland) || undefined,
      },
      dating: {
        ...EMPTY_DATING,
        lookingFor: stringValue(dating?.looking_for, "open") as UserProfile["dating"]["lookingFor"],
        relationshipStatus: stringValue(dating?.relationship_status, "single") as UserProfile["dating"]["relationshipStatus"],
        height: typeof dating?.height_cm === "number" ? `${dating.height_cm} cm` : stringValue(dating?.height_label) || undefined,
        bodyType: stringValue(dating?.body_type) || undefined,
        smoking: stringValue(dating?.smoking, "never") as UserProfile["dating"]["smoking"],
        drinking: stringValue(dating?.drinking, "never") as UserProfile["dating"]["drinking"],
        religion: stringValue(dating?.religion),
        religiousLevel: stringValue(dating?.religious_level, "cultural") as UserProfile["dating"]["religiousLevel"],
        wantsChildren: stringValue(dating?.wants_children, "maybe") as UserProfile["dating"]["wantsChildren"],
        familyOriented: Boolean(dating?.family_oriented),
        loveLanguage: stringValue(dating?.love_language),
        dealbreakers: [],
        idealDate: stringValue(dating?.ideal_date) || undefined,
        greenFlags: [],
        preferredMinAge: typeof dating?.min_age === "number" ? dating.min_age : 18,
        preferredMaxAge: typeof dating?.max_age === "number" ? dating.max_age : 60,
        preferredMaxDistanceKm: typeof dating?.max_distance_km === "number" ? dating.max_distance_km : 80,
        genderPreferences: Array.isArray(dating?.gender_preferences) ? dating.gender_preferences : [],
        regionPreferences: Array.isArray(dating?.region_preferences) ? dating.region_preferences : [],
      },
    } as UserProfile);

    if (!getProfileCompletionReport(normalizedProfile).canAppearInSwipe) {
      throw new Error("Profile not found");
    }

    return normalizedProfile;
  }

  const payload = await apiClient.get<LiveProfileResponse>(`/api/profiles/${encodeURIComponent(profileId)}`);
  const profile = payload.profile ?? payload.data;
  if (!isUserProfile(profile)) {
    throw new Error("Invalid live profile payload");
  }

  return normalizeLiveProfile(profile);
}

export type SocialProfileMode = "followers" | "following" | "connections";

export async function fetchLiveSocialProfiles(profileId: string, mode: SocialProfileMode): Promise<UserProfile[]> {
  if (isSupabaseAuthEnabled()) {
    const sessionUser = await getSupabaseSessionUser();
    let profileIds: string[] = [];
    const syntheticTarget = (await fetchSyntheticProfileEngagement([profileId])).has(profileId);

    if (syntheticTarget) {
      profileIds = mode === "followers" ? await fetchSyntheticProfileFollowerIds(profileId) : [];
    } else if (mode === "followers") {
      const { data, error } = await supabase
        .from("profile_follows")
        .select("follower_id")
        .eq("followed_id", profileId)
        .is("deleted_at", null)
        .limit(LIVE_PROFILES_LIMIT);
      if (error) throw error;
      profileIds = (data ?? []).map((row) => row.follower_id).filter(Boolean);
    } else if (mode === "following") {
      const { data, error } = await supabase
        .from("profile_follows")
        .select("followed_id")
        .eq("follower_id", profileId)
        .is("deleted_at", null)
        .limit(LIVE_PROFILES_LIMIT);
      if (error) throw error;
      profileIds = (data ?? []).map((row) => row.followed_id).filter(Boolean);
    } else {
      const { data, error } = await supabase
        .from("profile_connections")
        .select("requester_id, receiver_id")
        .eq("status", "accepted")
        .is("deleted_at", null)
        .or(`requester_id.eq.${profileId},receiver_id.eq.${profileId}`)
        .limit(LIVE_PROFILES_LIMIT);
      if (error) throw error;
      profileIds = (data ?? [])
        .map((row) => row.requester_id === profileId ? row.receiver_id : row.requester_id)
        .filter(Boolean);
    }

    const uniqueProfileIds = [...new Set(profileIds)].filter((id) => id !== profileId);
    const syntheticFollowingIds = !syntheticTarget && mode === "following" && isSameLiveUserId(profileId, sessionUser.id)
      ? await fetchSyntheticUserProfileIds("follow")
      : [];

    const { data: profileRows, error: profileRowsError } = uniqueProfileIds.length > 0
      ? await supabase
        .from("profiles")
        .select(PUBLIC_PROFILE_COLUMNS)
        .in("user_id", uniqueProfileIds)
        .eq("status", "active")
        .not("profile_completed_at", "is", null)
        .gte("completion_score", 70)
        .is("deleted_at", null)
        .limit(LIVE_PROFILES_LIMIT)
      : { data: [] as PublicProfileRow[], error: null };
    if (profileRowsError) throw profileRowsError;

    const orderByUserId = new Map(uniqueProfileIds.map((id, index) => [id, index]));
    const orderedRows = ((profileRows ?? []) as PublicProfileRow[])
      .sort((a, b) => (orderByUserId.get(a.user_id) ?? 0) - (orderByUserId.get(b.user_id) ?? 0));
    const realProfiles = await hydrateSupabasePublicProfiles(orderedRows);
    const syntheticProfiles = (await Promise.all(
      syntheticFollowingIds.slice(0, LIVE_PROFILES_LIMIT).map((id) => fetchLiveProfile(id).catch(() => null)),
    )).filter((profile): profile is UserProfile => Boolean(profile));
    return [...realProfiles, ...syntheticProfiles].slice(0, LIVE_PROFILES_LIMIT);
  }

  const payload = await apiClient.get<LiveSocialProfilesResponse>(`/api/profiles/${encodeURIComponent(profileId)}/social?mode=${encodeURIComponent(mode)}`);
  if (!Array.isArray(payload.data) || payload.data.some((profile) => !isUserProfile(profile))) {
    throw new Error("Invalid live profile social payload");
  }

  return payload.data.map(normalizeLiveProfile);
}

export async function updateLiveCurrentUserProfile(updates: Partial<UserProfile>, expectedUserId?: string, isCurrent = () => true): Promise<UserProfile> {
  if (!isCurrent()) throw new Error("Not signed in");
  if (isSupabaseAuthEnabled()) {
    const account = await captureSupabaseAccount(expectedUserId ?? (await getSupabaseSessionUser()).id);
    try {
    const assertCurrent = () => {
      account.assertCurrent();
      if (!isCurrent()) throw new Error("Not signed in");
    };
    const client = createAccountSupabaseClient(account.accessToken);
    assertCurrent();
    const user = await getSupabaseSessionUser();
    assertCurrent();
    if (user.id !== account.userId) throw new Error("Not signed in");
    const currentProfile = await fetchSupabaseCurrentUserProfile();
    assertCurrent();
    if (currentProfile.id !== account.userId) throw new Error("Not signed in");
    updates = {
      ...currentProfile,
      ...updates,
      kurdishCulture: {
        ...currentProfile.kurdishCulture,
        ...updates.kurdishCulture,
      },
      dating: {
        ...currentProfile.dating,
        ...updates.dating,
      },
    };
    const birthday = updates.birthDate ?? (updates.age ? new Date(new Date().getFullYear() - updates.age, 0, 1).toISOString().slice(0, 10) : undefined);
    const locationText = stringValue(updates.location);
    const { city, country, publicLocation } = cityCountryFromLocation(locationText);
    const nextProfile = normalizeLiveProfile({
      ...emptyCurrentProfile(user.id, user.email ?? ""),
      ...updates,
      id: user.id,
      name: stringValue(updates.name),
      age: birthday ? ageFromBirthDate(birthday) : updates.age ?? 0,
      birthDate: birthday ?? "",
      location: publicLocation,
      photos: updates.photos ?? [],
      avatar: updates.avatar ?? updates.photos?.[0] ?? "",
      interests: updates.interests ?? [],
      occupation: stringValue(updates.occupation),
      kurdishCulture: {
        ...EMPTY_KURDISH_CULTURE,
        ...updates.kurdishCulture,
      },
      dating: {
        ...EMPTY_DATING,
        ...updates.dating,
      },
    } as UserProfile);
    const completionReport = getProfileCompletionReport(nextProfile);
    const profileStatus = completionReport.isProfileComplete ? "active" : "incomplete";

    const { data: existingProfile, error: existingProfileError } = await client
      .from("profiles")
      .select("status,deleted_at,is_synthetic_user")
      .eq("user_id", user.id)
      .maybeSingle();
    assertCurrent();
    if (existingProfileError) throw new Error(supabaseErrorMessage("Could not verify profile status", existingProfileError));
    assertWritableOnboardingProfile(existingProfile);

    const { data: savedProfile, error: profileError } = await client.from("profiles").update({
      email: user.email,
      display_name: updates.name ?? "",
      gender: updates.gender,
      birthday,
      bio: updates.bio,
      about: updates.aboutMe,
      occupation: splitListValue(updates.occupation),
      education: updates.education,
      interests: updates.interests ?? [],
      status: profileStatus,
      profile_completed_at: completionReport.isProfileComplete ? new Date().toISOString() : null,
      profile_visibility: updates.profileVisibility ?? "everyone",
      zodiac_sign: updates.zodiacSign,
      personality_type: updates.personalityType,
      completion_score: completionReport.completionScore,
    }).eq("user_id", user.id).select("user_id").maybeSingle();

    assertCurrent();
    if (profileError) throw new Error(supabaseErrorMessage("Could not save profile", profileError));
    if (savedProfile?.user_id !== user.id) throw new Error("Could not save profile");

    const { error: locationError } = await client.from("user_locations").upsert({
      user_id: user.id,
      city,
      country,
      latitude: updates.latitude,
      longitude: updates.longitude,
      source: "device",
    }, { onConflict: "user_id" });
    assertCurrent();
    if (locationError) throw new Error(supabaseErrorMessage("Could not save location", locationError));

    const dialects = splitListValue(updates.kurdishCulture?.dialect);
    const { error: cultureError } = await client.from("kurdish_culture_info").upsert({
      user_id: user.id,
      region: normalizeKurdishRegion(updates.region),
      hometown: updates.hometown,
      dialect: dialects[0] ?? null,
      dialects,
      culture_interests: updates.kurdishCulture?.kurdishValues ?? [],
      tribe: updates.kurdishCulture?.tribe,
      traditional_dance: updates.kurdishCulture?.traditionalDance ?? [],
      favorite_kurdish_food: updates.kurdishCulture?.favoriteKurdishFood ?? [],
      favorite_kurdish_music: updates.kurdishCulture?.favoriteKurdishMusic ?? [],
      kurdish_values: updates.kurdishCulture?.kurdishValues ?? [],
      kurdish_heroes: updates.kurdishCulture?.kurdishHeroes ?? [],
      mother_tongue_level: updates.kurdishCulture?.motherTongueLevel ?? "learning",
      other_languages: updates.kurdishCulture?.otherLanguages ?? [],
      diaspora_generation: updates.kurdishCulture?.diasporaGeneration,
      newroz_celebration: updates.kurdishCulture?.newrozCelebration,
      connection_to_homeland: updates.kurdishCulture?.connectionToHomeland,
    }, { onConflict: "user_id" });
    assertCurrent();
    if (cultureError) throw new Error(supabaseErrorMessage("Could not save Kurdish culture info", cultureError));

    const heightMatch = updates.dating?.height?.match(/\d+/);
    const preferredMinAge = updates.dating?.preferredMinAge ?? 18;
    const preferredMaxAge = updates.dating?.preferredMaxAge ?? 60;
    const { error: datingError } = await client.from("dating_preferences").upsert({
      user_id: user.id,
      min_age: Math.max(18, Math.min(preferredMinAge, preferredMaxAge)),
      max_age: Math.min(100, Math.max(preferredMaxAge, preferredMinAge)),
      max_distance_km: updates.dating?.preferredMaxDistanceKm ?? 80,
      gender_preferences: splitListValue(updates.dating?.genderPreferences),
      region_preferences: splitListValue(updates.dating?.regionPreferences).map(normalizeKurdishRegion).filter(isKurdishRegion),
      relationship_intent: updates.dating?.lookingFor,
      lifestyle_interests: updates.interests ?? [],
      looking_for: updates.dating?.lookingFor ?? "open",
      relationship_status: updates.dating?.relationshipStatus ?? "single",
      height_cm: heightMatch ? Number.parseInt(heightMatch[0], 10) : null,
      height_label: updates.dating?.height,
      body_type: updates.dating?.bodyType,
      smoking: updates.dating?.smoking ?? "never",
      drinking: updates.dating?.drinking ?? "never",
      religion: updates.dating?.religion,
      religious_level: updates.dating?.religiousLevel ?? "cultural",
      wants_children: updates.dating?.wantsChildren ?? "maybe",
      family_oriented: Boolean(updates.dating?.familyOriented),
      love_language: updates.dating?.loveLanguage,
      dealbreakers: updates.dating?.dealbreakers ?? [],
      ideal_date: updates.dating?.idealDate,
      green_flags: updates.dating?.greenFlags ?? [],
    }, { onConflict: "user_id" });
    assertCurrent();
    if (datingError) throw new Error(supabaseErrorMessage("Could not save dating preferences", datingError));

    const saved = await fetchSupabaseCurrentUserProfile();
    assertCurrent();
    if (saved.id !== account.userId) throw new Error("Not signed in");
    return saved;
    } finally {
      account.dispose();
    }
  }

  const scope = await captureApiAuthScope();
  const assertCurrent = () => {
    if (!scope.token || !scope.isCurrent() || !isCurrent()) throw new Error("Not signed in");
  };
  assertCurrent();
  const headers = { Authorization: `Bearer ${scope.token}` };
  if (expectedUserId) {
    const authenticated = await requestJson<{ user?: { id?: string } }>("/api/auth/me", { headers });
    assertCurrent();
    if (authenticated.user?.id !== expectedUserId) throw new Error("Not signed in");
  }
  const payload = await requestJson<LiveCurrentUserResponse>("/api/current-user", { method: "PATCH", headers, body: JSON.stringify(updates) });
  assertCurrent();
  if (expectedUserId && payload.user?.id !== expectedUserId) throw new Error("Not signed in");
  if (!isUserProfile(payload.user)) {
    throw new Error("Invalid live current user update payload");
  }

  return normalizeLiveProfile(payload.user);
}

export async function followLiveProfile(profileId: string, userId: string, following = true, isCurrent = () => true): Promise<boolean> {
  if (!userId || !profileId || !isCurrent()) throw new Error("Not signed in");
  if (isSameLiveUserId(profileId, userId)) throw new Error("You cannot follow your own profile.");
  if (isSupabaseAuthEnabled()) {
    const account = await captureSupabaseAccount(userId);
    const assertCurrent = () => {
      account.assertCurrent();
      if (!isCurrent()) throw new Error("Not signed in");
    };
    try {
    assertCurrent();
    const client = createAccountSupabaseClient(account.accessToken);
    const syntheticEngagement = await fetchSyntheticProfileEngagement([profileId], userId);
    assertCurrent();
    if (syntheticEngagement.has(profileId)) {
      const result = await setSyntheticProfileInteraction(profileId, "follow", following, userId);
      assertCurrent();
      return result.enabled;
    }
    if (!following) {
      const { error } = await client
        .from("profile_follows")
        .update({ deleted_at: new Date().toISOString() })
        .eq("follower_id", account.userId)
        .eq("followed_id", profileId);
      assertCurrent();
      if (error) throw error;
      return false;
    }

    const { error } = await client.from("profile_follows").upsert({
      follower_id: account.userId,
      followed_id: profileId,
      deleted_at: null,
    }, { onConflict: "follower_id,followed_id" });
    assertCurrent();
    if (error) throw error;
    return true;
    } finally {
      account.dispose();
    }
  }

  const scope = await captureApiAuthScope();
  const assertCurrent = () => {
    if (!scope.token || !scope.isCurrent() || !isCurrent()) throw new Error("Not signed in");
  };
  assertCurrent();
  const headers = { Authorization: `Bearer ${scope.token}` };
  const authenticated = await requestJson<{ user?: { id?: string } }>("/api/auth/me", { headers });
  assertCurrent();
  if (!isSameLiveUserId(authenticated.user?.id ?? "", userId)) throw new Error("Not signed in");
  const payload = await requestJson<FollowProfileResponse>(`/api/profiles/${encodeURIComponent(profileId)}/follow`, {
    method: "POST", headers, body: JSON.stringify({ following }),
  });
  assertCurrent();
  if (!payload.data || !isSameLiveUserId(payload.data.profileId, profileId)
    || !isSameLiveUserId(payload.data.actorId, userId) || payload.data.following !== following) {
    throw new Error("Invalid follow profile payload");
  }

  return payload.data.following;
}

export async function connectLiveProfile(profileId: string, userId: string, connected = true): Promise<boolean> {
  if (isSupabaseAuthEnabled()) {
    const user = await getSupabaseSessionUser();
    if (isSameLiveUserId(profileId, user.id)) {
      throw new Error("You cannot connect with your own profile.");
    }
    const connectionPairFilter = [
      `and(requester_id.eq.${user.id},receiver_id.eq.${profileId})`,
      `and(requester_id.eq.${profileId},receiver_id.eq.${user.id})`,
    ].join(",");
    if (!connected) {
      const { error } = await supabase
        .from("profile_connections")
        .update({ deleted_at: new Date().toISOString(), status: "removed" })
        .or(connectionPairFilter);
      if (error) throw error;
      return false;
    }

    const { data: existingConnections, error: existingError } = await supabase
      .from("profile_connections")
      .update({ status: "accepted", deleted_at: null, updated_at: new Date().toISOString() })
      .or(connectionPairFilter)
      .select("requester_id,receiver_id");
    if (existingError) throw existingError;
    if ((existingConnections ?? []).length > 0) return true;

    const { error } = await supabase.from("profile_connections").insert({
      requester_id: user.id,
      receiver_id: profileId,
      status: "accepted",
      deleted_at: null,
      updated_at: new Date().toISOString(),
    });
    if (error) throw error;
    return true;
  }

  void userId;
  const payload = await apiClient.post<ConnectProfileResponse>(`/api/profiles/${encodeURIComponent(profileId)}/connect`, { connected });
  if (!payload.data?.profileId) {
    throw new Error("Invalid connect profile payload");
  }

  return Boolean(payload.data.connected);
}
