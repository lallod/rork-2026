import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import { ArrowLeft, BadgeCheck, Check, MessageCircle, Search, UserPlus } from "lucide-react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import AppBottomNav from "@/components/AppBottomNav";
import { firstParam } from "@/lib/routing/params";
import { openChat } from "@/lib/routing/chat";
import { fetchLiveSocialProfiles, followLiveProfile } from "@/lib/api/profiles";
import { queryKeys } from "@/lib/api/queryKeys";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { fetchLocalFollowIds, saveLocalFollowState } from "@/lib/social/localFollows";

type SocialMode = "followers" | "following";

export default function SocialListScreen() {
  const params = useLocalSearchParams<{ mode?: string | string[]; type?: string | string[]; userId?: string | string[] }>();
  const requestedMode = (firstParam(params.mode) ?? firstParam(params.type))?.toLowerCase();
  const requestedUserId = firstParam(params.userId);
  const mode = (requestedMode === "following" ? "following" : "followers") as SocialMode;
  const { colors } = useTheme();
  const { currentUser, profiles } = useAppData();
  const { dataSourceMode } = useAppAccess();
  const queryClient = useQueryClient();
  const liveCurrentUserId = toLiveUserId(currentUser.id);
  const [followingIds, setFollowingIds] = useState<Set<string>>(() => new Set());
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const ownerProfile = useMemo(
    () => requestedUserId
      ? [currentUser, ...profiles].find((profile) => isSameLiveUserId(profile.id, requestedUserId))
      : currentUser,
    [currentUser, profiles, requestedUserId],
  );
  const liveOwnerProfileId = ownerProfile ? toLiveUserId(ownerProfile.id) : "";
  const socialProfilesQuery = useQuery({
    queryKey: queryKeys.profiles.social(liveOwnerProfileId, mode),
    queryFn: () => fetchLiveSocialProfiles(liveOwnerProfileId, mode),
    enabled: dataSourceMode === "live" && Boolean(liveOwnerProfileId),
    staleTime: 30_000,
  });
  const liveFollowingQuery = useQuery({
    queryKey: queryKeys.profiles.social(liveCurrentUserId, "following"),
    queryFn: () => fetchLiveSocialProfiles(liveCurrentUserId, "following"),
    enabled: dataSourceMode === "live" && Boolean(liveCurrentUserId),
    staleTime: 30_000,
  });
  const localFollowsQuery = useQuery({
    queryKey: queryKeys.profiles.localFollows(liveCurrentUserId),
    queryFn: () => fetchLocalFollowIds(liveCurrentUserId),
    enabled: dataSourceMode !== "live",
    refetchOnMount: "always",
  });
  const fallbackProfiles = useMemo(
    () => ownerProfile
      ? profiles.filter((profile) => !isSameLiveUserId(profile.id, ownerProfile.id)).slice(0, mode === "followers" ? 18 : 12)
      : [],
    [mode, ownerProfile, profiles]
  );
  const localFollowingProfiles = useMemo(
    () => profiles.filter((profile) => followingIds.has(toLiveUserId(profile.id))),
    [followingIds, profiles],
  );
  const visibleProfiles = dataSourceMode === "live"
    ? socialProfilesQuery.data ?? []
    : mode === "following"
      ? localFollowingProfiles
      : fallbackProfiles;
  const title = mode === "followers" ? "Followers" : "Following";
  const ownerName = ownerProfile?.name ?? "Profile";

  useEffect(() => {
    if (dataSourceMode === "live" || !localFollowsQuery.data) {
      return;
    }

    setFollowingIds(new Set(localFollowsQuery.data.map(toLiveUserId)));
  }, [dataSourceMode, localFollowsQuery.data]);

  useEffect(() => {
    if (dataSourceMode !== "live" || !liveFollowingQuery.data) {
      return;
    }

    setFollowingIds(new Set(liveFollowingQuery.data.map((profile) => toLiveUserId(profile.id))));
  }, [dataSourceMode, liveFollowingQuery.data]);

  const setFollowingState = (profileId: string, following: boolean) => {
    const normalizedProfileId = toLiveUserId(profileId);
    setFollowingIds((previous) => {
      const next = new Set(previous);
      if (following) {
        next.add(normalizedProfileId);
      } else {
        next.delete(normalizedProfileId);
      }
      return next;
    });
  };

  const isProfileFollowing = (profileId: string) => followingIds.has(toLiveUserId(profileId));

  const handleFollowPress = async (profile: (typeof profiles)[number], nextFollowingOverride?: boolean) => {
    const nextFollowing = nextFollowingOverride ?? !isProfileFollowing(profile.id);
    setFollowingState(profile.id, nextFollowing);
    setActionNotice(nextFollowing ? `Following ${profile.name}` : `Unfollowed ${profile.name}`);

    if (dataSourceMode !== "live") {
      try {
        const nextFollowIds = await saveLocalFollowState(liveCurrentUserId, profile.id, nextFollowing);
        queryClient.setQueryData(queryKeys.profiles.localFollows(liveCurrentUserId), nextFollowIds);
      } catch {
        setFollowingState(profile.id, !nextFollowing);
        setActionNotice("Could not save follow locally.");
      }
      return;
    }

    try {
      const syncedFollowing = await followLiveProfile(profile.id, liveCurrentUserId, nextFollowing);
      setFollowingState(profile.id, syncedFollowing);
      setActionNotice(syncedFollowing ? `Following ${profile.name}` : `Unfollowed ${profile.name}`);
      void queryClient.invalidateQueries({ queryKey: queryKeys.profiles.social(liveCurrentUserId, "following") });
      void queryClient.invalidateQueries({ queryKey: queryKeys.profiles.social(toLiveUserId(profile.id), "followers") });
    } catch {
      setFollowingState(profile.id, !nextFollowing);
      setActionNotice("Could not sync follow. Try again.");
    }
  };

  if (!ownerProfile) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={[styles.header, { borderBottomColor: colors.border }]}>
          <TouchableOpacity accessibilityLabel="Go back" style={[styles.iconButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => goBackOrReplace("/profile")}>
            <ArrowLeft size={20} color={colors.foreground} />
          </TouchableOpacity>
          <View style={styles.headerTextBlock}>
            <Text style={[styles.title, { color: colors.foreground }]}>{title}</Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>Profile not found</Text>
          </View>
          <View style={styles.iconButtonPlaceholder} />
        </View>
        <View style={[styles.missingState, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Profile not found</Text>
          <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>This social list belongs to a profile that may have been removed.</Text>
          <TouchableOpacity accessibilityLabel="Back to profile" style={[styles.missingButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => goBackOrReplace("/profile")}>
            <Text style={[styles.missingButtonText, { color: colors.primaryButtonText }]}>Back to Profile</Text>
          </TouchableOpacity>
        </View>
        <AppBottomNav active="profile" />
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <TouchableOpacity accessibilityLabel="Go back" style={[styles.iconButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => goBackOrReplace("/profile")}>
          <ArrowLeft size={20} color={colors.foreground} />
        </TouchableOpacity>
        <View style={styles.headerTextBlock}>
          <Text style={[styles.title, { color: colors.foreground }]}>{title}</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>{ownerName}</Text>
        </View>
        <TouchableOpacity accessibilityLabel="Search people" style={[styles.iconButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => router.push({ pathname: "/search", params: { filter: "accounts" } })}>
          <Search size={19} color={colors.primary} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        {actionNotice ? (
          <View style={[styles.noticeCard, { backgroundColor: colors.primary + "14", borderColor: colors.primary + "33" }]}>
            <Text style={[styles.noticeText, { color: colors.primary }]}>{actionNotice}</Text>
          </View>
        ) : null}

        {dataSourceMode === "live" && socialProfilesQuery.isLoading ? (
          <View style={[styles.emptyState, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Loading {title.toLowerCase()}...</Text>
          </View>
        ) : null}

        {dataSourceMode === "live" && socialProfilesQuery.isError ? (
          <View style={[styles.emptyState, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Could not load {title.toLowerCase()}</Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>Check the connection and try again.</Text>
          </View>
        ) : null}

        {!socialProfilesQuery.isLoading && visibleProfiles.length === 0 ? (
          <View style={[styles.emptyState, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No {title.toLowerCase()} yet</Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              {mode === "followers" ? "People who follow this profile will show here." : "Profiles followed from this account will show here."}
            </Text>
          </View>
        ) : null}

        {visibleProfiles.map((profile) => (
          <TouchableOpacity key={profile.id} testID={`social-row-${profile.id}`} style={[styles.row, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.78} onPress={() => router.push({ pathname: "/user-profile", params: { userId: profile.id, source: mode } })}>
            <Image source={{ uri: profile.avatar }} style={[styles.avatar, { backgroundColor: colors.secondary }]} contentFit="cover" />
            <View style={styles.profileText}>
              <View style={styles.nameRow}>
                <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>{profile.name}</Text>
                {profile.verified ? <BadgeCheck size={14} color={colors.info} /> : null}
              </View>
              <Text style={[styles.meta, { color: colors.mutedForeground }]} numberOfLines={1}>{profile.occupation} - {profile.location}</Text>
            </View>
            {mode === "followers" ? (
              <TouchableOpacity
                testID={`social-follow-${profile.id}`}
                accessibilityLabel={`${isProfileFollowing(profile.id) ? "Unfollow" : "Follow"} ${profile.name}`}
                style={[styles.followButton, { backgroundColor: isProfileFollowing(profile.id) ? colors.success : colors.primary }]}
                activeOpacity={0.75}
                onPress={(event) => {
                  event.stopPropagation();
                  void handleFollowPress(profile);
                }}
              >
                {isProfileFollowing(profile.id) ? <Check size={15} color={colors.primaryButtonText} /> : <UserPlus size={15} color={colors.primaryButtonText} />}
              </TouchableOpacity>
            ) : (
              <View style={styles.followingActions}>
                <TouchableOpacity
                  testID={`social-unfollow-${profile.id}`}
                  accessibilityLabel={`Unfollow ${profile.name}`}
                  style={[styles.unfollowButton, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}
                  activeOpacity={0.75}
                  onPress={(event) => {
                    event.stopPropagation();
                    void handleFollowPress(profile, false);
                  }}
                >
                  <Text style={[styles.unfollowText, { color: colors.foreground }]}>Following</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityLabel={`Message ${profile.name}`} style={[styles.followButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={(event) => { event.stopPropagation(); openChat({ userId: profile.id, userName: profile.name }); }}>
                  <MessageCircle size={15} color={colors.primary} />
                </TouchableOpacity>
              </View>
            )}
          </TouchableOpacity>
        ))}
      </ScrollView>

      <AppBottomNav active="profile" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  iconButton: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  headerTextBlock: { flex: 1 },
  iconButtonPlaceholder: { width: 40, height: 40 },
  title: { fontSize: 20, fontWeight: "900" as const },
  subtitle: { fontSize: 12, marginTop: 2 },
  content: { padding: 14, paddingBottom: 112, gap: 10 },
  noticeCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10 },
  noticeText: { fontSize: 12, fontWeight: "900" as const },
  emptyState: { borderWidth: 1, borderRadius: 18, padding: 16, gap: 5 },
  missingState: { borderWidth: 1, borderRadius: 18, padding: 18, gap: 8, margin: 16 },
  emptyTitle: { fontSize: 14, fontWeight: "900" as const },
  emptyText: { fontSize: 12, lineHeight: 17 },
  missingButton: { alignSelf: "flex-start", borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9, marginTop: 4 },
  missingButtonText: { fontSize: 12, fontWeight: "900" as const },
  row: { borderWidth: 1, borderRadius: 18, padding: 11, flexDirection: "row", alignItems: "center", gap: 11 },
  avatar: { width: 50, height: 50, borderRadius: 25 },
  profileText: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  name: { fontSize: 15, fontWeight: "800" as const, flexShrink: 1 },
  meta: { fontSize: 12, marginTop: 3 },
  followingActions: { flexDirection: "row", alignItems: "center", gap: 7 },
  followButton: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  unfollowButton: { minHeight: 34, borderRadius: 17, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 11, alignItems: "center", justifyContent: "center" },
  unfollowText: { fontSize: 12, fontWeight: "900" as const },
});
