import { apiClient } from "@/lib/api/client";

export interface LiveUserPreference {
  userId: string;
  language: string;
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
  notifications: Record<string, boolean>;
  hiddenProfileIds?: string[];
  blockedProfileIds?: string[];
  updatedAt: string;
}

interface UserPreferenceResponse {
  data: LiveUserPreference;
}

const DEFAULT_NOTIFICATIONS: LiveUserPreference["notifications"] = {
  Push: true,
  Email: false,
  Sounds: true,
  "Read receipts": true,
  "Online status": true,
};

function validatePreference(payload: UserPreferenceResponse): LiveUserPreference {
  if (!payload.data?.userId) {
    throw new Error("Invalid settings preference payload");
  }

  return {
    ...payload.data,
    notifications: {
      ...DEFAULT_NOTIFICATIONS,
      ...payload.data.notifications,
    },
    hiddenProfileIds: payload.data.hiddenProfileIds ?? [],
    blockedProfileIds: payload.data.blockedProfileIds ?? [],
  };
}

export async function fetchLiveUserPreferences(userId: string): Promise<LiveUserPreference> {
  const payload = await apiClient.get<UserPreferenceResponse>(`/api/settings/preferences?userId=${encodeURIComponent(userId)}`);
  return validatePreference(payload);
}

export async function updateLiveUserPreferences(updates: Partial<LiveUserPreference>, userId: string): Promise<LiveUserPreference> {
  const payload = await apiClient.patch<UserPreferenceResponse>("/api/settings/preferences", { ...updates, userId });
  return validatePreference(payload);
}
