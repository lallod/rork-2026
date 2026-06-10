import React, { useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
} from "react-native";
import * as Haptics from "@/lib/ui/haptics";
import { Stack, router } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  Lock,
  Eye,
  Moon,
  HelpCircle,
  FileText,
  LogOut,
  ChevronRight,
  Shield,
  CreditCard,
  Trash2,
  Languages,
  MapPin,
  Heart,
  Sun,
  Globe,
  Crown,
  UserCircle,
  Database,
  Sparkles,
  ShieldCheck,
  UserCog,
} from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { ThemeName } from "@/constants/colors";
import { ProfileVisibility, type UserProfile } from "@/mocks/users";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import AppBrandBadge from "@/components/AppBrandBadge";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { ADMIN_PREVIEW_UNLOCK_ENABLED, DATA_SOURCE_LABELS, ROLE_LABELS } from "@/constants/access-control";
import { getProfileHealthReport } from "@/constants/profile-health";
import { queryKeys } from "@/lib/api/queryKeys";
import { removeLivePushDevice } from "@/lib/api/push";
import { fetchLiveUserPreferences, updateLiveUserPreferences, type LiveUserPreference } from "@/lib/api/settings";
import { fetchLiveMembership } from "@/lib/api/membership";
import { toLiveUserId } from "@/lib/api/userIds";
import { fetchLocalMembership } from "@/lib/membership/localMembership";
import { fetchLocalUserPreferences, updateLocalUserPreferences } from "@/lib/settings/localPreferences";
import {
  clearStoredPushRegistration,
  fetchStoredPushRegistration,
  getPushTokenPreview,
  registerForPushNotifications,
  type PushRegistrationState,
} from "@/lib/notifications/pushNotifications";
import { logoutLiveUser } from "@/lib/api/auth";
import { validateStoredApiAuthToken } from "@/lib/api/client";

const THEME_OPTIONS: { label: string; value: ThemeName; icon: typeof Sun; description: string }[] = [
  { label: "KurdLove", value: "kurdlove", icon: Sun, description: "Soft blush & deep plum" },
  { label: "Midnight Rose", value: "midnight", icon: Moon, description: "Dark & warm" },
];

const VISIBILITY_OPTIONS: { label: string; value: ProfileVisibility; icon: typeof Globe; description: string }[] = [
  { label: "Everyone", value: "everyone", icon: Globe, description: "All users can see your full profile" },
  { label: "Premium Only", value: "premium", icon: Crown, description: "Only Premium users can see details" },
  { label: "Nobody", value: "none", icon: Lock, description: "Hide full profile from everyone" },
];

const NOTIFICATION_PREF_KEYS: Record<string, keyof LiveUserPreference["notifications"]> = {
  "Push Notifications": "Push",
  "Email Notifications": "Email",
  "Message Sounds": "Sounds",
  "Show Read Receipts": "Read receipts",
  "Show Online Status": "Online status",
};

const DEFAULT_NOTIFICATION_PREFS: LiveUserPreference["notifications"] = {
  Push: false,
  Email: false,
  Sounds: true,
  "Read receipts": true,
  "Online status": true,
};

type PendingConfirmAction = {
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => void;
};

export default function SettingsScreen() {
  const { colors, themeName, setTheme } = useTheme();
  const { role, dataSourceMode, isAdmin, isSuperAdmin, cycleAdminRole, setDataSourceMode, setRole } = useAppAccess();
  const { currentUser, profiles, updateCurrentUserVisibility, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const queryClient = useQueryClient();
  const [profileVisibility, setProfileVisibility] = useState<ProfileVisibility>(currentUser.profileVisibility);
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const preferencesQueryKey = useMemo(() => queryKeys.settings.preferences(liveCurrentUserId, dataSourceMode), [dataSourceMode, liveCurrentUserId]);
  const membershipQueryKey = useMemo(() => queryKeys.membership.current(liveCurrentUserId, dataSourceMode), [dataSourceMode, liveCurrentUserId]);
  const currentUserHealth = useMemo(() => getProfileHealthReport(currentUser), [currentUser]);
  const communityHealth = useMemo(() => profiles.map((profile) => ({ profile, report: getProfileHealthReport(profile) })), [profiles]);
  const profilesWithIssues = useMemo(() => communityHealth.filter((entry) => entry.report.hasIssues), [communityHealth]);
  const totalOpenIssues = useMemo(() => communityHealth.reduce((sum, entry) => sum + entry.report.issues.length, 0), [communityHealth]);
  const canEnableAdminPreview = ADMIN_PREVIEW_UNLOCK_ENABLED && dataSourceMode !== "live";

  const [toggles, setToggles] = useState<Record<string, boolean>>({
    "Push Notifications": DEFAULT_NOTIFICATION_PREFS.Push,
    "Email Notifications": DEFAULT_NOTIFICATION_PREFS.Email,
    "Message Sounds": DEFAULT_NOTIFICATION_PREFS.Sounds,
    "Show Online Status": DEFAULT_NOTIFICATION_PREFS["Online status"],
    "Show Read Receipts": DEFAULT_NOTIFICATION_PREFS["Read receipts"],
  });
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);
  const [pendingConfirmAction, setPendingConfirmAction] = useState<PendingConfirmAction | null>(null);
  const [isConfirmingAction, setIsConfirmingAction] = useState(false);
  const [pendingToggleLabels, setPendingToggleLabels] = useState<Set<string>>(() => new Set());
  const [isSavingVisibility, setIsSavingVisibility] = useState(false);
  const [isConnectingReviewMode, setIsConnectingReviewMode] = useState(false);
  const [pushRegistration, setPushRegistration] = useState<PushRegistrationState | null>(null);

  useEffect(() => {
    setProfileVisibility(currentUser.profileVisibility);
  }, [currentUser.profileVisibility]);

  useEffect(() => {
    if (!liveCurrentUserId) {
      setPushRegistration(null);
      return;
    }

    let cancelled = false;
    void fetchStoredPushRegistration(liveCurrentUserId).then((registration) => {
      if (!cancelled) {
        setPushRegistration(registration);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [liveCurrentUserId]);

  const preferencesQuery = useQuery({
    queryKey: preferencesQueryKey,
    queryFn: () => isLiveMode ? fetchLiveUserPreferences(liveCurrentUserId) : fetchLocalUserPreferences(liveCurrentUserId),
    enabled: isLiveMode ? !isCurrentUserLoading && Boolean(liveCurrentUserId) : true,
    staleTime: 10_000,
    refetchOnMount: "always",
  });
  const preferenceSummary = preferencesQuery.data;
  const membershipQuery = useQuery({
    queryKey: membershipQueryKey,
    queryFn: () => isLiveMode ? fetchLiveMembership(liveCurrentUserId) : fetchLocalMembership(liveCurrentUserId),
    enabled: isLiveMode ? !isCurrentUserLoading && Boolean(liveCurrentUserId) : true,
    staleTime: 10_000,
    refetchOnMount: "always",
  });
  const membership = membershipQuery.data;
  const hasActiveMembership = Boolean(membership && membership.plan !== "free" && (membership.status === "active" || membership.status === "restored"));
  const subscriptionSubtitle = membershipQuery.isLoading
    ? "Checking status..."
    : hasActiveMembership
      ? `${membership?.plan === "gold" ? "Gold" : "Premium"} Active`
      : "Free plan";
  const verificationSubtitle = currentUser.verified ? "Fully verified" : "Verification needed";

  useEffect(() => {
    if (!preferencesQuery.data) {
      return;
    }

    setProfileVisibility(preferencesQuery.data.profileVisibility);
    setToggles((prev) => ({
      ...prev,
      "Push Notifications": preferencesQuery.data.notifications.Push ?? prev["Push Notifications"],
      "Email Notifications": preferencesQuery.data.notifications.Email ?? prev["Email Notifications"],
      "Message Sounds": preferencesQuery.data.notifications.Sounds ?? prev["Message Sounds"],
      "Show Online Status": preferencesQuery.data.notifications["Online status"] ?? prev["Show Online Status"],
      "Show Read Receipts": preferencesQuery.data.notifications["Read receipts"] ?? prev["Show Read Receipts"],
    }));
  }, [preferencesQuery.data]);

  const visibilityMutation = useMutation({
    mutationFn: (visibility: ProfileVisibility) => {
      if (!liveCurrentUserId) {
        throw new Error("Missing current user");
      }
      return updateLiveUserPreferences({ profileVisibility: visibility }, liveCurrentUserId);
    },
    onSuccess: (preferences) => {
      queryClient.setQueryData(preferencesQueryKey, preferences);
      queryClient.setQueryData<UserProfile | undefined>(queryKeys.profiles.currentUser, (previous) => previous
        ? { ...previous, profileVisibility: preferences.profileVisibility }
        : previous);
      setSettingsNotice("Profile visibility saved");
    },
    onError: () => {
      setSettingsNotice("Could not save profile visibility");
    },
  });

  const preferencesMutation = useMutation({
    mutationFn: (updates: Partial<LiveUserPreference>) => {
      if (!liveCurrentUserId) {
        throw new Error("Missing current user");
      }
      return updateLiveUserPreferences(updates, liveCurrentUserId);
    },
    onSuccess: (preferences) => {
      queryClient.setQueryData(preferencesQueryKey, preferences);
      setSettingsNotice("Settings saved");
    },
    onError: () => {
      setSettingsNotice("Could not save setting");
    },
  });

  function getEffectiveToggleValue(label: string, fallback = false) {
    const value = toggles[label] ?? fallback;
    return label === "Push Notifications" ? value && pushRegistration?.status === "registered" : value;
  }

  const handleToggle = async (label: string) => {
    if (pendingToggleLabels.has(label)) {
      return;
    }
    if (!liveCurrentUserId) {
      setSettingsNotice("Could not save setting");
      return;
    }

    const previousValue = getEffectiveToggleValue(label);
    const nextValue = !previousValue;
    const prefKey = NOTIFICATION_PREF_KEYS[label];
    setPendingToggleLabels((previous) => new Set(previous).add(label));
    setToggles((prev) => ({ ...prev, [label]: nextValue }));

    if (!prefKey) {
      setPendingToggleLabels((previous) => {
        const next = new Set(previous);
        next.delete(label);
        return next;
      });
      return;
    }

    const rollbackToggle = () => {
      setToggles((current) => ({ ...current, [label]: previousValue }));
    };

    if (label === "Push Notifications") {
      if (nextValue) {
        setSettingsNotice("Checking push notification permission...");
        const registration = await registerForPushNotifications(liveCurrentUserId, { registerDevice: isLiveMode });
        setPushRegistration(registration);
        if (registration.status !== "registered") {
          rollbackToggle();
          setSettingsNotice(registration.message);
          setPendingToggleLabels((previous) => {
            const next = new Set(previous);
            next.delete(label);
            return next;
          });
          return;
        }
        setSettingsNotice(`Push notifications enabled. ${getPushTokenPreview(registration.token)}`);
      } else {
        if (isLiveMode && pushRegistration?.token) {
          try {
            await removeLivePushDevice(pushRegistration.token);
          } catch {
            // Keep local preference responsive; backend cleanup can retry when push is enabled again.
          }
        }
        await clearStoredPushRegistration(liveCurrentUserId);
        setPushRegistration(null);
      }
    }

    if (isLiveMode) {
      preferencesMutation.mutate(
        { notifications: { [prefKey]: nextValue } },
        {
          onError: rollbackToggle,
          onSettled: () => {
            setPendingToggleLabels((previous) => {
              const next = new Set(previous);
              next.delete(label);
              return next;
            });
          },
        },
      );
      return;
    }

    void updateLocalUserPreferences({ notifications: { [prefKey]: nextValue } }, liveCurrentUserId).then((preferences) => {
      queryClient.setQueryData(preferencesQueryKey, preferences);
      setSettingsNotice("Settings saved");
    }).catch(() => {
      rollbackToggle();
      setSettingsNotice("Could not save setting");
    }).finally(() => {
      setPendingToggleLabels((previous) => {
        const next = new Set(previous);
        next.delete(label);
        return next;
      });
    });
  };

  const enableConnectedReviewMode = async () => {
    if (isConnectingReviewMode) {
      return;
    }

    setIsConnectingReviewMode(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      const hasValidSession = await validateStoredApiAuthToken();
      if (!hasValidSession) {
        setDataSourceMode("demo");
        setSettingsNotice("Sign in before using connected review mode");
        return;
      }

      setDataSourceMode("live");
      setSettingsNotice("Connected review mode enabled");
    } finally {
      setIsConnectingReviewMode(false);
    }
  };

  const settingsRoutes: Record<string, string> = {
    "Subscription": "subscription",
    "Verification": "verification",
    "Privacy & Safety": "safety",
    "Language": "language",
    "Location": "location",
    "Dating Preferences": "dating",
    "Help Center": "help",
    "Community Guidelines": "guidelines",
    "Privacy Policy": "privacy",
    "Terms of Service": "terms",
    "Delete Account": "delete-account",
  };

  function handleSettingsItemPress(label: string, type: "navigate" | "toggle" | "action") {
    if (isConfirmingAction) {
      return;
    }

    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    if (type === "toggle") {
      void handleToggle(label);
      return;
    }

    if (label === "Log Out") {
      setPendingConfirmAction({
        title: "Log out?",
        message: "You will return to the sign-in screen.",
        confirmLabel: "Log Out",
        destructive: false,
        onConfirm: () => {
          setIsConfirmingAction(true);
          void (async () => {
            if (isLiveMode && pushRegistration?.token) {
              await removeLivePushDevice(pushRegistration.token).catch(() => null);
            }
            await clearStoredPushRegistration(liveCurrentUserId).catch(() => null);
            await logoutLiveUser();
          })().finally(() => {
            setDataSourceMode("demo");
            queryClient.clear();
            router.replace("/auth");
            setIsConfirmingAction(false);
          });
        },
      });
      return;
    }

    const section = settingsRoutes[label];
    if (section) {
      router.push({ pathname: "/settings-detail", params: { section } } as never);
    }
  }

  if (isLiveMode && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="profile" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  const SECTIONS = [
    {
      title: "Theme",
      items: [] as never[],
      custom: true,
    },
    {
      title: "Account",
      items: [
        { label: "Subscription", subtitle: subscriptionSubtitle, icon: CreditCard, iconColor: colors.warning, type: "navigate" as const },
        { label: "Verification", subtitle: verificationSubtitle, icon: Shield, iconColor: colors.info, type: "navigate" as const },
        { label: "Privacy & Safety", subtitle: "Manage blocking & visibility", icon: Lock, iconColor: colors.accent, type: "navigate" as const },
      ],
    },
    {
      title: "Profile Visibility",
      items: [] as never[],
      custom: true,
    },
    {
      title: "Preferences",
      items: [
        { label: "Language", subtitle: preferenceSummary?.language ?? "English", icon: Languages, iconColor: "#8B7BAF", type: "navigate" as const },
        { label: "Location", subtitle: preferenceSummary?.city ?? currentUser.location ?? "Oslo, Norway", icon: MapPin, iconColor: colors.success, type: "navigate" as const },
        { label: "Dating Preferences", subtitle: `${preferenceSummary?.ageRange ?? "24-34"}, ${preferenceSummary?.distance ?? "Worldwide"}, ${preferenceSummary?.genderPreference ?? "Everyone"}, ${preferenceSummary?.intent ?? "Any"}`, icon: Heart, iconColor: colors.accent, type: "navigate" as const },
      ],
    },
    {
      title: "Notifications",
      items: [
        {
          label: "Push Notifications",
          subtitle: pushRegistration?.status === "registered" ? `Device ready: ${getPushTokenPreview(pushRegistration.token)}` : pushRegistration?.message ?? "Off until device permission is granted",
          icon: Bell,
          iconColor: colors.warning,
          type: "toggle" as const,
          value: false,
        },
        { label: "Email Notifications", icon: Bell, iconColor: colors.info, type: "toggle" as const, value: false },
        { label: "Message Sounds", icon: Bell, iconColor: colors.accent, type: "toggle" as const, value: true },
      ],
    },
    {
      title: "Display",
      items: [
        { label: "Show Online Status", icon: Eye, iconColor: colors.onlineGreen, type: "toggle" as const, value: true },
        { label: "Show Read Receipts", icon: Eye, iconColor: colors.mutedForeground, type: "toggle" as const, value: true },
      ],
    },
    {
      title: "Data & Access",
      items: [] as never[],
      custom: true,
    },
    {
      title: "Support",
      items: [
        { label: "Help Center", icon: HelpCircle, iconColor: colors.info, type: "navigate" as const },
        { label: "Community Guidelines", icon: FileText, iconColor: "#8B7BAF", type: "navigate" as const },
        { label: "Privacy Policy", icon: FileText, iconColor: colors.mutedForeground, type: "navigate" as const },
        { label: "Terms of Service", icon: FileText, iconColor: colors.mutedForeground, type: "navigate" as const },
      ],
    },
    {
      title: "",
      items: [
        { label: "Log Out", icon: LogOut, iconColor: colors.destructive, type: "action" as const, destructive: false },
        { label: "Delete Account", icon: Trash2, iconColor: colors.destructive, type: "action" as const, destructive: true },
      ],
    },
  ];

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen
        options={{
          title: "Settings",
          headerShown: true,
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.foreground,
          headerShadowVisible: false,
          headerTitleStyle: { fontWeight: "700" as const, fontSize: 17 },
          headerRight: () => isAdmin ? (
            <TouchableOpacity
              testID="settings-admin-dashboard-nav"
              accessibilityRole="button"
              accessibilityLabel="Open admin dashboard from settings header"
              style={[styles.headerAction, { backgroundColor: colors.secondary }]}
              activeOpacity={0.7}
              onPress={() => router.push("/admin-dashboard")}
            >
              <ShieldCheck size={15} color={colors.primary} />
              <Text style={[styles.headerActionText, { color: colors.foreground }]}>Dashboard</Text>
            </TouchableOpacity>
          ) : null,
        }}
      />

      <ScrollView showsVerticalScrollIndicator={false} style={styles.scrollFrame} contentContainerStyle={styles.scrollContent}>
        <View style={styles.versionHeader}>
          <AppBrandBadge />
          <Text style={[styles.version, { color: colors.mutedForeground }]}>Version 1.0.0</Text>
        </View>

        {settingsNotice && (
          <View style={[styles.globalSettingsNotice, { backgroundColor: colors.primary + "14", borderColor: colors.primary + "33" }]}>
            <Text style={[styles.settingsNoticeText, { color: colors.primary }]}>{settingsNotice}</Text>
          </View>
        )}

        {SECTIONS.map((section, sIdx) => (
          <View key={sIdx} style={styles.section}>
            {section.title ? (
              <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>{section.title}</Text>
            ) : null}

            {section.title === "Theme" || section.title === "Profile Visibility" || section.title === "Data & Access" ? (
              section.title === "Profile Visibility" ? (
                <View style={[styles.sectionCard, { backgroundColor: colors.card }]}>
                  <View style={styles.visibilityHeader}>
                    <View style={[styles.iconBox, { backgroundColor: colors.accent + "14" }]}>
                      <UserCircle size={17} color={colors.accent} />
                    </View>
                    <View style={styles.rowContent}>
                      <Text style={[styles.rowLabel, { color: colors.foreground }]}>Full Profile Visibility</Text>
                      <Text style={[styles.rowSubtitle, { color: colors.mutedForeground }]}>Control who sees your dating & culture info</Text>
                    </View>
                  </View>
                  <View style={styles.visibilityRow}>
                    {VISIBILITY_OPTIONS.map((opt) => {
                      const selected = profileVisibility === opt.value;
                      const disabled = selected || isSavingVisibility;
                      return (
                        <TouchableOpacity
                          key={opt.value}
                          accessibilityRole="radio"
                          accessibilityLabel={`Full profile visibility: ${opt.label}`}
                          accessibilityState={{ checked: selected, disabled, busy: isSavingVisibility }}
                          aria-checked={selected}
                          aria-disabled={disabled}
                          disabled={disabled}
                          style={[
                            styles.visibilityOption,
                            {
                              backgroundColor: selected ? colors.primary + "0D" : colors.secondary,
                              borderColor: selected ? colors.primary : "transparent",
                            },
                            disabled && !selected && { opacity: 0.55 },
                          ]}
                          activeOpacity={0.7}
                          onPress={() => {
                            if (disabled) {
                              return;
                            }
                            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                            const previousVisibility = profileVisibility;
                            setIsSavingVisibility(true);
                            setProfileVisibility(opt.value);
                            updateCurrentUserVisibility(opt.value);
                            const rollbackVisibility = () => {
                              setProfileVisibility(previousVisibility);
                              updateCurrentUserVisibility(previousVisibility);
                            };
                            if (dataSourceMode === "live") {
                              visibilityMutation.mutate(opt.value, {
                                onError: rollbackVisibility,
                                onSettled: () => setIsSavingVisibility(false),
                              });
                            } else {
                              void updateLocalUserPreferences({ profileVisibility: opt.value }, liveCurrentUserId).then((preferences) => {
                                queryClient.setQueryData(preferencesQueryKey, preferences);
                                setSettingsNotice("Profile visibility saved");
                              }).catch(() => {
                                rollbackVisibility();
                                setSettingsNotice("Could not save profile visibility");
                              }).finally(() => {
                                setIsSavingVisibility(false);
                              });
                            }
                          }}
                        >
                          <View style={[styles.visibilityIconWrap, { backgroundColor: selected ? colors.primary + "18" : colors.glassLight }]}>
                            <opt.icon size={18} color={selected ? colors.primary : colors.mutedForeground} />
                          </View>
                          <Text style={[styles.visibilityLabel, { color: selected ? colors.primary : colors.foreground }]}>{opt.label}</Text>
                          <Text style={[styles.visibilityDesc, { color: colors.mutedForeground }]} numberOfLines={2}>{opt.description}</Text>
                          {selected && (
                            <View style={[styles.themeActiveIndicator, { backgroundColor: colors.primary }]} />
                          )}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              ) : section.title === "Data & Access" ? (
                <View style={[styles.sectionCard, { backgroundColor: colors.card }]}> 
                  {isAdmin ? (
                    <>
                      <View style={styles.visibilityHeader}>
                        <View style={[styles.iconBox, { backgroundColor: (dataSourceMode === "live" ? colors.success : colors.warning) + "14" }]}>
                          <Database size={17} color={dataSourceMode === "live" ? colors.success : colors.warning} />
                        </View>
                        <View style={styles.rowContent}>
                          <Text style={[styles.rowLabel, { color: colors.foreground }]}>Review mode</Text>
                          <Text style={[styles.rowSubtitle, { color: colors.mutedForeground }]}>Current mode: {DATA_SOURCE_LABELS[dataSourceMode]}</Text>
                        </View>
                      </View>

                      <View style={styles.adminModeRow}>
                        <TouchableOpacity
                          testID="admin-mode-demo"
                          accessibilityRole="button"
                          accessibilityLabel="Use review data mode"
                          accessibilityState={{ selected: dataSourceMode === "demo", disabled: dataSourceMode === "demo" || isConnectingReviewMode, busy: isConnectingReviewMode }}
                          aria-selected={dataSourceMode === "demo"}
                          aria-disabled={dataSourceMode === "demo" || isConnectingReviewMode}
                          disabled={dataSourceMode === "demo" || isConnectingReviewMode}
                          style={[
                            styles.adminModeButton,
                            {
                              backgroundColor: dataSourceMode === "demo" ? colors.warning + "18" : colors.secondary,
                              borderColor: dataSourceMode === "demo" ? colors.warning : "transparent",
                            },
                            isConnectingReviewMode && { opacity: 0.55 },
                          ]}
                          activeOpacity={dataSourceMode === "demo" || isConnectingReviewMode ? 1 : 0.7}
                          onPress={() => {
                            if (dataSourceMode === "demo" || isConnectingReviewMode) {
                              return;
                            }
                            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                            setDataSourceMode("demo");
                            setSettingsNotice("Review data mode enabled");
                          }}
                        >
                          <Sparkles size={15} color={dataSourceMode === "demo" ? colors.warning : colors.mutedForeground} />
                          <Text style={[styles.adminModeLabel, { color: dataSourceMode === "demo" ? colors.warning : colors.foreground }]}>Review</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          testID="admin-mode-live"
                          accessibilityRole="button"
                          accessibilityLabel="Use connected review mode"
                          accessibilityState={{ selected: dataSourceMode === "live", disabled: dataSourceMode === "live" || isConnectingReviewMode, busy: isConnectingReviewMode }}
                          aria-selected={dataSourceMode === "live"}
                          aria-disabled={dataSourceMode === "live" || isConnectingReviewMode}
                          disabled={dataSourceMode === "live" || isConnectingReviewMode}
                          style={[
                            styles.adminModeButton,
                            {
                              backgroundColor: dataSourceMode === "live" ? colors.success + "18" : colors.secondary,
                              borderColor: dataSourceMode === "live" ? colors.success : "transparent",
                            },
                            isConnectingReviewMode && { opacity: 0.55 },
                          ]}
                          activeOpacity={dataSourceMode === "live" || isConnectingReviewMode ? 1 : 0.7}
                          onPress={() => {
                            if (dataSourceMode === "live" || isConnectingReviewMode) {
                              return;
                            }
                            void enableConnectedReviewMode();
                          }}
                        >
                          <ShieldCheck size={15} color={dataSourceMode === "live" ? colors.success : colors.mutedForeground} />
                          <Text style={[styles.adminModeLabel, { color: dataSourceMode === "live" ? colors.success : colors.foreground }]}>{isConnectingReviewMode ? "Checking..." : "Connected"}</Text>
                        </TouchableOpacity>
                      </View>

                      <TouchableOpacity
                        testID="settings-open-admin-dashboard"
                        accessibilityRole="button"
                        accessibilityLabel="Open full admin dashboard"
                        style={[styles.adminDashboardButton, { backgroundColor: colors.primary }]}
                          activeOpacity={0.7}
                          onPress={() => {
                            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                            router.push("/admin-dashboard");
                          }}
                      >
                        <ShieldCheck size={17} color={colors.primaryButtonText} />
                        <View style={styles.rowContent}>
                          <Text style={[styles.rowLabel, { color: colors.primaryButtonText }]}>Open admin dashboard</Text>
                          <Text style={[styles.adminDashboardSubtitle, { color: colors.primaryButtonText }]}>Review events, roles and launch readiness</Text>
                        </View>
                        <ChevronRight size={17} color={colors.primaryButtonText} />
                      </TouchableOpacity>

                      <View style={styles.adminShortcutGrid}>
                        <TouchableOpacity
                          testID="settings-open-admin-services"
                          accessibilityRole="button"
                          accessibilityLabel="Open admin services"
                          style={[styles.adminShortcutButton, { backgroundColor: colors.secondary, borderColor: colors.border }]}
                          activeOpacity={0.7}
                          onPress={() => {
                            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                            router.push("/admin/services");
                          }}
                        >
                          <Sparkles size={16} color={colors.primary} />
                          <Text style={[styles.adminShortcutText, { color: colors.foreground }]}>Services</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          testID="settings-open-admin-events"
                          accessibilityRole="button"
                          accessibilityLabel="Open admin events"
                          style={[styles.adminShortcutButton, { backgroundColor: colors.secondary, borderColor: colors.border }]}
                          activeOpacity={0.7}
                          onPress={() => {
                            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                            router.push("/admin/events");
                          }}
                        >
                          <Database size={16} color={colors.primary} />
                          <Text style={[styles.adminShortcutText, { color: colors.foreground }]}>Events</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          testID="settings-open-admin-users"
                          accessibilityRole="button"
                          accessibilityLabel="Open admin users"
                          style={[styles.adminShortcutButton, { backgroundColor: colors.secondary, borderColor: colors.border }]}
                          activeOpacity={0.7}
                          onPress={() => {
                            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                            router.push("/admin/users");
                          }}
                        >
                          <UserCog size={16} color={colors.primary} />
                          <Text style={[styles.adminShortcutText, { color: colors.foreground }]}>Users</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          testID="settings-open-admin-moderation"
                          accessibilityRole="button"
                          accessibilityLabel="Open admin moderation"
                          style={[styles.adminShortcutButton, { backgroundColor: colors.secondary, borderColor: colors.border }]}
                          activeOpacity={0.7}
                          onPress={() => {
                            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                            router.push("/admin/moderation");
                          }}
                        >
                          <Shield size={16} color={colors.primary} />
                          <Text style={[styles.adminShortcutText, { color: colors.foreground }]}>Moderation</Text>
                        </TouchableOpacity>
                      </View>

                      <TouchableOpacity
                        testID="admin-role-cycle"
                        accessibilityRole="button"
                        accessibilityLabel="Cycle admin role"
                        style={[styles.adminRoleButton, { backgroundColor: colors.secondary }]}
                        activeOpacity={0.7}
                          onPress={() => {
                            if (!isSuperAdmin) {
                              setSettingsNotice("Only a super admin can cycle admin roles");
                              return;
                            }
                            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                            cycleAdminRole();
                            setSettingsNotice("Admin role changed");
                          }}
                      >
                        <UserCog size={17} color={colors.primary} />
                        <View style={styles.rowContent}>
                          <Text style={[styles.rowLabel, { color: colors.foreground }]}>Access role: {ROLE_LABELS[role]}</Text>
                          <Text style={[styles.rowSubtitle, { color: colors.mutedForeground }]}>
                            {isSuperAdmin ? "Tap to cycle permissions for mobile admin planning" : "Only super admin can change roles"}
                          </Text>
                        </View>
                        <ChevronRight size={17} color={colors.mutedForeground} />
                      </TouchableOpacity>

                      <View style={styles.adminInsightsWrap}>
                        <View style={styles.adminInsightsHeader}>
                          <View style={[styles.iconBox, { backgroundColor: colors.primary + "14" }]}>
                            <ShieldCheck size={17} color={colors.primary} />
                          </View>
                          <View style={styles.rowContent}>
                            <Text style={[styles.rowLabel, { color: colors.foreground }]}>Admin readiness snapshot</Text>
                            <Text style={[styles.rowSubtitle, { color: colors.mutedForeground }]}>Track which profiles still need real or completed data</Text>
                          </View>
                        </View>

                        <View style={styles.healthStatsRow}>
                          <View style={[styles.healthStatCard, { backgroundColor: colors.secondary }]}>
                            <Text style={[styles.healthStatValue, { color: colors.foreground }]}>{currentUserHealth.completionScore}%</Text>
                            <Text style={[styles.healthStatLabel, { color: colors.mutedForeground }]}>Your profile ready</Text>
                          </View>
                          <View style={[styles.healthStatCard, { backgroundColor: colors.secondary }]}>
                            <Text style={[styles.healthStatValue, { color: colors.foreground }]}>{profilesWithIssues.length}</Text>
                            <Text style={[styles.healthStatLabel, { color: colors.mutedForeground }]}>Profiles to review</Text>
                          </View>
                          <View style={[styles.healthStatCard, { backgroundColor: colors.secondary }]}>
                            <Text style={[styles.healthStatValue, { color: colors.foreground }]}>{totalOpenIssues}</Text>
                            <Text style={[styles.healthStatLabel, { color: colors.mutedForeground }]}>Open data gaps</Text>
                          </View>
                        </View>

                        {profilesWithIssues.slice(0, 3).map(({ profile, report }) => (
                          <View key={profile.id} style={[styles.reviewCard, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                            <View style={styles.reviewCardTop}>
                              <Text style={[styles.reviewName, { color: colors.foreground }]}>{profile.name}</Text>
                              <Text style={[styles.reviewScore, { color: colors.accent }]}>{report.completionScore}%</Text>
                            </View>
                            <Text style={[styles.reviewMeta, { color: colors.mutedForeground }]}>Needs review before admin launch - {report.issues.length} issue{report.issues.length === 1 ? "" : "s"}</Text>
                            <View style={styles.reviewChipsRow}>
                              {report.issues.slice(0, 2).map((issue) => (
                                <View key={issue.key} style={[styles.reviewChip, { backgroundColor: issue.severity === "warning" ? colors.warning + "18" : colors.info + "18" }]}>
                                  <Text style={[styles.reviewChipText, { color: issue.severity === "warning" ? colors.warning : colors.info }]}>{issue.label}</Text>
                                </View>
                              ))}
                            </View>
                          </View>
                        ))}
                      </View>
                    </>
                  ) : (
                    <View style={styles.adminLockedWrap}>
                      <View style={styles.adminLockedHeader}>
                        <Lock size={17} color={colors.mutedForeground} />
                        <Text style={[styles.rowSubtitle, { color: colors.mutedForeground }]}>Admin-only panel. Ask a super admin for access.</Text>
                      </View>
                      {canEnableAdminPreview ? (
                        <TouchableOpacity
                          testID="settings-admin-preview-unlock"
                          accessibilityRole="button"
                          accessibilityLabel="Unlock admin tools"
                          style={[styles.adminPreviewButton, { backgroundColor: colors.primary }]}
                          activeOpacity={0.75}
                          onPress={() => {
                            setRole("super_admin");
                            setDataSourceMode("demo");
                            setSettingsNotice("Admin tools unlocked for this session");
                          }}
                        >
                          <ShieldCheck size={15} color={colors.primaryButtonText} />
                          <Text style={[styles.adminPreviewButtonText, { color: colors.primaryButtonText }]}>Unlock admin tools</Text>
                        </TouchableOpacity>
                      ) : null}
                      {canEnableAdminPreview ? (
                        <Text style={[styles.adminPreviewNote, { color: colors.mutedForeground }]}>Admin access is restricted and must be assigned by a super admin.</Text>
                      ) : null}
                    </View>
                  )}
                </View>
              ) :
              <View style={[styles.sectionCard, { backgroundColor: colors.card }]}>
                <View style={styles.themeRow}>
                  {THEME_OPTIONS.map((theme) => {
                    const selected = themeName === theme.value;
                    return (
                      <TouchableOpacity
                        key={theme.value}
                        accessibilityRole="radio"
                        accessibilityLabel={`Theme: ${theme.label}`}
                        accessibilityState={{ checked: selected, disabled: selected }}
                        aria-checked={selected}
                        aria-disabled={selected}
                        disabled={selected}
                        style={[
                          styles.themeOption,
                          {
                            backgroundColor: selected ? colors.primary + "0D" : colors.secondary,
                            borderColor: selected ? colors.primary : "transparent",
                          },
                        ]}
                        activeOpacity={0.7}
                        onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); setTheme(theme.value); }}
                      >
                        <View style={[styles.themeIconWrap, { backgroundColor: selected ? colors.primary + "18" : colors.glassLight }]}>
                          <theme.icon size={20} color={selected ? colors.primary : colors.mutedForeground} />
                        </View>
                        <Text style={[styles.themeLabel, { color: selected ? colors.primary : colors.foreground }]}>{theme.label}</Text>
                        <Text style={[styles.themeDesc, { color: colors.mutedForeground }]}>{theme.description}</Text>
                        {selected && (
                          <View style={[styles.themeActiveIndicator, { backgroundColor: colors.primary }]} />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            ) : (
              <View style={[styles.sectionCard, { backgroundColor: colors.card }]}>
                {section.items.map((item, iIdx) => (
                  <TouchableOpacity
                    key={item.label}
                    testID={`settings-row-${item.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                    accessibilityRole={item.type === "toggle" ? "switch" : "button"}
                    accessibilityLabel={item.label}
                    accessibilityState={item.type === "toggle" ? { checked: getEffectiveToggleValue(item.label, "value" in item ? item.value : false), disabled: pendingToggleLabels.has(item.label) } : undefined}
                    aria-checked={item.type === "toggle" ? getEffectiveToggleValue(item.label, "value" in item ? item.value : false) : undefined}
                    aria-disabled={item.type === "toggle" ? pendingToggleLabels.has(item.label) : undefined}
                    disabled={item.type === "toggle" ? pendingToggleLabels.has(item.label) : false}
                    style={[styles.row, iIdx < section.items.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }, item.type === "toggle" && pendingToggleLabels.has(item.label) && { opacity: 0.55 }]}
                    activeOpacity={item.type === "toggle" ? 1 : 0.6}
                    onPress={() => {
                      handleSettingsItemPress(item.label, item.type);
                    }}
                  >
                    <View style={[styles.iconBox, { backgroundColor: item.iconColor + "14" }]}>
                      <item.icon size={17} color={item.iconColor} />
                    </View>
                    <View style={styles.rowContent}>
                      <Text style={[styles.rowLabel, { color: colors.foreground }, 'destructive' in item && item.destructive && { color: colors.destructive }]}>{item.label}</Text>
                      {'subtitle' in item && item.subtitle && (
                        <Text style={[styles.rowSubtitle, { color: colors.mutedForeground }]}>{item.subtitle}</Text>
                      )}
                    </View>
                    {item.type === "toggle" ? (
                      <View
                        style={[
                          styles.toggleTrack,
                          { backgroundColor: getEffectiveToggleValue(item.label, "value" in item ? item.value : false) ? colors.accent : colors.border },
                        ]}
                      >
                        <View style={[styles.toggleThumb, getEffectiveToggleValue(item.label, "value" in item ? item.value : false) && styles.toggleThumbOn]} />
                      </View>
                    ) : item.type === "navigate" ? (
                      <ChevronRight size={17} color={colors.mutedForeground} />
                    ) : null}
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        ))}

        <View style={styles.footer}>
          <Text style={[styles.footerText, { color: colors.mutedForeground }]}>Made for the Kurdish community</Text>
        </View>
      </ScrollView>

      <Modal
        visible={Boolean(pendingConfirmAction)}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isConfirmingAction) {
            setPendingConfirmAction(null);
          }
        }}
      >
        <View style={styles.confirmBackdrop}>
          <View testID="settings-confirm-dialog" style={[styles.confirmCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={[styles.confirmIconWrap, { backgroundColor: (pendingConfirmAction?.destructive ? colors.destructive : colors.primary) + "14" }]}>
              {pendingConfirmAction?.destructive ? (
                <Trash2 size={22} color={colors.destructive} />
              ) : (
                <LogOut size={22} color={colors.primary} />
              )}
            </View>
            <Text style={[styles.confirmTitle, { color: colors.foreground }]}>{pendingConfirmAction?.title}</Text>
            <Text style={[styles.confirmMessage, { color: colors.mutedForeground }]}>{pendingConfirmAction?.message}</Text>
            <View style={styles.confirmActions}>
              <TouchableOpacity
                testID="settings-confirm-cancel"
                accessibilityRole="button"
                accessibilityLabel="Cancel account action"
                style={[styles.confirmCancelButton, { backgroundColor: colors.secondary }, isConfirmingAction && { opacity: 0.55 }]}
                activeOpacity={0.75}
                accessibilityState={{ disabled: isConfirmingAction, busy: isConfirmingAction }}
                aria-disabled={isConfirmingAction}
                disabled={isConfirmingAction}
                onPress={() => setPendingConfirmAction(null)}
              >
                <Text style={[styles.confirmCancelText, { color: colors.foreground }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="settings-confirm-action"
                accessibilityRole="button"
                accessibilityLabel={pendingConfirmAction?.confirmLabel ?? "Confirm account action"}
                style={[styles.confirmPrimaryButton, { backgroundColor: pendingConfirmAction?.destructive ? colors.destructive : colors.primary }, isConfirmingAction && { opacity: 0.72 }]}
                activeOpacity={0.75}
                accessibilityState={{ disabled: isConfirmingAction, busy: isConfirmingAction }}
                aria-disabled={isConfirmingAction}
                disabled={isConfirmingAction}
                onPress={() => {
                  if (isConfirmingAction) {
                    return;
                  }
                  const action = pendingConfirmAction;
                  action?.onConfirm();
                  if (action?.confirmLabel !== "Log Out") {
                    setPendingConfirmAction(null);
                  }
                }}
              >
                <Text style={[styles.confirmPrimaryText, { color: colors.primaryButtonText }]}>{isConfirmingAction ? "Working..." : pendingConfirmAction?.confirmLabel}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scrollFrame: { marginBottom: 70 },
  scrollContent: { paddingBottom: 136 },
  versionHeader: { alignItems: "center", paddingVertical: 12 },
  globalSettingsNotice: { marginHorizontal: 16, marginBottom: 14, borderRadius: 16, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10 },
  headerAction: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 7 },
  headerActionText: { fontSize: 12, fontWeight: "700" as const },
  version: { fontSize: 12, marginTop: 3 },
  section: { marginBottom: 14 },
  sectionTitle: { fontSize: 12, fontWeight: "600" as const, textTransform: "uppercase" as const, letterSpacing: 1, paddingHorizontal: 20, marginBottom: 6 },
  sectionCard: { marginHorizontal: 16, borderRadius: 18, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12 },
  iconBox: { width: 34, height: 34, borderRadius: 10, justifyContent: "center", alignItems: "center", marginRight: 12 },
  rowContent: { flex: 1 },
  rowLabel: { fontSize: 15, fontWeight: "600" as const },
  rowSubtitle: { fontSize: 12, marginTop: 1 },
  toggleTrack: { width: 44, height: 26, borderRadius: 13, padding: 3 },
  toggleThumb: { width: 20, height: 20, borderRadius: 10, backgroundColor: "#FFFFFF" },
  toggleThumbOn: { transform: [{ translateX: 18 }] },
  footer: { alignItems: "center", paddingVertical: 16 },
  footerText: { fontSize: 12 },
  confirmBackdrop: {
    flex: 1,
    backgroundColor: "rgba(31, 22, 34, 0.42)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 22,
  },
  confirmCard: {
    width: "100%",
    maxWidth: 360,
    borderRadius: 22,
    borderWidth: 1,
    padding: 18,
    alignItems: "center",
  },
  confirmIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
  },
  confirmTitle: { fontSize: 18, fontWeight: "900" as const, textAlign: "center" as const },
  confirmMessage: { fontSize: 13, lineHeight: 19, textAlign: "center" as const, marginTop: 6 },
  confirmActions: { flexDirection: "row", gap: 10, alignSelf: "stretch", marginTop: 18 },
  confirmCancelButton: { flex: 1, minHeight: 46, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  confirmPrimaryButton: { flex: 1, minHeight: 46, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  confirmCancelText: { fontSize: 14, fontWeight: "900" as const },
  confirmPrimaryText: { fontSize: 14, fontWeight: "900" as const },
  themeRow: { flexDirection: "row", padding: 12, gap: 10 },
  themeOption: {
    flex: 1,
    borderRadius: 18,
    padding: 14,
    alignItems: "center",
    borderWidth: 1.5,
    position: "relative",
    overflow: "hidden",
  },
  themeIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 8,
  },
  themeLabel: { fontSize: 14, fontWeight: "700" as const, marginBottom: 2 },
  themeDesc: { fontSize: 11 },
  themeActiveIndicator: {
    position: "absolute",
    bottom: 0,
    left: "25%",
    right: "25%",
    height: 3,
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
  },
  visibilityHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 6,
  },
  visibilityRow: { flexDirection: "row", padding: 12, gap: 8 },
  visibilityOption: {
    flex: 1,
    borderRadius: 16,
    padding: 12,
    alignItems: "center",
    borderWidth: 1.5,
    position: "relative" as const,
    overflow: "hidden" as const,
  },
  visibilityIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: "center" as const,
    alignItems: "center" as const,
    marginBottom: 6,
  },
  visibilityLabel: { fontSize: 13, fontWeight: "700" as const, marginBottom: 2, textAlign: "center" as const },
  visibilityDesc: { fontSize: 10, textAlign: "center" as const, lineHeight: 14 },
  adminModeRow: { flexDirection: "row", paddingHorizontal: 12, paddingBottom: 10, gap: 8 },
  adminModeButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 14,
    paddingVertical: 10,
    borderWidth: 1.3,
  },
  adminModeLabel: { fontSize: 13, fontWeight: "700" as const },
  adminDashboardButton: {
    marginHorizontal: 12,
    marginBottom: 10,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  adminDashboardSubtitle: { fontSize: 12, lineHeight: 17, opacity: 0.84 },
  adminShortcutGrid: {
    flexDirection: "row",
    gap: 8,
    marginHorizontal: 12,
    marginBottom: 10,
  },
  adminShortcutButton: {
    flex: 1,
    minHeight: 56,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  adminShortcutText: { fontSize: 11, fontWeight: "900" as const },
  adminRoleButton: {
    marginHorizontal: 12,
    marginBottom: 12,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  settingsNotice: {
    marginHorizontal: 12,
    marginBottom: 12,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  settingsNoticeText: { fontSize: 12, fontWeight: "800" as const },
  adminLockedWrap: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 9,
  },
  adminLockedHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  adminPreviewButton: { minHeight: 44, borderRadius: 22, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  adminPreviewButtonText: { fontSize: 12, fontWeight: "900" as const },
  adminPreviewNote: { fontSize: 11, lineHeight: 16, textAlign: "center" as const },
  adminInsightsWrap: {
    paddingHorizontal: 12,
    paddingBottom: 12,
    gap: 10,
  },
  adminInsightsHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingTop: 2,
  },
  healthStatsRow: {
    flexDirection: "row",
    gap: 8,
  },
  healthStatCard: {
    flex: 1,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 10,
  },
  healthStatValue: {
    fontSize: 18,
    fontWeight: "800" as const,
  },
  healthStatLabel: {
    fontSize: 11,
    marginTop: 3,
    lineHeight: 14,
  },
  reviewCard: {
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderWidth: 1,
  },
  reviewCardTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  reviewName: {
    flex: 1,
    fontSize: 14,
    fontWeight: "700" as const,
  },
  reviewScore: {
    fontSize: 13,
    fontWeight: "800" as const,
  },
  reviewMeta: {
    fontSize: 11,
    marginTop: 4,
  },
  reviewChipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 8,
  },
  reviewChip: {
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  reviewChipText: {
    fontSize: 10,
    fontWeight: "700" as const,
  },
});
