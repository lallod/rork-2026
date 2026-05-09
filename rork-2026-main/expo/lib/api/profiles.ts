import { apiClient } from "@/lib/api/client";
import { UserProfile } from "@/mocks/users";

interface LiveProfilesResponse {
  profiles: UserProfile[];
}

interface LiveCurrentUserResponse {
  user: UserProfile;
}

function isUserProfile(value: unknown): value is UserProfile {
  if (!value || typeof value !== "object") {
    return false;
  }

  const candidate = value as Partial<UserProfile>;
  return typeof candidate.id === "string" && typeof candidate.name === "string";
}

export async function fetchLiveProfiles(): Promise<UserProfile[]> {
  console.log("[ProfilesApi] fetchLiveProfiles start");

  const payload = await apiClient.get<LiveProfilesResponse>("/api/profiles");
  if (!Array.isArray(payload.profiles) || payload.profiles.some((profile) => !isUserProfile(profile))) {
    throw new Error("Invalid live profiles payload");
  }

  console.log("[ProfilesApi] fetchLiveProfiles success", { count: payload.profiles.length });
  return payload.profiles;
}

export async function fetchLiveCurrentUser(): Promise<UserProfile> {
  console.log("[ProfilesApi] fetchLiveCurrentUser start");

  const payload = await apiClient.get<LiveCurrentUserResponse>("/api/current-user");
  if (!isUserProfile(payload.user)) {
    throw new Error("Invalid live current user payload");
  }

  console.log("[ProfilesApi] fetchLiveCurrentUser success", { id: payload.user.id });
  return payload.user;
}

export async function updateLiveCurrentUserProfile(updates: Partial<UserProfile>): Promise<UserProfile> {
  const payload = await apiClient.patch<LiveCurrentUserResponse>("/api/current-user", updates);
  if (!isUserProfile(payload.user)) {
    throw new Error("Invalid live current user update payload");
  }

  return payload.user;
}
