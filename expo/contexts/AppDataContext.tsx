import { useCallback, useEffect, useMemo, useState } from "react";
import createContextHook from "@nkzw/create-context-hook";
import { useQuery } from "@tanstack/react-query";
import Constants from "expo-constants";
import { currentUser as mockCurrentUser, mockProfiles, UserProfile } from "@/mocks/users";
import { useAppAccess } from "@/contexts/AppAccessContext";

interface AppDataState {
  currentUser: UserProfile;
  profiles: UserProfile[];
  allProfiles: UserProfile[];
  isLoading: boolean;
  isError: boolean;
  errorMessage: string | null;
  usingLiveData: boolean;
  getUserById: (userId: string) => UserProfile | undefined;
  updateCurrentUser: (updates: Partial<UserProfile>) => void;
  updateCurrentUserVisibility: (visibility: UserProfile['profileVisibility']) => void;
  removeProfileById: (profileId: string) => void;
}

interface LiveProfilesResponse {
  profiles: UserProfile[];
}

interface LiveCurrentUserResponse {
  user: UserProfile;
}

const API_TIMEOUT_MS = 12_000;

function getApiBaseUrl(): string | null {
  const envBaseUrl = process.env.EXPO_PUBLIC_RORK_API_BASE_URL ?? null;
  const extraBaseUrl = (Constants.expoConfig?.extra as { apiBaseUrl?: string } | undefined)?.apiBaseUrl ?? null;
  const baseUrl = envBaseUrl ?? extraBaseUrl;

  if (!baseUrl) {
    console.log("[AppData] Missing EXPO_PUBLIC_RORK_API_BASE_URL. Falling back to demo data.");
    return null;
  }

  return baseUrl.replace(/\/$/, "");
}

function isUserProfile(value: unknown): value is UserProfile {
  if (!value || typeof value !== "object") {
    return false;
  }

  const candidate = value as Partial<UserProfile>;
  return typeof candidate.id === "string" && typeof candidate.name === "string";
}

async function requestJson<T>(endpoint: string): Promise<T> {
  const baseUrl = getApiBaseUrl();

  if (!baseUrl) {
    throw new Error("API base URL is not configured");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort();
  }, API_TIMEOUT_MS);

  const url = `${baseUrl}${endpoint}`;
  console.log("[AppData] request start", { url });

  try {
    const response = await fetch(url, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Request failed (${response.status})`);
    }

    const data = (await response.json()) as T;
    console.log("[AppData] request success", { url });
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchLiveProfiles(): Promise<UserProfile[]> {
  console.log("[AppData] fetchLiveProfiles start");

  try {
    const payload = await requestJson<LiveProfilesResponse>("/api/profiles");
    if (!Array.isArray(payload.profiles) || payload.profiles.some((profile) => !isUserProfile(profile))) {
      throw new Error("Invalid live profiles payload");
    }

    console.log("[AppData] fetchLiveProfiles success", { count: payload.profiles.length });
    return payload.profiles;
  } catch (error) {
    console.log("[AppData] fetchLiveProfiles fallback to demo data", {
      message: error instanceof Error ? error.message : "Unknown error",
    });
    throw error;
  }
}

async function fetchLiveCurrentUser(): Promise<UserProfile> {
  console.log("[AppData] fetchLiveCurrentUser start");

  try {
    const payload = await requestJson<LiveCurrentUserResponse>("/api/current-user");
    if (!isUserProfile(payload.user)) {
      throw new Error("Invalid live current user payload");
    }

    console.log("[AppData] fetchLiveCurrentUser success", { id: payload.user.id });
    return payload.user;
  } catch (error) {
    console.log("[AppData] fetchLiveCurrentUser fallback to demo data", {
      message: error instanceof Error ? error.message : "Unknown error",
    });
    throw error;
  }
}

export const [AppDataProvider, useAppData] = createContextHook<AppDataState>(() => {
  const { dataSourceMode } = useAppAccess();
  const usingLiveData = dataSourceMode === "live";
  const [currentUserOverride, setCurrentUserOverride] = useState<UserProfile | null>(null);
  const [profileOverrides, setProfileOverrides] = useState<UserProfile[] | null>(null);

  const liveProfilesQuery = useQuery({
    queryKey: ["profiles", "live"],
    queryFn: fetchLiveProfiles,
    enabled: usingLiveData,
    staleTime: 30_000,
    retry: 1,
  });

  const liveCurrentUserQuery = useQuery({
    queryKey: ["current-user", "live"],
    queryFn: fetchLiveCurrentUser,
    enabled: usingLiveData,
    staleTime: 30_000,
    retry: 1,
  });

  const baseProfiles = usingLiveData ? (liveProfilesQuery.data ?? mockProfiles) : mockProfiles;
  const profiles = profileOverrides ?? baseProfiles;
  const liveOrMockCurrentUser = usingLiveData ? (liveCurrentUserQuery.data ?? mockCurrentUser) : mockCurrentUser;

  useEffect(() => {
    setCurrentUserOverride(liveOrMockCurrentUser);
  }, [liveOrMockCurrentUser]);

  const currentUser = currentUserOverride ?? liveOrMockCurrentUser;
  const allProfiles = useMemo(() => [currentUser, ...profiles], [currentUser, profiles]);
  const isLoading = usingLiveData && (liveProfilesQuery.isLoading || liveCurrentUserQuery.isLoading);
  const isError = usingLiveData && (liveProfilesQuery.isError || liveCurrentUserQuery.isError);

  const errorMessage = useMemo(() => {
    if (!isError) {
      return null;
    }

    const profileError = liveProfilesQuery.error instanceof Error ? liveProfilesQuery.error.message : null;
    const currentUserError = liveCurrentUserQuery.error instanceof Error ? liveCurrentUserQuery.error.message : null;
    return currentUserError ?? profileError ?? "Could not load live data. Using demo data fallback.";
  }, [isError, liveCurrentUserQuery.error, liveProfilesQuery.error]);

  const getUserById = useCallback((userId: string): UserProfile | undefined => {
    if (userId === "me") {
      return currentUser;
    }

    return profiles.find((profile) => profile.id === userId);
  }, [currentUser, profiles]);

  const updateCurrentUser = useCallback((updates: Partial<UserProfile>) => {
    setCurrentUserOverride((previousUser) => {
      const baseUser = previousUser ?? liveOrMockCurrentUser;
      const nextUser: UserProfile = {
        ...baseUser,
        ...updates,
      };
      console.log("[AppData] updateCurrentUser", { updates, nextUserId: nextUser.id });
      return nextUser;
    });
  }, [liveOrMockCurrentUser]);

  const updateCurrentUserVisibility = useCallback((visibility: UserProfile['profileVisibility']) => {
    console.log("[AppData] updateCurrentUserVisibility", { visibility });
    updateCurrentUser({ profileVisibility: visibility });
  }, [updateCurrentUser]);

  const removeProfileById = useCallback((profileId: string) => {
    console.log("[AppData] removeProfileById", { profileId });
    setProfileOverrides((previousProfiles) => {
      const sourceProfiles = previousProfiles ?? baseProfiles;
      return sourceProfiles.filter((profile) => profile.id !== profileId);
    });
  }, [baseProfiles]);

  return useMemo(() => ({
    currentUser,
    profiles,
    allProfiles,
    isLoading,
    isError,
    errorMessage,
    usingLiveData,
    getUserById,
    updateCurrentUser,
    updateCurrentUserVisibility,
    removeProfileById,
  }), [currentUser, profiles, allProfiles, isLoading, isError, errorMessage, usingLiveData, getUserById, updateCurrentUser, updateCurrentUserVisibility, removeProfileById]);
});
