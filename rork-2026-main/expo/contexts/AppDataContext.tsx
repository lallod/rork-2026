import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import createContextHook from "@nkzw/create-context-hook";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname } from "expo-router";
import { type UserProfile } from "@/types/domain";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { fetchLiveCurrentUser, fetchLiveProfiles, updateLiveCurrentUserProfile } from "@/lib/api/profiles";
import { queryKeys } from "@/lib/api/queryKeys";
import { isSameLiveUserId } from "@/lib/api/userIds";
import { fetchLocalCurrentUser, saveLocalCurrentUser } from "@/lib/profiles/localCurrentUser";
import { fetchLocalProfiles } from "@/lib/profiles/localProfiles";
import { loadCurrentProfile } from "@/lib/profiles/currentProfileLoad";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";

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
  mode: "live" | "local";
  user: UserProfile;
};

const localProfilesQueryKey = ["profiles", "local"] as const;
const localCurrentUserQueryKey = queryKeys.profiles.localCurrentUser;

const unavailableLiveCurrentUser: UserProfile = {
  id: "__live_current_user_unavailable__",
  name: "Profile unavailable",
  age: 0,
  gender: "" as UserProfile["gender"],
  location: "",
  region: "",
  bio: "",
  aboutMe: "",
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
  profileVisibility: "none",
  kurdishCulture: {
    dialect: "",
    traditionalDance: [],
    favoriteKurdishFood: [],
    favoriteKurdishMusic: [],
    kurdishValues: [],
    motherTongueLevel: "learning",
    otherLanguages: [],
  },
  dating: {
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
  },
};

export const [AppDataProvider, useAppData] = createContextHook<AppDataState>(() => {
  const { dataSourceMode, authUserId, hasLiveAuthSession, hasLoadedStoredAccess, requiresLegalConsent, role, setRole } = useAppAccess();
  const pathname = usePathname();
  const usingLiveData = dataSourceMode === "live";
  // Keep context available during navigation, without loading member data on public routes.
  const mayLoadAppData = hasLoadedStoredAccess && !requiresLegalConsent && pathname !== "/auth" && pathname !== "/welcome";
  const shouldLoadLiveData = mayLoadAppData && usingLiveData && hasLiveAuthSession;
  const shouldLoadLocalData = mayLoadAppData && !usingLiveData;
  const [currentUserOverride, setCurrentUserOverride] = useState<CurrentUserOverride | null>(null);
  const queryClient = useQueryClient();
  const account = useSettingsAccount(authUserId ?? "", dataSourceMode);
  const mutationRevision = useRef(0);

  const liveCurrentUserQuery = useQuery({
    queryKey: queryKeys.profiles.currentUser,
    queryFn: ({ signal }) => loadCurrentProfile(fetchLiveCurrentUser, signal),
    enabled: shouldLoadLiveData,
    staleTime: 30_000,
    retry: 1,
  });
  const liveCurrentUser = shouldLoadLiveData && authUserId && liveCurrentUserQuery.data && isSameLiveUserId(liveCurrentUserQuery.data.id, authUserId) ? liveCurrentUserQuery.data : null;
  // Discovery also reads the viewer profile; do not compete with its first load.
  const liveProfilesQuery = useQuery({
    queryKey: queryKeys.profiles.live,
    queryFn: fetchLiveProfiles,
    enabled: shouldLoadLiveData && Boolean(liveCurrentUser),
    staleTime: 30_000,
    retry: 1,
  });
  const localProfilesQuery = useQuery({
    queryKey: localProfilesQueryKey,
    queryFn: () => fetchLocalProfiles(() => account.isCurrent() && account.mode === "local"),
    enabled: shouldLoadLocalData,
    staleTime: Infinity,
  });
  const localCurrentUserQuery = useQuery({
    queryKey: localCurrentUserQueryKey,
    queryFn: () => fetchLocalCurrentUser(() => account.isCurrent() && account.mode === "local"),
    enabled: shouldLoadLocalData,
    staleTime: Infinity,
  });
  const localCurrentUser = shouldLoadLocalData ? localCurrentUserQuery.data ?? null : null;
  const profilesData = shouldLoadLiveData ? liveProfilesQuery.data : shouldLoadLocalData ? localProfilesQuery.data : undefined;
  const profiles = useMemo(() => profilesData ?? [], [profilesData]);
  const currentUserOverrideForMode = mayLoadAppData && currentUserOverride?.mode === dataSourceMode
    && (!usingLiveData || (hasLiveAuthSession && authUserId && isSameLiveUserId(currentUserOverride.user.id, authUserId)))
    ? currentUserOverride.user : null;

  useEffect(() => {
    if (liveCurrentUser) {
      setCurrentUserOverride({ mode: "live", user: liveCurrentUser });
      return;
    }
  }, [liveCurrentUser]);

  useEffect(() => {
    if (!usingLiveData && localCurrentUser) {
      setCurrentUserOverride({ mode: "local", user: localCurrentUser });
    }
  }, [localCurrentUser, usingLiveData]);

  useEffect(() => {
    if (!usingLiveData) return;
    setCurrentUserOverride((previousOverride) => {
      if (previousOverride?.mode !== "live") return previousOverride;
      if (!hasLiveAuthSession) return null;
      if (authUserId && !isSameLiveUserId(previousOverride.user.id, authUserId)) return null;
      return previousOverride;
    });
  }, [authUserId, hasLiveAuthSession, usingLiveData]);

  useEffect(() => {
    if (!shouldLoadLiveData) {
      return;
    }

    if (liveCurrentUser) {
      const liveRole = liveCurrentUser.role === "admin" ? "admin" : "member";
      if (role !== liveRole) {
        setRole(liveRole);
      }
      return;
    }

    if (!liveCurrentUserQuery.isLoading) {
      setRole("member");
    }
  }, [liveCurrentUser, liveCurrentUserQuery.isLoading, role, setRole, shouldLoadLiveData]);

  const currentUser = currentUserOverrideForMode
    ?? (usingLiveData ? liveCurrentUser : localCurrentUser)
    ?? unavailableLiveCurrentUser;
  const allProfiles = useMemo(
    () => [currentUser, ...profiles.filter((profile) => !isSameLiveUserId(profile.id, currentUser.id))],
    [currentUser, profiles],
  );
  const isLiveCurrentUserMissing = shouldLoadLiveData && !liveCurrentUserQuery.isLoading && !liveCurrentUser && !currentUserOverrideForMode;
  const isCurrentUserLoading = shouldLoadLiveData && liveCurrentUserQuery.isLoading && !liveCurrentUser && !currentUserOverrideForMode;
  const isCurrentUserError = shouldLoadLiveData && (liveCurrentUserQuery.isError || isLiveCurrentUserMissing) && !liveCurrentUser && !currentUserOverrideForMode;
  const isLoading = shouldLoadLiveData
    ? liveProfilesQuery.isLoading || isCurrentUserLoading
    : shouldLoadLocalData && (localProfilesQuery.isLoading || localCurrentUserQuery.isLoading);
  const isError = shouldLoadLiveData
    ? liveProfilesQuery.isError || liveCurrentUserQuery.isError
    : shouldLoadLocalData && (localProfilesQuery.isError || localCurrentUserQuery.isError);

  const errorMessage = useMemo(() => {
    if (!isError) {
      return null;
    }

    const profileError = usingLiveData
      ? liveProfilesQuery.error instanceof Error ? liveProfilesQuery.error.message : null
      : localProfilesQuery.error instanceof Error ? localProfilesQuery.error.message : null;
    const currentUserError = usingLiveData
      ? liveCurrentUserQuery.error instanceof Error ? liveCurrentUserQuery.error.message : null
      : localCurrentUserQuery.error instanceof Error ? localCurrentUserQuery.error.message : null;
    return currentUserError ?? profileError ?? (isLiveCurrentUserMissing ? "Could not load live current user." : "Could not load live data.");
  }, [isError, isLiveCurrentUserMissing, liveCurrentUserQuery.error, liveProfilesQuery.error, localCurrentUserQuery.error, localProfilesQuery.error, usingLiveData]);

  const getUserById = useCallback((userId: string): UserProfile | undefined => {
    if (usingLiveData && currentUser.id === unavailableLiveCurrentUser.id) {
      return profiles.find((profile) => isSameLiveUserId(profile.id, userId));
    }

    if (userId === "me" || isSameLiveUserId(userId, currentUser.id)) {
      return currentUser;
    }

    return profiles.find((profile) => isSameLiveUserId(profile.id, userId));
  }, [currentUser, profiles, usingLiveData]);

  const updateCurrentUser = useCallback((updates: Partial<UserProfile>) => {
    if (!account.isCurrent()) return;
    const key = usingLiveData ? queryKeys.profiles.currentUser : localCurrentUserQueryKey;
    const baseUser = queryClient.getQueryData<UserProfile>(key) ?? currentUserOverrideForMode ?? (usingLiveData ? liveCurrentUser : localCurrentUser);
    if (!baseUser || (usingLiveData && (!authUserId || !isSameLiveUserId(baseUser.id, authUserId)))) return;
    const revision = ++mutationRevision.current;
    const current = () => account.isCurrent() && mutationRevision.current === revision
      && isSameLiveUserId(queryClient.getQueryData<UserProfile>(key)?.id, baseUser.id);
    const nextUser = { ...baseUser, ...updates, id: baseUser.id };
    setCurrentUserOverride({ mode: dataSourceMode, user: nextUser });
    queryClient.setQueryData(key, nextUser);
    const save = usingLiveData
      ? updateLiveCurrentUserProfile(updates, authUserId!, current)
      : saveLocalCurrentUser(nextUser, current).then(() => nextUser);
    void save.then((savedUser) => {
      if (!current() || !isSameLiveUserId(savedUser.id, baseUser.id)) return;
      queryClient.setQueryData(key, savedUser);
      setCurrentUserOverride({ mode: dataSourceMode, user: savedUser });
      if (usingLiveData) void queryClient.invalidateQueries({ queryKey: queryKeys.profiles.live });
    }).catch(async () => {
      if (!current()) return;
      if (!usingLiveData) {
        // An optimistic base may belong to a canceled save. Recover from disk instead.
        try {
          const persisted = await fetchLocalCurrentUser(current);
          if (!current()) return;
          if (!isSameLiveUserId(persisted.id, baseUser.id)) throw new Error("Could not load profile");
          queryClient.setQueryData(key, persisted);
          setCurrentUserOverride({ mode: "local", user: persisted });
        } catch {
          if (!current()) return;
          setCurrentUserOverride(null);
          void queryClient.resetQueries({ queryKey: key, exact: true }).catch(() => {});
        }
        return;
      }
      queryClient.setQueryData(key, baseUser);
      setCurrentUserOverride({ mode: dataSourceMode, user: baseUser });
    });
  }, [account, authUserId, currentUserOverrideForMode, dataSourceMode, liveCurrentUser, localCurrentUser, queryClient, usingLiveData]);

  const updateCurrentUserVisibility = useCallback((visibility: UserProfile['profileVisibility']) => {
    if (!usingLiveData) {
      updateCurrentUser({ profileVisibility: visibility });
      return;
    }

    if (!account.isCurrent()) return;
    const baseUser = currentUserOverrideForMode ?? liveCurrentUser;
    if (!baseUser) return;
    const nextUser = { ...baseUser, profileVisibility: visibility };
    queryClient.setQueryData(queryKeys.profiles.currentUser, nextUser);
    setCurrentUserOverride({ mode: "live", user: nextUser });
  }, [account, currentUserOverrideForMode, liveCurrentUser, queryClient, updateCurrentUser, usingLiveData]);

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
