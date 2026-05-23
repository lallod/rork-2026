import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCircle2, CreditCard, Eye, FileText, Heart, HelpCircle, Languages, Lock, MapPin, Shield, UserX } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import AppBottomNav from "@/components/AppBottomNav";
import { fetchLiveUserPreferences, updateLiveUserPreferences, type LiveUserPreference } from "@/lib/api/settings";
import { fetchLiveMembership, type LiveMembership } from "@/lib/api/membership";
import { createLiveReport } from "@/lib/api/reports";
import { queryKeys } from "@/lib/api/queryKeys";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { fetchLocalMembership } from "@/lib/membership/localMembership";
import { fetchLocalUserPreferences, updateLocalUserPreferences } from "@/lib/settings/localPreferences";
import { firstParam } from "@/lib/routing/params";
import type { UserProfile } from "@/mocks/users";
import { mockModerationQueue, type ModerationItem } from "@/mocks/moderation";
import { fetchLocalModerationItems, saveLocalModerationItems } from "@/lib/moderation/localModeration";

type DetailConfig = {
  title: string;
  subtitle: string;
  icon: typeof CreditCard;
  sections: { title: string; body: string; actionLabel?: string }[];
};

const detailContent: Record<string, DetailConfig> = {
  subscription: {
    title: "Subscription",
    subtitle: "Manage Premium, renewals, and plan status.",
    icon: CreditCard,
    sections: [
      { title: "Current plan", body: "Plan status is loaded from the membership account data.", actionLabel: "Open Premium" },
      { title: "Included", body: "Profile boosts, premium visibility controls, advanced filters, and priority discovery are grouped here." },
    ],
  },
  verification: {
    title: "Verification",
    subtitle: "Review identity and trust status.",
    icon: Shield,
    sections: [
      { title: "Status", body: "Your profile is marked as verified. Verification status is used across dating, services, events, and admin review." },
      { title: "Trust signals", body: "Verified badges help separate real community members, service providers, and event organizers from low-quality profiles." },
    ],
  },
  safety: {
    title: "Privacy & Safety",
    subtitle: "Manage blocking, visibility, and reporting.",
    icon: Lock,
    sections: [
      { title: "Profile visibility", body: "Use the visibility controls on Settings to decide who can see your full dating and culture profile." },
      { title: "Blocking and reports", body: "Reports and account safety actions are sent to moderation so admins can review open cases." },
    ],
  },
  language: {
    title: "Language",
    subtitle: "Choose how the app should speak to you.",
    icon: Languages,
    sections: [
      { title: "Current language", body: "Choose the language used for app copy, search relevance, and recommendations." },
      { title: "Recommendation logic", body: "Language should influence feed ranking, service discovery, event recommendations, and matching." },
    ],
  },
  location: {
    title: "Location",
    subtitle: "Tune city and distance-based discovery.",
    icon: MapPin,
    sections: [
      { title: "Current city", body: "Your selected city affects feed, dating, events, and services." },
      { title: "Location control", body: "You can manually choose a discovery city while keeping exact location private." },
    ],
  },
  dating: {
    title: "Dating Preferences",
    subtitle: "Age, distance, gender, and intent filters.",
    icon: Heart,
    sections: [
      { title: "Match filters", body: "Age, distance, gender, language, and relationship intent belong here. The swipe filter screen already covers part of this flow.", actionLabel: "Open Swipe Filters" },
      { title: "Privacy", body: "Dating preferences should be separate from service profiles and public community activity." },
    ],
  },
  notifications: {
    title: "Notification Settings",
    subtitle: "Control push, email, sound, and read receipts.",
    icon: Bell,
    sections: [
      { title: "Current controls", body: "Push, email, message sounds, online status, and read receipts can be toggled from Settings." },
      { title: "Sync", body: "Notification preferences are stored per user and reused across settings screens." },
    ],
  },
  display: {
    title: "Display",
    subtitle: "Control presence, read receipts, and visible chat status.",
    icon: Eye,
    sections: [
      { title: "Online status", body: "Choose whether other members can see when you are active in the app." },
      { title: "Read receipts", body: "Control whether chat partners can see when you have read their messages." },
    ],
  },
  admin: {
    title: "Admin Access",
    subtitle: "Review moderation, events, users, and backend readiness.",
    icon: Shield,
    sections: [
      { title: "Dashboard", body: "Admin tools are separated from normal profile settings and require super-admin access in production.", actionLabel: "Open Admin Dashboard" },
      { title: "Review areas", body: "Admins can review service/event readiness, moderation reports, user roles, verification requests, and account deletion requests." },
    ],
  },
  help: {
    title: "Help Center",
    subtitle: "Find guidance for account, dating, safety, and services.",
    icon: HelpCircle,
    sections: [
      { title: "Account help", body: "Profile setup, premium, verification, location changes, and account deletion are handled from Settings." },
      { title: "Community help", body: "Matching, chat, events, service providers, reports, and support requests all connect back to moderation and messaging." },
    ],
  },
  guidelines: {
    title: "Community Guidelines",
    subtitle: "Rules for respectful Kurdish community use.",
    icon: FileText,
    sections: [
      { title: "Respect", body: "No harassment, hate, threats, spam, impersonation, or unsafe behavior." },
      { title: "Services and events", body: "Providers and organizers must present honest information and respond respectfully in chat." },
    ],
  },
  privacy: {
    title: "Privacy Policy",
    subtitle: "How data should be collected and protected.",
    icon: FileText,
    sections: [
      { title: "Data use", body: "The app uses account, profile, location preference, chat, events, services, and moderation data to operate the experience." },
      { title: "User control", body: "Users can change visibility, block profiles, report content, and request account deletion from Settings." },
    ],
  },
  "privacy-policy": {
    title: "Privacy Policy",
    subtitle: "How data should be collected and protected.",
    icon: FileText,
    sections: [
      { title: "Data use", body: "The app uses account, profile, location preference, chat, events, services, and moderation data to operate the experience." },
      { title: "User control", body: "Users can change visibility, block profiles, report content, and request account deletion from Settings." },
    ],
  },
  terms: {
    title: "Terms of Service",
    subtitle: "Usage rules, subscriptions, and platform limits.",
    icon: FileText,
    sections: [
      { title: "Account rules", body: "Members must use accurate profiles, respect other users, and avoid harassment, spam, impersonation, or unsafe behavior." },
      { title: "Platform areas", body: "Membership, service-provider listings, events, moderation, and account deletion are governed from this account area." },
    ],
  },
};

const sectionAliases: Record<string, string> = {
  visibility: "safety",
  "profile-visibility": "safety",
  "full-profile-visibility": "safety",
  "privacy-safety": "safety",
  "privacy-and-safety": "safety",
  "dating-preferences": "dating",
  "notification-settings": "notifications",
  "display-settings": "display",
  "help-center": "help",
  "community-guidelines": "guidelines",
  "terms-of-service": "terms",
};

function normalizeSectionKey(value?: string) {
  const rawValue = value ?? "help";
  if (detailContent[rawValue]) {
    return rawValue;
  }

  return sectionAliases[rawValue] ?? "help";
}

export default function SettingsDetailScreen() {
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { allProfiles, currentUser, updateCurrentUserVisibility } = useAppData();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ section?: string | string[] }>();
  const sectionKey = normalizeSectionKey(firstParam(params.section));
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = toLiveUserId(currentUser.id);
  const preferencesQueryKey = useMemo(() => queryKeys.settings.preferences(liveCurrentUserId, dataSourceMode), [dataSourceMode, liveCurrentUserId]);
  const membershipQueryKey = useMemo(() => queryKeys.membership.current(liveCurrentUserId, dataSourceMode), [dataSourceMode, liveCurrentUserId]);
  const [language, setLanguage] = useState("English");
  const [city, setCity] = useState(currentUser.location ?? "Oslo, Norway");
  const [visibility, setVisibility] = useState(visibilityFromApi(currentUser.profileVisibility));
  const [ageRange, setAgeRange] = useState("24-34");
  const [distance, setDistance] = useState("50 km");
  const [genderPreference, setGenderPreference] = useState("Everyone");
  const [intent, setIntent] = useState("Any");
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [hiddenProfileIds, setHiddenProfileIds] = useState<string[]>([]);
  const [blockedProfileIds, setBlockedProfileIds] = useState<string[]>([]);
  const [notificationPrefs, setNotificationPrefs] = useState<Record<string, boolean>>({
    Push: true,
    Email: false,
    Sounds: true,
    "Read receipts": true,
    "Online status": true,
  });

  useEffect(() => {
    setSaveNotice(null);
  }, [sectionKey]);

  const preferencesQuery = useQuery({
    queryKey: preferencesQueryKey,
    queryFn: () => isLiveMode ? fetchLiveUserPreferences(liveCurrentUserId) : fetchLocalUserPreferences(liveCurrentUserId),
    refetchOnMount: "always",
  });
  const membershipQuery = useQuery({
    queryKey: membershipQueryKey,
    queryFn: () => isLiveMode ? fetchLiveMembership(liveCurrentUserId) : fetchLocalMembership(liveCurrentUserId),
    enabled: sectionKey === "subscription",
    staleTime: 10_000,
    refetchOnMount: "always",
  });
  const config = useMemo(() => {
    const baseConfig = detailContent[sectionKey] ?? detailContent.help;
    if (sectionKey === "verification") {
      return {
        ...baseConfig,
        sections: [
          {
            title: "Status",
            body: currentUser.verified
              ? "Your profile is verified. Verification status is used across dating, services, events, and admin review."
              : "Your profile is not verified yet. Send a verification request so moderation can review your account.",
            actionLabel: currentUser.verified ? undefined : "Request Verification",
          },
          baseConfig.sections[1],
        ],
      };
    }

    if (sectionKey !== "subscription") {
      return baseConfig;
    }

    return {
      ...baseConfig,
      sections: [
        {
          title: "Current plan",
            body: getMembershipStatusCopy({
              isLiveMode,
              isLoading: membershipQuery.isLoading,
              membership: membershipQuery.data,
            }),
          actionLabel: "Open Premium",
        },
        baseConfig.sections[1],
      ],
    };
  }, [currentUser.verified, isLiveMode, membershipQuery.data, membershipQuery.isLoading, sectionKey]);
  const Icon = config.icon;

  const preferencesMutation = useMutation({
    mutationFn: (updates: Partial<LiveUserPreference>) => updateLiveUserPreferences(updates, liveCurrentUserId),
    onSuccess: (preferences) => {
      queryClient.setQueryData(preferencesQueryKey, preferences);
      queryClient.setQueryData<UserProfile | undefined>(queryKeys.profiles.currentUser, (previous) => previous
        ? { ...previous, profileVisibility: preferences.profileVisibility }
        : previous);
      updateCurrentUserVisibility(preferences.profileVisibility);
      setSaveNotice("Saved to live settings");
    },
    onError: () => {
      setSaveNotice("Could not save setting to API");
    },
  });

  const verificationMutation = useMutation({
    mutationFn: () => createLiveReport({
      entityType: "profile",
      entityId: liveCurrentUserId,
      reason: "Verification request",
      reporterId: liveCurrentUserId,
    }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.admin.moderation });
      setSaveNotice("Verification request sent to moderation");
    },
    onError: () => {
      setSaveNotice("Could not send verification request to API");
    },
  });

  async function saveLocalVerificationRequest() {
    const localReport: ModerationItem = {
      id: `local-verification-${Date.now()}`,
      category: "profile",
      title: "Verification request",
      reason: "Verification request",
      reportedBy: currentUser.name,
      reportedAt: "Just now",
      severity: "medium",
      status: "open",
      target: currentUser.id,
    };
    const previousReports = queryClient.getQueryData<ModerationItem[]>(queryKeys.admin.moderationLocal) ?? await fetchLocalModerationItems().catch(() => mockModerationQueue);
    const nextReports = [localReport, ...previousReports];
    queryClient.setQueryData<ModerationItem[]>(queryKeys.admin.moderationLocal, nextReports);
    try {
      await saveLocalModerationItems(nextReports);
      setSaveNotice("Verification request saved locally for admin preview");
    } catch {
      queryClient.setQueryData<ModerationItem[]>(queryKeys.admin.moderationLocal, previousReports);
      setSaveNotice("Could not save verification request locally");
    }
  }

  useEffect(() => {
    if (!preferencesQuery.data) {
      return;
    }

    setLanguage(preferencesQuery.data.language);
    setCity(preferencesQuery.data.city);
    setVisibility(visibilityFromApi(preferencesQuery.data.profileVisibility));
    setAgeRange(preferencesQuery.data.ageRange);
    setDistance(preferencesQuery.data.distance);
    setGenderPreference(preferencesQuery.data.genderPreference ?? "Everyone");
    setIntent(preferencesQuery.data.intent);
    setNotificationPrefs(preferencesQuery.data.notifications);
    setHiddenProfileIds(preferencesQuery.data.hiddenProfileIds ?? []);
    setBlockedProfileIds(preferencesQuery.data.blockedProfileIds ?? []);
  }, [preferencesQuery.data]);

  function savePreference(updates: Partial<LiveUserPreference>, onRollback?: () => void) {
    if (isLiveMode) {
      preferencesMutation.mutate(updates, {
        onError: () => {
          onRollback?.();
        },
      });
      return;
    }

    void updateLocalUserPreferences(updates, liveCurrentUserId).then((preferences) => {
      queryClient.setQueryData(preferencesQueryKey, preferences);
      if (updates.profileVisibility) {
        updateCurrentUserVisibility(preferences.profileVisibility);
      }
      setSaveNotice("Saved locally");
    }).catch(() => {
      onRollback?.();
      setSaveNotice("Could not save setting locally");
    });
  }

  function handleAction(label?: string) {
    if (label === "Open Premium") {
      router.push("/premium");
      return;
    }
    if (label === "Open Admin Dashboard") {
      router.push("/admin-dashboard");
      return;
    }
    if (label === "Open Swipe Filters") {
      router.push("/swipe-filters");
      return;
    }
    if (label === "Request Verification") {
      if (isLiveMode) {
        verificationMutation.mutate();
      } else {
        void saveLocalVerificationRequest();
      }
    }
  }

  function renderOptionSet(label: string, options: string[], value: string, onChange: (next: string) => void, toPreference?: (next: string) => Partial<LiveUserPreference>) {
    return (
      <View style={styles.controlSet}>
        <Text style={[styles.controlLabel, { color: colors.foreground }]}>{label}</Text>
        <View style={styles.optionRow}>
          {options.map((option) => {
            const selected = option === value;
            return (
              <TouchableOpacity
                key={option}
                testID={`settings-detail-option-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${option.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                accessibilityLabel={`${label}: ${option}`}
                style={[styles.optionPill, { backgroundColor: selected ? colors.primary : colors.secondary }]}
                activeOpacity={0.75}
                onPress={() => {
                  const previousValue = value;
                  onChange(option);
                  savePreference(toPreference ? toPreference(option) : {}, () => onChange(previousValue));
                }}
              >
                <Text style={[styles.optionText, { color: selected ? colors.primaryButtonText : colors.primary }]}>{option}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    );
  }

  function renderNotificationToggle(label: string, preferenceKey: string) {
    const value = notificationPrefs[preferenceKey] ?? false;
    return (
      <TouchableOpacity key={label} testID={`settings-detail-toggle-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`} accessibilityLabel={`Toggle ${label}`} style={styles.toggleRow} activeOpacity={0.75} onPress={() => {
        const nextValue = !value;
        const previousPrefs = notificationPrefs;
        setNotificationPrefs((prefs) => ({ ...prefs, [preferenceKey]: nextValue }));
        savePreference({ notifications: { [preferenceKey]: nextValue } }, () => setNotificationPrefs(previousPrefs));
      }}>
        <Text style={[styles.controlLabel, { color: colors.foreground }]}>{label}</Text>
        <View style={[styles.toggleTrack, { backgroundColor: value ? colors.primary : colors.border }]}>
          <View style={[styles.toggleThumb, value && styles.toggleThumbOn]} />
        </View>
      </TouchableOpacity>
    );
  }

  function resolveBlockedProfile(profileId: string) {
    return allProfiles.find((profile) => isSameLiveUserId(profile.id, profileId));
  }

  function handleUnblockProfile(profileId: string) {
    const previousBlockedIds = blockedProfileIds;
    const nextBlockedIds = previousBlockedIds.filter((id) => !isSameLiveUserId(id, profileId));
    setBlockedProfileIds(nextBlockedIds);
    savePreference({ blockedProfileIds: nextBlockedIds }, () => setBlockedProfileIds(previousBlockedIds));
  }

  function handleUnhideProfile(profileId: string) {
    const previousHiddenIds = hiddenProfileIds;
    const nextHiddenIds = previousHiddenIds.filter((id) => !isSameLiveUserId(id, profileId));
    setHiddenProfileIds(nextHiddenIds);
    savePreference({ hiddenProfileIds: nextHiddenIds }, () => setHiddenProfileIds(previousHiddenIds));
  }

  function renderHiddenProfilesControl() {
    const uniqueHiddenIds = hiddenProfileIds.filter((profileId, index, all) => (
      all.findIndex((candidate) => isSameLiveUserId(candidate, profileId)) === index
    ));

    return (
      <View style={styles.controlSet}>
        <Text style={[styles.controlLabel, { color: colors.foreground }]}>Hidden profiles</Text>
        {uniqueHiddenIds.length === 0 ? (
          <View style={[styles.emptyBlockedCard, { backgroundColor: colors.secondary }]}>
            <Eye size={17} color={colors.mutedForeground} />
            <Text style={[styles.emptyBlockedText, { color: colors.mutedForeground }]}>No hidden profiles</Text>
          </View>
        ) : (
          <View style={styles.blockedList}>
            {uniqueHiddenIds.map((profileId) => {
              const profile = resolveBlockedProfile(profileId);
              const label = profile?.name ?? `Profile ${profileId}`;
              return (
                <View key={profileId} style={[styles.blockedRow, { backgroundColor: colors.secondary }]}>
                  <View style={[styles.blockedAvatar, { backgroundColor: colors.primary + "16" }]}>
                    <Eye size={16} color={colors.primary} />
                  </View>
                  <View style={styles.blockedTextBlock}>
                    <Text style={[styles.blockedName, { color: colors.foreground }]}>{label}</Text>
                    <Text style={[styles.blockedMeta, { color: colors.mutedForeground }]}>{profile?.location ?? "Hidden profile"}</Text>
                  </View>
                  <TouchableOpacity
                    testID={`settings-detail-unhide-${profileId.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                    accessibilityLabel={`Unhide ${label}`}
                    style={[styles.unblockButton, { backgroundColor: colors.card }]}
                    activeOpacity={0.75}
                    onPress={() => handleUnhideProfile(profileId)}
                  >
                    <Text style={[styles.unblockText, { color: colors.primary }]}>Unhide</Text>
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
        )}
      </View>
    );
  }

  function renderBlockedProfilesControl() {
    const uniqueBlockedIds = blockedProfileIds.filter((profileId, index, all) => (
      all.findIndex((candidate) => isSameLiveUserId(candidate, profileId)) === index
    ));

    return (
      <View style={styles.controlSet}>
        <Text style={[styles.controlLabel, { color: colors.foreground }]}>Blocked profiles</Text>
        {uniqueBlockedIds.length === 0 ? (
          <View style={[styles.emptyBlockedCard, { backgroundColor: colors.secondary }]}>
            <UserX size={17} color={colors.mutedForeground} />
            <Text style={[styles.emptyBlockedText, { color: colors.mutedForeground }]}>No blocked profiles</Text>
          </View>
        ) : (
          <View style={styles.blockedList}>
            {uniqueBlockedIds.map((profileId) => {
              const profile = resolveBlockedProfile(profileId);
              const label = profile?.name ?? `Profile ${profileId}`;
              return (
                <View key={profileId} style={[styles.blockedRow, { backgroundColor: colors.secondary }]}>
                  <View style={[styles.blockedAvatar, { backgroundColor: colors.primary + "16" }]}>
                    <UserX size={16} color={colors.primary} />
                  </View>
                  <View style={styles.blockedTextBlock}>
                    <Text style={[styles.blockedName, { color: colors.foreground }]}>{label}</Text>
                    <Text style={[styles.blockedMeta, { color: colors.mutedForeground }]}>{profile?.location ?? "Blocked profile"}</Text>
                  </View>
                  <TouchableOpacity
                    testID={`settings-detail-unblock-${profileId.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                    accessibilityLabel={`Unblock ${label}`}
                    style={[styles.unblockButton, { backgroundColor: colors.card }]}
                    activeOpacity={0.75}
                    onPress={() => handleUnblockProfile(profileId)}
                  >
                    <Text style={[styles.unblockText, { color: colors.primary }]}>Unblock</Text>
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
        )}
      </View>
    );
  }

  function renderEditableControls() {
    if (sectionKey === "language") {
      return renderOptionSet("App language", ["English", "Kurdish", "Norwegian", "Arabic"], language, setLanguage, (next) => ({ language: next }));
    }
    if (sectionKey === "location") {
      return renderOptionSet("Discovery city", ["Oslo, Norway", "Berlin, Germany", "Erbil, Kurdistan", "Stockholm, Sweden"], city, setCity, (next) => ({ city: next }));
    }
    if (sectionKey === "safety") {
      return (
        <View style={[styles.controlsCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          {renderOptionSet("Full profile visibility", ["Everyone", "Premium Only", "Nobody"], visibility, setVisibility, (next) => ({ profileVisibility: visibilityToApi(next) }))}
          {renderHiddenProfilesControl()}
          {renderBlockedProfilesControl()}
        </View>
      );
    }
    if (sectionKey === "dating") {
      return (
        <View style={[styles.controlsCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          {renderOptionSet("Age range", ["18-24", "24-34", "35-45", "45+"], ageRange, setAgeRange, (next) => ({ ageRange: next }))}
          {renderOptionSet("Distance", ["10 km", "25 km", "50 km", "Worldwide"], distance, setDistance, (next) => ({ distance: next }))}
          {renderOptionSet("Show me", ["Everyone", "Women", "Men", "Non-binary"], genderPreference, setGenderPreference, (next) => ({ genderPreference: next }))}
          {renderOptionSet("Intent", ["Any", "Serious", "Marriage", "Friendship", "Casual", "Open"], intent, setIntent, (next) => ({ intent: next }))}
        </View>
      );
    }
    if (sectionKey === "notifications") {
      return (
        <View style={[styles.controlsCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          {renderNotificationToggle("Push Notifications", "Push")}
          {renderNotificationToggle("Email Notifications", "Email")}
          {renderNotificationToggle("Message Sounds", "Sounds")}
        </View>
      );
    }
    if (sectionKey === "display") {
      return (
        <View style={[styles.controlsCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          {renderNotificationToggle("Show Online Status", "Online status")}
          {renderNotificationToggle("Show Read Receipts", "Read receipts")}
        </View>
      );
    }
    return null;
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ title: config.title, headerShown: true, headerShadowVisible: false, headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.foreground }} />
      <ScrollView style={styles.scrollFrame} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={[styles.hero, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={[styles.heroIcon, { backgroundColor: colors.primary + "16" }]}>
            <Icon size={24} color={colors.primary} />
          </View>
          <Text style={[styles.title, { color: colors.foreground }]}>{config.title}</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>{config.subtitle}</Text>
        </View>

        {renderEditableControls()}
        {saveNotice ? (
          <View style={[styles.noticeCard, { backgroundColor: colors.primary + "14", borderColor: colors.primary + "33" }]}>
            <Text style={[styles.noticeText, { color: colors.primary }]}>{saveNotice}</Text>
          </View>
        ) : null}

        {config.sections.map((section) => (
          <View key={section.title} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={styles.cardTitleRow}>
              <CheckCircle2 size={17} color={colors.success} />
              <Text style={[styles.cardTitle, { color: colors.foreground }]}>{section.title}</Text>
            </View>
            <Text style={[styles.cardBody, { color: colors.mutedForeground }]}>{section.body}</Text>
            {section.actionLabel ? (
              <TouchableOpacity testID={`settings-detail-action-${section.actionLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`} style={[styles.actionButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => handleAction(section.actionLabel)}>
                <Text style={[styles.actionText, { color: colors.primaryButtonText }]}>{section.actionLabel}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ))}
      </ScrollView>
      <AppBottomNav active="profile" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scrollFrame: { marginBottom: 70 },
  content: { padding: 18, paddingBottom: 120, gap: 14 },
  hero: { borderRadius: 22, borderWidth: 1, padding: 20, alignItems: "center" },
  heroIcon: { width: 54, height: 54, borderRadius: 27, alignItems: "center", justifyContent: "center", marginBottom: 12 },
  title: { fontSize: 24, fontWeight: "900" as const, textAlign: "center" as const },
  subtitle: { fontSize: 14, lineHeight: 20, textAlign: "center" as const, marginTop: 6 },
  card: { borderRadius: 18, borderWidth: 1, padding: 16 },
  cardTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  cardTitle: { fontSize: 16, fontWeight: "800" as const },
  cardBody: { fontSize: 14, lineHeight: 20, marginTop: 8 },
  actionButton: { marginTop: 14, borderRadius: 16, paddingVertical: 12, alignItems: "center" },
  actionText: { fontSize: 14, fontWeight: "800" as const },
  controlsCard: { borderRadius: 18, borderWidth: 1, padding: 16, gap: 14 },
  controlSet: { gap: 9 },
  controlLabel: { fontSize: 14, fontWeight: "900" as const },
  optionRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  optionPill: { borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8 },
  optionText: { fontSize: 12, fontWeight: "900" as const },
  toggleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 6 },
  toggleTrack: { width: 44, height: 26, borderRadius: 13, padding: 3 },
  toggleThumb: { width: 20, height: 20, borderRadius: 10, backgroundColor: "#FFFFFF" },
  toggleThumbOn: { transform: [{ translateX: 18 }] },
  noticeCard: { borderRadius: 16, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 11 },
  noticeText: { fontSize: 12, fontWeight: "900" as const },
  emptyBlockedCard: { minHeight: 46, borderRadius: 14, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 8 },
  emptyBlockedText: { fontSize: 12, fontWeight: "800" as const },
  blockedList: { gap: 8 },
  blockedRow: { borderRadius: 14, paddingHorizontal: 10, paddingVertical: 9, flexDirection: "row", alignItems: "center", gap: 9 },
  blockedAvatar: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  blockedTextBlock: { flex: 1 },
  blockedName: { fontSize: 13, fontWeight: "900" as const },
  blockedMeta: { fontSize: 11, marginTop: 2 },
  unblockButton: { borderRadius: 14, paddingHorizontal: 10, paddingVertical: 7 },
  unblockText: { fontSize: 11, fontWeight: "900" as const },
});

function visibilityToApi(value: string): LiveUserPreference["profileVisibility"] {
  if (value === "Premium Only") return "premium";
  if (value === "Nobody") return "none";
  return "everyone";
}

function visibilityFromApi(value: LiveUserPreference["profileVisibility"]) {
  if (value === "premium") return "Premium Only";
  if (value === "none") return "Nobody";
  return "Everyone";
}

function getMembershipStatusCopy({
  isLiveMode,
  isLoading,
  membership,
}: {
  isLiveMode: boolean;
  isLoading: boolean;
  membership?: LiveMembership;
}) {
  if (isLoading) {
    return isLiveMode
      ? "Checking the current membership status from the live backend."
      : "Checking the current preview membership status.";
  }

  const activePaidPlan = membership?.plan !== "free" && (membership?.status === "active" || membership?.status === "restored");
  if (!activePaidPlan) {
    return "This account is on the Free plan. Premium and Gold can be managed from the Premium screen.";
  }

  const planLabel = membership?.plan === "gold" ? "Gold" : "Premium";
  const renewsAt = membership?.renewsAt ? new Date(membership.renewsAt) : undefined;
  const renewsCopy = renewsAt && Number.isFinite(renewsAt.getTime())
    ? ` Renews ${renewsAt.toLocaleDateString()}.`
    : "";

  return `${planLabel} is active for this account.${renewsCopy}`;
}
