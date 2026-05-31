import { useCallback, useEffect, useMemo, useState } from "react";
import createContextHook from "@nkzw/create-context-hook";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { currentUser as mockCurrentUser, mockProfiles, UserProfile } from "@/mocks/users";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { fetchLiveCurrentUser, fetchLiveProfiles } from "@/lib/api/profiles";
import { queryKeys } from "@/lib/api/queryKeys";
import { isSameLiveUserId } from "@/lib/api/userIds";
import { fetchLocalCurrentUser, saveLocalCurrentUser } from "@/lib/profiles/localCurrentUser";
import { fetchLocalAdminProfileState } from "@/lib/profiles/localAdminProfileState";
import { applyLocalAdminProfileStateToProfiles } from "@/lib/profiles/publicProfileVisibility";

interface AppDataState {
  currentUser: UserProfile;
  profiles: UserProfile[];
  allProfiles: UserProfile[];
  isLoading: boolean;
  isCurrentUserLoading: boolean;
  isCurrentUserError: boolean;
  isError: boolean;
  errorMessage: string | null;
  usingLiveData: boolean;
  getUserById: (userId: string) => UserProfile | undefined;
  updateCurrentUser: (updates: Partial<UserProfile>) => void;
  updateCurrentUserVisibility: (visibility: UserProfile['profileVisibility']) => void;
}

type CurrentUserOverride = {
  mode: "demo" | "live";
  user: UserProfile;
};

export const [AppDataProvider, useAppData] = createContextHook<AppDataState>(() => {
  const { dataSourceMode, role, setDataSourceMode, setRole } = useAppAccess();
  const usingLiveData = dataSourceMode === "live";
  const [currentUserOverride, setCurrentUserOverride] = useState<CurrentUserOverride | null>(null);
  const queryClient = useQueryClient();

  const liveProfilesQuery = useQuery({
    queryKey: queryKeys.profiles.live,
    queryFn: fetchLiveProfiles,
    enabled: usingLiveData,
    staleTime: 30_000,
    retry: 1,
  });

  const liveCurrentUserQuery = useQuery({
    queryKey: queryKeys.profiles.currentUser,
    queryFn: fetchLiveCurrentUser,
    enabled: usingLiveData,
    staleTime: 30_000,
    retry: 1,
  });
  const localCurrentUserQuery = useQuery({
    queryKey: queryKeys.profiles.localCurrentUser,
    queryFn: fetchLocalCurrentUser,
    enabled: !usingLiveData,
    refetchOnMount: "always",
  });
  const localAdminProfileStateQuery = useQuery({
    queryKey: queryKeys.profiles.localAdminState,
    queryFn: fetchLocalAdminProfileState,
    enabled: !usingLiveData,
    refetchOnMount: "always",
    staleTime: 0,
  });

  const baseProfiles = usingLiveData ? (liveProfilesQuery.data ?? []) : mockProfiles;
  const profiles = useMemo(
    () => usingLiveData
      ? baseProfiles
      : applyLocalAdminProfileStateToProfiles(baseProfiles, localAdminProfileStateQuery.data),
    [baseProfiles, localAdminProfileStateQuery.data, usingLiveData],
  );
  const currentUserOverrideForMode = currentUserOverride?.mode === dataSourceMode ? currentUserOverride.user : null;
  const localCurrentUser = localCurrentUserQuery.data ?? mockCurrentUser;
  const liveOrMockCurrentUser = usingLiveData ? (liveCurrentUserQuery.data ?? mockCurrentUser) : localCurrentUser;

  useEffect(() => {
    if (usingLiveData) {
      if (liveCurrentUserQuery.data) {
        setCurrentUserOverride({ mode: "live", user: liveCurrentUserQuery.data });
      }
      return;
    }

    setCurrentUserOverride({ mode: "demo", user: localCurrentUser });
  }, [liveCurrentUserQuery.data, localCurrentUser, usingLiveData]);

  useEffect(() => {
    if (!usingLiveData) {
      return;
    }

    if (liveCurrentUserQuery.data) {
      const liveRole = liveCurrentUserQuery.data.role === "admin" ? "admin" : "member";
      if (role !== liveRole) {
        setRole(liveRole);
      }
      return;
    }

    if (!liveCurrentUserQuery.isLoading) {
      setRole("member");
    }
  }, [liveCurrentUserQuery.data, liveCurrentUserQuery.isLoading, role, setRole, usingLiveData]);

  useEffect(() => {
    if (!usingLiveData || liveCurrentUserQuery.isLoading || !liveCurrentUserQuery.isError) {
      return;
    }

    const message = liveCurrentUserQuery.error instanceof Error ? liveCurrentUserQuery.error.message.toLowerCase() : "";
    if (message.includes("authentication required") || message.includes("unauthorized")) {
      setDataSourceMode("demo");
    }
  }, [liveCurrentUserQuery.error, liveCurrentUserQuery.isError, liveCurrentUserQuery.isLoading, setDataSourceMode, usingLiveData]);

  const currentUser = currentUserOverrideForMode ?? liveOrMockCurrentUser;
  const allProfiles = useMemo(() => [currentUser, ...profiles], [currentUser, profiles]);
  const isCurrentUserLoading = usingLiveData && liveCurrentUserQuery.isLoading && !liveCurrentUserQuery.data && !currentUserOverrideForMode;
  const isCurrentUserError = usingLiveData && liveCurrentUserQuery.isError && !liveCurrentUserQuery.data && !currentUserOverrideForMode;
  const isLoading = usingLiveData && (liveProfilesQuery.isLoading || isCurrentUserLoading);
  const isError = usingLiveData && (liveProfilesQuery.isError || liveCurrentUserQuery.isError);

  const errorMessage = useMemo(() => {
    if (!isError) {
      return null;
    }

    const profileError = liveProfilesQuery.error instanceof Error ? liveProfilesQuery.error.message : null;
    const currentUserError = liveCurrentUserQuery.error instanceof Error ? liveCurrentUserQuery.error.message : null;
    return currentUserError ?? profileError ?? "Could not load live data.";
  }, [isError, liveCurrentUserQuery.error, liveProfilesQuery.error]);

  const getUserById = useCallback((userId: string): UserProfile | undefined => {
    if (userId === "me" || isSameLiveUserId(userId, currentUser.id)) {
      return currentUser;
    }

    return profiles.find((profile) => isSameLiveUserId(profile.id, userId));
  }, [currentUser, profiles]);

  const updateCurrentUser = useCallback((updates: Partial<UserProfile>) => {
    setCurrentUserOverride((previousOverride) => {
      const baseUser = previousOverride?.mode === dataSourceMode ? previousOverride.user : liveOrMockCurrentUser;
      const nextUser: UserProfile = {
        ...baseUser,
        ...updates,
      };
      if (!usingLiveData) {
        queryClient.setQueryData(queryKeys.profiles.localCurrentUser, nextUser);
        void saveLocalCurrentUser(nextUser);
      }
      return { mode: dataSourceMode, user: nextUser };
    });
  }, [dataSourceMode, liveOrMockCurrentUser, queryClient, usingLiveData]);

  const updateCurrentUserVisibility = useCallback((visibility: UserProfile['profileVisibility']) => {
    updateCurrentUser({ profileVisibility: visibility });
  }, [updateCurrentUser]);

  return useMemo(() => ({
    currentUser,
    profiles,
    allProfiles,
    isLoading,
    isCurrentUserLoading,
    isCurrentUserError,
    isError,
    errorMessage,
    usingLiveData,
    getUserById,
    updateCurrentUser,
    updateCurrentUserVisibility,
  }), [currentUser, profiles, allProfiles, isLoading, isCurrentUserLoading, isCurrentUserError, isError, errorMessage, usingLiveData, getUserById, updateCurrentUser, updateCurrentUserVisibility]);
});
