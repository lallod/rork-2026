import React, { useEffect, useMemo, useRef, useState } from "react";
import { randomUUID } from "expo-crypto";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AccessibilityInfo, findNodeHandle, Platform, ScrollView, StyleSheet, View , type HostInstance } from "react-native";
import { LocalizedAlert as Alert, LocalizedImage as Image, LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text, LocalizedTextInput as TextInput } from "@/components/LocalizedText";
import { Link, Stack, router, useIsFocused, useLocalSearchParams } from "expo-router";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Camera, CreditCard, Database, ExternalLink, Eye, FileText, Heart, HelpCircle, Languages, Lock, MapPin, RefreshCw, Shield, ShieldCheck, Trash2, Upload, UserX } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { APP_LANGUAGES, formatAppDate, normalizeAppLanguage, type AppLanguage } from "@/lib/i18n";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import AppBottomNav from "@/components/AppBottomNav";
import DemoRequestCleanup from "@/components/DemoRequestCleanup";
import OnboardingDraftCleanup from "@/components/OnboardingDraftCleanup";
import HeaderBackButton from "@/components/HeaderBackButton";
import { MemberTranslationSettings } from "@/components/translation/MemberTranslationField";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { deleteLiveAccount } from "@/lib/api/auth";
import { exportAndSaveLivePersonalData } from "@/lib/api/dataExport";
import { fetchLiveUserPreferences, updateLiveUserPreferences, type LiveUserPreference } from "@/lib/api/settings";
import { fetchLiveMembership, type LiveMembership } from "@/lib/api/membership";
import { useSettingsAccount, type SettingsAccount } from "@/lib/settings/useSettingsAccount";
import { useUnsavedChanges } from "@/lib/ui/useUnsavedChanges";
import { createLiveReport } from "@/lib/api/reports";
import { fetchLiveAppContentBlocks, type LiveAppContentBlock } from "@/lib/api/content";
import { getApiBaseUrl } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { fetchLiveFeedPost, fetchLiveHiddenPostIds, type LiveFeedPost, unhideLiveFeedPost } from "@/lib/api/social";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { fetchLocalFeedPost } from "@/lib/feed/localFeed";
import { fetchLocalHiddenPostIds, unhideLocalFeedPost } from "@/lib/feed/localHiddenPosts";
import { fetchLocalMembership } from "@/lib/membership/localMembership";
import { fetchLocalUserPreferences, updateLocalUserPreferences } from "@/lib/settings/localPreferences";
import { hasActivePaidMembership } from "@/lib/social/datingLimits";
import {
  clearStoredPushRegistration,
  fetchStoredPushRegistration,
  getPushTokenPreview,
  registerForPushNotifications,
  unregisterForPushNotifications,
  unresolvedPushRegistration,
  sendLocalPushTest,
  type PushRegistrationState,
} from "@/lib/notifications/pushNotifications";
import { firstParam } from "@/lib/routing/params";
import { fetchMyLegalConsentStatus } from "@/lib/api/legal";
import { CURRENT_LEGAL_POLICY_VERSION } from "@/lib/legal/policies";
import { getPublicDocumentUrl, getSettingsPublicDocument, openPublicDocument } from "@/lib/legal/publicDocuments";
import type { ModerationItem, Post, UserProfile } from "@/types/domain";
import { appendLocalModerationItem, LocalModerationStorageError } from "@/lib/moderation/localModeration";
import { pickImageUris } from "@/lib/media/imagePicker";
import { createPickedImageLease } from "@/lib/media/pickedImageLease";
import { usePickedImageDraft } from "@/lib/media/usePickedImageDraft";
import { isMediaPipelineFeatureEnabled } from "@/lib/media/mediaPipelineFlags";
import {
  fetchMyProfilePhotoPrivacy,
  setMyProfilePhotoVisibility,
  type ProfilePhotoVisibilityMode,
} from "@/lib/supabase/photoPrivacy";
import { fetchSupabaseProfileVerification, fetchVerificationResumeState, submitSupabaseProfileVerification, type ProfileVerificationSummary } from "@/lib/supabase/profileVerification";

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

// Preferences are retained, but there is no community translation consumer yet.
const COMMUNITY_LANGUAGE_TOOLS_AVAILABLE = false;

type LanguagePreferenceExtras = {
  kurdishVariant: string;
  contentLanguage: string;
  autoTranslate: boolean;
};

const SUPPORT_REQUESTS_STORAGE_KEY = "kurdlove_support_requests";
const publicDocumentWebProps = Platform.OS === "web"
  ? { hrefAttrs: { target: "_blank", rel: "noopener noreferrer" } }
  : {};
const DEFAULT_LANGUAGE_EXTRAS: LanguagePreferenceExtras = {
  kurdishVariant: "Sorani",
  contentLanguage: "Same as app",
  autoTranslate: true,
};

function createLocalRequestId(prefix: string) {
  return `${prefix}-${randomUUID()}`;
}

type SupportRequest = {
  id: string;
  userId: string;
  userName: string;
  topic: string;
  details: string;
  createdAt: string;
  status: "open";
};

function configWithLiveContentBlocks(config: DetailConfig, blocks?: LiveAppContentBlock[]): DetailConfig {
  const liveSections = (blocks ?? [])
    .map((block) => ({
      title: block.title.trim(),
      body: block.body.trim(),
      actionLabel: block.ctaLabel?.trim() || undefined,
    }))
    .filter((section) => section.title.length > 0 && section.body.length > 0);

  return liveSections.length > 0 ? { ...config, sections: liveSections } : config;
}

const detailContent: Record<string, DetailConfig> = {
  subscription: {
    title: "Subscription",
    subtitle: "Manage Premium, renewals, and plan status.",
    icon: CreditCard,
    sections: [
      { title: "Current plan", body: "Plan status is loaded from the membership account data.", actionLabel: "Open Premium" },
      { title: "Included", body: "See the Premium screen for current benefits and availability." },
    ],
  },
  verification: {
    title: "Trust & Verification",
    subtitle: "Confirm identity signals used across dating, services, events, and moderation.",
    icon: Shield,
    sections: [
      { title: "Status", body: "Your verification status is checked before high-trust actions such as dating visibility, service confidence, and safety review." },
      { title: "Private review", body: "A selfie is used only for moderation review. It should match your profile photos and is not shown on your public profile." },
      { title: "Safety connection", body: "Verification works with reporting, blocking, and admin review so suspicious profiles can be handled faster.", actionLabel: "Open Safety Center" },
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
    subtitle: "English and Sorani interfaces with Kurdish and community content preferences.",
    icon: Languages,
    sections: [],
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
    sections: [],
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
  data: {
    title: "Data & Access",
    subtitle: "Review account data controls and connected mode.",
    icon: Database,
    sections: [
      { title: "Download your data", body: "Create a private JSON copy of your profile, settings, activity, content, messages you sent, billing records, and policy acceptances.", actionLabel: "Download My Data" },
      { title: "Account data", body: "Profile, dating preferences, saved items, messages, reports, service reviews, and event activity are grouped under your account." },
      { title: "Access controls", body: "Admin tools are handled in a separate web dashboard, not inside the mobile app." },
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
    subtitle: "Deactivate your account and begin the deletion process.",
    icon: Trash2,
    sections: [
      {
        title: "Immediate deactivation",
        body: "Your profile is hidden immediately, active sessions are revoked, and push devices are disabled. You lose access to the account when you confirm.",
        actionLabel: "Delete Account",
      },
      { title: "Deletion and retention", body: "Personal app data is placed into the deletion process. Limited payment, fraud, safety, or legal records may be retained only when required, then deleted or anonymized under the published retention policy." },
      { title: "Live deletion only", body: "If deletion cannot be completed by the connected account service, your account remains active and you will see an error instead of a local substitute request." },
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

let supportStorageWrite: Promise<void> = Promise.resolve();

function saveSupportRequest(request: SupportRequest, account: SettingsAccount, onWrite: () => void) {
  // Serialize local read/merge/write operations without replacing an unreadable queue.
  const pending = supportStorageWrite.catch(() => undefined).then(async () => {
    if (!account.isCurrent() || account.userId !== request.userId) throw new Error("Not signed in");
    const rawValue = await AsyncStorage.getItem(SUPPORT_REQUESTS_STORAGE_KEY);
    if (!account.isCurrent()) throw new Error("Not signed in");
    const requests: unknown = rawValue === null ? [] : JSON.parse(rawValue);
    if (!Array.isArray(requests) || !requests.every((item) => item && typeof item === "object"
      && typeof item.id === "string" && typeof item.userId === "string"
      && typeof item.topic === "string" && typeof item.details === "string")) {
      throw new Error("Support storage unavailable");
    }
    onWrite();
    await AsyncStorage.setItem(SUPPORT_REQUESTS_STORAGE_KEY, JSON.stringify([request, ...requests]));
  });
  supportStorageWrite = pending.catch(() => undefined);
  return pending;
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
    if (getApiBaseUrl() || isSupabaseAuthEnabled()) {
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

  return toPostSummary(postId, null);
}

function SupportRequestForm() {
  const { authUserId, dataSourceMode } = useAppAccess();
  const { currentUser } = useAppData();
  const supportFormKey = JSON.stringify([dataSourceMode, dataSourceMode === "live" ? authUserId : currentUser.id]);
  return <SupportRequestFields key={supportFormKey} />;
}

function SupportRequestFields() {
  const { colors } = useTheme();
  const { authUserId, dataSourceMode } = useAppAccess();
  const { currentUser, isCurrentUserLoading, isCurrentUserError } = useAppData();
  const queryClient = useQueryClient();
  const isLiveMode = dataSourceMode === "live";
  const supportOwnerId = isLiveMode ? authUserId ?? "" : currentUser.id;
  const settingsAccount = useSettingsAccount(supportOwnerId, dataSourceMode);
  const [supportTopic, setSupportTopic] = useState("Account");
  const [supportDetails, setSupportDetails] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submissionUncertain, setSubmissionUncertain] = useState(false);
  const [supportNotice, setSupportNotice] = useState<string | null>(null);
  const supportPending = useRef(false);
  const supportAttempted = useRef(false);
  const hasSupportDraft = !submitted && (supportDetails.length > 0 || supportTopic !== "Account");
  const draftNavigation = useUnsavedChanges(hasSupportDraft, isSubmitting, settingsAccount.isCurrent, {
    kind: "draft", isBusy: () => supportPending.current,
  });
  const supportProfileReady = Boolean(supportOwnerId) && (!isLiveMode || (!isCurrentUserLoading
    && !isCurrentUserError && isSameLiveUserId(currentUser.id, supportOwnerId)));
  const supportLocked = isSubmitting || submitted || submissionUncertain;
  const canSubmit = supportProfileReady && supportDetails.trim().length >= 10 && !supportLocked;

  function changeSupportTopic(topic: string) {
    if (!settingsAccount.isCurrent() || supportPending.current || supportAttempted.current) return;
    setSupportTopic(topic);
    setSupportNotice(null);
  }

  function changeSupportDetails(value: string) {
    if (!settingsAccount.isCurrent() || supportPending.current || supportAttempted.current) return;
    setSupportDetails(value);
    setSupportNotice(null);
  }

  async function submitSupportRequest() {
    const account = settingsAccount;
    if (!account.isCurrent() || supportPending.current || supportAttempted.current) return;
    const details = supportDetails.trim();
    if (details.length < 10 || details.length > 600) return;
    if (!supportProfileReady) {
      setSupportNotice("Wait for your profile to finish loading before contacting support.");
      return;
    }
    supportPending.current = true;
    setIsSubmitting(true);
    setSupportNotice(null);
    try {
      if (isLiveMode) {
        supportAttempted.current = true;
        await createLiveReport({
          entityType: "profile",
          entityId: account.userId,
          reason: `Support request: ${supportTopic}`,
          details,
        }, account.userId);
      } else {
        await saveSupportRequest({
          id: `support-${randomUUID()}`,
          userId: account.userId,
          userName: currentUser.name,
          topic: supportTopic,
          details,
          createdAt: new Date().toISOString(),
          status: "open",
        }, account, () => { supportAttempted.current = true; });
      }
      if (!account.isCurrent()) return;
      supportAttempted.current = true;
      setSubmitted(true);
      setSupportNotice(isLiveMode ? "Support request sent to admin review" : "Support request saved");
      draftNavigation.allowSavedExit();
      if (isLiveMode) {
        try {
          void queryClient.invalidateQueries({ queryKey: queryKeys.moderation.queue }).catch(() => undefined);
        } catch {
          // A cache refresh cannot undo a confirmed support request.
        }
      }
    } catch {
      if (!account.isCurrent()) return;
      setSubmissionUncertain(supportAttempted.current);
      setSupportNotice(supportAttempted.current
        ? "We could not confirm your support request. It may have been received. Do not send it again yet. Your text is still here."
        : "Could not save support request. Your draft is still here. Try again.");
    } finally {
      supportPending.current = false;
      if (account.isCurrent()) setIsSubmitting(false);
    }
  }

  return (
    <View testID="settings-detail-support-form" style={[styles.controlsCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
      <View style={styles.controlSet}>
        <Text style={[styles.controlLabel, { color: colors.foreground }]}>Contact support</Text>
        <Text style={[styles.preferenceHint, { color: colors.mutedForeground }]}>Send account, safety, dating, service, or event issues to the support queue.</Text>
      </View>
      <View style={styles.optionRow}>
        {["Account", "Safety", "Dating", "Services", "Events"].map((topic) => {
          const selected = supportTopic === topic;
          return (
            <TouchableOpacity
              key={topic}
              testID={`settings-detail-support-topic-${topic.toLowerCase()}`}
              accessibilityRole="radio"
              accessibilityLabel={`Support topic: ${topic}`}
              accessibilityState={{ checked: selected, disabled: supportLocked }}
              aria-checked={selected}
              disabled={supportLocked}
              style={[styles.optionPill, { backgroundColor: selected ? colors.primary : colors.secondary }]}
              activeOpacity={0.75}
              onPress={() => changeSupportTopic(topic)}
            >
              <Text style={[styles.optionText, { color: selected ? colors.primaryButtonText : colors.primary }]}>{topic}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <View style={[styles.supportDetailsBox, { backgroundColor: colors.secondary, borderColor: colors.cardBorder }]}>
        <TextInput
          testID="settings-detail-support-details"
          accessibilityLabel="Support request details"
          value={supportDetails}
          onChangeText={changeSupportDetails}
          editable={!supportLocked}
          placeholder="Tell us what happened or what you need help with..."
          placeholderTextColor={colors.mutedForeground}
          multiline
          maxLength={600}
          style={[styles.supportDetailsInput, { color: colors.foreground }]}
          textAlignVertical="top"
        />
      </View>
      {!supportProfileReady && <Text style={[styles.preferenceHint, { color: colors.mutedForeground }]}>Wait for your profile to finish loading before contacting support.</Text>}
      {supportNotice && (
        <Text
          testID={submitted ? "settings-detail-support-success" : "settings-detail-support-error"}
          accessibilityRole={submitted ? "text" : "alert"}
          accessibilityLiveRegion="polite"
          style={[styles.supportNotice, { color: submitted ? colors.primary : colors.foreground }]}
        >{supportNotice}</Text>
      )}
      <TouchableOpacity
        testID="settings-detail-submit-support"
        accessibilityRole="button"
        accessibilityLabel="Submit support request"
        accessibilityState={{ disabled: !canSubmit, busy: isSubmitting }}
        aria-disabled={!canSubmit}
        disabled={!canSubmit}
        style={[styles.actionButton, { backgroundColor: colors.primary }, !canSubmit && styles.disabledAction]}
        activeOpacity={canSubmit ? 0.75 : 1}
        onPress={submitSupportRequest}
      >
        <Text style={[styles.actionText, { color: canSubmit ? colors.primaryButtonText : colors.mutedForeground }]}>{isSubmitting ? "Sending..." : submitted ? "Sent" : "Submit support request"}</Text>
      </TouchableOpacity>
    </View>
  );
}

type UnhideFocusTarget = React.ComponentRef<typeof TouchableOpacity> | HostInstance | null;

// Delivers one-shot accessibility focus on a real node. Native: the React Native
// accessibility focus API on the native handle (ref.focus() is only input focus and is
// not used here); web: the DOM focus equivalent, guarded separately. A null native
// handle is refused and reported so the intent can be revalidated instead of lost.
function deliverUnhideAccessibilityFocus(target: UnhideFocusTarget): boolean {
  if (!target) return false;
  if (Platform.OS === "web") {
    (target as unknown as { focus?: () => void }).focus?.();
    return true;
  }
  const handle = findNodeHandle(target as unknown as Parameters<typeof findNodeHandle>[0]);
  if (handle == null) return false;
  AccessibilityInfo.setAccessibilityFocus(handle);
  return true;
}

export default function SettingsDetailScreen() {
  const { bottomNavHeight } = useMobileLayout();
  const { colors } = useTheme();
  const { language: interfaceLanguage, setLanguage: setInterfaceLanguage, t } = useLanguage();
  const { dataSourceMode } = useAppAccess();
  const { allProfiles, currentUser, updateCurrentUserVisibility, usingLiveData, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ section?: string | string[] }>();
  const sectionKey = normalizeSectionKey(firstParam(params.section) ?? getSectionFromLocation());
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const settingsAccount = useSettingsAccount(isLiveMode ? liveCurrentUserId : currentUser.id, dataSourceMode);
  const preferencesQueryKey = useMemo(() => queryKeys.settings.preferences(liveCurrentUserId, dataSourceMode), [dataSourceMode, liveCurrentUserId]);
  const membershipQueryKey = useMemo(() => queryKeys.membership.current(liveCurrentUserId, dataSourceMode), [dataSourceMode, liveCurrentUserId]);
  const hiddenPostIdsQueryKey = useMemo(() => queryKeys.feed.hidden(liveCurrentUserId, dataSourceMode), [dataSourceMode, liveCurrentUserId]);
  const settingsContentArea = useMemo(() => `settings-${sectionKey}`, [sectionKey]);
  const isLegalPolicySection = ["legal", "privacy", "privacy-policy", "terms", "guidelines"].includes(sectionKey);
  const legalConsentQuery = useQuery({
    queryKey: ["legal-consent-status", liveCurrentUserId],
    queryFn: () => fetchMyLegalConsentStatus(),
    enabled: isLiveMode && isLegalPolicySection && Boolean(liveCurrentUserId),
    staleTime: 60_000,
  });
  const [kurdishVariant, setKurdishVariant] = useState(DEFAULT_LANGUAGE_EXTRAS.kurdishVariant);
  const [contentLanguage, setContentLanguage] = useState(DEFAULT_LANGUAGE_EXTRAS.contentLanguage);
  const [autoTranslate, setAutoTranslate] = useState(DEFAULT_LANGUAGE_EXTRAS.autoTranslate);
  const [city, setCity] = useState("");
  const [visibility, setVisibility] = useState(visibilityFromApi(currentUser.profileVisibility));
  const [ageRange, setAgeRange] = useState("24-34");
  const [distance, setDistance] = useState("80 km");
  const [genderPreference, setGenderPreference] = useState("Everyone");
  const [intent, setIntent] = useState("Any");
  const [messagePermission, setMessagePermission] = useState("Complete public profiles");
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const saveNoticeIsError = Boolean(saveNotice?.startsWith("Could not") || saveNotice === "Older requests on this device could not be linked to this account. Nothing was changed.");
  const [hiddenProfileIds, setHiddenProfileIds] = useState<string[]>([]);
  const [blockedProfileIds, setBlockedProfileIds] = useState<string[]>([]);
  const [pendingPreferenceKeys, setPendingPreferenceKeys] = useState<Set<string>>(() => new Set());
  const isSavingPreferences = useIsMutating({ mutationKey: preferencesQueryKey }) > 0 || pendingPreferenceKeys.size > 0;
  const [pendingActionLabels, setPendingActionLabels] = useState<Set<string>>(() => new Set());
  const [verificationSelfieUri, setVerificationSelfieUri] = useState<string | null>(null);
  const verificationImageUris = useMemo(() => verificationSelfieUri ? [verificationSelfieUri] : [], [verificationSelfieUri]);
  const verificationImageScope = useMemo(() => ({ account: settingsAccount, sectionKey }), [settingsAccount, sectionKey]);
  const verificationImages = usePickedImageDraft(verificationImageUris, verificationImageScope);
  const verificationPickerPending = useRef(false);
  const [isPickingVerificationSelfie, setIsPickingVerificationSelfie] = useState(false);
  const [notificationPrefs, setNotificationPrefs] = useState<Record<string, boolean>>({
    Push: false,
    Email: false,
    Sounds: true,
    "Read receipts": true,
    "Online status": true,
  });
  const [pushRegistration, setPushRegistration] = useState<PushRegistrationState | null>(null);
  const [isSendingPushTest, setIsSendingPushTest] = useState(false);
  const [photoVisibilityMode, setPhotoVisibilityMode] = useState<ProfilePhotoVisibilityMode>("visible");

  useEffect(() => {
    setSaveNotice(null);
    setPendingPreferenceKeys(new Set());
    setPendingActionLabels(new Set());
    setVerificationSelfieUri(null);
    setIsPickingVerificationSelfie(false);
    setPhotoVisibilityMode("visible");
    setIsSendingPushTest(false);
    setNotificationPrefs({ Push: false, Email: false, Sounds: true, "Read receipts": true, "Online status": true });
  }, [settingsAccount]);

  useEffect(() => {
    setSaveNotice(null);
    setVerificationSelfieUri(null);
  }, [sectionKey]);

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
    queryFn: () => isLiveMode
      ? fetchLiveUserPreferences(liveCurrentUserId)
      : fetchLocalUserPreferences(liveCurrentUserId, interfaceLanguage),
    enabled: !isSavingPreferences && (!isLiveMode || (!isCurrentUserLoading && Boolean(liveCurrentUserId))),
    refetchOnMount: "always",
  });
  const membershipQuery = useQuery({
    queryKey: membershipQueryKey,
    queryFn: () => isLiveMode ? fetchLiveMembership(liveCurrentUserId) : fetchLocalMembership(liveCurrentUserId),
    enabled: (sectionKey === "subscription" || sectionKey === "safety") && (!isLiveMode || (!isCurrentUserLoading && Boolean(liveCurrentUserId))),
    staleTime: 10_000,
    refetchOnMount: "always",
  });
  const photoPrivacyFeatureQuery = useQuery({
    queryKey: ["media-feature", "photo_blur_enabled"],
    queryFn: () => isMediaPipelineFeatureEnabled("photo_blur_enabled"),
    enabled: sectionKey === "safety" && isLiveMode && Boolean(liveCurrentUserId),
    staleTime: 60_000,
  });
  const photoPrivacyQuery = useQuery({
    queryKey: ["profile-photo-privacy", liveCurrentUserId],
    queryFn: () => fetchMyProfilePhotoPrivacy(liveCurrentUserId),
    enabled: sectionKey === "safety" && isLiveMode && photoPrivacyFeatureQuery.data === true && Boolean(liveCurrentUserId),
    staleTime: 10_000,
    refetchOnMount: "always",
  });
  const hasActiveMembership = hasActivePaidMembership(membershipQuery.data);
  const canSelectPremiumVisibility = !isLiveMode || hasActiveMembership;
  const hiddenPostIdsQuery = useQuery<string[]>({
    queryKey: hiddenPostIdsQueryKey,
    queryFn: () => isLiveMode ? fetchLiveHiddenPostIds(liveCurrentUserId) : fetchLocalHiddenPostIds(liveCurrentUserId),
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
  const unhideButtonRefs = useRef<Map<string, React.ComponentRef<typeof TouchableOpacity>>>(new Map());
  const hiddenPostsEmptyRef = useRef<HostInstance | null>(null);
  const pendingUnhideFocusRef = useRef<{ postId: string; index: number; scope: string } | null>(null);
  const unhideFocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const screenIsFocused = useIsFocused();
  const unhideFocusScope = `${dataSourceMode}:${liveCurrentUserId}:${sectionKey}:${interfaceLanguage}`;
  const hiddenPostStableIds = useMemo(() => {
    const summaries = hiddenPostSummariesQuery.data ?? [];
    const ids: string[] = [];
    summaries.forEach((post) => {
      const stableId = stablePostId(post.id);
      if (!ids.includes(stableId)) ids.push(stableId);
    });
    return ids;
  }, [hiddenPostSummariesQuery.data]);
  const hiddenAuthoritativeStableIds = useMemo(() => {
    const ids: string[] = [];
    hiddenPostIds.forEach((postId) => {
      const stableId = stablePostId(postId);
      if (!ids.includes(stableId)) ids.push(stableId);
    });
    return ids;
  }, [hiddenPostIds]);
  const cancelScheduledUnhideFocus = React.useCallback(() => {
    if (unhideFocusTimerRef.current !== null) {
      clearTimeout(unhideFocusTimerRef.current);
      unhideFocusTimerRef.current = null;
    }
  }, []);
  // Keep screen-reader focus inside Hidden posts after a user-activated Unhide removes its row:
  // the next remaining Unhide at the removed index (previous row when last), else the empty
  // state card, which is an accessible node with the localized visible label. No request is
  // created or kept on load, refetch, locale change, blur or rollback: blur and a scope change
  // (account/section/locale) discard the pending request without focusing.
  useEffect(() => {
    const request = pendingUnhideFocusRef.current;
    if (!request) return;
    if (!screenIsFocused || request.scope !== unhideFocusScope) {
      cancelScheduledUnhideFocus();
      pendingUnhideFocusRef.current = null;
      return;
    }
    if (pendingPreferenceKeys.has(`unhide-post-${toSafeTestId(request.postId)}`)) return;
    if (hiddenPostIdsQuery.isFetching || hiddenPostSummariesQuery.isFetching) return;
    if (hiddenPostIdsQuery.isError || hiddenPostSummariesQuery.isError) {
      cancelScheduledUnhideFocus();
      pendingUnhideFocusRef.current = null;
      return;
    }
    if (hiddenPostSummariesQuery.isPlaceholderData) return;
    // Rollback/failure is detected against the authoritative hidden-ID list, not summaries.
    if (hiddenAuthoritativeStableIds.includes(stablePostId(request.postId))) {
      // The action settled but the ID list still contains the target: drop the stale request
      // so no later refetch can ever consume it.
      cancelScheduledUnhideFocus();
      pendingUnhideFocusRef.current = null;
      return;
    }
    // Summaries must be settled, non-placeholder and consistent with the authoritative ID
    // list before any focus is scheduled; a placeholder/empty summary list while hidden IDs
    // remain never focuses the empty card.
    const summariesMatchIds = hiddenAuthoritativeStableIds.length === hiddenPostStableIds.length
      && hiddenAuthoritativeStableIds.every((id) => hiddenPostStableIds.includes(id));
    if (!summariesMatchIds) return;
    if (unhideFocusTimerRef.current !== null) return;
    unhideFocusTimerRef.current = setTimeout(() => {
      unhideFocusTimerRef.current = null;
      const requestNow = pendingUnhideFocusRef.current;
      if (!requestNow || requestNow.scope !== unhideFocusScope) return;
      const ids = hiddenPostStableIds;
      const nextIndex = Math.min(requestNow.index, ids.length - 1);
      const nextButton = nextIndex >= 0 ? unhideButtonRefs.current.get(ids[nextIndex]) : null;
      if (deliverUnhideAccessibilityFocus(nextButton ?? hiddenPostsEmptyRef.current)) {
        // Delivered exactly once; only a successful delivery clears the intent.
        pendingUnhideFocusRef.current = null;
      }
      // Undelivered (target not mounted yet): the intent is retained and revalidated by the
      // next relevant state change; no retry timer keeps running.
    }, 100);
    return cancelScheduledUnhideFocus;
  }, [
    cancelScheduledUnhideFocus,
    hiddenAuthoritativeStableIds,
    hiddenPostIdsQuery.isError,
    hiddenPostIdsQuery.isFetching,
    hiddenPostStableIds,
    hiddenPostSummariesQuery.isError,
    hiddenPostSummariesQuery.isFetching,
    hiddenPostSummariesQuery.isPlaceholderData,
    pendingPreferenceKeys,
    screenIsFocused,
    unhideFocusScope,
  ]);
  useEffect(() => () => {
    cancelScheduledUnhideFocus();
    pendingUnhideFocusRef.current = null;
    unhideButtonRefs.current.clear();
  }, [cancelScheduledUnhideFocus]);
  const verificationQuery = useQuery<ProfileVerificationSummary | null>({
    queryKey: ["profile-verification", liveCurrentUserId],
    queryFn: () => fetchSupabaseProfileVerification(liveCurrentUserId),
    enabled: sectionKey === "verification" && isLiveMode && Boolean(liveCurrentUserId),
    staleTime: 10_000,
    refetchOnMount: "always",
  });
  const verificationResumeQuery = useQuery({
    queryKey: ["profile-verification-resume", liveCurrentUserId],
    queryFn: () => fetchVerificationResumeState(liveCurrentUserId),
    enabled: sectionKey === "verification" && isLiveMode && Boolean(liveCurrentUserId),
    staleTime: 0,
    refetchOnMount: "always",
  });

  useEffect(() => {
    if (photoPrivacyQuery.data?.visibilityMode) {
      setPhotoVisibilityMode(photoPrivacyQuery.data.visibilityMode);
    }
  }, [photoPrivacyQuery.data?.visibilityMode]);
  const settingsContentQuery = useQuery({
    queryKey: queryKeys.content.blocks(settingsContentArea),
    queryFn: () => fetchLiveAppContentBlocks(settingsContentArea),
    enabled: isLiveMode,
    staleTime: 5 * 60_000,
    retry: 1,
  });
  const config = useMemo(() => {
    const baseConfig = configWithLiveContentBlocks(detailContent[sectionKey] ?? detailContent.help, settingsContentQuery.data);
    if (!isLiveMode && sectionKey === "delete-account") {
      return {
        ...baseConfig,
        subtitle: "Demo requests stay on this device and are not sent to administrators.",
        sections: [{ title: "Demo account", body: "This only saves a demo deletion request on this device. Your account and messages will not be deleted.", actionLabel: "Delete Account" }],
      };
    }
    if (sectionKey === "verification") {
      const latestStatus = verificationQuery.data?.status;
      const statusCopy = currentUser.verified || latestStatus === "approved"
        ? "Your profile is verified. Verification status is used across dating, services, events, and admin review."
        : latestStatus === "pending"
          ? "Your selfie verification is waiting for admin review. Keep your profile photos clear while it is reviewed."
          : latestStatus === "rejected"
            ? `Verification was rejected${verificationQuery.data?.rejectionReason ? `: ${verificationQuery.data.rejectionReason}` : "."} Submit a clearer selfie to try again.`
            : "Submit a clear selfie so moderation can verify that your profile photos represent a real person.";
      return {
        ...baseConfig,
        sections: [
          {
            title: "Status",
            body: statusCopy,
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
  }, [currentUser.verified, isLiveMode, membershipQuery.data, membershipQuery.isLoading, sectionKey, settingsContentQuery.data, verificationQuery.data]);
  const Icon = config.icon;
  const publicPolicyDocument = getSettingsPublicDocument(sectionKey);
  const publicPolicyUrl = publicPolicyDocument ? getPublicDocumentUrl(publicPolicyDocument) : null;

  const preferencesMutation = useMutation({
    mutationKey: preferencesQueryKey,
    mutationFn: async ({ updates, account }: { updates: Partial<LiveUserPreference>; account: SettingsAccount; preferenceKey: string; onRollback?: () => void }) => {
      if (!account.userId || !account.isCurrent()) {
        throw new Error("Missing current user");
      }

      // An older read must not replace an optimistic choice while it is saved.
      await queryClient.cancelQueries({ queryKey: preferencesQueryKey });
      if (!account.isCurrent()) throw new Error("Missing current user");
      return updateLiveUserPreferences(updates, account.userId);
    },
    onSuccess: (preferences, { account }) => {
      if (!account.isCurrent()) return;
      queryClient.setQueryData(preferencesQueryKey, preferences);
      queryClient.setQueryData<UserProfile | undefined>(queryKeys.profiles.currentUser, (previous) => previous
        ? { ...previous, profileVisibility: preferences.profileVisibility }
        : previous);
      updateCurrentUserVisibility(preferences.profileVisibility);
      setSaveNotice("Settings saved");
    },
    onError: (_error, { account, onRollback }) => {
      if (!account.isCurrent()) return;
      onRollback?.();
      setSaveNotice("Could not save setting");
    },
    onSettled: (_data, _error, { account, preferenceKey, updates }) => {
      if (!account.isCurrent()) return;
      setPreferencePending(preferenceKey, false);
      if (updates.hiddenProfileIds || updates.blockedProfileIds) {
        void queryClient.invalidateQueries({ queryKey: preferencesQueryKey }).catch(() => {});
        void queryClient.invalidateQueries({ queryKey: ["beta-synthetic-profile-engagement"] }).catch(() => {});
      }
    },
  });

  const verificationMutation = useMutation({
    mutationFn: ({ selfieUri, account }: {
      selfieUri?: string; account: SettingsAccount; imageReader: { release: () => void };
    }) => {
      if (!account.userId || !account.isCurrent()) throw new Error("Missing current user");
      return submitSupabaseProfileVerification(account.userId, selfieUri);
    },
    onSuccess: (verification, { account, selfieUri }) => {
      if (!account.isCurrent()) return;
      setVerificationSelfieUri(current => current === selfieUri ? null : current);
      void queryClient.invalidateQueries({ queryKey: ["profile-verification", account.userId] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.profiles.currentUser });
      setSaveNotice(verification.status === "pending" ? "Selfie verification sent to review" : "Verification status updated");
    },
    onError: (error, { account }) => {
      if (!account.isCurrent()) return;
      setSaveNotice(error instanceof Error ? error.message : "Could not send verification request");
    },
    onSettled: (_data, _error, { account, imageReader }) => {
      imageReader.release();
      if (!account.isCurrent()) return;
      setActionPending("Submit Selfie Verification", false);
      void queryClient.invalidateQueries({ queryKey: ["profile-verification-resume", account.userId] });
      void queryClient.invalidateQueries({ queryKey: ["profile-verification", account.userId] });
    },
  });

  const photoPrivacyMutation = useMutation({
    mutationFn: ({ mode, account }: { mode: ProfilePhotoVisibilityMode; previousMode: ProfilePhotoVisibilityMode; account: SettingsAccount }) => {
      if (!account.isCurrent()) throw new Error("Not signed in");
      return setMyProfilePhotoVisibility(mode, account.userId);
    },
    onSuccess: (settings, { mode, account }) => {
      if (!account.isCurrent()) return;
      const nextMode = (settings?.visibility_mode ?? mode) as ProfilePhotoVisibilityMode;
      setPhotoVisibilityMode(nextMode);
      queryClient.setQueryData(["profile-photo-privacy", account.userId], {
        visibilityMode: nextMode,
        protectNativeCapture: settings?.protect_native_capture !== false,
      });
      setSaveNotice("Photo privacy saved");
    },
    onError: (error, { account, previousMode }) => {
      if (!account.isCurrent()) return;
      setPhotoVisibilityMode(previousMode);
      setSaveNotice(error instanceof Error ? error.message : "Could not save photo privacy");
    },
  });

  const accountDeletionMutation = useMutation({
    mutationFn: ({ account }: { account: SettingsAccount }) => deleteLiveAccount(account.userId, account.isCurrent),
    onSuccess: (completed, { account }) => {
      if (!completed || !account.isCurrent()) return;
      queryClient.clear();
      router.replace("/auth");
    },
    onError: (_error, { account }) => {
      if (!account.isCurrent()) return;
      setSaveNotice("Could not delete account");
    },
    onSettled: (_data, _error, { account }) => {
      if (!account.isCurrent()) return;
      setActionPending("Delete Account", false);
    },
  });

  async function saveLocalVerificationRequest() {
    const account = settingsAccount;
    if (!account.isCurrent() || isLiveMode) return;
    const localReport: ModerationItem = {
      id: createLocalRequestId("local-verification"),
      category: "profile",
      title: "Verification request",
      reason: "Verification request",
      reportedBy: currentUser.name,
      reportedAt: "Just now",
      severity: "medium",
      status: "open",
      target: currentUser.id,
    };
    try {
      await appendLocalModerationItem(account.userId, localReport, account.isCurrent);
      if (!account.isCurrent()) return;
      setSaveNotice("Demo verification request saved on this device. It has not been sent for review.");
    } catch (error) {
      if (!account.isCurrent()) return;
      setSaveNotice(error instanceof LocalModerationStorageError ? error.message : "Could not save verification request");
    }
  }

  async function saveLocalAccountDeletionRequest() {
    const account = settingsAccount;
    if (!account.isCurrent()) return;
    if (isLiveMode) {
      throw new Error("Live account deletion must use the connected account service.");
    }

    const localReport: ModerationItem = {
      id: createLocalRequestId("local-account-delete"),
      category: "profile",
      title: "Account deletion request",
      reason: "Account deletion request",
      reportedBy: currentUser.name,
      reportedAt: "Just now",
      severity: "medium",
      status: "open",
      target: currentUser.id,
    };
    try {
      await appendLocalModerationItem(account.userId, localReport, account.isCurrent);
      if (!account.isCurrent()) return;
      setSaveNotice("Demo deletion request saved on this device. Your account has not been deleted.");
    } catch (error) {
      if (!account.isCurrent()) return;
      setSaveNotice(error instanceof LocalModerationStorageError ? error.message : "Could not save account deletion request");
    }
  }

  useEffect(() => {
    if (!preferencesQuery.data || preferencesQuery.isFetching || isSavingPreferences) {
      return;
    }

    const savedLanguage: AppLanguage = normalizeAppLanguage(preferencesQuery.data.language);
    void setInterfaceLanguage(savedLanguage);
    setKurdishVariant(preferencesQuery.data.languageExtras?.kurdishVariant ?? DEFAULT_LANGUAGE_EXTRAS.kurdishVariant);
    setContentLanguage(preferencesQuery.data.languageExtras?.contentLanguage ?? DEFAULT_LANGUAGE_EXTRAS.contentLanguage);
    setAutoTranslate(preferencesQuery.data.languageExtras?.autoTranslate ?? DEFAULT_LANGUAGE_EXTRAS.autoTranslate);
    setCity(preferencesQuery.data.city);
    setVisibility(visibilityFromApi(preferencesQuery.data.profileVisibility));
    setAgeRange(preferencesQuery.data.ageRange);
    setDistance(preferencesQuery.data.distance);
    setGenderPreference(preferencesQuery.data.genderPreference ?? "Everyone");
    setIntent(preferencesQuery.data.intent);
    setMessagePermission(messagePermissionFromApi(preferencesQuery.data.messagePermission));
    setNotificationPrefs(preferencesQuery.data.notifications);
    setHiddenProfileIds(preferencesQuery.data.hiddenProfileIds ?? []);
    setBlockedProfileIds(preferencesQuery.data.blockedProfileIds ?? []);
  }, [isSavingPreferences, preferencesQuery.data, preferencesQuery.isFetching, setInterfaceLanguage]);

  if (sectionKey !== "help" && usingLiveData && (isCurrentUserLoading || isCurrentUserError)) {
    return (
      <>
        <Stack.Screen options={{ title: config.title, headerShown: true, headerLeft: () => <HeaderBackButton fallback="/profile/settings" />, headerShadowVisible: false, headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.foreground }} />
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
    const account = settingsAccount;
    if (!account.isCurrent()) return;
    if (shouldStartPending && pendingPreferenceKeys.has(preferenceKey)) {
      return;
    }

    setSaveNotice(null);

    if (isLiveMode && !liveCurrentUserId) {
      onRollback?.();
      setSaveNotice("Wait for your profile to finish loading before saving.");
      return;
    }
    if (isLiveMode && updates.profileVisibility === "premium" && !canSelectPremiumVisibility) {
      onRollback?.();
      setSaveNotice("Premium visibility requires an active paid membership.");
      return;
    }

    if (shouldStartPending) {
      setPreferencePending(preferenceKey, true);
    }
    if (isLiveMode) {
      preferencesMutation.mutate({ updates, account, preferenceKey, onRollback });
      return;
    }

    void updateLocalUserPreferences(updates, liveCurrentUserId).then((preferences) => {
      if (!account.isCurrent()) return;
      queryClient.setQueryData(preferencesQueryKey, preferences);
      if (updates.profileVisibility) {
        updateCurrentUserVisibility(preferences.profileVisibility);
      }
      setSaveNotice("Settings saved");
    }).catch(() => {
      if (!account.isCurrent()) return;
      onRollback?.();
      setSaveNotice("Could not save setting");
    }).finally(() => {
      if (!account.isCurrent()) return;
      setPreferencePending(preferenceKey, false);
    });
  }

  function saveLanguageExtras(updates: Partial<LanguagePreferenceExtras>, onRollback?: () => void, preferenceKey = "language-extras") {
    const nextExtras: LanguagePreferenceExtras = {
      kurdishVariant,
      contentLanguage,
      autoTranslate,
      ...updates,
    };
    savePreference({ languageExtras: nextExtras }, onRollback, preferenceKey);
  }


  function handleAction(label?: string) {
    const account = settingsAccount;
    if (!account.isCurrent()) return;
    if (label && pendingActionLabels.has(label)) {
      return;
    }

    // A general concern has no report target. Use the existing support form.
    if (label === "Report a concern" || label === "Contact support") {
      router.push({ pathname: "/settings-detail", params: { section: "help" } } as never);
      return;
    }
    if (label === "Review privacy settings") {
      router.push({ pathname: "/settings-detail", params: { section: "safety" } } as never);
      return;
    }
    if (label === "Read safety guidance") {
      router.push({ pathname: "/settings-detail", params: { section: "guidelines" } } as never);
      return;
    }

    if (label === "Open Premium") {
      router.push("/premium");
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
        setSaveNotice("Choose a selfie photo before submitting verification.");
        setActionPending(label, false);
      } else {
        void saveLocalVerificationRequest().finally(() => { if (account.isCurrent()) setActionPending(label, false); });
      }
      return;
    }
    if (label === "Download My Data") {
      const account = settingsAccount;
      if (!account.isCurrent()) return;
      if (!isLiveMode) {
        setSaveNotice("Data export is available when connected to your live account.");
        return;
      }
      setActionPending(label, true);
      void exportAndSaveLivePersonalData().then(() => {
        if (!account.isCurrent()) return;
        setSaveNotice("Your private data export is ready.");
      }).catch((error) => {
        if (!account.isCurrent()) return;
        const message = error instanceof Error ? error.message : "Could not create your data export.";
        setSaveNotice(message.includes("15 minutes") ? message : "Could not create your data export.");
      }).finally(() => { if (account.isCurrent()) setActionPending(label, false); });
      return;
    }
    if (label === "Delete Account") {
      confirmAccountDeletion();
    }
  }

  function confirmAccountDeletion() {
    const account = settingsAccount;
    const title = isLiveMode ? "Delete account?" : "Request account deletion?";
    const message = isLiveMode
      ? "Your profile will be hidden, active sessions revoked, and the account placed into the deletion process. Limited records may be retained when legally required. You will be signed out immediately."
      : "This only saves a demo deletion request on this device. Your account and messages will not be deleted.";
    const deleteAccount = () => {
      if (!account.isCurrent()) return;
      if (pendingActionLabels.has("Delete Account")) {
        return;
      }

      setActionPending("Delete Account", true);
      if (isLiveMode) {
        accountDeletionMutation.mutate({ account });
        return;
      }

      void saveLocalAccountDeletionRequest().finally(() => { if (account.isCurrent()) setActionPending("Delete Account", false); });
    };

    if (Platform.OS === "web" && typeof window !== "undefined" && typeof window.confirm === "function") {
      const confirmed = window.confirm(`${t(title)}\n\n${t(message)}`);
      if (confirmed) {
        deleteAccount();
      } else if (account.isCurrent()) {
        setActionPending("Delete Account", false);
      }
      return;
    }

    Alert.alert(title, message, [
      { text: "Cancel", style: "cancel", onPress: () => { if (account.isCurrent()) setActionPending("Delete Account", false); } },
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

  function renderLanguageExtraOptionSet(label: string, options: string[], value: string, onChange: (next: string) => void, toExtras: (next: string) => Partial<LanguagePreferenceExtras>) {
    const preferenceKey = `language-${toSafeTestId(label)}`;
    const isPending = pendingPreferenceKeys.has(preferenceKey);
    return (
      <View style={styles.controlSet}>
        <Text style={[styles.controlLabel, { color: colors.foreground }]}>{label}</Text>
        <View style={styles.optionRow}>
          {options.map((option) => {
            const selected = option === value;
            const premiumUnavailable = label === "Full profile visibility" && option === "Premium Only" && !canSelectPremiumVisibility;
            const disabled = !COMMUNITY_LANGUAGE_TOOLS_AVAILABLE || selected || isPending || premiumUnavailable;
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
                  saveLanguageExtras(toExtras(option), () => onChange(previousValue), preferenceKey);
                }}
              >
                <Text style={[styles.optionText, { color: selected ? colors.primaryButtonText : colors.primary }]}>{option}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        {label === "Full profile visibility" && !canSelectPremiumVisibility ? (
          <Text style={[styles.preferenceHint, { color: colors.mutedForeground }]}>
            Premium visibility requires an active paid membership.
          </Text>
        ) : null}
      </View>
    );
  }

  function renderLanguageControls() {
    const translatePreferenceKey = "language-auto-translate";
    const isTranslatePending = pendingPreferenceKeys.has(translatePreferenceKey);
    const translationDisabled = !COMMUNITY_LANGUAGE_TOOLS_AVAILABLE || isTranslatePending;
    return (
      <View testID="settings-detail-language-pack" style={[styles.controlsCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
        <View style={styles.controlSet}>
          <Text style={[styles.controlLabel, { color: colors.foreground }]}>App language</Text>
          <View style={styles.optionRow}>
            {APP_LANGUAGES.map((option) => {
              const selected = option.code === interfaceLanguage;
              const preferenceKey = `app-language-${option.code}`;
              const isPending = isSavingPreferences || pendingPreferenceKeys.has(preferenceKey);
              return (
                <TouchableOpacity
                  key={option.code}
                  testID={`settings-detail-app-language-${option.code}`}
                  accessibilityRole="radio"
                  accessibilityLabel={`App language: ${option.label}`}
                  accessibilityState={{ checked: selected, disabled: isPending, busy: isPending }}
                  aria-checked={selected}
                  aria-disabled={isPending}
                  disabled={isPending}
                  style={[styles.optionPill, { backgroundColor: selected ? colors.primary : colors.secondary }, isPending && { opacity: 0.55 }]}
                  activeOpacity={isPending ? 1 : 0.75}
                  onPress={() => {
                    if (selected || isPending) return;
                    const previousLanguage = interfaceLanguage;
                    const nextLanguage = option.code as AppLanguage;
                    void setInterfaceLanguage(nextLanguage);
                    savePreference(
                      { language: nextLanguage },
                      () => void setInterfaceLanguage(previousLanguage),
                      preferenceKey,
                    );
                  }}
                >
                  <Text style={[styles.optionText, { color: selected ? colors.primaryButtonText : colors.primary }]}>{option.nativeLabel}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
        <Text style={[styles.preferenceHint, { color: colors.mutedForeground }]}>Choose your interface language. Sorani uses a complete right-to-left layout.</Text>
        <MemberTranslationSettings />
        <View testID="settings-community-language-unavailable" style={styles.controlSet}>
          <Text style={[styles.controlLabel, { color: colors.foreground }]}>Community language tools</Text>
          <Text style={[styles.preferenceHint, { color: colors.mutedForeground }]}>Not available yet. Saved preferences are kept, but community content stays in its original language.</Text>
        </View>
        {renderLanguageExtraOptionSet("Kurdish variant", ["Sorani", "Kurmanji", "Zazaki", "Mixed"], kurdishVariant, setKurdishVariant, (next) => ({ kurdishVariant: next }))}
        {renderLanguageExtraOptionSet("Content language", ["Same as app", "English", "Kurdish", "Norwegian", "Arabic"], contentLanguage, setContentLanguage, (next) => ({ contentLanguage: next }))}
        <TouchableOpacity
          testID="settings-detail-toggle-auto-translate"
          accessibilityRole="switch"
          accessibilityLabel="Community translation unavailable"
          accessibilityState={{ checked: COMMUNITY_LANGUAGE_TOOLS_AVAILABLE && autoTranslate, disabled: translationDisabled, busy: isTranslatePending }}
          aria-checked={COMMUNITY_LANGUAGE_TOOLS_AVAILABLE && autoTranslate}
          aria-disabled={translationDisabled}
          disabled={translationDisabled}
          style={styles.toggleRow}
          activeOpacity={translationDisabled ? 1 : 0.75}
          onPress={() => {
            if (translationDisabled) return;
            const previousValue = autoTranslate;
            const nextValue = !previousValue;
            setAutoTranslate(nextValue);
            saveLanguageExtras({ autoTranslate: nextValue }, () => setAutoTranslate(previousValue), translatePreferenceKey);
          }}
        >
          <View style={styles.toggleTextBlock}>
            <Text style={[styles.controlLabel, { color: colors.foreground }]}>Auto-translate community text</Text>
            <Text style={[styles.preferenceHint, { color: colors.mutedForeground }]}>Not available yet</Text>
          </View>
          <View style={[styles.toggleTrack, { backgroundColor: COMMUNITY_LANGUAGE_TOOLS_AVAILABLE && autoTranslate ? colors.primary : colors.border }]}>
            <View style={[styles.toggleThumb, COMMUNITY_LANGUAGE_TOOLS_AVAILABLE && autoTranslate && styles.toggleThumbOn]} />
          </View>
        </TouchableOpacity>
      </View>
    );
  }


  function renderCityPreference() {
    const preferenceKey = "discovery-city";
    const isPending = pendingPreferenceKeys.has(preferenceKey);
    const savedCity = preferencesQuery.data?.city ?? "";

    const saveCity = () => {
      const nextCity = city.trim();
      if (nextCity === savedCity) {
        return;
      }
      const previousCity = savedCity;
      setCity(nextCity);
      savePreference({ city: nextCity }, () => setCity(previousCity), preferenceKey);
    };

    const clearCity = () => {
      if (!city && !savedCity) {
        return;
      }
      const previousCity = savedCity;
      setCity("");
      savePreference({ city: "" }, () => setCity(previousCity), preferenceKey);
    };

    return (
      <View style={styles.controlSet}>
        <Text style={[styles.controlLabel, { color: colors.foreground }]}>Discovery city</Text>
        <View style={[styles.textPreferenceRow, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
          <TextInput
            testID="settings-detail-discovery-city-input"
            value={city}
            onChangeText={setCity}
            onBlur={saveCity}
            onSubmitEditing={saveCity}
            placeholder="City, country or online"
            placeholderTextColor={colors.mutedForeground}
            editable={!isPending}
            returnKeyType="done"
            maxLength={120}
            style={[styles.textPreferenceInput, { color: colors.foreground }]}
          />
          <TouchableOpacity
            testID="settings-detail-discovery-city-clear"
            accessibilityRole="button"
            accessibilityLabel="Clear discovery city"
            accessibilityState={{ disabled: isPending || (!city && !savedCity), busy: isPending }}
            aria-disabled={isPending || (!city && !savedCity)}
            disabled={isPending || (!city && !savedCity)}
            style={[styles.clearTextPreferenceButton, { backgroundColor: colors.card }, (isPending || (!city && !savedCity)) && styles.disabledAction]}
            activeOpacity={isPending ? 1 : 0.75}
            onPress={clearCity}
          >
            <Text style={[styles.clearTextPreferenceText, { color: colors.primary }]}>{isPending ? "Saving" : "Clear"}</Text>
          </TouchableOpacity>
        </View>
        <Text style={[styles.preferenceHint, { color: colors.mutedForeground }]}>{city.trim() ? "Used to prioritize nearby discovery results." : "Not set. Discovery will not be locked to a hardcoded city."}</Text>
      </View>
    );
  }

  async function handleNotificationToggle(preferenceKey: string, value: boolean) {
    const account = settingsAccount;
    if (!account.isCurrent()) return;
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
          if (!account.isCurrent()) return;
          setPushRegistration(registration);
          if (registration.status !== "registered") {
            setNotificationPrefs({ ...previousPrefs, Push: false });
            setSaveNotice(registration.message);
            setPreferencePending(pendingKey, false);
            return;
          }
          setSaveNotice(`Push notifications enabled. ${getPushTokenPreview(registration.token)}`);
        } else {
          await unregisterForPushNotifications(account.userId, { registerDevice: isLiveMode });
          if (!account.isCurrent()) return;
          await clearStoredPushRegistration(liveCurrentUserId, { registerDevice: isLiveMode });
          if (!account.isCurrent()) return;
          setPushRegistration(null);
        }
      }
    } catch {
      if (!account.isCurrent()) return;
      setNotificationPrefs(previousPrefs);
      setSaveNotice("Could not update notification setting");
      setPreferencePending(pendingKey, false);
      return;
    }

    if (!account.isCurrent()) return;
    const privacyUpdates: Partial<LiveUserPreference> = {};
    if (preferenceKey === "Online status") {
      privacyUpdates.showOnlineStatus = nextValue;
    }
    if (preferenceKey === "Read receipts") {
      privacyUpdates.showReadReceipts = nextValue;
    }

    savePreference({ notifications: { [preferenceKey]: nextValue }, ...privacyUpdates }, () => setNotificationPrefs(previousPrefs), pendingKey, false);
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
        <Text style={[styles.controlLabel, styles.toggleLabel, { color: colors.foreground }]}>{label}</Text>
        <View testID="settings-toggle-track" style={[styles.toggleTrack, { backgroundColor: value ? colors.primary : colors.border }]}>
          <View testID="settings-toggle-thumb" style={[styles.toggleThumb, value && styles.toggleThumbOn]} />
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
    const unhidePostPromise = isLiveMode
      ? unhideLiveFeedPost(postId, liveCurrentUserId)
      : unhideLocalFeedPost(liveCurrentUserId, postId);
    void unhidePostPromise
      .then((nextIds) => {
        queryClient.setQueryData<string[]>(hiddenPostIdsQueryKey, nextIds);
        if (!isLiveMode) {
          queryClient.setQueriesData<string[]>({ queryKey: ["feed-hidden", "local"] }, (previous = []) => (
            previous.filter((id) => stablePostId(id) !== targetPostId)
          ));
        }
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
          <View
            ref={hiddenPostsEmptyRef}
            testID="settings-detail-hidden-posts-list-empty"
            accessible
            accessibilityRole="text"
            accessibilityLabel={isLoadingHiddenPosts ? t("Loading hidden posts...") : t("No hidden posts")}
            style={[styles.emptyBlockedCard, { backgroundColor: colors.secondary }]}
          >
            <FileText size={17} color={colors.mutedForeground} />
            <Text style={[styles.emptyBlockedText, { color: colors.mutedForeground }]}>{isLoadingHiddenPosts ? "Loading hidden posts..." : "No hidden posts"}</Text>
          </View>
        ) : (
          <View testID="settings-detail-hidden-posts-list" style={styles.blockedList}>
            {uniqueHiddenPosts.map((post, postIndex) => {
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
                    ref={(node) => {
                      if (node) unhideButtonRefs.current.set(stablePostId(post.id), node);
                      else unhideButtonRefs.current.delete(stablePostId(post.id));
                    }}
                    testID={`settings-detail-unhide-post-${toSafeTestId(post.id)}`}
                    accessibilityRole="button"
                    accessibilityLabel={t("Unhide post {{current}} of {{total}} by {{author}}", { current: postIndex + 1, total: uniqueHiddenPosts.length, author: post.author })}
                    accessibilityState={{ disabled: isPending, busy: isPending }}
                    aria-disabled={isPending}
                    disabled={isPending}
                    style={[styles.unblockButton, { backgroundColor: colors.card }, isPending && styles.disabledAction]}
                    activeOpacity={isPending ? 1 : 0.75}
                    onPress={() => {
                      if (isPending || !screenIsFocused) return;
                      pendingUnhideFocusRef.current = { postId: post.id, index: postIndex, scope: unhideFocusScope };
                      handleUnhidePost(post.id);
                    }}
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

  async function pickVerificationSelfie() {
    const account = settingsAccount;
    if (!account.isCurrent() || verificationPickerPending.current) return;
    verificationPickerPending.current = true;
    setIsPickingVerificationSelfie(true);
    const imageLease = createPickedImageLease();
    try {
      const pickedUris = await pickImageUris({
        isCurrent: account.isCurrent,
        lease: imageLease,
        allowsEditing: true,
        allowsMultipleSelection: false,
        aspect: [1, 1],
        errorMessage: "Could not open your photo library. Try again with a clear selfie image.",
        errorTitle: "Could not choose selfie",
        permissionMessage: "Allow photo access to choose a clear selfie for profile verification.",
        permissionTitle: "Photo access needed",
        quality: 0.88,
        selectionLimit: 1,
      });
      if (!account.isCurrent()) return;
      const nextUri = pickedUris[0] ?? null;
      if (nextUri && verificationImages.hold(imageLease, [nextUri])) {
        setVerificationSelfieUri(nextUri);
        setSaveNotice(null);
      }
    } catch {
      if (account.isCurrent() && verificationImages.active) setSaveNotice("Could not open your photo library. Try again with a clear selfie image.");
    } finally {
      imageLease.release();
      verificationPickerPending.current = false;
      if (account.isCurrent()) setIsPickingVerificationSelfie(false);
    }
  }

  function submitVerificationSelfie() {
    const account = settingsAccount;
    if (!account.isCurrent() || verificationPickerPending.current) return;
    if (!isLiveMode) {
      setActionPending("Request Verification", true);
      void saveLocalVerificationRequest().finally(() => { if (account.isCurrent()) setActionPending("Request Verification", false); });
      return;
    }

    if (!verificationSelfieUri && !verificationResumeQuery.data?.canResume) {
      setSaveNotice("Choose a clear selfie before submitting verification.");
      return;
    }

    setActionPending("Submit Selfie Verification", true);
    // Capture before mutate: an offline mutation can wait until after this form unmounts.
    const imageReader = verificationImages.retain(verificationSelfieUri ? [verificationSelfieUri] : []);
    try {
      verificationMutation.mutate({ selfieUri: verificationSelfieUri ?? undefined, account, imageReader });
    } catch {
      imageReader.release();
      if (account.isCurrent()) {
        setActionPending("Submit Selfie Verification", false);
        setSaveNotice("Could not send verification request");
      }
    }
  }

  function renderVerificationControls() {
    const latestStatus = currentUser.verified ? "approved" : verificationQuery.data?.status ?? "unverified";
    const isPending = pendingActionLabels.has("Submit Selfie Verification")
      || (verificationMutation.isPending && verificationMutation.variables?.account === settingsAccount);
    const canResume = verificationResumeQuery.data?.canResume === true;
    const needsHelp = verificationResumeQuery.data?.needsHelp === true;
    const checking = isLiveMode && (verificationQuery.isFetching || verificationResumeQuery.isFetching);
    const checkFailed = isLiveMode && (verificationQuery.isError || verificationResumeQuery.isError);
    const requestActive = latestStatus === "approved" || latestStatus === "pending";
    const showSubmission = !requestActive || canResume || needsHelp || checkFailed;
    const pickDisabled = isPickingVerificationSelfie || isPending || checking || checkFailed || needsHelp || canResume || requestActive;
    const submitDisabled = isPickingVerificationSelfie || isPending || checking || checkFailed || needsHelp || (!canResume && (!verificationSelfieUri || requestActive));
    const statusLabel = needsHelp ? "Verification needs help" : latestStatus === "approved"
      ? "Verified"
      : latestStatus === "pending"
        ? "Pending review"
        : latestStatus === "rejected"
          ? "Needs new selfie"
          : latestStatus === "hidden" || latestStatus === "deleted"
            ? "Review unavailable"
          : "Not verified";
    const statusBody = needsHelp
      ? verificationResumeQuery.data?.helpReason === "unreadable"
        ? "We could not safely read your saved verification attempt. Your saved information is unchanged. Contact support before sending another selfie."
        : "We could not safely reconnect an older verification attempt. Your saved information is unchanged. Contact support before sending another selfie."
      : checkFailed
      ? "Could not check verification request"
      : canResume
        ? "An interrupted submission is ready to continue with your previously uploaded selfie."
      : verificationQuery.isLoading
      ? "Checking your latest verification request..."
      : latestStatus === "approved"
        ? "Your profile has a verified trust signal."
        : latestStatus === "pending"
          ? "Your request is in the admin queue. Keep your profile photos clear while it is reviewed."
          : latestStatus === "rejected"
            ? "Choose a clearer selfie and submit again when you are ready."
            : latestStatus === "hidden" || latestStatus === "deleted"
              ? "This request is no longer active. Submit a new selfie if you want verification."
              : "Upload one clear selfie. It is private and only used for admin review.";
    const reviewSteps = [
      { title: "Clear selfie", body: "Face visible, no group photo, no heavy filter." },
      { title: "Profile match", body: "Moderation compares it with your public profile photos." },
      { title: "Admin decision", body: "Approved profiles get a trust signal; rejected requests can be resubmitted." },
    ];

    return (
      <View style={[styles.controlsCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
        <View style={[styles.verificationStatusCard, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
          <View style={[styles.verificationStatusIcon, { backgroundColor: latestStatus === "approved" ? colors.success + "18" : colors.primary + "16" }]}>
            {latestStatus === "approved" ? <ShieldCheck size={20} color={colors.success} /> : <Shield size={20} color={colors.primary} />}
          </View>
          <View style={styles.verificationStatusTextBlock}>
            <Text style={[styles.pushStatusTitle, { color: colors.foreground }]}>{statusLabel}</Text>
            <Text style={[styles.pushStatusBody, { color: colors.mutedForeground }]}>
              {statusBody}
            </Text>
          </View>
        </View>

        {needsHelp ? (
          <TouchableOpacity
            testID="settings-detail-verification-help"
            accessibilityRole="button"
            accessibilityLabel="Contact support"
            style={[styles.actionButton, { backgroundColor: colors.primary, minHeight: 48 }]}
            onPress={() => {
              if (!settingsAccount.isCurrent()) return;
              router.push({ pathname: "/settings-detail", params: { section: "help" } });
            }}
          >
            <View style={styles.inlineButtonContent}>
              <HelpCircle size={18} color={colors.primaryButtonText} />
              <Text style={[styles.actionText, { color: colors.primaryButtonText }]}>Contact support</Text>
            </View>
          </TouchableOpacity>
        ) : null}

        {checkFailed || needsHelp ? (
          <TouchableOpacity
            testID="settings-detail-retry-verification-status"
            accessibilityRole="button"
            accessibilityLabel="Try again"
            accessibilityState={{ disabled: checking, busy: checking }}
            disabled={checking}
            style={[styles.actionButton, { backgroundColor: colors.secondary, minHeight: 48 }, checking && styles.disabledAction]}
            onPress={() => {
              if (!settingsAccount.isCurrent()) return;
              void verificationQuery.refetch();
              void verificationResumeQuery.refetch();
            }}
          >
            <View style={styles.inlineButtonContent}>
              <RefreshCw size={18} color={colors.primary} />
              <Text style={[styles.actionText, { color: colors.primary }]}>Try again</Text>
            </View>
          </TouchableOpacity>
        ) : null}

        {showSubmission ? <>
        <View testID="settings-detail-verification-checklist" style={styles.verificationChecklist}>
          <Text style={[styles.pushStatusTitle, { color: colors.foreground }]}>Review checklist</Text>
          {reviewSteps.map((step, index) => (
            <View key={step.title} style={styles.verificationStepRow}>
              <View style={[styles.verificationStepNumber, { backgroundColor: colors.primary + "18" }]}>
                <Text style={[styles.verificationStepNumberText, { color: colors.primary }]}>{index + 1}</Text>
              </View>
              <View style={styles.verificationStatusTextBlock}>
                <Text style={[styles.blockedName, { color: colors.foreground }]}>{step.title}</Text>
                <Text style={[styles.blockedMeta, { color: colors.mutedForeground }]}>{step.body}</Text>
              </View>
            </View>
          ))}
        </View>

        {verificationSelfieUri ? (
          <View style={[styles.selfiePreviewCard, { borderColor: colors.border, backgroundColor: colors.secondary }]}>
            <Image source={{ uri: verificationSelfieUri }} style={styles.selfiePreviewImage} />
            <View style={styles.selfiePreviewTextBlock}>
              <Text style={[styles.blockedName, { color: colors.foreground }]}>Selfie selected</Text>
              <Text style={[styles.blockedMeta, { color: colors.mutedForeground }]}>Make sure your face is clear and matches your profile photos.</Text>
            </View>
          </View>
        ) : null}

        <TouchableOpacity
          testID="settings-detail-pick-verification-selfie"
          accessibilityRole="button"
          accessibilityLabel="Choose verification selfie"
          style={[styles.actionButton, { backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }, pickDisabled && styles.disabledAction]}
          accessibilityState={{ disabled: pickDisabled, busy: isPickingVerificationSelfie }}
          disabled={pickDisabled}
          activeOpacity={pickDisabled ? 1 : 0.75}
          onPress={pickVerificationSelfie}
        >
          <View style={styles.inlineButtonContent}>
            <Camera size={18} color={colors.primary} />
            <Text style={[styles.actionText, { color: colors.primary }]}>{verificationSelfieUri ? "Choose another selfie" : "Choose selfie"}</Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          testID="settings-detail-submit-verification-selfie"
          accessibilityRole="button"
          accessibilityLabel={canResume ? "Continue verification submission" : "Submit selfie verification"}
          accessibilityState={{ disabled: submitDisabled, busy: isPending }}
          aria-disabled={submitDisabled}
          disabled={submitDisabled}
          style={[styles.actionButton, { backgroundColor: colors.primary }, submitDisabled && styles.disabledAction]}
          activeOpacity={submitDisabled ? 1 : 0.75}
          onPress={submitVerificationSelfie}
        >
          <View style={styles.inlineButtonContent}>
            <Upload size={18} color={submitDisabled ? colors.mutedForeground : colors.primaryButtonText} />
            <Text style={[styles.actionText, { color: submitDisabled ? colors.mutedForeground : colors.primaryButtonText }]}>
              {isPending ? "Submitting..." : canResume ? "Continue verification submission" : "Submit selfie verification"}
            </Text>
          </View>
        </TouchableOpacity>

        </> : null}
        <Text style={[styles.preferenceHint, { color: colors.mutedForeground }]}>
          Selfies are reviewed privately and are never used as public profile photos.
        </Text>
      </View>
    );
  }

  function renderPhotoPrivacyControls() {
    if (!isLiveMode || photoPrivacyFeatureQuery.data !== true) {
      return null;
    }

    const options: { mode: ProfilePhotoVisibilityMode; label: string; detail: string }[] = [
      { mode: "visible", label: "Visible", detail: "Approved members can view your profile photos." },
      { mode: "blur_until_match", label: "Blur until match", detail: "Full photos appear after both people match." },
      { mode: "blur_until_approved", label: "Ask me first", detail: "You approve each person before full photos appear." },
    ];

    return (
      <View testID="settings-photo-privacy" style={styles.controlSet}>
        <View style={styles.photoPrivacyHeading}>
          <View style={[styles.photoPrivacyIcon, { backgroundColor: colors.secondary }]}>
            <Lock size={18} color={colors.primary} />
          </View>
          <View style={styles.photoPrivacyTitleBlock}>
            <Text style={[styles.controlLabel, { color: colors.foreground }]}>Profile photo privacy</Text>
            <Text style={[styles.preferenceHint, { color: colors.mutedForeground }]}>Choose when other members can view your full photos.</Text>
          </View>
        </View>

        {photoPrivacyQuery.isLoading ? (
          <Text style={[styles.preferenceHint, { color: colors.mutedForeground }]}>Loading photo privacy...</Text>
        ) : (
          <View accessibilityRole="radiogroup" style={styles.photoPrivacyOptions}>
            {options.map((option) => {
              const selected = photoVisibilityMode === option.mode;
              const privacyPending = photoPrivacyMutation.isPending && photoPrivacyMutation.variables?.account === settingsAccount;
              const disabled = selected || privacyPending;
              return (
                <TouchableOpacity
                  key={option.mode}
                  testID={`settings-photo-privacy-${option.mode}`}
                  accessibilityRole="radio"
                  accessibilityLabel={option.label}
                  accessibilityHint={option.detail}
                  accessibilityState={{ checked: selected, disabled, busy: privacyPending }}
                  disabled={disabled}
                  activeOpacity={disabled ? 1 : 0.75}
                  style={[
                    styles.photoPrivacyOption,
                    { borderColor: selected ? colors.primary : colors.cardBorder, backgroundColor: selected ? colors.secondary : colors.background },
                    disabled && !selected && styles.disabledAction,
                  ]}
                  onPress={() => {
                    if (!settingsAccount.isCurrent()) return;
                    const previousMode = photoVisibilityMode;
                    setPhotoVisibilityMode(option.mode);
                    setSaveNotice(null);
                    photoPrivacyMutation.mutate({ mode: option.mode, previousMode, account: settingsAccount });
                  }}
                >
                  <View style={[styles.photoPrivacyRadio, { borderColor: selected ? colors.primary : colors.mutedForeground }]}>
                    {selected ? <View style={[styles.photoPrivacyRadioDot, { backgroundColor: colors.primary }]} /> : null}
                  </View>
                  <View style={styles.photoPrivacyOptionCopy}>
                    <Text style={[styles.photoPrivacyOptionLabel, { color: colors.foreground }]}>{option.label}</Text>
                    <Text style={[styles.photoPrivacyOptionDetail, { color: colors.mutedForeground }]}>{option.detail}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {photoVisibilityMode === "blur_until_approved" ? (
          <TouchableOpacity
            testID="settings-manage-photo-access"
            accessibilityRole="button"
            style={[styles.photoAccessButton, { borderColor: colors.cardBorder }]}
            onPress={() => router.push("/photo-access" as never)}
          >
            <ShieldCheck size={18} color={colors.primary} />
            <Text style={[styles.photoAccessButtonText, { color: colors.primary }]}>Manage photo access</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }

  function renderEditableControls() {
    if (sectionKey === "verification") {
      return renderVerificationControls();
    }
    if (sectionKey === "language") {
      return renderLanguageControls();
    }
    if (sectionKey === "location") {
      return renderCityPreference();
    }
    if (sectionKey === "safety") {
      return (
        <View style={[styles.controlsCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          {renderOptionSet("Full profile visibility", ["Everyone", "Premium Only", "Nobody"], visibility, setVisibility, (next) => ({ profileVisibility: visibilityToApi(next) }))}
          {renderOptionSet("Who can message me", ["Complete public profiles", "Matches only", "Nobody"], messagePermission, setMessagePermission, (next) => ({ messagePermission: messagePermissionToApi(next) }))}
          {renderPhotoPrivacyControls()}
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
          {renderOptionSet("Distance", ["10 km", "30 km", "80 km", "150 km", "300 km", "500 km"], distance, setDistance, (next) => ({ distance: next }))}
          {renderOptionSet("Show me", ["Everyone", "Women", "Men"], genderPreference, setGenderPreference, (next) => ({ genderPreference: next }))}
          {renderOptionSet("Intent", ["Any", "Serious", "Marriage", "Friendship", "Casual", "Open"], intent, setIntent, (next) => ({ intent: next }))}
        </View>
      );
    }
    if (sectionKey === "notifications") {
      return (
        <View style={[styles.controlsCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View testID="settings-push-status" style={[styles.pushStatusCard, { backgroundColor: colors.secondary }]}>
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
              accessibilityLabel="Send local push preview"
              accessibilityState={{ disabled: isSendingPushTest, busy: isSendingPushTest }}
              aria-disabled={isSendingPushTest}
              disabled={isSendingPushTest}
              style={[styles.pushTestButton, { backgroundColor: colors.card }, isSendingPushTest && styles.disabledAction]}
              activeOpacity={isSendingPushTest ? 1 : 0.75}
              onPress={() => {
                const account = settingsAccount;
                if (isSendingPushTest || !account.isCurrent()) {
                  return;
                }
                setIsSendingPushTest(true);
                void sendLocalPushTest(liveCurrentUserId, { registerDevice: isLiveMode }).then((state) => {
                  if (!account.isCurrent()) return;
                  setPushRegistration(state);
                  setSaveNotice(state.status === "registered" ? "Local push preview sent" : state.message);
                }).catch(() => { if (account.isCurrent()) setSaveNotice("Could not send test notification"); })
                  .finally(() => { if (account.isCurrent()) setIsSendingPushTest(false); });
              }}
            >
              <Text style={[styles.pushTestText, { color: isSendingPushTest ? colors.mutedForeground : colors.primary }]}>{isSendingPushTest ? "Sending..." : "Preview"}</Text>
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
    if (sectionKey === "help") {
      return <SupportRequestForm />;
    }
    return null;
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ title: config.title, headerShown: true, headerLeft: () => <HeaderBackButton fallback="/profile/settings" />, headerShadowVisible: false, headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.foreground }} />
      <ScrollView tabIndex={Platform.OS === "web" ? 0 : undefined} style={[styles.scrollFrame, { marginBottom: bottomNavHeight }]} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled">
        <View style={styles.hero}>
          <View style={[styles.heroIcon, { backgroundColor: colors.primary + "16" }]}>
            <Icon size={20} color={colors.primary} />
          </View>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>{config.subtitle}</Text>
        </View>

        {renderEditableControls()}
        {isLegalPolicySection ? (
          <View testID="settings-detail-legal-consent-status" style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={styles.cardTitleRow}>
              <ShieldCheck size={17} color={legalConsentQuery.data?.requiresConsent ? colors.destructive : colors.success} />
              <Text style={[styles.cardTitle, { color: colors.foreground }]}>Your policy record</Text>
            </View>
            <Text style={[styles.cardBody, { color: colors.mutedForeground }]}>
              {legalConsentQuery.isLoading
                ? "Checking your server record..."
                : legalConsentQuery.isError
                  ? "Your policy record could not be loaded right now."
                  : legalConsentQuery.data?.requiresConsent
                    ? `Action required. Missing current acceptance for: ${legalConsentQuery.data.missingPolicyTypes.join(", ") || "one or more policies"}.`
                    : `Accepted and current for all required policies. Version ${CURRENT_LEGAL_POLICY_VERSION}.`}
            </Text>
          </View>
        ) : null}
        {publicPolicyDocument ? (
          <View style={{ gap: 4 }}>
          {publicPolicyUrl ? <Link href={publicPolicyUrl} target="_blank" rel="noopener noreferrer" asChild onPress={(event) => {
            if (Platform.OS !== "web") {
              event.preventDefault();
              void openPublicDocument(publicPolicyDocument).catch(() => setSaveNotice("Could not open the public policy page."));
            }
          }}><TouchableOpacity
            {...publicDocumentWebProps}
            testID="settings-detail-public-policy-link"
            accessibilityRole="link"
            accessibilityLabel={`View public ${config.title}`}
            accessibilityHint="Opens a public document in your browser"
            style={StyleSheet.flatten([styles.publicPolicyLink, { backgroundColor: colors.card, borderColor: colors.cardBorder }])}
            activeOpacity={0.75}
          >
            <ExternalLink size={17} color={colors.primary} />
            <Text style={[styles.publicPolicyLinkText, { color: colors.primary }]}>View public {config.title}</Text>
          </TouchableOpacity></Link> : <TouchableOpacity testID="settings-detail-public-policy-link" accessibilityRole="button" style={[styles.publicPolicyLink, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} onPress={() => setSaveNotice("Could not open the public policy page.")}>
            <ExternalLink size={17} color={colors.primary} />
            <Text style={[styles.publicPolicyLinkText, { color: colors.primary }]}>View public {config.title}</Text>
          </TouchableOpacity>}
          {interfaceLanguage !== "en" ? <Text style={{ fontSize: 12, lineHeight: 20, color: colors.mutedForeground, textAlign: "center" }}>Public documents are currently available in English.</Text> : null}
          </View>
        ) : null}
        {saveNotice ? (
          <View testID="settings-detail-notice" accessibilityRole={saveNoticeIsError ? "alert" : undefined} accessibilityLiveRegion="polite" style={[styles.noticeCard, { backgroundColor: (saveNoticeIsError ? colors.destructive : colors.primary) + "14", borderColor: (saveNoticeIsError ? colors.destructive : colors.primary) + "33" }]}>
            <Text style={[styles.noticeText, { color: saveNoticeIsError ? colors.destructive : colors.primary }]}>{saveNotice}</Text>
          </View>
        ) : null}

        {!isLiveMode && sectionKey === "delete-account" ? <DemoRequestCleanup account={settingsAccount} /> : null}
        {config.sections.map((section) => (
          <View key={section.title} style={[styles.infoSection, { borderColor: colors.cardBorder }]}>
            <View style={styles.cardTitleRow}>
              <Text style={[styles.cardTitle, { color: colors.foreground }]}>{section.title}</Text>
            </View>
            <Text style={[styles.cardBody, { color: colors.mutedForeground }]}>{section.body}</Text>
            {section.actionLabel ? (
              <TouchableOpacity
                testID={`settings-detail-action-${section.actionLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                accessibilityRole="button"
                accessibilityLabel={!isLiveMode && section.actionLabel === "Delete Account" ? "Save demo request" : section.actionLabel}
                accessibilityState={{ disabled: pendingActionLabels.has(section.actionLabel), busy: pendingActionLabels.has(section.actionLabel) }}
                aria-disabled={pendingActionLabels.has(section.actionLabel)}
                disabled={pendingActionLabels.has(section.actionLabel)}
                style={[styles.actionButton, { backgroundColor: section.actionLabel === "Delete Account" ? colors.destructive : colors.primary }, pendingActionLabels.has(section.actionLabel) && styles.disabledAction]}
                activeOpacity={pendingActionLabels.has(section.actionLabel) ? 1 : 0.75}
                onPress={() => handleAction(section.actionLabel)}
              >
                <Text style={[styles.actionText, { color: pendingActionLabels.has(section.actionLabel) ? colors.mutedForeground : colors.primaryButtonText }]}>{pendingActionLabels.has(section.actionLabel) ? "Working..." : !isLiveMode && section.actionLabel === "Delete Account" ? "Save demo request" : section.actionLabel}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ))}
        {sectionKey === "safety" || sectionKey === "delete-account" ? <OnboardingDraftCleanup account={settingsAccount} /> : null}
      </ScrollView>
      <AppBottomNav active="profile" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scrollFrame: { flex: 1 },
  content: { padding: 16, paddingBottom: 32, gap: 16 },
  hero: { flexDirection: "row", gap: 12, alignItems: "center", paddingBottom: 4 },
  heroIcon: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  subtitle: { flex: 1, fontSize: 14, lineHeight: 20 },
  card: { borderRadius: 20, borderWidth: 1, padding: 16 },
  infoSection: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 16, gap: 2 },
  cardTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  cardTitle: { flex: 1, minWidth: 0, fontSize: 15, lineHeight: 21, fontWeight: "700" as const },
  cardBody: { fontSize: 14, lineHeight: 20, marginTop: 8 },
  actionButton: { marginTop: 14, borderRadius: 999, paddingVertical: 12, minHeight: 44, alignItems: "center" },
  actionText: { fontSize: 14, fontWeight: "700" as const },
  publicPolicyLink: { minHeight: 48, borderRadius: 8, borderWidth: 1, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  publicPolicyLinkText: { fontSize: 14, lineHeight: 22, flexShrink: 1, textAlign: "center", fontWeight: "700" as const },
  controlsCard: { borderRadius: 20, borderWidth: 1, padding: 16, gap: 14 },
  controlSet: { gap: 9 },
  controlLabel: { fontSize: 14, lineHeight: 20, fontWeight: "700" as const },
  optionRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  optionPill: { minHeight: 44, borderRadius: 22, paddingHorizontal: 14, paddingVertical: 10, justifyContent: "center" },
  optionText: { fontSize: 13, lineHeight: 18, fontWeight: "600" as const },
  photoPrivacyHeading: { flexDirection: "row", alignItems: "center", gap: 10 },
  photoPrivacyIcon: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  photoPrivacyTitleBlock: { flex: 1, minWidth: 0, gap: 2 },
  photoPrivacyOptions: { gap: 8 },
  photoPrivacyOption: { minHeight: 66, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 11 },
  photoPrivacyRadio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  photoPrivacyRadioDot: { width: 10, height: 10, borderRadius: 5 },
  photoPrivacyOptionCopy: { flex: 1, minWidth: 0 },
  photoPrivacyOptionLabel: { fontSize: 14, lineHeight: 19, fontWeight: "700" as const },
  photoPrivacyOptionDetail: { marginTop: 2, fontSize: 12, lineHeight: 17 },
  photoAccessButton: { minHeight: 46, borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  photoAccessButtonText: { fontSize: 13, fontWeight: "700" as const },
  textPreferenceRow: { minHeight: 52, borderRadius: 8, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 6, flexDirection: "row", alignItems: "center", gap: 10 },
  textPreferenceInput: { flex: 1, minWidth: 0, minHeight: 48, fontSize: 16, fontWeight: "700" as const, paddingVertical: 8 },
  clearTextPreferenceButton: { minHeight: 44, borderRadius: 999, paddingHorizontal: 14, justifyContent: "center" },
  clearTextPreferenceText: { fontSize: 12, fontWeight: "700" as const },
  supportDetailsBox: { minHeight: 118, borderRadius: 8, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10 },
  supportDetailsInput: { minHeight: 96, fontSize: 14, lineHeight: 20, fontWeight: "700" as const, padding: 0 },
  supportNotice: { fontSize: 14, lineHeight: 21, fontWeight: "600" as const },
  preferenceHint: { fontSize: 12, lineHeight: 17 },
  toggleRow: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 8 },
  toggleLabel: { flex: 1, minWidth: 0, paddingEnd: 12 },
  toggleTextBlock: { flex: 1, paddingRight: 12 },
  toggleTrack: { width: 44, height: 26, flexShrink: 0, borderRadius: 13, padding: 3 },
  toggleThumb: { width: 20, height: 20, alignSelf: "flex-start", borderRadius: 10, backgroundColor: "#FFFFFF" },
  toggleThumbOn: { alignSelf: "flex-end" },
  pushStatusCard: { borderRadius: 20, paddingHorizontal: 12, paddingVertical: 12, flexDirection: "row", alignItems: "center", gap: 10 },
  pushStatusTextBlock: { flex: 1 },
  pushStatusTitle: { fontSize: 13, fontWeight: "700" as const },
  pushStatusBody: { fontSize: 12, lineHeight: 17, marginTop: 3 },
  pushTestButton: { minHeight: 44, borderRadius: 999, paddingHorizontal: 14, justifyContent: "center" },
  pushTestText: { fontSize: 12, fontWeight: "700" as const },
  verificationStatusCard: { borderWidth: 1, borderRadius: 20, padding: 12, flexDirection: "row", alignItems: "center", gap: 12 },
  verificationStatusIcon: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  verificationStatusTextBlock: { flex: 1, gap: 3 },
  verificationChecklist: { paddingVertical: 4, gap: 10 },
  verificationStepRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  verificationStepNumber: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  verificationStepNumberText: { fontSize: 12, fontWeight: "700" as const },
  selfiePreviewCard: { borderWidth: 1, borderRadius: 20, padding: 10, flexDirection: "row", alignItems: "center", gap: 12 },
  selfiePreviewImage: { width: 64, height: 64, borderRadius: 8, backgroundColor: "#eee" },
  selfiePreviewTextBlock: { flex: 1, gap: 3 },
  inlineButtonContent: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  disabledAction: { opacity: 0.55 },
  noticeCard: { borderRadius: 20, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 11 },
  noticeText: { fontSize: 12, fontWeight: "700" as const },
  emptyBlockedCard: { minHeight: 46, borderRadius: 20, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 8 },
  emptyBlockedText: { fontSize: 12, fontWeight: "700" as const },
  blockedList: { gap: 8 },
  blockedRow: { borderRadius: 8, paddingHorizontal: 10, paddingVertical: 9, flexDirection: "row", alignItems: "center", gap: 9 },
  blockedAvatar: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  blockedTextBlock: { flex: 1 },
  blockedName: { fontSize: 13, fontWeight: "700" as const },
  blockedMeta: { fontSize: 12, marginTop: 2 },
  unblockButton: { minHeight: 44, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8, justifyContent: "center" },
  unblockText: { fontSize: 12, fontWeight: "700" as const },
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

function messagePermissionToApi(value: string): LiveUserPreference["messagePermission"] {
  if (value === "Matches only") return "matches_only";
  if (value === "Nobody") return "nobody";
  return "public_complete";
}

function messagePermissionFromApi(value: LiveUserPreference["messagePermission"]) {
  if (value === "matches_only") return "Matches only";
  if (value === "nobody") return "Nobody";
  return "Complete public profiles";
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
    ? ` Renews ${formatAppDate(renewsAt)}.`
    : "";

  return `${planLabel} is active for this account.${renewsCopy}`;
}
