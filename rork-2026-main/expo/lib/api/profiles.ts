import { apiClient, withApiQuery } from "@/lib/api/client";
import { UserProfile } from "@/mocks/users";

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

const LIVE_PROFILES_LIMIT = 80;

export async function fetchLiveProfiles(): Promise<UserProfile[]> {
  const payload = await apiClient.get<LiveProfilesResponse>(withApiQuery("/api/profiles", { limit: LIVE_PROFILES_LIMIT }));
  if (!Array.isArray(payload.profiles) || payload.profiles.some((profile) => !isUserProfile(profile))) {
    throw new Error("Invalid live profiles payload");
  }

  return payload.profiles;
}

export async function fetchLiveCurrentUser(): Promise<UserProfile> {
  const payload = await apiClient.get<LiveCurrentUserResponse>("/api/current-user");
  if (!isUserProfile(payload.user)) {
    throw new Error("Invalid live current user payload");
  }

  return payload.user;
}

export async function fetchLiveProfile(profileId: string): Promise<UserProfile> {
  const payload = await apiClient.get<LiveProfileResponse>(`/api/profiles/${encodeURIComponent(profileId)}`);
  const profile = payload.profile ?? payload.data;
  if (!isUserProfile(profile)) {
    throw new Error("Invalid live profile payload");
  }

  return profile;
}

export type SocialProfileMode = "followers" | "following" | "connections";

export async function fetchLiveSocialProfiles(profileId: string, mode: SocialProfileMode): Promise<UserProfile[]> {
  const payload = await apiClient.get<LiveSocialProfilesResponse>(`/api/profiles/${encodeURIComponent(profileId)}/social?mode=${encodeURIComponent(mode)}`);
  if (!Array.isArray(payload.data) || payload.data.some((profile) => !isUserProfile(profile))) {
    throw new Error("Invalid live profile social payload");
  }

  return payload.data;
}

export async function updateLiveCurrentUserProfile(updates: Partial<UserProfile>): Promise<UserProfile> {
  const payload = await apiClient.patch<LiveCurrentUserResponse>("/api/current-user", updates);
  if (!isUserProfile(payload.user)) {
    throw new Error("Invalid live current user update payload");
  }

  return payload.user;
}

export async function followLiveProfile(profileId: string, userId: string, following = true): Promise<boolean> {
  void userId;
  const payload = await apiClient.post<FollowProfileResponse>(`/api/profiles/${encodeURIComponent(profileId)}/follow`, { following });
  if (!payload.data?.profileId) {
    throw new Error("Invalid follow profile payload");
  }

  return Boolean(payload.data.following);
}

export async function connectLiveProfile(profileId: string, userId: string, connected = true): Promise<boolean> {
  void userId;
  const payload = await apiClient.post<ConnectProfileResponse>(`/api/profiles/${encodeURIComponent(profileId)}/connect`, { connected });
  if (!payload.data?.profileId) {
    throw new Error("Invalid connect profile payload");
  }

  return Boolean(payload.data.connected);
}
