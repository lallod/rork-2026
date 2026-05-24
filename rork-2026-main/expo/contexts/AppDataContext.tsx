import { useCallback, useEffect, useMemo, useState } from "react";
import createContextHook from "@nkzw/create-context-hook";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { currentUser as mockCurrentUser, mockProfiles, UserProfile } from "@/mocks/users";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { fetchLiveCurrentUser, fetchLiveProfiles } from "@/lib/api/profiles";
import { queryKeys } from "@/lib/api/queryKeys";
import { isSameLiveUserId } from "@/lib/api/userIds";
import { fetchLocalCurrentUser, saveLocalCurrentUser } from "@/lib/profiles/localCurrentUser";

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
}

export const [AppDataProvider, useAppData] = createContextHook<AppDataState>(() => {
  const { dataSourceMode, role, setDataSourceMode, setRole } = useAppAccess();
  const usingLiveData = dataSourceMode === "live";
  const hasPreviewAdminRole = process.env.NODE_ENV !== "production" && (role === "admin" || role === "super_admin");
  const [currentUserOverride, setCurrentUserOverride] = useState<UserProfile | null>(null);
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

  const profiles = usingLiveData ? (liveProfilesQuery.data ?? []) : mockProfiles;
  const liveOrMockCurrentUser = usingLiveData ? (liveCurrentUserQuery.data ?? mockCurrentUser) : (localCurrentUserQuery.data ?? mockCurrentUser);

  useEffect(() => {
    setCurrentUserOverride(liveOrMockCurrentUser);
  }, [liveOrMockCurrentUser]);

  useEffect(() => {
    if (!usingLiveData) {
      return;
    }

    if (liveCurrentUserQuery.data) {
      const liveRole = liveCurrentUserQuery.data.role === "admin" ? "admin" : "member";
      if (liveRole === "member" && hasPreviewAdminRole) {
        return;
      }
      if (role !== liveRole) {
        setRole(liveRole);
      }
      return;
    }

    if (!liveCurrentUserQuery.isLoading && !hasPreviewAdminRole) {
      setRole("member");
    }
  }, [hasPreviewAdminRole, liveCurrentUserQuery.data, liveCurrentUserQuery.isLoading, role, setRole, usingLiveData]);

  useEffect(() => {
    if (!usingLiveData || liveCurrentUserQuery.isLoading || !liveCurrentUserQuery.isError) {
      return;
    }

    const message = liveCurrentUserQuery.error instanceof Error ? liveCurrentUserQuery.error.message.toLowerCase() : "";
    if (message.includes("authentication required") || message.includes("unauthorized")) {
      setDataSourceMode("demo");
    }
  }, [liveCurrentUserQuery.error, liveCurrentUserQuery.isError, liveCurrentUserQuery.isLoading, setDataSourceMode, usingLiveData]);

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
    return currentUserError ?? profileError ?? "Could not load live data.";
  }, [isError, liveCurrentUserQuery.error, liveProfilesQuery.error]);

  const getUserById = useCallback((userId: string): UserProfile | undefined => {
    if (userId === "me" || isSameLiveUserId(userId, currentUser.id)) {
      return currentUser;
    }

    return profiles.find((profile) => isSameLiveUserId(profile.id, userId));
  }, [currentUser, profiles]);

  const updateCurrentUser = useCallback((updates: Partial<UserProfile>) => {
    setCurrentUserOverride((previousUser) => {
      const baseUser = previousUser ?? liveOrMockCurrentUser;
      const nextUser: UserProfile = {
        ...baseUser,
        ...updates,
      };
      if (!usingLiveData) {
        queryClient.setQueryData(queryKeys.profiles.localCurrentUser, nextUser);
        void saveLocalCurrentUser(nextUser);
      }
      return nextUser;
    });
  }, [liveOrMockCurrentUser, queryClient, usingLiveData]);

  const updateCurrentUserVisibility = useCallback((visibility: UserProfile['profileVisibility']) => {
    updateCurrentUser({ profileVisibility: visibility });
  }, [updateCurrentUser]);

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
  }), [currentUser, profiles, allProfiles, isLoading, isError, errorMessage, usingLiveData, getUserById, updateCurrentUser, updateCurrentUserVisibility]);
});
