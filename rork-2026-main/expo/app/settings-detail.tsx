import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCircle2, CreditCard, Eye, FileText, Heart, HelpCircle, Languages, Lock, MapPin, Shield } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import AppBottomNav from "@/components/AppBottomNav";
import { fetchLiveUserPreferences, updateLiveUserPreferences, type LiveUserPreference } from "@/lib/api/settings";
import { fetchLiveMembership, type LiveMembership } from "@/lib/api/membership";
import { createLiveReport } from "@/lib/api/reports";
import { queryKeys } from "@/lib/api/queryKeys";
import { toLiveUserId } from "@/lib/api/userIds";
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
  const { currentUser, updateCurrentUserVisibility } = useAppData();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ section?: string | string[] }>();
  const sectionKey = normalizeSectionKey(firstParam(params.section));
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = toLiveUserId(currentUser.id);
  const [language, setLanguage] = useState("English");
  const [city, setCity] = useState(currentUser.location ?? "Oslo, Norway");
  const [visibility, setVisibility] = useState(visibilityFromApi(currentUser.profileVisibility));
  const [ageRange, setAgeRange] = useState("24-34");
  const [distance, setDistance] = useState("50 km");
  const [genderPreference, setGenderPreference] = useState("Everyone");
  const [intent, setIntent] = useState("Any");
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [notificationPrefs, setNotificationPrefs] = useState<Record<string, boolean>>({
    Push: true,
    Email: false,
    Sounds: true,
    "Read receipts": true,
    "Online status": true,
  });

  const preferencesQuery = useQuery({
    queryKey: queryKeys.settings.preferences(liveCurrentUserId),
    queryFn: () => fetchLiveUserPreferences(liveCurrentUserId),
    enabled: isLiveMode,
  });
  const membershipQuery = useQuery({
    queryKey: queryKeys.membership.current(liveCurrentUserId),
    queryFn: () => fetchLiveMembership(liveCurrentUserId),
    enabled: isLiveMode && sectionKey === "subscription",
    staleTime: 10_000,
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
            demoPremium: currentUser.premium,
          }),
          actionLabel: "Open Premium",
        },
        baseConfig.sections[1],
      ],
    };
  }, [currentUser.premium, currentUser.verified, isLiveMode, membershipQuery.data, membershipQuery.isLoading, sectionKey]);
  const Icon = config.icon;

  const preferencesMutation = useMutation({
    mutationFn: (updates: Partial<LiveUserPreference>) => updateLiveUserPreferences(updates, liveCurrentUserId),
    onSuccess: (preferences) => {
      queryClient.setQueryData(queryKeys.settings.preferences(liveCurrentUserId), preferences);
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
    await saveLocalModerationItems(nextReports);
    setSaveNotice("Verification request saved locally for admin preview");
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
  }, [preferencesQuery.data]);

  function savePreference(updates: Partial<LiveUserPreference>) {
    if (isLiveMode) {
      preferencesMutation.mutate(updates);
      return;
    }

    if (updates.profileVisibility) {
      updateCurrentUserVisibility(updates.profileVisibility);
    }

    const { notifications: notificationUpdates, ...restUpdates } = updates;
    queryClient.setQueryData<LiveUserPreference | undefined>(queryKeys.settings.preferences(liveCurrentUserId), (previous) => ({
      userId: liveCurrentUserId,
      language: previous?.language ?? language,
      city: previous?.city ?? city,
      profileVisibility: previous?.profileVisibility ?? visibilityToApi(visibility),
      ageRange: previous?.ageRange ?? ageRange,
      distance: previous?.distance ?? distance,
      genderPreference: previous?.genderPreference ?? genderPreference,
      intent: previous?.intent ?? intent,
      region: previous?.region,
      verifiedOnly: previous?.verifiedOnly,
      onlineOnly: previous?.onlineOnly,
      withPhotosOnly: previous?.withPhotosOnly,
      hiddenProfileIds: previous?.hiddenProfileIds ?? [],
      blockedProfileIds: previous?.blockedProfileIds ?? [],
      updatedAt: new Date().toISOString(),
      ...restUpdates,
      notifications: {
        ...notificationPrefs,
        ...(previous?.notifications ?? {}),
        ...(notificationUpdates ?? {}),
      },
    }));
    setSaveNotice("Saved locally");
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
                  onChange(option);
                  savePreference(toPreference ? toPreference(option) : {});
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
        setNotificationPrefs((prefs) => ({ ...prefs, [preferenceKey]: nextValue }));
        savePreference({ notifications: { [preferenceKey]: nextValue } });
      }}>
        <Text style={[styles.controlLabel, { color: colors.foreground }]}>{label}</Text>
        <View style={[styles.toggleTrack, { backgroundColor: value ? colors.primary : colors.border }]}>
          <View style={[styles.toggleThumb, value && styles.toggleThumbOn]} />
        </View>
      </TouchableOpacity>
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
      return renderOptionSet("Full profile visibility", ["Everyone", "Premium Only", "Nobody"], visibility, setVisibility, (next) => ({ profileVisibility: visibilityToApi(next) }));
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
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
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
  demoPremium,
}: {
  isLiveMode: boolean;
  isLoading: boolean;
  membership?: LiveMembership;
  demoPremium: boolean;
}) {
  if (!isLiveMode) {
    return demoPremium
      ? "Premium is active in demo mode. Plan changes are managed from the Premium screen."
      : "This demo account is on the Free plan. Premium and Gold can be previewed from the Premium screen.";
  }

  if (isLoading) {
    return "Checking the current membership status from the live backend.";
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
