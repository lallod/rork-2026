import React, { useEffect, useMemo, useRef, useState } from "react";
import { View, StyleSheet, ScrollView, Modal } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";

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
  Download,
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
} from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { getAppLanguageDefinition, normalizeAppLanguage } from "@/lib/i18n";
import { ThemeName } from "@/constants/colors";
import type { ProfileVisibility, UserProfile } from "@/types/domain";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import AppBrandBadge from "@/components/AppBrandBadge";
import HeaderBackButton from "@/components/HeaderBackButton";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { queryKeys } from "@/lib/api/queryKeys";
import { useSettingsAccount, type SettingsAccount } from "@/lib/settings/useSettingsAccount";
import { fetchLiveUserPreferences, updateLiveUserPreferences, type LiveUserPreference } from "@/lib/api/settings";
import { fetchLiveMembership } from "@/lib/api/membership";
import { hasActivePaidMembership } from "@/lib/social/datingLimits";
import { toLiveUserId } from "@/lib/api/userIds";
import {
  clearStoredPushRegistration,
  fetchStoredPushRegistration,
  getPushTokenPreview,
  registerForPushNotifications,
  unregisterForPushNotifications,
  unresolvedPushRegistration,
  type PushRegistrationState,
} from "@/lib/notifications/pushNotifications";
import { logoutLiveUser } from "@/lib/api/auth";

const THEME_OPTIONS: { label: string; value: ThemeName; icon: typeof Sun; description: string }[] = [
  { label: "KurdLove", value: "kurdlove", icon: Sun, description: "Kurdish red, green, and sun" },
  { label: "KurdLove Night", value: "midnight", icon: Moon, description: "Forest night with flag accents" },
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

function getSettingsRowTestId(label: string) {
  if (label === "Trust & Verification") {
    return "settings-row-verification";
  }

  return `settings-row-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
}

export default function SettingsScreen() {
  const { colors, themeName, setTheme } = useTheme();
  const { t } = useLanguage();
  const { dataSourceMode } = useAppAccess();
  const { currentUser, updateCurrentUserVisibility, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const queryClient = useQueryClient();
  const [profileVisibility, setProfileVisibility] = useState<ProfileVisibility>(currentUser.profileVisibility);
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const settingsAccount = useSettingsAccount(liveCurrentUserId, dataSourceMode);
  const preferencesQueryKey = useMemo(() => queryKeys.settings.preferences(liveCurrentUserId, dataSourceMode), [dataSourceMode, liveCurrentUserId]);
  const membershipQueryKey = useMemo(() => queryKeys.membership.current(liveCurrentUserId, dataSourceMode), [dataSourceMode, liveCurrentUserId]);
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
  const logoutPending = useRef(false);
  const [pendingToggleLabels, setPendingToggleLabels] = useState<Set<string>>(() => new Set());
  const [isSavingVisibility, setIsSavingVisibility] = useState(false);
  const [pushRegistration, setPushRegistration] = useState<PushRegistrationState | null>(null);

  useEffect(() => {
    setSettingsNotice(null);
    setPendingConfirmAction(null);
    setIsConfirmingAction(false);
    logoutPending.current = false;
    setPendingToggleLabels(new Set());
    setToggles({
      "Push Notifications": false, "Email Notifications": false, "Message Sounds": true,
      "Show Online Status": true, "Show Read Receipts": true,
    });
  }, [settingsAccount]);

  useEffect(() => {
    setPushRegistration(null);
    setProfileVisibility(currentUser.profileVisibility);
  }, [currentUser.profileVisibility]);

  useEffect(() => {
    if (!liveCurrentUserId) {
      setPushRegistration(null);
      return;
    }

    let cancelled = false;
    setPushRegistration(null);
    void fetchStoredPushRegistration(liveCurrentUserId, { registerDevice: isLiveMode }).then((registration) => {
      if (!cancelled) {
        setPushRegistration(registration);
      }
    }).catch(() => { if (!cancelled) setPushRegistration(unresolvedPushRegistration()); });
    return () => {
      cancelled = true;
    };
  }, [liveCurrentUserId, isLiveMode]);

  const preferencesQuery = useQuery({
    queryKey: preferencesQueryKey,
    queryFn: () => fetchLiveUserPreferences(liveCurrentUserId),
    enabled: !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 10_000,
    refetchOnMount: "always",
  });
  const preferenceSummary = preferencesQuery.data;
  const membershipQuery = useQuery({
    queryKey: membershipQueryKey,
    queryFn: () => fetchLiveMembership(liveCurrentUserId),
    enabled: !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 10_000,
    refetchOnMount: "always",
  });
  const membership = membershipQuery.data;
  const hasActiveMembership = hasActivePaidMembership(membership);
  const canSelectPremiumVisibility = !isLiveMode || hasActiveMembership;
  const subscriptionSubtitle = membershipQuery.isLoading
    ? "Checking status..."
    : hasActiveMembership
      ? `${membership?.plan === "gold" ? "Gold" : "Premium"} Active`
      : "Free plan";
  const verificationSubtitle = currentUser.verified ? "Verified trust signal active" : "Selfie review and trust signals";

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
      if (visibility === "premium" && !canSelectPremiumVisibility) {
        throw new Error("Premium visibility requires an active paid membership.");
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
    mutationFn: ({ updates, account }: { updates: Partial<LiveUserPreference>; account: SettingsAccount; label: string; previousValue: boolean }) => {
      if (!account.userId || !account.isCurrent()) {
        throw new Error("Missing current user");
      }
      return updateLiveUserPreferences(updates, account.userId);
    },
    onSuccess: (preferences, { account }) => {
      if (!account.isCurrent()) return;
      queryClient.setQueryData(preferencesQueryKey, preferences);
      setSettingsNotice("Settings saved");
    },
    onError: (_error, { account, label, previousValue }) => {
      if (!account.isCurrent()) return;
      setToggles((current) => ({ ...current, [label]: previousValue }));
      setSettingsNotice("Could not save setting");
    },
    onSettled: (_data, _error, { account, label }) => {
      if (!account.isCurrent()) return;
      setPendingToggleLabels((previous) => { const next = new Set(previous); next.delete(label); return next; });
    },
  });

  function getEffectiveToggleValue(label: string, fallback = false) {
    const value = toggles[label] ?? fallback;
    return label === "Push Notifications" ? value && pushRegistration?.status === "registered" : value;
  }

  const handleToggle = async (label: string) => {
    const account = settingsAccount;
    if (!account.isCurrent()) return;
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
      if (!account.isCurrent()) return;
      setToggles((current) => ({ ...current, [label]: previousValue }));
    };

    try {
      if (label === "Push Notifications") {
        if (nextValue) {
          setSettingsNotice("Checking push notification permission...");
          const registration = await registerForPushNotifications(liveCurrentUserId, { registerDevice: isLiveMode });
          if (!account.isCurrent()) return;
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
          await unregisterForPushNotifications(account.userId, { registerDevice: isLiveMode });
          if (!account.isCurrent()) return;
          await clearStoredPushRegistration(liveCurrentUserId, { registerDevice: isLiveMode });
          if (!account.isCurrent()) return;
          setPushRegistration(null);
        }
      }
      if (!account.isCurrent()) return;
      preferencesMutation.mutate({ updates: { notifications: { [prefKey]: nextValue } }, account, label, previousValue });
    } catch {
      if (!account.isCurrent()) return;
      rollbackToggle();
      setSettingsNotice("Could not update notification setting");
      setPendingToggleLabels((previous) => { const next = new Set(previous); next.delete(label); return next; });
    }
  };

  const settingsRoutes: Record<string, string> = {
    "Subscription": "subscription",
    "Trust & Verification": "verification",
    "Verification": "verification",
    "Privacy & Safety": "safety",
    "Data & Access": "data",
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
          if (!settingsAccount.isCurrent() || logoutPending.current) return;
          logoutPending.current = true;
          setIsConfirmingAction(true);
          void (async () => {
            if (!isLiveMode) {
              queryClient.clear();
              router.replace("/auth");
              return;
            }
            await unregisterForPushNotifications(liveCurrentUserId, { registerDevice: isLiveMode }).catch(() => null);
            if (!settingsAccount.isCurrent()) return;
            await clearStoredPushRegistration(liveCurrentUserId, { registerDevice: isLiveMode }).catch(() => null);
            if (!settingsAccount.isCurrent()) return;
            const signedOut = await logoutLiveUser(liveCurrentUserId, settingsAccount.isCurrent);
            if (signedOut && settingsAccount.isCurrent()) router.replace("/auth");
          })().catch(() => {
            if (settingsAccount.isCurrent()) setSettingsNotice("Could not sign out. Please try again.");
          }).finally(() => {
            if (!settingsAccount.isCurrent()) return;
            logoutPending.current = false;
            setIsConfirmingAction(false);
          });
        },
      });
      return;
    }

    const section = settingsRoutes[label];
    if (section) {
      router.push({ pathname: "/settings-detail", params: { section } } as never);
      return;
    }

    if (label === "Safety Center") {
      router.push("/safety");
    }
  }

  if (isLiveMode && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="profile" isError={isCurrentUserError} errorMessage={errorMessage} showBottomNav={false} />;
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
        { label: "Trust & Verification", subtitle: verificationSubtitle, icon: Shield, iconColor: colors.info, type: "navigate" as const },
        { label: "Privacy & Safety", subtitle: "Manage blocking & visibility", icon: Lock, iconColor: colors.accent, type: "navigate" as const },
        { label: "Data & Access", subtitle: "Download your data", icon: Download, iconColor: colors.info, type: "navigate" as const },
        { label: "Safety Center", subtitle: "Reporting, blocking and safe dating guidance", icon: HelpCircle, iconColor: colors.destructive, type: "navigate" as const },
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
        { label: "Language", subtitle: getAppLanguageDefinition(normalizeAppLanguage(preferenceSummary?.language)).label, icon: Languages, iconColor: colors.info, type: "navigate" as const },
        { label: "Location", subtitle: preferenceSummary?.city || currentUser.location || "Not set", icon: MapPin, iconColor: colors.success, type: "navigate" as const },
        { label: "Dating Preferences", subtitle: `${preferenceSummary?.ageRange ?? "24-34"}, ${t(preferenceSummary?.distance ?? "80 km")}, ${t(preferenceSummary?.genderPreference ?? "Women")}, ${t(preferenceSummary?.intent ?? "Any")}`, icon: Heart, iconColor: colors.accent, type: "navigate" as const },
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
      title: "Support",
      items: [
        { label: "Help Center", icon: HelpCircle, iconColor: colors.info, type: "navigate" as const },
        { label: "Community Guidelines", icon: FileText, iconColor: colors.info, type: "navigate" as const },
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
          headerLeft: () => <HeaderBackButton fallback="/profile" />,
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.foreground,
          headerShadowVisible: false,
          headerTitleStyle: { fontWeight: "700" as const, fontSize: 17 },
        }}
      />

      <ScrollView showsVerticalScrollIndicator={false} style={styles.scrollFrame} contentContainerStyle={styles.scrollContent}>
        <View style={styles.versionHeader}>
          <AppBrandBadge />
          <Text style={[styles.version, { color: colors.mutedForeground }]}>Version 1.0.0</Text>
        </View>

        {settingsNotice && (
          <View style={[styles.globalSettingsNotice, { backgroundColor: colors.primary + "14", borderColor: colors.primary + "33" }]}>
            <Text style={[styles.settingsNoticeText, { color: colors.primary }]} numberOfLines={2}>{settingsNotice}</Text>
          </View>
        )}

        {SECTIONS.map((section, sIdx) => (
          <View key={sIdx} style={styles.section}>
            {section.title ? (
              <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>{section.title}</Text>
            ) : null}

            {section.title === "Theme" || section.title === "Profile Visibility" ? (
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
                      const premiumUnavailable = opt.value === "premium" && !canSelectPremiumVisibility;
                      const disabled = selected || isSavingVisibility || premiumUnavailable;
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
                            visibilityMutation.mutate(opt.value, {
                              onError: rollbackVisibility,
                              onSettled: () => setIsSavingVisibility(false),
                            });
                          }}
                        >
                          <View style={[styles.visibilityIconWrap, { backgroundColor: selected ? colors.primary + "18" : colors.glassLight }]}>
                            <opt.icon size={18} color={selected ? colors.primary : colors.mutedForeground} />
                          </View>
                          <Text style={[styles.visibilityLabel, { color: selected ? colors.primary : colors.foreground }]}>{opt.label}</Text>
                          <Text style={[styles.visibilityDesc, { color: colors.mutedForeground }]} numberOfLines={2}>
                            {premiumUnavailable ? "Requires an active paid membership" : opt.description}
                          </Text>
                          {selected && (
                            <View style={[styles.themeActiveIndicator, { backgroundColor: colors.primary }]} />
                          )}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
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
                    testID={getSettingsRowTestId(item.label)}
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
                        testID="settings-toggle-track"
                        style={[
                          styles.toggleTrack,
                          { backgroundColor: getEffectiveToggleValue(item.label, "value" in item ? item.value : false) ? colors.accent : colors.border },
                        ]}
                      >
                        <View testID="settings-toggle-thumb" style={[styles.toggleThumb, getEffectiveToggleValue(item.label, "value" in item ? item.value : false) && styles.toggleThumbOn]} />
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
  scrollFrame: { flex: 1 },
  scrollContent: { paddingBottom: 40 },
  versionHeader: { alignItems: "center", paddingVertical: 12 },
  globalSettingsNotice: { marginHorizontal: 16, marginBottom: 14, borderRadius: 8, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10 },
  headerAction: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7, minHeight: 44 },
  headerActionText: { fontSize: 12, fontWeight: "700" as const },
  version: { fontSize: 12, marginTop: 3 },
  section: { marginBottom: 14 },
  sectionTitle: { fontSize: 12, fontWeight: "600" as const, textTransform: "uppercase" as const, letterSpacing: 0, paddingHorizontal: 16, marginBottom: 6 },
  sectionCard: { marginHorizontal: 16, borderRadius: 8, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12 },
  iconBox: { width: 34, height: 34, borderRadius: 8, justifyContent: "center", alignItems: "center", marginRight: 12 },
  rowContent: { flex: 1 },
  rowLabel: { fontSize: 15, fontWeight: "600" as const },
  rowSubtitle: { fontSize: 12, marginTop: 1 },
  toggleTrack: { width: 44, height: 26, flexShrink: 0, borderRadius: 13, padding: 3 },
  toggleThumb: { width: 20, height: 20, alignSelf: "flex-start", borderRadius: 10, backgroundColor: "#FFFFFF" },
  toggleThumbOn: { alignSelf: "flex-end" },
  footer: { alignItems: "center", paddingVertical: 16 },
  footerText: { fontSize: 12 },
  confirmBackdrop: {
    flex: 1,
    backgroundColor: "rgba(16, 23, 19, 0.46)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 22,
  },
  confirmCard: {
    width: "100%",
    maxWidth: 360,
    borderRadius: 12,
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
  confirmCancelButton: { flex: 1, minHeight: 46, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  confirmPrimaryButton: { flex: 1, minHeight: 46, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  confirmCancelText: { fontSize: 14, fontWeight: "900" as const },
  confirmPrimaryText: { fontSize: 14, fontWeight: "900" as const },
  themeRow: { flexDirection: "row", padding: 12, gap: 10 },
  themeOption: {
    flex: 1,
    borderRadius: 8,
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
    borderRadius: 8,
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
    borderRadius: 8,
    paddingVertical: 14,
    minHeight: 44,
    borderWidth: 1.3,
  },
  adminModeLabel: { fontSize: 13, fontWeight: "700" as const },
  adminDashboardButton: {
    marginHorizontal: 12,
    marginBottom: 10,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 14,
    minHeight: 44,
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
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  adminShortcutText: { fontSize: 11, fontWeight: "900" as const },
  adminRoleButton: {
    marginHorizontal: 12,
    marginBottom: 12,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  settingsNotice: {
    marginHorizontal: 12,
    marginBottom: 12,
    borderRadius: 8,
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
  adminPreviewButton: { minHeight: 44, borderRadius: 8, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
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
    borderRadius: 8,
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
    borderRadius: 8,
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
