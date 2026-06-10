import React, { useEffect, useMemo, useState } from "react";
import { Alert, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCircle2, CreditCard, Database, Eye, FileText, Heart, HelpCircle, Languages, Lock, MapPin, Shield, Trash2, UserX } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import AppBottomNav from "@/components/AppBottomNav";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { deleteLiveAccount } from "@/lib/api/auth";
import { fetchLiveUserPreferences, updateLiveUserPreferences, type LiveUserPreference } from "@/lib/api/settings";
import { fetchLiveMembership, type LiveMembership } from "@/lib/api/membership";
import { removeLivePushDevice } from "@/lib/api/push";
import { createLiveReport } from "@/lib/api/reports";
import { getApiBaseUrl } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { fetchLiveFeedPost, type LiveFeedPost } from "@/lib/api/social";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { fetchLocalFeedPost } from "@/lib/feed/localFeed";
import { fetchLocalHiddenPostIds, unhideLocalFeedPost } from "@/lib/feed/localHiddenPosts";
import { fetchLocalMembership } from "@/lib/membership/localMembership";
import { fetchLocalUserPreferences, updateLocalUserPreferences } from "@/lib/settings/localPreferences";
import {
  clearStoredPushRegistration,
  fetchStoredPushRegistration,
  getPushTokenPreview,
  registerForPushNotifications,
  sendLocalPushTest,
  type PushRegistrationState,
} from "@/lib/notifications/pushNotifications";
import { firstParam } from "@/lib/routing/params";
import { mockPosts, type Post } from "@/mocks/posts";
import type { UserProfile } from "@/mocks/users";
import { mockModerationQueue, type ModerationItem } from "@/mocks/moderation";
import { dedupeLocalModerationItems, fetchLocalModerationItemsForWrite, saveLocalModerationItems } from "@/lib/moderation/localModeration";

type DetailConfig = {
  title: string;
  subtitle: string;
  icon: typeof CreditCard;
  sections: { title: string; body: string; actionLabel?: string }[];
};

type HiddenPostSummary = {
  id: string;
  author: string;
  snippet: string;
  timeAgo?: string;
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
      { title: "Blocking and reports", body: "Reports and account safety actions are sent to moderation so admins can review open cases.", actionLabel: "Open Blocked Users" },
      { title: "Safety hub", body: "Review safety guidance, privacy controls, reporting expectations, and legal/privacy information from one place.", actionLabel: "Open Safety Center" },
    ],
  },
  blocked: {
    title: "Blocked Users",
    subtitle: "Review and unblock profiles you have removed from your community view.",
    icon: UserX,
    sections: [
      { title: "Blocked profiles", body: "Blocked members cannot start new conversations with you while they remain on this list." },
      { title: "Safety control", body: "Use block and report actions from profiles, chats, posts, services, and events when something feels unsafe.", actionLabel: "Open Safety Center" },
    ],
  },
  "safety-center": {
    title: "Safety Center",
    subtitle: "Privacy controls, blocked users, guidelines, and reporting in one place.",
    icon: Shield,
    sections: [
      { title: "Privacy controls", body: "Profile visibility, hidden profiles, blocked users, and notification controls are managed from Settings." },
      { title: "Reporting", body: "Reports are routed to moderation so admins can review unsafe accounts, services, events, questions, posts, and messages." },
      { title: "Legal and privacy", body: "Open the policy overview for privacy, terms, safety expectations, and platform limits.", actionLabel: "Open Legal & Privacy" },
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
    subtitle: "Review moderation, events, users, and launch readiness.",
    icon: Shield,
    sections: [
      { title: "Dashboard", body: "Admin tools are separated from normal profile settings and require super-admin access in production.", actionLabel: "Open Admin Dashboard" },
      { title: "Review areas", body: "Admins can review service/event readiness, moderation reports, user roles, verification requests, and account deletion requests." },
    ],
  },
  data: {
    title: "Data & Access",
    subtitle: "Review account data controls, admin access, and connected mode.",
    icon: Database,
    sections: [
      { title: "Account data", body: "Profile, dating preferences, saved items, messages, reports, service reviews, and event activity are grouped under your account." },
      { title: "Access controls", body: "Admin tools are separated from normal member settings. Data review mode and admin dashboards require assigned admin access.", actionLabel: "Open Admin Dashboard" },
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
  legal: {
    title: "Legal & Privacy",
    subtitle: "Privacy policy, terms, safety expectations, and platform limits.",
    icon: FileText,
    sections: [
      { title: "Privacy overview", body: "Account, profile, service, event, chat, and moderation data should only be used to run the app experience and protect users.", actionLabel: "Open Privacy Policy" },
      { title: "Terms overview", body: "Members, providers, and organizers must use accurate information, respect others, and avoid spam, impersonation, or unsafe behavior.", actionLabel: "Open Terms of Service" },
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
  "delete-account": {
    title: "Delete Account",
    subtitle: "Permanently remove your account and personal data.",
    icon: Trash2,
    sections: [
      {
        title: "Permanent deletion",
        body: "This removes your account, profile, messages, posts, events, services, saved items, reviews, notifications, and device tokens from the connected database. This cannot be undone.",
        actionLabel: "Delete Account",
      },
      { title: "Demo mode", body: "If you are not signed in to live data, the app saves a local deletion request for review instead of deleting seeded demo data." },
    ],
  },
};

const sectionAliases: Record<string, string> = {
  visibility: "safety",
  blocked: "blocked",
  "blocked-users": "blocked",
  community: "guidelines",
  "community-guidelines": "guidelines",
  legal: "legal",
  "legal-privacy": "legal",
  "legal-and-privacy": "legal",
  support: "help",
  "help-and-support": "help",
  "safety-center": "safety-center",
  "profile-visibility": "safety",
  "full-profile-visibility": "safety",
  "privacy-safety": "safety",
  "privacy-and-safety": "safety",
  "dating-preferences": "dating",
  "notification-settings": "notifications",
  "display-settings": "display",
  "help-center": "help",
  "terms-of-service": "terms",
  "delete-account": "delete-account",
  "account-deletion": "delete-account",
  "delete-my-account": "delete-account",
  access: "data",
  "data-access": "data",
  "data-and-access": "data",
};

function normalizeSectionKey(value?: string) {
  const rawValue = value ?? "help";
  if (detailContent[rawValue]) {
    return rawValue;
  }

  return sectionAliases[rawValue] ?? "help";
}

function getSectionFromLocation() {
  const location = (globalThis as { location?: { href?: string } }).location;
  if (!location?.href) return undefined;

  try {
    return new URL(location.href).searchParams.get("section") ?? undefined;
  } catch {
    return undefined;
  }
}

function stablePostId(postId: string) {
  return postId.replace(/-page-\d+$/, "");
}

function getPostLookupIds(postId: string) {
  const basePostId = stablePostId(postId);
  const prefixedPostId = basePostId.match(/^\d+$/) ? `p${basePostId}` : null;
  return Array.from(new Set([postId, basePostId, prefixedPostId].filter(Boolean))) as string[];
}

function toSafeTestId(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

function toPostSummary(postId: string, post?: Post | null): HiddenPostSummary {
  if (!post) {
    return {
      id: postId,
      author: `Post ${postId}`,
      snippet: "This hidden post is no longer available in local feed data.",
    };
  }

  const normalizedContent = post.content.trim().replace(/\s+/g, " ");
  return {
    id: postId,
    author: post.userName,
    snippet: normalizedContent.length > 92 ? `${normalizedContent.slice(0, 89)}...` : normalizedContent,
    timeAgo: post.timeAgo,
  };
}

function toLivePostSummary(postId: string, post: LiveFeedPost): HiddenPostSummary {
  const normalizedContent = post.caption.trim().replace(/\s+/g, " ");
  return {
    id: postId,
    author: post.author?.name ?? "Community member",
    snippet: normalizedContent.length > 92 ? `${normalizedContent.slice(0, 89)}...` : normalizedContent,
    timeAgo: "Hidden live post",
  };
}

async function resolveHiddenPostSummary(postId: string, userId: string, isLiveMode: boolean): Promise<HiddenPostSummary> {
  const basePostId = stablePostId(postId);
  const lookupIds = getPostLookupIds(postId);

  if (isLiveMode) {
    if (getApiBaseUrl()) {
      try {
        const livePost = await fetchLiveFeedPost(basePostId, userId);
        return toLivePostSummary(postId, livePost);
      } catch {
        // Fall through to an unavailable summary; hidden IDs should still be manageable.
      }
    }

    return toPostSummary(postId, null);
  }

  const localPost = await lookupIds.reduce<Promise<Post | null>>(async (previousPost, lookupId) => {
    const existingPost = await previousPost;
    return existingPost ?? fetchLocalFeedPost(lookupId);
  }, Promise.resolve(null));
  if (localPost) {
    return toPostSummary(postId, localPost);
  }

  const mockPost = mockPosts.find((post) => lookupIds.includes(post.id));
  if (mockPost) {
    return toPostSummary(postId, mockPost);
  }

  return toPostSummary(postId, null);
}

export default function SettingsDetailScreen() {
  const { colors } = useTheme();
  const { dataSourceMode, setDataSourceMode } = useAppAccess();
  const { allProfiles, currentUser, updateCurrentUserVisibility, usingLiveData, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ section?: string | string[] }>();
  const sectionKey = normalizeSectionKey(firstParam(params.section) ?? getSectionFromLocation());
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const preferencesQueryKey = useMemo(() => queryKeys.settings.preferences(liveCurrentUserId, dataSourceMode), [dataSourceMode, liveCurrentUserId]);
  const membershipQueryKey = useMemo(() => queryKeys.membership.current(liveCurrentUserId, dataSourceMode), [dataSourceMode, liveCurrentUserId]);
  const hiddenPostIdsQueryKey = useMemo(() => queryKeys.feed.localHidden(liveCurrentUserId), [liveCurrentUserId]);
  const [language, setLanguage] = useState("English");
  const [city, setCity] = useState(currentUser.location ?? "Oslo, Norway");
  const [visibility, setVisibility] = useState(visibilityFromApi(currentUser.profileVisibility));
  const [ageRange, setAgeRange] = useState("24-34");
  const [distance, setDistance] = useState("Worldwide");
  const [genderPreference, setGenderPreference] = useState("Everyone");
  const [intent, setIntent] = useState("Any");
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [hiddenProfileIds, setHiddenProfileIds] = useState<string[]>([]);
  const [blockedProfileIds, setBlockedProfileIds] = useState<string[]>([]);
  const [pendingPreferenceKeys, setPendingPreferenceKeys] = useState<Set<string>>(() => new Set());
  const [pendingActionLabels, setPendingActionLabels] = useState<Set<string>>(() => new Set());
  const [notificationPrefs, setNotificationPrefs] = useState<Record<string, boolean>>({
    Push: false,
    Email: false,
    Sounds: true,
    "Read receipts": true,
    "Online status": true,
  });
  const [pushRegistration, setPushRegistration] = useState<PushRegistrationState | null>(null);
  const [isSendingPushTest, setIsSendingPushTest] = useState(false);

  useEffect(() => {
    setSaveNotice(null);
  }, [sectionKey]);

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
    enabled: !isLiveMode || (!isCurrentUserLoading && Boolean(liveCurrentUserId)),
    refetchOnMount: "always",
  });
  const membershipQuery = useQuery({
    queryKey: membershipQueryKey,
    queryFn: () => isLiveMode ? fetchLiveMembership(liveCurrentUserId) : fetchLocalMembership(liveCurrentUserId),
    enabled: sectionKey === "subscription" && (!isLiveMode || (!isCurrentUserLoading && Boolean(liveCurrentUserId))),
    staleTime: 10_000,
    refetchOnMount: "always",
  });
  const hiddenPostIdsQuery = useQuery<string[]>({
    queryKey: hiddenPostIdsQueryKey,
    queryFn: () => fetchLocalHiddenPostIds(liveCurrentUserId),
    enabled: Boolean(liveCurrentUserId),
    initialData: [],
    refetchOnMount: "always",
    staleTime: 0,
  });
  const hiddenPostIds = hiddenPostIdsQuery.data ?? [];
  const hiddenPostSummariesQuery = useQuery<HiddenPostSummary[]>({
    queryKey: ["feed-hidden-summaries", dataSourceMode, liveCurrentUserId, hiddenPostIds.join("|")],
    queryFn: () => Promise.all(hiddenPostIds.map((postId) => resolveHiddenPostSummary(postId, liveCurrentUserId, isLiveMode))),
    enabled: Boolean(liveCurrentUserId),
    placeholderData: [],
    staleTime: 0,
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
    mutationFn: (updates: Partial<LiveUserPreference>) => {
      if (!liveCurrentUserId) {
        throw new Error("Missing current user");
      }

      return updateLiveUserPreferences(updates, liveCurrentUserId);
    },
    onSuccess: (preferences) => {
      queryClient.setQueryData(preferencesQueryKey, preferences);
      queryClient.setQueryData<UserProfile | undefined>(queryKeys.profiles.currentUser, (previous) => previous
        ? { ...previous, profileVisibility: preferences.profileVisibility }
        : previous);
      updateCurrentUserVisibility(preferences.profileVisibility);
      setSaveNotice("Settings saved");
    },
    onError: () => {
      setSaveNotice("Could not save setting");
    },
  });

  const verificationMutation = useMutation({
    mutationFn: () => {
      if (!liveCurrentUserId) {
        throw new Error("Missing current user");
      }

      return createLiveReport({
        entityType: "profile",
        entityId: liveCurrentUserId,
        reason: "Verification request",
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.admin.moderation });
      setSaveNotice("Verification request sent to moderation");
    },
    onError: () => {
      setSaveNotice("Could not send verification request");
    },
    onSettled: () => {
      setActionPending("Request Verification", false);
    },
  });

  const accountDeletionMutation = useMutation({
    mutationFn: deleteLiveAccount,
    onSuccess: () => {
      queryClient.clear();
      setDataSourceMode("demo");
      router.replace("/auth");
    },
    onError: () => {
      setSaveNotice("Could not delete account");
    },
    onSettled: () => {
      setActionPending("Delete Account", false);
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
    const previousReports = await fetchLocalModerationItemsForWrite().catch(() => queryClient.getQueryData<ModerationItem[]>(queryKeys.admin.moderationLocal) ?? mockModerationQueue);
    const nextReports = dedupeLocalModerationItems([localReport, ...previousReports]);
    queryClient.setQueryData<ModerationItem[]>(queryKeys.admin.moderationLocal, nextReports);
    try {
      await saveLocalModerationItems(nextReports);
      setSaveNotice("Verification request saved for review");
    } catch {
      queryClient.setQueryData<ModerationItem[]>(queryKeys.admin.moderationLocal, previousReports);
      setSaveNotice("Could not save verification request");
    }
  }

  async function saveLocalAccountDeletionRequest() {
    const localReport: ModerationItem = {
      id: `local-account-delete-${Date.now()}`,
      category: "profile",
      title: "Account deletion request",
      reason: "Account deletion request",
      reportedBy: currentUser.name,
      reportedAt: "Just now",
      severity: "medium",
      status: "open",
      target: currentUser.id,
    };
    const previousReports = await fetchLocalModerationItemsForWrite().catch(() => queryClient.getQueryData<ModerationItem[]>(queryKeys.admin.moderationLocal) ?? mockModerationQueue);
    const nextReports = dedupeLocalModerationItems([localReport, ...previousReports]);
    queryClient.setQueryData<ModerationItem[]>(queryKeys.admin.moderationLocal, nextReports);
    try {
      await saveLocalModerationItems(nextReports);
      setSaveNotice("Account deletion request saved for review");
    } catch {
      queryClient.setQueryData<ModerationItem[]>(queryKeys.admin.moderationLocal, previousReports);
      setSaveNotice("Could not save account deletion request");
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

  if (usingLiveData && (isCurrentUserLoading || isCurrentUserError)) {
    return (
      <>
        <Stack.Screen options={{ title: config.title, headerShown: true, headerShadowVisible: false, headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.foreground }} />
        <LiveCurrentUserState activeTab="profile" isError={isCurrentUserError} errorMessage={errorMessage} />
      </>
    );
  }

  function setPreferencePending(key: string, pending: boolean) {
    setPendingPreferenceKeys((previous) => {
      const next = new Set(previous);
      if (pending) {
        next.add(key);
      } else {
        next.delete(key);
      }
      return next;
    });
  }

  function setActionPending(label: string, pending: boolean) {
    setPendingActionLabels((previous) => {
      const next = new Set(previous);
      if (pending) {
        next.add(label);
      } else {
        next.delete(label);
      }
      return next;
    });
  }

  function savePreference(updates: Partial<LiveUserPreference>, onRollback?: () => void, preferenceKey = "settings", shouldStartPending = true) {
    if (shouldStartPending && pendingPreferenceKeys.has(preferenceKey)) {
      return;
    }

    if (isLiveMode && !liveCurrentUserId) {
      onRollback?.();
      setSaveNotice("Wait for your profile to finish loading before saving.");
      return;
    }

    if (shouldStartPending) {
      setPreferencePending(preferenceKey, true);
    }
    if (isLiveMode) {
      preferencesMutation.mutate(updates, {
        onError: () => {
          onRollback?.();
        },
        onSettled: () => {
          setPreferencePending(preferenceKey, false);
        },
      });
      return;
    }

    void updateLocalUserPreferences(updates, liveCurrentUserId).then((preferences) => {
      queryClient.setQueryData(preferencesQueryKey, preferences);
      if (updates.profileVisibility) {
        updateCurrentUserVisibility(preferences.profileVisibility);
      }
      setSaveNotice("Settings saved");
    }).catch(() => {
      onRollback?.();
      setSaveNotice("Could not save setting");
    }).finally(() => {
      setPreferencePending(preferenceKey, false);
    });
  }

  function handleAction(label?: string) {
    if (label && pendingActionLabels.has(label)) {
      return;
    }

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
    if (label === "Open Blocked Users") {
      router.push({ pathname: "/settings-detail", params: { section: "blocked" } } as never);
      return;
    }
    if (label === "Open Safety Center") {
      router.push({ pathname: "/settings-detail", params: { section: "safety-center" } } as never);
      return;
    }
    if (label === "Open Legal & Privacy") {
      router.push({ pathname: "/settings-detail", params: { section: "legal" } } as never);
      return;
    }
    if (label === "Open Privacy Policy") {
      router.push({ pathname: "/settings-detail", params: { section: "privacy" } } as never);
      return;
    }
    if (label === "Open Terms of Service") {
      router.push({ pathname: "/settings-detail", params: { section: "terms" } } as never);
      return;
    }
    if (label === "Request Verification") {
      setActionPending(label, true);
      if (isLiveMode) {
        verificationMutation.mutate();
      } else {
        void saveLocalVerificationRequest().finally(() => setActionPending(label, false));
      }
      return;
    }
    if (label === "Delete Account") {
      confirmAccountDeletion();
    }
  }

  function confirmAccountDeletion() {
    const title = isLiveMode ? "Delete account?" : "Request account deletion?";
    const message = isLiveMode
      ? "This permanently removes your KurdLove account and connected data. You will be signed out immediately."
      : "This saves a local deletion request for admin review in demo mode. Continue?";
    const deleteAccount = () => {
      if (pendingActionLabels.has("Delete Account")) {
        return;
      }

      setActionPending("Delete Account", true);
      if (isLiveMode) {
        accountDeletionMutation.mutate();
        return;
      }

      void saveLocalAccountDeletionRequest().finally(() => setActionPending("Delete Account", false));
    };

    if (Platform.OS === "web" && typeof window !== "undefined" && typeof window.confirm === "function") {
      const confirmed = window.confirm(`${title}\n\n${message}`);
      if (confirmed) {
        deleteAccount();
      } else {
        setActionPending("Delete Account", false);
      }
      return;
    }

    Alert.alert(title, message, [
      { text: "Cancel", style: "cancel", onPress: () => setActionPending("Delete Account", false) },
      { text: isLiveMode ? "Delete Account" : "Request Deletion", style: "destructive", onPress: deleteAccount },
    ]);
  }

  function renderOptionSet(label: string, options: string[], value: string, onChange: (next: string) => void, toPreference?: (next: string) => Partial<LiveUserPreference>) {
    const preferenceKey = toSafeTestId(label);
    const isPending = pendingPreferenceKeys.has(preferenceKey);
    return (
      <View style={styles.controlSet}>
        <Text style={[styles.controlLabel, { color: colors.foreground }]}>{label}</Text>
        <View style={styles.optionRow}>
          {options.map((option) => {
            const selected = option === value;
            const disabled = selected || isPending;
            return (
              <TouchableOpacity
                key={option}
                testID={`settings-detail-option-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${option.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                accessibilityRole="radio"
                accessibilityLabel={`${label}: ${option}`}
                accessibilityState={{ checked: selected, disabled, busy: isPending }}
                aria-checked={selected}
                aria-disabled={disabled}
                disabled={disabled}
                style={[styles.optionPill, { backgroundColor: selected ? colors.primary : colors.secondary }, disabled && !selected && { opacity: 0.55 }]}
                activeOpacity={disabled ? 1 : 0.75}
                onPress={() => {
                  if (disabled) {
                    return;
                  }
                  const previousValue = value;
                  onChange(option);
                  savePreference(toPreference ? toPreference(option) : {}, () => onChange(previousValue), preferenceKey);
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

  async function handleNotificationToggle(preferenceKey: string, value: boolean) {
    const pendingKey = `notification-${toSafeTestId(preferenceKey)}`;
    if (pendingPreferenceKeys.has(pendingKey)) {
      return;
    }

    const nextValue = !value;
    const previousPrefs = notificationPrefs;
    setPreferencePending(pendingKey, true);

    if (!liveCurrentUserId) {
      setSaveNotice("Wait for your profile to finish loading before saving.");
      setPreferencePending(pendingKey, false);
      return;
    }

    setNotificationPrefs((prefs) => ({ ...prefs, [preferenceKey]: nextValue }));

    try {
      if (preferenceKey === "Push") {
        if (nextValue) {
          setSaveNotice("Checking push notification permission...");
          const registration = await registerForPushNotifications(liveCurrentUserId, { registerDevice: isLiveMode });
          setPushRegistration(registration);
          if (registration.status !== "registered") {
            setNotificationPrefs({ ...previousPrefs, Push: false });
            setSaveNotice(registration.message);
            setPreferencePending(pendingKey, false);
            return;
          }
          setSaveNotice(`Push notifications enabled. ${getPushTokenPreview(registration.token)}`);
        } else {
          if (isLiveMode && pushRegistration?.token) {
            await removeLivePushDevice(pushRegistration.token).catch(() => null);
          }
          await clearStoredPushRegistration(liveCurrentUserId);
          setPushRegistration(null);
        }
      }
    } catch {
      setNotificationPrefs(previousPrefs);
      setSaveNotice("Could not update notification setting");
      setPreferencePending(pendingKey, false);
      return;
    }

    savePreference({ notifications: { [preferenceKey]: nextValue } }, () => setNotificationPrefs(previousPrefs), pendingKey, false);
  }

  function renderNotificationToggle(label: string, preferenceKey: string) {
    const rawValue = notificationPrefs[preferenceKey] ?? false;
    const value = preferenceKey === "Push" ? rawValue && pushRegistration?.status === "registered" : rawValue;
    const pendingKey = `notification-${toSafeTestId(preferenceKey)}`;
    const disabled = pendingPreferenceKeys.has(pendingKey);
    return (
      <TouchableOpacity key={label} testID={`settings-detail-toggle-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`} accessibilityRole="switch" accessibilityLabel={`Toggle ${label}`} accessibilityState={{ checked: value, disabled, busy: disabled }} aria-checked={value} aria-disabled={disabled} disabled={disabled} style={[styles.toggleRow, disabled && { opacity: 0.55 }]} activeOpacity={disabled ? 1 : 0.75} onPress={() => {
        void handleNotificationToggle(preferenceKey, value);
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
    const preferenceKey = `unblock-${toSafeTestId(profileId)}`;
    if (pendingPreferenceKeys.has(preferenceKey)) {
      return;
    }

    const previousBlockedIds = blockedProfileIds;
    const nextBlockedIds = previousBlockedIds.filter((id) => !isSameLiveUserId(id, profileId));
    setBlockedProfileIds(nextBlockedIds);
    savePreference({ blockedProfileIds: nextBlockedIds }, () => setBlockedProfileIds(previousBlockedIds), preferenceKey);
  }

  function handleUnhideProfile(profileId: string) {
    const preferenceKey = `unhide-profile-${toSafeTestId(profileId)}`;
    if (pendingPreferenceKeys.has(preferenceKey)) {
      return;
    }

    const previousHiddenIds = hiddenProfileIds;
    const nextHiddenIds = previousHiddenIds.filter((id) => !isSameLiveUserId(id, profileId));
    setHiddenProfileIds(nextHiddenIds);
    savePreference({ hiddenProfileIds: nextHiddenIds }, () => setHiddenProfileIds(previousHiddenIds), preferenceKey);
  }

  function handleUnhidePost(postId: string) {
    const preferenceKey = `unhide-post-${toSafeTestId(postId)}`;
    if (pendingPreferenceKeys.has(preferenceKey)) {
      return;
    }

    const previousHiddenPostIds = hiddenPostIdsQuery.data ?? [];
    const targetPostId = stablePostId(postId);
    const nextHiddenPostIds = previousHiddenPostIds.filter((id) => stablePostId(id) !== targetPostId);
    setPreferencePending(preferenceKey, true);
    queryClient.setQueryData<string[]>(hiddenPostIdsQueryKey, nextHiddenPostIds);
    void unhideLocalFeedPost(liveCurrentUserId, postId)
      .then((nextIds) => {
        queryClient.setQueryData<string[]>(hiddenPostIdsQueryKey, nextIds);
        queryClient.setQueriesData<string[]>({ queryKey: ["feed-hidden", "local"] }, (previous = []) => (
          previous.filter((id) => stablePostId(id) !== targetPostId)
        ));
        setSaveNotice("Post restored to feed");
      })
      .catch(() => {
        queryClient.setQueryData<string[]>(hiddenPostIdsQueryKey, previousHiddenPostIds);
        setSaveNotice("Could not restore post");
      })
      .finally(() => {
        setPreferencePending(preferenceKey, false);
      });
  }

  function renderHiddenProfilesControl() {
    const uniqueHiddenIds = hiddenProfileIds.filter((profileId, index, all) => (
      all.findIndex((candidate) => isSameLiveUserId(candidate, profileId)) === index
    ));

    return (
      <View style={styles.controlSet}>
        <Text style={[styles.controlLabel, { color: colors.foreground }]}>Hidden profiles</Text>
        {uniqueHiddenIds.length === 0 ? (
          <View testID="settings-detail-hidden-list-empty" style={[styles.emptyBlockedCard, { backgroundColor: colors.secondary }]}>
            <Eye size={17} color={colors.mutedForeground} />
            <Text style={[styles.emptyBlockedText, { color: colors.mutedForeground }]}>No hidden profiles</Text>
          </View>
        ) : (
          <View testID="settings-detail-hidden-list" style={styles.blockedList}>
            {uniqueHiddenIds.map((profileId) => {
              const profile = resolveBlockedProfile(profileId);
              const label = profile?.name ?? `Profile ${profileId}`;
              const isPending = pendingPreferenceKeys.has(`unhide-profile-${toSafeTestId(profileId)}`);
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
                    accessibilityRole="button"
                    accessibilityLabel={`Unhide ${label}`}
                    accessibilityState={{ disabled: isPending, busy: isPending }}
                    aria-disabled={isPending}
                    disabled={isPending}
                    style={[styles.unblockButton, { backgroundColor: colors.card }, isPending && styles.disabledAction]}
                    activeOpacity={isPending ? 1 : 0.75}
                    onPress={() => handleUnhideProfile(profileId)}
                  >
                    <Text style={[styles.unblockText, { color: isPending ? colors.mutedForeground : colors.primary }]}>{isPending ? "Saving..." : "Unhide"}</Text>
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
          <View testID="settings-detail-blocked-list-empty" style={[styles.emptyBlockedCard, { backgroundColor: colors.secondary }]}>
            <UserX size={17} color={colors.mutedForeground} />
            <Text style={[styles.emptyBlockedText, { color: colors.mutedForeground }]}>No blocked profiles</Text>
          </View>
        ) : (
          <View testID="settings-detail-blocked-list" style={styles.blockedList}>
            {uniqueBlockedIds.map((profileId) => {
              const profile = resolveBlockedProfile(profileId);
              const label = profile?.name ?? `Profile ${profileId}`;
              const isPending = pendingPreferenceKeys.has(`unblock-${toSafeTestId(profileId)}`);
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
                    accessibilityRole="button"
                    accessibilityLabel={`Unblock ${label}`}
                    accessibilityState={{ disabled: isPending, busy: isPending }}
                    aria-disabled={isPending}
                    disabled={isPending}
                    style={[styles.unblockButton, { backgroundColor: colors.card }, isPending && styles.disabledAction]}
                    activeOpacity={isPending ? 1 : 0.75}
                    onPress={() => handleUnblockProfile(profileId)}
                  >
                    <Text style={[styles.unblockText, { color: isPending ? colors.mutedForeground : colors.primary }]}>{isPending ? "Saving..." : "Unblock"}</Text>
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
        )}
      </View>
    );
  }

  function renderHiddenPostsControl() {
    const hiddenPostSummaries = hiddenPostSummariesQuery.data ?? [];
    const uniqueHiddenPosts = hiddenPostSummaries.filter((post, index, all) => (
      all.findIndex((candidate) => stablePostId(candidate.id) === stablePostId(post.id)) === index
    ));
    const isLoadingHiddenPosts = hiddenPostIdsQuery.isLoading || hiddenPostSummariesQuery.isLoading;

    return (
      <View style={styles.controlSet}>
        <Text style={[styles.controlLabel, { color: colors.foreground }]}>Hidden posts</Text>
        {uniqueHiddenPosts.length === 0 ? (
          <View testID="settings-detail-hidden-posts-list-empty" style={[styles.emptyBlockedCard, { backgroundColor: colors.secondary }]}>
            <FileText size={17} color={colors.mutedForeground} />
            <Text style={[styles.emptyBlockedText, { color: colors.mutedForeground }]}>{isLoadingHiddenPosts ? "Loading hidden posts..." : "No hidden posts"}</Text>
          </View>
        ) : (
          <View testID="settings-detail-hidden-posts-list" style={styles.blockedList}>
            {uniqueHiddenPosts.map((post) => {
              const isPending = pendingPreferenceKeys.has(`unhide-post-${toSafeTestId(post.id)}`);
              return (
                <View key={post.id} style={[styles.blockedRow, { backgroundColor: colors.secondary }]}>
                  <View style={[styles.blockedAvatar, { backgroundColor: colors.primary + "16" }]}>
                    <FileText size={16} color={colors.primary} />
                  </View>
                  <View style={styles.blockedTextBlock}>
                    <Text style={[styles.blockedName, { color: colors.foreground }]} numberOfLines={1}>{post.author}</Text>
                    <Text style={[styles.blockedMeta, { color: colors.mutedForeground }]} numberOfLines={2}>
                      {post.timeAgo ? `${post.timeAgo} - ${post.snippet}` : post.snippet}
                    </Text>
                  </View>
                  <TouchableOpacity
                    testID={`settings-detail-unhide-post-${toSafeTestId(post.id)}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Unhide post by ${post.author}`}
                    accessibilityState={{ disabled: isPending, busy: isPending }}
                    aria-disabled={isPending}
                    disabled={isPending}
                    style={[styles.unblockButton, { backgroundColor: colors.card }, isPending && styles.disabledAction]}
                    activeOpacity={isPending ? 1 : 0.75}
                    onPress={() => handleUnhidePost(post.id)}
                  >
                    <Text style={[styles.unblockText, { color: isPending ? colors.mutedForeground : colors.primary }]}>{isPending ? "Saving..." : "Unhide"}</Text>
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
          {renderHiddenPostsControl()}
          {renderBlockedProfilesControl()}
        </View>
      );
    }
    if (sectionKey === "blocked") {
      return (
        <View style={[styles.controlsCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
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
          <View style={[styles.pushStatusCard, { backgroundColor: colors.secondary }]}>
            <View style={styles.pushStatusTextBlock}>
              <Text style={[styles.pushStatusTitle, { color: colors.foreground }]}>Device push status</Text>
              <Text style={[styles.pushStatusBody, { color: colors.mutedForeground }]}>
                {pushRegistration?.status === "registered"
                  ? `Ready: ${getPushTokenPreview(pushRegistration.token)}`
                  : pushRegistration?.message ?? "Push is off until this device grants notification permission."}
              </Text>
            </View>
            <TouchableOpacity
              testID="settings-detail-push-test"
              accessibilityRole="button"
              accessibilityLabel="Send test push notification"
              accessibilityState={{ disabled: isSendingPushTest, busy: isSendingPushTest }}
              aria-disabled={isSendingPushTest}
              disabled={isSendingPushTest}
              style={[styles.pushTestButton, { backgroundColor: colors.card }, isSendingPushTest && styles.disabledAction]}
              activeOpacity={isSendingPushTest ? 1 : 0.75}
              onPress={() => {
                if (isSendingPushTest) {
                  return;
                }
                setIsSendingPushTest(true);
                void sendLocalPushTest(liveCurrentUserId).then((state) => {
                  setPushRegistration(state);
                  setSaveNotice(state.status === "registered" ? "Test notification sent" : state.message);
                }).catch(() => setSaveNotice("Could not send test notification"))
                  .finally(() => setIsSendingPushTest(false));
              }}
            >
              <Text style={[styles.pushTestText, { color: isSendingPushTest ? colors.mutedForeground : colors.primary }]}>{isSendingPushTest ? "Sending..." : "Test"}</Text>
            </TouchableOpacity>
          </View>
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
              <TouchableOpacity
                testID={`settings-detail-action-${section.actionLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                accessibilityRole="button"
                accessibilityLabel={section.actionLabel}
                accessibilityState={{ disabled: pendingActionLabels.has(section.actionLabel), busy: pendingActionLabels.has(section.actionLabel) }}
                aria-disabled={pendingActionLabels.has(section.actionLabel)}
                disabled={pendingActionLabels.has(section.actionLabel)}
                style={[styles.actionButton, { backgroundColor: colors.primary }, pendingActionLabels.has(section.actionLabel) && styles.disabledAction]}
                activeOpacity={pendingActionLabels.has(section.actionLabel) ? 1 : 0.75}
                onPress={() => handleAction(section.actionLabel)}
              >
                <Text style={[styles.actionText, { color: pendingActionLabels.has(section.actionLabel) ? colors.mutedForeground : colors.primaryButtonText }]}>{pendingActionLabels.has(section.actionLabel) ? "Working..." : section.actionLabel}</Text>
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
  optionPill: { minHeight: 44, borderRadius: 22, paddingHorizontal: 14, paddingVertical: 10, justifyContent: "center" },
  optionText: { fontSize: 12, fontWeight: "900" as const },
  toggleRow: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 8 },
  toggleTrack: { width: 44, height: 26, borderRadius: 13, padding: 3 },
  toggleThumb: { width: 20, height: 20, borderRadius: 10, backgroundColor: "#FFFFFF" },
  toggleThumbOn: { transform: [{ translateX: 18 }] },
  pushStatusCard: { borderRadius: 16, paddingHorizontal: 12, paddingVertical: 12, flexDirection: "row", alignItems: "center", gap: 10 },
  pushStatusTextBlock: { flex: 1 },
  pushStatusTitle: { fontSize: 13, fontWeight: "900" as const },
  pushStatusBody: { fontSize: 12, lineHeight: 17, marginTop: 3 },
  pushTestButton: { minHeight: 40, borderRadius: 20, paddingHorizontal: 14, justifyContent: "center" },
  pushTestText: { fontSize: 12, fontWeight: "900" as const },
  disabledAction: { opacity: 0.55 },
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
  unblockButton: { minHeight: 40, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 8, justifyContent: "center" },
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
      ? "Checking the current membership status."
      : "Checking the current membership status.";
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
