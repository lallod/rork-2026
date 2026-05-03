import { useCallback, useEffect, useMemo, useState } from "react";
import createContextHook from "@nkzw/create-context-hook";
import { useQuery } from "@tanstack/react-query";
import Constants from "expo-constants";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { currentUser as mockCurrentUser, mockProfiles, UserProfile } from "@/mocks/users";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAuth } from "@/contexts/AuthContext";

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
const APP_DATA_STORAGE_KEY = "kurdlove.app-data";

type PersistedAppData = {
  currentUser?: UserProfile;
  profiles?: UserProfile[];
};

function getApiBaseUrl(): string | null {
  const envBaseUrl = process.env.EXPO_PUBLIC_RORK_API_BASE_URL ?? null;
  const extraBaseUrl = (Constants.expoConfig?.extra as { apiBaseUrl?: string } | undefined)?.apiBaseUrl ?? null;
  const baseUrl = envBaseUrl ?? extraBaseUrl;

  if (!baseUrl) {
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
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchLiveProfiles(): Promise<UserProfile[]> {
  try {
    const payload = await requestJson<LiveProfilesResponse>("/api/profiles");
    if (!Array.isArray(payload.profiles) || payload.profiles.some((profile) => !isUserProfile(profile))) {
      throw new Error("Invalid live profiles payload");
    }
    return payload.profiles;
  } catch (error) {
    throw error;
  }
}

async function fetchLiveCurrentUser(): Promise<UserProfile> {
  try {
    const payload = await requestJson<LiveCurrentUserResponse>("/api/current-user");
    if (!isUserProfile(payload.user)) {
      throw new Error("Invalid live current user payload");
    }
    return payload.user;
  } catch (error) {
    throw error;
  }
}

export const [AppDataProvider, useAppData] = createContextHook<AppDataState>(() => {
  const { dataSourceMode } = useAppAccess();
  const { session } = useAuth();
  const usingLiveData = dataSourceMode === "live";
  const [currentUserOverride, setCurrentUserOverride] = useState<UserProfile | null>(null);
  const [profileOverrides, setProfileOverrides] = useState<UserProfile[] | null>(null);
  const [hydrated, setHydrated] = useState(false);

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
    let mounted = true;
    void AsyncStorage.getItem(APP_DATA_STORAGE_KEY).then((raw) => {
      if (!mounted || !raw) {
        setHydrated(true);
        return;
      }

      try {
        const parsed = JSON.parse(raw) as PersistedAppData;
        if (parsed.currentUser) {
          setCurrentUserOverride(parsed.currentUser);
        }
        if (parsed.profiles) {
          setProfileOverrides(parsed.profiles);
        }
      } catch {
        // ignore parse errors
      } finally {
        if (mounted) {
          setHydrated(true);
        }
      }
    });

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (hydrated && currentUserOverride === null) {
      setCurrentUserOverride(liveOrMockCurrentUser);
    }
  }, [currentUserOverride, hydrated, liveOrMockCurrentUser]);

  // When a real auth session exists, overlay the session name/email onto currentUser
  // so the profile tab always shows the signed-in user's real identity.
  useEffect(() => {
    if (!session || !hydrated) return;
    setCurrentUserOverride((prev) => {
      const base = prev ?? liveOrMockCurrentUser;
      // Only patch if name/email differ so we don't cause infinite loops
      if (base.name === session.name) return prev;
      return { ...base, name: session.name };
    });
  }, [session, hydrated, liveOrMockCurrentUser]);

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
      return nextUser;
    });
  }, [liveOrMockCurrentUser]);

  const updateCurrentUserVisibility = useCallback((visibility: UserProfile['profileVisibility']) => {
    updateCurrentUser({ profileVisibility: visibility });
  }, [updateCurrentUser]);

  const removeProfileById = useCallback((profileId: string) => {
    setProfileOverrides((previousProfiles) => {
      const sourceProfiles = previousProfiles ?? baseProfiles;
      return sourceProfiles.filter((profile) => profile.id !== profileId);
    });
  }, [baseProfiles]);

  useEffect(() => {
    if (!hydrated) {
      return;
    }

    void AsyncStorage.setItem(
      APP_DATA_STORAGE_KEY,
      JSON.stringify({
        currentUser: currentUserOverride ?? undefined,
        profiles: profileOverrides ?? undefined,
      })
    );
  }, [currentUserOverride, profileOverrides, hydrated]);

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
