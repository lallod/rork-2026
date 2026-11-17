import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { randomUUID } from "expo-crypto";
import { Platform, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text, LocalizedTextInput as TextInput } from "@/components/LocalizedText";
import { Stack, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { CheckCircle2, Flag, ImagePlus, RefreshCw, ShieldAlert, X } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import AppBottomNav from "@/components/AppBottomNav";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { getApiAuthToken, getApiBaseUrl } from "@/lib/api/client";
import { fetchLiveEvent } from "@/lib/api/events";
import { fetchLiveProfile } from "@/lib/api/profiles";
import { fetchLiveQuestion, fetchLiveQuestionAnswers } from "@/lib/api/questions";
import { createLiveReport, fetchLiveReportCategories, getDefaultReportCategories } from "@/lib/api/reports";
import { queryKeys } from "@/lib/api/queryKeys";
import { setSyntheticProfileInteraction } from "@/lib/api/syntheticInteractions";
import { fetchLiveUserPreferences, updateLiveUserPreferences, type LiveUserPreference } from "@/lib/api/settings";
import { fetchLiveServiceProvider, fetchLiveServiceReviews } from "@/lib/api/services";
import { fetchLiveConversationMessages, fetchLiveConversations, fetchLiveFeedPost, fetchLivePostComments, fetchLiveStory } from "@/lib/api/social";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { pickImageUris } from "@/lib/media/imagePicker";
import { createPickedImageLease } from "@/lib/media/pickedImageLease";
import { usePickedImageDraft } from "@/lib/media/usePickedImageDraft";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { firstParam } from "@/lib/routing/params";
import {
  finalizeSupabaseReportImages,
  uploadSupabaseReportImages,
  type UploadedReportImage,
} from "@/lib/supabase/reportMedia";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import type { ModerationItem } from "@/types/domain";
import { appendLocalModerationItem, LocalModerationStorageError } from "@/lib/moderation/localModeration";
import { readReportRecovery, prepareReportRecovery, resumeReportRecoveryUploads, replaceReportRecoveryPhoto, requireReportRecovery, clearReportRecovery, type ReportRecovery } from "@/lib/moderation/reportRecovery";
import { ReportRecoveryPhotoMissingError } from "@/lib/moderation/reportRecoveryPhotos";
import { fetchLocalFeedPosts, fetchLocalStories } from "@/lib/feed/localFeed";
import { fetchLocalPostComments } from "@/lib/feed/localComments";
import { fetchLocalQuestionAnswers } from "@/lib/questions/localAnswers";
import { fetchLocalQuestions } from "@/lib/questions/localQuestions";
import { fetchLocalEvents } from "@/lib/events/localEvents";
import LocalEventFeedback from "@/components/LocalEventFeedback";
import { fetchLocalEventVisibilityState } from "@/lib/events/localEventVisibilityState";
import { getPublicEvents } from "@/lib/events/publicEventVisibility";
import { fetchLocalServiceProviders } from "@/lib/services/localServices";
import { fetchLocalServiceReviews } from "@/lib/services/localServiceReviews";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";
import { fetchLocalUserPreferences, updateLocalUserPreferences } from "@/lib/settings/localPreferences";
import { fetchLocalChatMessages } from "@/lib/messages/localThreads";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { useUnsavedChanges } from "@/lib/ui/useUnsavedChanges";
import KeyboardAvoidingFrame from "@/components/KeyboardAvoidingFrame";
import BackIcon from "@/components/BackIcon";

const VALID_TARGET_TYPES = new Set(["post", "comment", "question", "answer", "service", "service_review", "event", "profile", "conversation", "message", "story"]);
type ReportTargetType = "post" | "comment" | "question" | "answer" | "service" | "service_review" | "event" | "profile" | "conversation" | "message" | "story";
const MAX_REPORT_EVIDENCE_IMAGES = 3;

function hasSupportedTarget(value?: string): value is ReportTargetType {
  return Boolean(value && VALID_TARGET_TYPES.has(value));
}

function targetMatchesProfileId(profileId: string, targetId: string) {
  return profileId === targetId || isSameLiveUserId(profileId, targetId);
}

function mapReportSeverityToModerationCard(severity?: string): "low" | "medium" | "high" {
  if (severity === "low") return "low";
  if (severity === "high" || severity === "critical") return "high";
  return "medium";
}

function getReportTargetLookupIds(targetType?: string, targetId?: string) {
  if (!targetId) return [];
  const prefix = targetType === "post"
    ? "p"
    : targetType === "comment"
      ? "cm"
    : targetType === "question"
      ? "q"
      : targetType === "answer"
        ? "a"
      : targetType === "event"
        ? "e"
        : targetType === "service"
          ? "s"
          : targetType === "service_review"
            ? "r"
          : targetType === "story"
            ? "s"
            : null;
  const prefixedId = prefix && targetId.match(/^\d+$/) ? `${prefix}${targetId}` : null;
  return Array.from(new Set([targetId, prefixedId].filter(Boolean))) as string[];
}

function flattenComments<T extends { replies?: T[] }>(comments: T[]): T[] {
  return comments.flatMap((comment) => [comment, ...flattenComments(comment.replies ?? [])]);
}

function getReportParamFromLocation(key: string) {
  const location = (globalThis as { location?: { href?: string } }).location;
  if (!location?.href) return undefined;

  try {
    return new URL(location.href).searchParams.get(key) ?? undefined;
  } catch {
    return undefined;
  }
}

export default function ReportScreen() {
  const params = useLocalSearchParams<{
    targetType?: string | string[];
    targetId?: string | string[];
    entityType?: string | string[];
    entityId?: string | string[];
    questionId?: string | string[];
    postId?: string | string[];
    providerId?: string | string[];
    conversationId?: string | string[];
    type?: string | string[];
    id?: string | string[];
  }>();
  const targetType = firstParam(params.targetType)
    ?? firstParam(params.entityType)
    ?? firstParam(params.type)
    ?? getReportParamFromLocation("targetType")
    ?? getReportParamFromLocation("entityType")
    ?? getReportParamFromLocation("type");
  const targetId = firstParam(params.targetId)
    ?? firstParam(params.entityId)
    ?? firstParam(params.id)
    ?? getReportParamFromLocation("targetId")
    ?? getReportParamFromLocation("entityId")
    ?? getReportParamFromLocation("id");
  const reportQuestionId = firstParam(params.questionId) ?? getReportParamFromLocation("questionId");
  const reportPostId = firstParam(params.postId) ?? getReportParamFromLocation("postId");
  const reportProviderId = firstParam(params.providerId) ?? getReportParamFromLocation("providerId");
  const reportConversationId = firstParam(params.conversationId) ?? getReportParamFromLocation("conversationId");
  const { authUserId, dataSourceMode } = useAppAccess();
  const { currentUser } = useAppData();
  const localOwnerId = dataSourceMode === "live" ? "" : currentUser.id;
  const formKey = JSON.stringify([dataSourceMode, authUserId, localOwnerId, targetType, targetId, reportQuestionId, reportPostId, reportProviderId, reportConversationId]);
  return <ReportForm key={formKey} {...{ targetType, targetId, reportQuestionId, reportPostId, reportProviderId, reportConversationId }} />;
}

function ReportForm({ targetType, targetId, reportQuestionId, reportPostId, reportProviderId, reportConversationId }: {
  targetType?: string; targetId?: string; reportQuestionId?: string; reportPostId?: string; reportProviderId?: string; reportConversationId?: string;
}) {
  const { colors } = useTheme();
  const { height: windowHeight } = useWindowDimensions();
  const { authUserId, dataSourceMode } = useAppAccess();
  const { currentUser, profiles, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const isLiveMode = dataSourceMode === "live";
  const account = useSettingsAccount(isLiveMode ? authUserId ?? "" : currentUser.id, dataSourceMode);
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const commentReaderId = isLiveMode && isSupabaseAuthEnabled() ? authUserId ?? "" : liveCurrentUserId;
  const queryClient = useQueryClient();
  const [reason, setReason] = useState<string | null>(null);
  const [details, setDetails] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [savedLocally, setSavedLocally] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pendingSafetyAction, setPendingSafetyAction] = useState<"hide" | "block" | null>(null);
  const [safetyActionNotice, setSafetyActionNotice] = useState<string | null>(null);
  const [evidenceImageUris, setEvidenceImageUris] = useState<string[]>([]);
  const evidenceImages = usePickedImageDraft(evidenceImageUris, account);
  const [isPickingEvidence, setIsPickingEvidence] = useState(false);
  const [submissionUncertain, setSubmissionUncertain] = useState(false);
  const submitPending = useRef(false);
  const pickerPending = useRef(false);
  const safetyPending = useRef(false);
  const reportAttempted = useRef(false);
  const durableReports = isLiveMode && isSupabaseAuthEnabled() && Platform.OS !== "web";
  const [recoveryPhase, setRecoveryPhase] = useState<"loading" | "ready" | "error">(durableReports ? "loading" : "ready");
  const [pendingReport, setPendingReport] = useState<ReportRecovery | null>(null);
  const pendingReportRef = useRef<ReportRecovery | null>(null);
  const recoveryLoading = useRef(false);
  const reportConfirmed = useRef(false);
  const [missingRecoveryPhoto, setMissingRecoveryPhoto] = useState<number | null>(null);
  const loadReportRecovery = useCallback(async () => {
    if (!durableReports || !account.isCurrent() || !liveCurrentUserId || liveCurrentUserId !== authUserId || recoveryLoading.current || submitPending.current) return;
    recoveryLoading.current = true;
    setRecoveryPhase("loading");
    try {
      const saved = await readReportRecovery(liveCurrentUserId, account.isCurrent);
      if (!account.isCurrent()) return;
      pendingReportRef.current = saved;
      reportAttempted.current = Boolean(saved);
      setPendingReport(saved);
      setSubmissionUncertain(Boolean(saved));
      setSubmitError(null);
      setRecoveryPhase("ready");
    } catch {
      if (account.isCurrent()) setRecoveryPhase("error");
    } finally { recoveryLoading.current = false; }
  }, [account, authUserId, durableReports, liveCurrentUserId]);
  useEffect(() => { if (durableReports) void loadReportRecovery(); }, [durableReports, loadReportRecovery]);
  const hasDraft = !submitted && !pendingReport && Boolean(reason || details.length || evidenceImageUris.length);
  const draftNavigation = useUnsavedChanges(hasDraft, isSubmitting || isPickingEvidence || Boolean(pendingSafetyAction), account.isCurrent, {
    kind: "draft", isBusy: () => submitPending.current || pickerPending.current || safetyPending.current,
  });
  const isFormLocked = isSubmitting || submissionUncertain || recoveryPhase !== "ready" || Boolean(pendingReport);
  const hasRecognizedTarget = Boolean(targetId && hasSupportedTarget(targetType));
  const targetLookupIds = useMemo(() => getReportTargetLookupIds(targetType, targetId), [targetId, targetType]);
  const hasApiBaseUrl = Boolean(getApiBaseUrl());
  const hasLiveLookupBackend = hasApiBaseUrl || isSupabaseAuthEnabled();
  const defaultReportCategories = getDefaultReportCategories();
  const reportCategoriesQuery = useQuery({
    queryKey: queryKeys.reports.categories,
    queryFn: fetchLiveReportCategories,
    enabled: isLiveMode,
    initialData: defaultReportCategories,
  });
  const reportCategories = isLiveMode ? reportCategoriesQuery.data : defaultReportCategories;
  const selectedReportCategory = reportCategories.find((category) => category.label === reason);
  const localPostsQuery = useQuery({
    queryKey: queryKeys.feed.localDrafts,
    queryFn: fetchLocalFeedPosts,
    enabled: !isLiveMode && targetType === "post",
    initialData: [],
  });
  const localQuestionsQuery = useQuery({
    queryKey: queryKeys.questions.localDrafts,
    queryFn: fetchLocalQuestions,
    enabled: !isLiveMode && targetType === "question",
    initialData: [],
  });
  const localCommentsQuery = useQuery({
    queryKey: queryKeys.feed.localComments(reportPostId ?? "unknown"),
    queryFn: ({ signal }) => fetchLocalPostComments(reportPostId ?? "", signal),
    enabled: !isLiveMode && targetType === "comment" && Boolean(reportPostId),
    retry: false,
    refetchOnMount: "always",
  });
  const localAnswersQuery = useQuery({
    queryKey: queryKeys.questions.localAnswers(reportQuestionId ?? "unknown"),
    queryFn: () => fetchLocalQuestionAnswers(reportQuestionId ?? ""),
    enabled: !isLiveMode && targetType === "answer" && Boolean(reportQuestionId),
    initialData: [],
    refetchOnMount: "always",
  });
  const localEventsQuery = useQuery({
    queryKey: queryKeys.events.localDrafts,
    queryFn: fetchLocalEvents,
    enabled: !isLiveMode && targetType === "event",
    retry: false,
    refetchOnMount: "always",
  });
  const localEventVisibilityStateQuery = useQuery({
    queryKey: queryKeys.events.localVisibilityState,
    queryFn: fetchLocalEventVisibilityState,
    enabled: !isLiveMode && targetType === "event",
    refetchOnMount: "always",
    staleTime: 0,
  });
  const localServicesQuery = useQuery({
    queryKey: queryKeys.services.localDrafts,
    queryFn: fetchLocalServiceProviders,
    enabled: !isLiveMode && targetType === "service",
    initialData: [],
  });
  const localServiceReviewsQuery = useQuery({
    queryKey: ["service-provider-reviews", "local", reportProviderId ?? "unknown"] as const,
    queryFn: () => fetchLocalServiceReviews(reportProviderId ?? ""),
    enabled: !isLiveMode && targetType === "service_review" && Boolean(reportProviderId),
    initialData: [],
    refetchOnMount: "always",
  });
  const localMessagesQuery = useQuery({
    queryKey: queryKeys.messages.localThread(liveCurrentUserId, reportConversationId ?? "unknown"),
    queryFn: () => fetchLocalChatMessages(liveCurrentUserId, reportConversationId ?? "", []),
    enabled: !isLiveMode && targetType === "message" && Boolean(reportConversationId),
    initialData: [],
    refetchOnMount: "always",
  });
  const localStoriesQuery = useQuery({
    queryKey: queryKeys.stories.localDrafts,
    queryFn: fetchLocalStories,
    enabled: !isLiveMode && targetType === "story",
    initialData: [],
    refetchOnMount: "always",
  });
  const isCurrentUserId = (userId?: string | null) => Boolean(userId && (
    isSameLiveUserId(userId, currentUser.id) || isSameLiveUserId(userId, liveCurrentUserId)
  ));
  const isCurrentUserReview = (item: { author: string; authorId?: unknown }) => (
    (typeof item.authorId === "string" && isCurrentUserId(item.authorId)) || item.author === "You"
  );
  const canShowProfileId = (profileId?: string) => {
    if (!profileId || isCurrentUserId(profileId)) {
      return true;
    }

    const profile = profiles.find((item) => isSameLiveUserId(item.id, profileId));
    return Boolean(profile && isPublicProfile(profile));
  };
  const localLookupLoading = !isLiveMode && hasRecognizedTarget && (
    (targetType === "post" && localPostsQuery.isLoading)
    || (targetType === "comment" && localCommentsQuery.isLoading)
    || (targetType === "question" && localQuestionsQuery.isLoading)
    || (targetType === "answer" && localAnswersQuery.isLoading)
    || (targetType === "event" && (localEventsQuery.isLoading || localEventVisibilityStateQuery.isLoading))
    || (targetType === "service" && localServicesQuery.isLoading)
    || (targetType === "service_review" && localServiceReviewsQuery.isLoading)
    || (targetType === "message" && localMessagesQuery.isLoading)
    || (targetType === "story" && localStoriesQuery.isLoading)
  );
  const rawLocalPosts = useMemo(() => isLiveMode ? [] : localPostsQuery.data, [isLiveMode, localPostsQuery.data]);
  const rawLocalComments = useMemo(() => {
    if (isLiveMode) return [];
    return flattenComments(localCommentsQuery.data ?? []);
  }, [isLiveMode, localCommentsQuery.data]);
  const rawLocalQuestions = useMemo(() => isLiveMode ? [] : localQuestionsQuery.data, [isLiveMode, localQuestionsQuery.data]);
  const rawLocalAnswers = useMemo(() => isLiveMode ? [] : localAnswersQuery.data, [isLiveMode, localAnswersQuery.data]);
  const localEventReadBlocked = !isLiveMode && targetType === "event" && (!localEventsQuery.isSuccess || !localEventVisibilityStateQuery.isSuccess);
  const localEventReadError = !isLiveMode && targetType === "event" && (localEventsQuery.isError || localEventVisibilityStateQuery.isError);
  const rawLocalEvents = useMemo(() => isLiveMode || localEventReadBlocked ? [] : localEventsQuery.data ?? [], [isLiveMode, localEventReadBlocked, localEventsQuery.data]);
  const rawLocalServices = useMemo(() => isLiveMode ? [] : localServicesQuery.data, [isLiveMode, localServicesQuery.data]);
  const rawLocalServiceReviews = useMemo(() => isLiveMode ? [] : localServiceReviewsQuery.data, [isLiveMode, localServiceReviewsQuery.data]);
  const rawLocalMessages = useMemo(() => isLiveMode ? [] : localMessagesQuery.data, [isLiveMode, localMessagesQuery.data]);
  const rawLocalStories = useMemo(() => isLiveMode ? [] : localStoriesQuery.data, [isLiveMode, localStoriesQuery.data]);
  const localPosts = rawLocalPosts.filter((item) => canShowProfileId(item.userId));
  const localComments = rawLocalComments.filter((item) => canShowProfileId(item.userId));
  const localQuestions = rawLocalQuestions.filter((item) => {
    const isOwnQuestion = isCurrentUserId(item.authorId);
    return (item.status === "published" || isOwnQuestion) && canShowProfileId(item.authorId);
  });
  const localAnswers = rawLocalAnswers.filter((item) => {
    const isOwnAnswer = isCurrentUserId(item.authorId);
    return (item.status === "published" || isOwnAnswer) && canShowProfileId(item.authorId);
  });
  const localEvents = getPublicEvents(rawLocalEvents, localEventVisibilityStateQuery.data);
  const localServices = rawLocalServices.filter((item) => !item.ownerId || canShowProfileId(item.ownerId));
  const localServiceReviews = rawLocalServiceReviews;
  const localMessages = rawLocalMessages.filter((item) => item.senderId === "me" || canShowProfileId(item.senderId));
  const localStories = rawLocalStories.filter((item) => item.isOwn || canShowProfileId(item.userId));
  const localTargetId = useMemo(() => {
    if (!targetId || !hasSupportedTarget(targetType)) return undefined;
    if (targetType === "post") return rawLocalPosts.find((item) => targetLookupIds.includes(item.id))?.id;
    if (targetType === "comment") return rawLocalComments.find((item) => targetLookupIds.includes(item.id))?.id;
    if (targetType === "question") return rawLocalQuestions.find((item) => targetLookupIds.includes(item.id))?.id;
    if (targetType === "answer") return rawLocalAnswers.find((item) => targetLookupIds.includes(item.id))?.id;
    if (targetType === "event") return rawLocalEvents.find((item) => targetLookupIds.includes(item.id))?.id;
    if (targetType === "service") return rawLocalServices.find((item) => targetLookupIds.includes(item.id))?.id;
    if (targetType === "service_review") return rawLocalServiceReviews.find((item) => targetLookupIds.includes(item.id))?.id;
    if (targetType === "message") return rawLocalMessages.find((item) => targetLookupIds.includes(item.id))?.id;
    if (targetType === "story") return rawLocalStories.find((item) => targetLookupIds.includes(item.id))?.id;
    if (targetType === "profile" || targetType === "conversation") return [currentUser, ...profiles].find((item) => targetMatchesProfileId(item.id, targetId))?.id;
    return undefined;
  }, [currentUser, profiles, rawLocalAnswers, rawLocalComments, rawLocalEvents, rawLocalMessages, rawLocalPosts, rawLocalQuestions, rawLocalServiceReviews, rawLocalServices, rawLocalStories, targetId, targetLookupIds, targetType]);
  const localTargetExists = Boolean(targetId && hasSupportedTarget(targetType) && (
    (targetType === "post" && localPosts.some((item) => targetLookupIds.includes(item.id)))
    || (targetType === "comment" && localComments.some((item) => targetLookupIds.includes(item.id)))
    || (targetType === "question" && localQuestions.some((item) => targetLookupIds.includes(item.id)))
    || (targetType === "answer" && localAnswers.some((item) => targetLookupIds.includes(item.id)))
    || (targetType === "event" && localEvents.some((item) => targetLookupIds.includes(item.id)))
    || (targetType === "service" && localServices.some((item) => targetLookupIds.includes(item.id)))
    || (targetType === "service_review" && localServiceReviews.some((item) => targetLookupIds.includes(item.id)))
    || (targetType === "message" && localMessages.some((item) => targetLookupIds.includes(item.id)))
    || (targetType === "story" && localStories.some((item) => targetLookupIds.includes(item.id)))
    || ((targetType === "profile" || targetType === "conversation") && [currentUser, ...profiles].some((item) => targetMatchesProfileId(item.id, targetId)))
  ));
  const isOwnTarget = Boolean(targetId && hasSupportedTarget(targetType) && (
    (targetType === "post" && localPosts.some((item) => targetLookupIds.includes(item.id) && isCurrentUserId(item.userId)))
    || (targetType === "comment" && localComments.some((item) => targetLookupIds.includes(item.id) && isCurrentUserId(item.userId)))
    || (targetType === "question" && localQuestions.some((item) => targetLookupIds.includes(item.id) && isCurrentUserId(item.authorId)))
    || (targetType === "answer" && localAnswers.some((item) => targetLookupIds.includes(item.id) && isCurrentUserId(item.authorId)))
    || (targetType === "event" && localEvents.some((item) => targetLookupIds.includes(item.id) && isCurrentUserId(item.organizerId)))
    || (targetType === "service" && localServices.some((item) => targetLookupIds.includes(item.id) && item.ownerId && isCurrentUserId(item.ownerId)))
    || (targetType === "service_review" && localServiceReviews.some((item) => targetLookupIds.includes(item.id) && isCurrentUserReview(item)))
    || (targetType === "message" && localMessages.some((item) => targetLookupIds.includes(item.id) && (item.senderId === "me" || isCurrentUserId(item.senderId))))
    || (targetType === "story" && localStories.some((item) => targetLookupIds.includes(item.id) && (item.isOwn || isCurrentUserId(item.userId))))
    || ((targetType === "profile" || targetType === "conversation") && (targetMatchesProfileId(currentUser.id, targetId) || Boolean(liveCurrentUserId && targetMatchesProfileId(liveCurrentUserId, targetId))))
  ));
  const shouldLookupLiveTarget = hasRecognizedTarget && hasLiveLookupBackend && isLiveMode && !isCurrentUserLoading && Boolean(liveCurrentUserId);
  const livePostQuery = useQuery({
    queryKey: queryKeys.feed.detail(targetId ?? "unknown"),
    queryFn: () => fetchLiveFeedPost(targetId ?? "", liveCurrentUserId),
    enabled: shouldLookupLiveTarget && targetType === "post",
    retry: false,
  });
  const liveQuestionQuery = useQuery({
    queryKey: queryKeys.questions.detail(targetId ?? "unknown"),
    queryFn: () => fetchLiveQuestion(targetId ?? ""),
    enabled: shouldLookupLiveTarget && targetType === "question",
    retry: false,
  });
  const liveCommentsQuery = useQuery({
    queryKey: queryKeys.feed.comments(reportPostId ?? "unknown", commentReaderId),
    queryFn: async ({ signal }) => {
      if (!account.isCurrent() || signal.aborted) throw new Error("Could not load comments");
      const comments = await fetchLivePostComments(reportPostId ?? "", commentReaderId, signal);
      if (!account.isCurrent() || signal.aborted) throw new Error("Could not load comments");
      return comments;
    },
    enabled: shouldLookupLiveTarget && targetType === "comment" && Boolean(reportPostId) && Boolean(commentReaderId),
    retry: false,
  });
  const liveAnswersQuery = useQuery({
    queryKey: queryKeys.questions.answers(reportQuestionId ?? "unknown"),
    queryFn: () => fetchLiveQuestionAnswers(reportQuestionId ?? ""),
    enabled: shouldLookupLiveTarget && targetType === "answer" && Boolean(reportQuestionId),
    retry: false,
  });
  const liveEventQuery = useQuery({
    queryKey: queryKeys.events.detail(targetId ?? "unknown", liveCurrentUserId),
    queryFn: () => fetchLiveEvent(targetId ?? "", liveCurrentUserId),
    enabled: shouldLookupLiveTarget && targetType === "event",
    retry: false,
  });
  const liveServiceQuery = useQuery({
    queryKey: queryKeys.services.provider(targetId ?? "unknown"),
    queryFn: () => fetchLiveServiceProvider(targetId ?? ""),
    enabled: shouldLookupLiveTarget && targetType === "service",
    retry: false,
  });
  const liveServiceReviewsQuery = useQuery({
    queryKey: queryKeys.services.reviews(reportProviderId ?? "unknown"),
    queryFn: () => fetchLiveServiceReviews(reportProviderId ?? ""),
    enabled: shouldLookupLiveTarget && targetType === "service_review" && Boolean(reportProviderId),
    retry: false,
  });
  const liveMessagesQuery = useQuery({
    queryKey: [...queryKeys.messages.thread(liveCurrentUserId, reportConversationId ?? "unknown"), "report-target", targetId],
    queryFn: () => fetchLiveConversationMessages(reportConversationId ?? "", liveCurrentUserId, targetId),
    enabled: shouldLookupLiveTarget && targetType === "message" && Boolean(reportConversationId),
    retry: false,
  });
  const liveConversationsQuery = useQuery({
    queryKey: queryKeys.messages.conversations(liveCurrentUserId),
    queryFn: () => fetchLiveConversations(liveCurrentUserId),
    enabled: shouldLookupLiveTarget && targetType === "conversation",
    retry: false,
  });
  const liveProfileQuery = useQuery({
    queryKey: queryKeys.profiles.detail(targetId ?? "unknown"),
    queryFn: () => fetchLiveProfile(targetId ?? ""),
    enabled: shouldLookupLiveTarget && targetType === "profile",
    retry: false,
  });
  const liveStoryQuery = useQuery({
    queryKey: queryKeys.stories.detail(targetId ?? "unknown"),
    queryFn: () => fetchLiveStory(targetId ?? ""),
    enabled: shouldLookupLiveTarget && targetType === "story",
    retry: false,
  });
  const liveLookupLoading = shouldLookupLiveTarget && (
    (targetType === "post" && livePostQuery.isLoading)
    || (targetType === "comment" && liveCommentsQuery.isLoading)
    || (targetType === "question" && liveQuestionQuery.isLoading)
    || (targetType === "answer" && liveAnswersQuery.isLoading)
    || (targetType === "event" && liveEventQuery.isLoading)
    || (targetType === "service" && liveServiceQuery.isLoading)
    || (targetType === "service_review" && liveServiceReviewsQuery.isLoading)
    || (targetType === "message" && liveMessagesQuery.isLoading)
    || (targetType === "conversation" && liveConversationsQuery.isLoading)
    || (targetType === "profile" && liveProfileQuery.isLoading)
    || (targetType === "story" && liveStoryQuery.isLoading)
  );
  const liveTargetExists = Boolean(
    (targetType === "post" && livePostQuery.data?.id)
    || (targetType === "comment" && liveCommentsQuery.data?.some((item) => targetLookupIds.includes(item.id)))
    || (targetType === "question" && liveQuestionQuery.data?.id)
    || (targetType === "answer" && liveAnswersQuery.data?.some((item) => targetLookupIds.includes(item.id)))
    || (targetType === "event" && liveEventQuery.data?.id)
    || (targetType === "service" && liveServiceQuery.data?.id)
    || (targetType === "service_review" && liveServiceReviewsQuery.data?.some((item) => targetLookupIds.includes(item.id)))
    || (targetType === "message" && liveMessagesQuery.data?.some((item) => targetLookupIds.includes(item.id)))
    || (targetType === "conversation" && liveConversationsQuery.data?.some((item) => item.id === targetId))
    || (targetType === "profile" && liveProfileQuery.data?.id)
    || (targetType === "story" && liveStoryQuery.data?.id)
  );
  const liveTargetOwnerId =
    targetType === "post" ? livePostQuery.data?.authorId
      : targetType === "comment" ? liveCommentsQuery.data?.find((item) => targetLookupIds.includes(item.id))?.authorId
        : targetType === "question" ? liveQuestionQuery.data?.authorId
          : targetType === "answer" ? liveAnswersQuery.data?.find((item) => targetLookupIds.includes(item.id))?.authorId
            : targetType === "event" ? liveEventQuery.data?.organizerId
              : targetType === "service" ? liveServiceQuery.data?.ownerId
                : targetType === "service_review" ? liveServiceReviewsQuery.data?.find((item) => targetLookupIds.includes(item.id))?.authorId
                  : targetType === "message" ? liveMessagesQuery.data?.find((item) => targetLookupIds.includes(item.id))?.senderId
                    : targetType === "conversation" ? liveConversationsQuery.data?.find((item) => item.id === targetId)?.userId
                  : targetType === "profile" ? liveProfileQuery.data?.id
                    : targetType === "story" ? liveStoryQuery.data?.userId
                    : undefined;
  const liveTargetIsSynthetic = Boolean(
    (targetType === "post" && livePostQuery.data?.isSynthetic)
    || (targetType === "comment" && liveCommentsQuery.data?.find((item) => targetLookupIds.includes(item.id))?.isSynthetic)
    || (targetType === "question" && liveQuestionQuery.data?.isSynthetic)
    || (targetType === "answer" && liveAnswersQuery.data?.find((item) => targetLookupIds.includes(item.id))?.isSynthetic)
    || (targetType === "event" && liveEventQuery.data?.isSynthetic)
    || (targetType === "service" && liveServiceQuery.data?.isSynthetic)
    || (targetType === "service_review" && liveServiceReviewsQuery.data?.find((item) => targetLookupIds.includes(item.id))?.isSynthetic)
    || (targetType === "profile" && liveProfileQuery.data?.isSynthetic)
    || (targetType === "story" && liveStoryQuery.data?.isSynthetic)
  );
  const localTargetOwnerId = useMemo(() => {
    if (!targetId || !hasSupportedTarget(targetType)) return undefined;
    if (targetType === "post") return rawLocalPosts.find((item) => targetLookupIds.includes(item.id))?.userId;
    if (targetType === "comment") return rawLocalComments.find((item) => targetLookupIds.includes(item.id))?.userId;
    if (targetType === "question") return rawLocalQuestions.find((item) => targetLookupIds.includes(item.id))?.authorId;
    if (targetType === "answer") return rawLocalAnswers.find((item) => targetLookupIds.includes(item.id))?.authorId;
    if (targetType === "event") return rawLocalEvents.find((item) => targetLookupIds.includes(item.id))?.organizerId;
    if (targetType === "service") return rawLocalServices.find((item) => targetLookupIds.includes(item.id))?.ownerId;
    if (targetType === "service_review") return undefined;
    if (targetType === "message") return rawLocalMessages.find((item) => targetLookupIds.includes(item.id))?.senderId;
    if (targetType === "story") return rawLocalStories.find((item) => targetLookupIds.includes(item.id))?.userId;
    if (targetType === "profile" || targetType === "conversation") return localTargetId ?? targetId;
    return undefined;
  }, [localTargetId, rawLocalAnswers, rawLocalComments, rawLocalEvents, rawLocalMessages, rawLocalPosts, rawLocalQuestions, rawLocalServices, rawLocalStories, targetId, targetLookupIds, targetType]);
  const reportedProfileId = liveTargetOwnerId ?? localTargetOwnerId;
  const canOfferSafetyActions = Boolean(reportedProfileId && (
    !isCurrentUserId(reportedProfileId)
  ));
  const isOwnLiveTarget = Boolean(liveTargetOwnerId && (
    isCurrentUserId(liveTargetOwnerId)
  ));
  const isCheckingTarget = localLookupLoading || liveLookupLoading;
  const reportTitle = `Report ${targetType ?? "content"}`;
  const localCommentReadBlocked = !isLiveMode && targetType === "comment" && !localCommentsQuery.isSuccess;
  const targetExists = isLiveMode ? liveTargetExists : targetType === "event" ? localTargetExists : (localTargetExists || liveTargetExists);
  const hasValidTarget = hasRecognizedTarget && targetExists && !isOwnTarget && !isOwnLiveTarget && !localCommentReadBlocked && !localEventReadBlocked;
  const hasSelectedReason = Boolean(reason);
  const submitDisabled = isFormLocked || isPickingEvidence || isCheckingTarget || isOwnTarget || isOwnLiveTarget || !hasValidTarget || !hasSelectedReason;
  const submitLabel = isCheckingTarget ? "Checking content..." : isOwnTarget || isOwnLiveTarget ? "Cannot report your own content" : !hasValidTarget ? "Open content first" : !hasSelectedReason ? "Choose a reason" : isSubmitting ? "Submitting..." : "Submit report";
  const submitContentColor = submitDisabled ? colors.mutedForeground : "#FFFFFF";
  const isShortWeb = Platform.OS === "web" && windowHeight < 620;
  const closeReport = () => draftNavigation.requestLeave(() => goBackOrReplace("/"));

  useEffect(() => {
    if (!reportAttempted.current && reason && !reportCategories.some((category) => category.label === reason)) {
      setReason(null);
    }
  }, [reason, reportCategories]);

  const pickEvidenceImages = async () => {
    if (!account.isCurrent() || recoveryPhase !== "ready" || pickerPending.current || submitPending.current || reportAttempted.current || evidenceImageUris.length >= MAX_REPORT_EVIDENCE_IMAGES) {
      return;
    }

    pickerPending.current = true;
    setIsPickingEvidence(true);
    const imageLease = createPickedImageLease();
    try {
      const selectedUris = await pickImageUris({
        isCurrent: account.isCurrent,
        lease: imageLease,
        allowsMultipleSelection: true,
        selectionLimit: MAX_REPORT_EVIDENCE_IMAGES - evidenceImageUris.length,
        errorTitle: "Could not choose evidence",
        errorMessage: "Could not open your photo library. Try again.",
        permissionTitle: "Photo access needed",
        permissionMessage: "Allow photo access to attach report evidence.",
      });
      if (!account.isCurrent()) return;
      if (selectedUris.length > 0) {
        if (!evidenceImages.hold(imageLease, selectedUris)) return;
        setEvidenceImageUris((current) => Array.from(new Set([...current, ...selectedUris])).slice(0, MAX_REPORT_EVIDENCE_IMAGES));
      }
    } catch {
      if (account.isCurrent()) setSubmitError("Could not open your photo library. Try again.");
    } finally {
      imageLease.release();
      pickerPending.current = false;
      if (account.isCurrent()) setIsPickingEvidence(false);
    }
  };

  const handleSafetyActionAfterReport = async (action: "hide" | "block") => {
    if (!account.isCurrent() || !reportedProfileId || safetyPending.current) {
      return;
    }
    if (pendingReportRef.current && (pendingReportRef.current.submission.entityType !== targetType || pendingReportRef.current.submission.entityId !== (localTargetId ?? targetId))) return;

    const userIdForPreferences = liveCurrentUserId || currentUser.id;
    if (!userIdForPreferences) {
      setSafetyActionNotice("Sign in before changing safety preferences.");
      return;
    }

    safetyPending.current = true;
    setPendingSafetyAction(action);
    setSafetyActionNotice(null);
    const preferenceMode = isLiveMode ? "live" : "local";
    const preferencesKey = queryKeys.settings.preferences(userIdForPreferences, preferenceMode);

    try {
      if (isLiveMode && liveTargetIsSynthetic) {
        await setSyntheticProfileInteraction(reportedProfileId, action, true, userIdForPreferences);
        if (!account.isCurrent()) return;
        const key = action === "hide" ? "hiddenProfileIds" : "blockedProfileIds";
        queryClient.setQueryData<LiveUserPreference>(preferencesKey, (previous) => previous ? {
          ...previous, [key]: [...new Set([...(previous[key] ?? []), reportedProfileId])],
        } : previous);
        void queryClient.invalidateQueries({ queryKey: preferencesKey }).catch(() => {});
        void queryClient.invalidateQueries({ queryKey: ["beta-synthetic-profile-engagement", reportedProfileId] });
        void queryClient.invalidateQueries({ queryKey: queryKeys.profiles.live });
        setSafetyActionNotice(action === "hide" ? "Profile hidden" : "Profile blocked");
        return;
      }

      const currentPreferences = queryClient.getQueryData<LiveUserPreference>(preferencesKey)
        ?? (isLiveMode
          ? await fetchLiveUserPreferences(userIdForPreferences)
          : await fetchLocalUserPreferences(userIdForPreferences));
      if (!account.isCurrent()) return;
      const nextHiddenIds = action === "hide"
        ? Array.from(new Set([...(currentPreferences.hiddenProfileIds ?? []), reportedProfileId]))
        : (currentPreferences.hiddenProfileIds ?? []);
      const nextBlockedIds = action === "block"
        ? Array.from(new Set([...(currentPreferences.blockedProfileIds ?? []), reportedProfileId]))
        : (currentPreferences.blockedProfileIds ?? []);
      const updates: Partial<LiveUserPreference> = action === "hide"
        ? { hiddenProfileIds: nextHiddenIds }
        : { blockedProfileIds: nextBlockedIds };
      const nextPreferences = isLiveMode
        ? await updateLiveUserPreferences(updates, userIdForPreferences)
        : await updateLocalUserPreferences(updates, userIdForPreferences);
      if (!account.isCurrent()) return;
      queryClient.setQueryData<LiveUserPreference>(preferencesKey, nextPreferences);
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings.preferences(userIdForPreferences, preferenceMode) });
      setSafetyActionNotice(action === "hide" ? "Profile hidden from your view" : "Profile blocked");
    } catch {
      if (account.isCurrent()) setSafetyActionNotice(action === "hide" ? "Could not hide this profile" : "Could not block this profile");
    } finally {
      safetyPending.current = false;
      if (account.isCurrent()) setPendingSafetyAction(null);
    }
  };

  const handleResumeReport = async () => {
    const pending = pendingReportRef.current;
    if (!pending || !account.isCurrent() || !durableReports || recoveryPhase !== "ready" || submitPending.current || recoveryLoading.current || reportConfirmed.current || submitted
      || pickerPending.current || pending.ownerId !== liveCurrentUserId || liveCurrentUserId !== authUserId) return;
    submitPending.current = true;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      await requireReportRecovery(pending, account.isCurrent);
      if (!account.isCurrent()) return;
      await resumeReportRecoveryUploads(pending, account.isCurrent);
      if (!account.isCurrent()) return;
      await createLiveReport(pending.submission, pending.ownerId);
      if (!account.isCurrent()) return;
      reportConfirmed.current = true;
      await finalizeSupabaseReportImages(pending.images).catch(() => undefined);
      await clearReportRecovery(pending, account.isCurrent).catch(() => undefined);
      if (!account.isCurrent()) return;
      draftNavigation.allowSavedExit();
      setSubmitted(true);
      setEvidenceImageUris([]);
      void queryClient.invalidateQueries({ queryKey: queryKeys.moderation.queue }).catch(() => undefined);
    } catch (error) {
      if (account.isCurrent()) {
        if (error instanceof ReportRecoveryPhotoMissingError) setMissingRecoveryPhoto(error.index);
        setSubmitError(error instanceof ReportRecoveryPhotoMissingError ? "Choose the same evidence photo again." : "Could not confirm report. Your saved report has not been changed.");
      }
    } finally {
      submitPending.current = false;
      if (account.isCurrent()) setIsSubmitting(false);
    }
  };

  const handleRestoreReportPhoto = async () => {
    const pending = pendingReportRef.current, index = missingRecoveryPhoto;
    if (!pending || index === null || !account.isCurrent() || submitPending.current || pickerPending.current || submitted) return;
    pickerPending.current = true; setIsPickingEvidence(true); setSubmitError(null);
    const imageLease = createPickedImageLease();
    try {
      const picked = await pickImageUris({ isCurrent: account.isCurrent, lease: imageLease, allowsMultipleSelection: false, selectionLimit: 1,
        errorTitle: "Could not choose evidence", errorMessage: "Could not open your photo library. Try again.",
        permissionTitle: "Photo access needed", permissionMessage: "Allow photo access to attach report evidence." });
      if (!account.isCurrent() || !picked[0]) return;
      await replaceReportRecoveryPhoto(pending, index, picked[0], account.isCurrent);
      if (account.isCurrent()) setMissingRecoveryPhoto(null);
    } catch {
      if (account.isCurrent()) setSubmitError("Choose the same evidence photo again.");
    } finally {
      imageLease.release(); pickerPending.current = false;
      if (account.isCurrent()) setIsPickingEvidence(false);
    }
  };

  const handleSubmit = async () => {
    if (!account.isCurrent() || recoveryPhase !== "ready" || recoveryLoading.current || submitPending.current || pickerPending.current || reportAttempted.current || submitted) {
      return;
    }

    if (localEventReadBlocked) {
      setSubmitError("Could not load events");
      return;
    }
    if (isOwnTarget || isOwnLiveTarget) {
      setSubmitError("You cannot report your own content.");
      return;
    }
    if (!hasValidTarget || !targetType || !targetId) {
      setSubmitError(hasRecognizedTarget ? "This content could not be found. Open report from the item itself." : "Missing report target. Open report from a profile, post, service or event.");
      return;
    }
    if (!reason) {
      setSubmitError("Choose a report reason before submitting.");
      return;
    }
    if (isLiveMode && (!liveCurrentUserId || isCurrentUserLoading || isCurrentUserError)) {
      setSubmitError("Wait for your profile to finish loading before reporting.");
      return;
    }
    const reportDetails = details.trim();
    const reportReason = reportDetails ? `${reason}: ${reportDetails}` : reason;
    const reportTargetType = targetType as ReportTargetType;

    setSubmitError(null);

    const saveLocalReport = async () => {
      const localReport: ModerationItem = {
        id: `local-report-${randomUUID()}`,
        category: reportTargetType,
        title: `${reason} report`,
        reason: reportReason,
        reportedBy: currentUser.name,
        reportedAt: "Just now",
        severity: mapReportSeverityToModerationCard(selectedReportCategory?.severity),
        status: "open",
        target: localTargetId ?? targetId,
      };
      await appendLocalModerationItem(account.userId, localReport, account.isCurrent);
      if (!account.isCurrent()) return;
      setSavedLocally(true);
    };

    submitPending.current = true;
    setIsSubmitting(true);
    const evidenceReader = evidenceImages.retain(evidenceImageUris);
    try {
      if (isLiveMode) {
        if (!isSupabaseAuthEnabled()) {
          let authToken: string | null = null;
          try {
            authToken = await getApiAuthToken();
          } catch {
            authToken = null;
          }
          if (!account.isCurrent()) return;
          if (!authToken) {
            setSubmitError("Sign in before submitting reports to moderation.");
            return;
          }
        }
        const submission = {
          entityType: reportTargetType,
          entityId: localTargetId ?? targetId,
          reason,
          details: reportDetails,
          category: selectedReportCategory?.slug ?? "other",
          severity: selectedReportCategory?.severity ?? "medium",
          isSyntheticTarget: liveTargetIsSynthetic,
        };
        let uploadedEvidence: UploadedReportImage[] = [];
        if (durableReports) {
          // Save the frozen attempt and private photo copies before the first network upload.
          reportAttempted.current = true;
          const pending = await prepareReportRecovery({ ownerId: liveCurrentUserId, submission: { ...submission, clientActionId: randomUUID() } }, evidenceImageUris, account.isCurrent);
          if (!account.isCurrent()) return;
          pendingReportRef.current = pending;
          setPendingReport(pending);
          await resumeReportRecoveryUploads(pending, account.isCurrent);
          uploadedEvidence = pending.images;
          await requireReportRecovery(pending, account.isCurrent);
          if (!account.isCurrent()) return;
          await createLiveReport(pending.submission, liveCurrentUserId);
        } else {
          uploadedEvidence = evidenceImageUris.length > 0 ? await uploadSupabaseReportImages(liveCurrentUserId, evidenceImageUris) : [];
          if (!account.isCurrent()) return;
          reportAttempted.current = true;
          await createLiveReport({ ...submission, evidenceMediaAssetIds: uploadedEvidence.map(item => item.id) }, liveCurrentUserId);
        }
        if (!account.isCurrent()) return;
        reportConfirmed.current = true;
        await finalizeSupabaseReportImages(uploadedEvidence).catch(() => undefined);
        if (pendingReportRef.current) await clearReportRecovery(pendingReportRef.current, account.isCurrent).catch(() => undefined);
        if (!account.isCurrent()) return;
        void queryClient.invalidateQueries({ queryKey: queryKeys.moderation.queue });
      } else {
        await saveLocalReport();
      }
      if (!account.isCurrent()) return;
      reportAttempted.current = true;
      draftNavigation.allowSavedExit();
      setSubmitted(true);
      setEvidenceImageUris([]);
    } catch (error) {
      if (!account.isCurrent()) return;
      setSubmissionUncertain(reportAttempted.current);
      if (durableReports && reportAttempted.current && !pendingReportRef.current) setRecoveryPhase("error");
      setSubmitError(reportAttempted.current
        ? "We could not confirm whether your report was received. Do not send it again yet."
        : error instanceof LocalModerationStorageError ? error.message : "Could not save this report. Check your connection and try again.");
    } finally {
      evidenceReader.release();
      submitPending.current = false;
      if (account.isCurrent()) setIsSubmitting(false);
    }
  };

  if (isLiveMode && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="profile" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  return (
    <KeyboardAvoidingFrame behavior={Platform.OS === "android" ? "padding" : undefined} style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ title: "Report", headerShown: true, headerLeft: () => (
        <TouchableOpacity testID="report-back" accessibilityRole="button" accessibilityLabel="Go back" onPress={closeReport} style={styles.closeButton}>
          <BackIcon size={22} color={colors.foreground} />
        </TouchableOpacity>
      ), headerRight: () => (
        <TouchableOpacity testID="report-close" accessibilityRole="button" accessibilityLabel="Close report" onPress={closeReport} style={styles.closeButton}>
          <X size={20} color={colors.foreground} />
        </TouchableOpacity>
      ) }} />
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={[styles.content, isShortWeb && styles.contentCompact]}>
        <View style={[styles.hero, isShortWeb && styles.heroCompact, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <ShieldAlert size={28} color={colors.destructive} />
          <Text testID="report-heading" style={[styles.title, { color: colors.foreground }]}>{pendingReport || recoveryPhase !== "ready" ? "Report" : reportTitle}</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]} numberOfLines={3}>
            {pendingReport || recoveryPhase !== "ready" ? "Reports are sent to moderation for review." : localEventReadError ? "Could not load events" : localCommentReadBlocked && localCommentsQuery.isError ? "Could not load comments" : isCheckingTarget ? "Checking that this content exists before sending it to moderation." : isOwnTarget || isOwnLiveTarget ? "You cannot report your own content." : hasValidTarget ? isLiveMode ? "Reports are sent to moderation for review." : "Demo reports stay on this device. They are not sent to moderators." : hasRecognizedTarget ? "This content could not be found. Open report from the item itself." : "Open this screen from the content or profile you want moderators to review."}
          </Text>
          <LocalEventFeedback readError={localEventReadError} fetching={localEventsQuery.isFetching || localEventVisibilityStateQuery.isFetching} onRetry={() => { void localEventsQuery.refetch(); void localEventVisibilityStateQuery.refetch(); }} />
          {localCommentReadBlocked && localCommentsQuery.isError ? (
            <TouchableOpacity testID="report-comments-retry" accessibilityRole="button" accessibilityLabel="Try again"
              accessibilityState={{ disabled: localCommentsQuery.isFetching, busy: localCommentsQuery.isFetching }}
              disabled={localCommentsQuery.isFetching} style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}
              onPress={() => { if (account.isCurrent() && !localCommentsQuery.isFetching) void localCommentsQuery.refetch().catch(() => {}); }}>
              <RefreshCw size={20} color={colors.primary} />
            </TouchableOpacity>
          ) : null}
        </View>

        {submitted ? (
          <View testID="report-success" style={[styles.successCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <CheckCircle2 size={30} color={colors.success} />
            <Text style={[styles.successTitle, { color: colors.foreground }]}>{savedLocally ? "Demo report saved on this device" : "Report submitted"}</Text>
            {savedLocally ? (
              <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>This report has not been sent to moderators.</Text>
            ) : (
              <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>Target: {pendingReport?.submission.entityId ?? targetId ?? "unknown"}</Text>
            )}
            {canOfferSafetyActions && (!pendingReport || (pendingReport.submission.entityType === targetType && pendingReport.submission.entityId === (localTargetId ?? targetId))) ? (
              <View style={styles.safetyActions}>
                <Text style={[styles.safetyActionsTitle, { color: colors.foreground }]}>Protect your experience</Text>
                <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>{savedLocally ? "You can still hide or block this profile on this device." : "You can hide or block this profile while moderators review the report."}</Text>
                <View style={styles.safetyActionRow}>
                  <TouchableOpacity
                    testID="report-hide-profile"
                    accessibilityRole="button"
                    accessibilityLabel="Hide reported profile"
                    accessibilityState={{ disabled: Boolean(pendingSafetyAction), busy: pendingSafetyAction === "hide" }}
                    aria-disabled={Boolean(pendingSafetyAction)}
                    disabled={Boolean(pendingSafetyAction)}
                    style={[styles.secondaryButton, { backgroundColor: colors.secondary }, pendingSafetyAction && styles.disabledControl]}
                    activeOpacity={pendingSafetyAction ? 1 : 0.75}
                    onPress={() => { void handleSafetyActionAfterReport("hide"); }}
                  >
                    <Text style={[styles.secondaryText, { color: colors.primary }]}>{pendingSafetyAction === "hide" ? "Saving..." : "Hide profile"}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID="report-block-profile"
                    accessibilityRole="button"
                    accessibilityLabel="Block reported profile"
                    accessibilityState={{ disabled: Boolean(pendingSafetyAction), busy: pendingSafetyAction === "block" }}
                    aria-disabled={Boolean(pendingSafetyAction)}
                    disabled={Boolean(pendingSafetyAction)}
                    style={[styles.secondaryButton, { backgroundColor: colors.destructive + "14" }, pendingSafetyAction && styles.disabledControl]}
                    activeOpacity={pendingSafetyAction ? 1 : 0.75}
                    onPress={() => { void handleSafetyActionAfterReport("block"); }}
                  >
                    <Text style={[styles.secondaryText, { color: colors.destructive }]}>{pendingSafetyAction === "block" ? "Saving..." : "Block profile"}</Text>
                  </TouchableOpacity>
                </View>
                {safetyActionNotice ? <Text style={[styles.safetyNotice, { color: safetyActionNotice.startsWith("Could not") ? colors.destructive : colors.success }]}>{safetyActionNotice}</Text> : null}
              </View>
            ) : null}
            <TouchableOpacity testID="report-done" accessibilityRole="button" accessibilityLabel="Close submitted report" style={[styles.primaryButton, styles.doneButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={closeReport}>
              <Text style={[styles.primaryText, { color: colors.primaryButtonText }]}>Done</Text>
            </TouchableOpacity>
          </View>
        ) : recoveryPhase !== "ready" ? (
          <View testID="report-recovery-state" style={styles.recoveryPanel}>
            <Text accessibilityRole={recoveryPhase === "error" ? "alert" : undefined} style={[styles.subtitle, { color: colors.foreground }]}>{recoveryPhase === "loading" ? "Please wait..." : "Could not restore report"}</Text>
            {recoveryPhase === "error" ? <>
              <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>Your saved report has not been changed. Try again.</Text>
              <TouchableOpacity testID="report-recovery-reload" accessibilityRole="button" accessibilityLabel="Try again" style={[styles.primaryButton, { backgroundColor: colors.primary }]} onPress={() => { void loadReportRecovery(); }}>
                <RefreshCw size={18} color={colors.primaryButtonText} /><Text style={[styles.primaryText, { color: colors.primaryButtonText }]}>Try again</Text>
              </TouchableOpacity>
            </> : null}
          </View>
        ) : pendingReport ? (
          <View testID="report-recovery" style={styles.recoveryPanel}>
            <Text accessibilityRole="header" style={[styles.successTitle, { color: colors.foreground }]}>Unconfirmed report</Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>{pendingReport.uploads?.length ? "Continue the saved report. Only unfinished photos will be uploaded; the same report will be used." : "Check the saved report and send it only if it was not received. No new photos will be uploaded."}</Text>
            <Text style={{ color: colors.foreground }}>{pendingReport.submission.reason}</Text>
            {pendingReport.submission.details ? <Text translate={false} style={{ color: colors.foreground }}>{pendingReport.submission.details}</Text> : null}
            <View>
              <Text style={{ color: colors.mutedForeground }}>Evidence photos</Text>
              <Text translate={false} style={{ color: colors.foreground }}>{pendingReport.images.length}/{MAX_REPORT_EVIDENCE_IMAGES}</Text>
            </View>
            {missingRecoveryPhoto !== null ? <>
              <Text style={{ color: colors.mutedForeground }}>Photo</Text>
              <Text translate={false} style={{ color: colors.foreground }}>{missingRecoveryPhoto + 1}/{pendingReport.images.length}</Text>
              <TouchableOpacity testID="report-recovery-photo" accessibilityRole="button" accessibilityLabel="Choose the same evidence photo again." disabled={isSubmitting || isPickingEvidence} style={[styles.primaryButton, { backgroundColor: colors.primary }]} onPress={() => { void handleRestoreReportPhoto(); }}>
                <ImagePlus size={18} color={colors.primaryButtonText} /><Text style={[styles.primaryText, { color: colors.primaryButtonText, flexShrink: 1 }]}>Choose photo</Text>
              </TouchableOpacity>
            </> : null}
            {submitError ? <Text testID="report-error" accessibilityRole="alert" style={[styles.errorText, { color: colors.destructive }]}>{submitError}</Text> : null}
            <TouchableOpacity testID="report-recovery-continue" accessibilityRole="button" accessibilityLabel="Check and continue" disabled={isSubmitting || isPickingEvidence} accessibilityState={{ disabled: isSubmitting || isPickingEvidence, busy: isSubmitting }} style={[styles.primaryButton, { backgroundColor: colors.primary }]} onPress={() => { void handleResumeReport(); }}>
              <RefreshCw size={18} color={colors.primaryButtonText} /><Text style={[styles.primaryText, { color: colors.primaryButtonText, flexShrink: 1, textAlign: "center" }]}>{isSubmitting ? "Please wait..." : "Check and continue"}</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <View style={styles.reasonGrid}>
              {reportCategories.map((item) => {
                const active = item.label === reason;
                return (
                  <TouchableOpacity
                    key={item.slug}
                    testID={`report-reason-${item.slug.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                    accessibilityRole="radio"
                    accessibilityLabel={`Report reason ${item.label}`}
                    accessibilityState={{ checked: active, disabled: isFormLocked, busy: isSubmitting }}
                    aria-checked={active}
                    aria-disabled={isFormLocked}
                    disabled={isFormLocked}
                    style={[styles.reasonPill, { backgroundColor: active ? colors.primary : colors.secondary }, isFormLocked && styles.disabledControl]}
                    activeOpacity={isFormLocked ? 1 : 0.75}
                    onPress={() => { if (account.isCurrent() && !submitPending.current && !reportAttempted.current) setReason(item.label); }}
                  >
                    <Text style={[styles.reasonText, { color: active ? colors.primaryButtonText : colors.primary }]}>{item.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <TextInput
              testID="report-details"
              accessibilityLabel="Report details"
              accessibilityState={{ disabled: isFormLocked, busy: isSubmitting }}
              aria-disabled={isFormLocked}
              editable={!isFormLocked}
              style={[styles.detailsInput, isShortWeb && styles.detailsInputCompact, { backgroundColor: colors.card, borderColor: colors.cardBorder, color: colors.foreground }, isFormLocked && styles.disabledControl, WEB_TEXT_INPUT_RESET]}
              placeholder="Add details for moderators..."
              placeholderTextColor={colors.mutedForeground}
              value={details}
              onChangeText={(value) => { if (account.isCurrent() && !submitPending.current && !reportAttempted.current) setDetails(value); }}
              multiline
              maxLength={900}
              textAlignVertical="top"
            />
            <View style={[styles.evidencePanel, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              {!isLiveMode ? <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>Evidence photos are not saved in demo mode.</Text> : null}
              <View style={styles.evidenceHeader}>
                <View style={styles.evidenceTitleWrap}>
                  <Text style={[styles.evidenceTitle, { color: colors.foreground }]}>Evidence photos</Text>
                  <Text style={[styles.evidenceCount, { color: colors.mutedForeground }]}>{evidenceImageUris.length}/{MAX_REPORT_EVIDENCE_IMAGES}</Text>
                </View>
                <TouchableOpacity
                  testID="report-add-evidence"
                  accessibilityRole="button"
                  accessibilityLabel="Add evidence photo"
                  accessibilityState={{ disabled: isFormLocked || isPickingEvidence || evidenceImageUris.length >= MAX_REPORT_EVIDENCE_IMAGES, busy: isPickingEvidence }}
                  aria-disabled={isFormLocked || isPickingEvidence || evidenceImageUris.length >= MAX_REPORT_EVIDENCE_IMAGES}
                  disabled={isFormLocked || isPickingEvidence || evidenceImageUris.length >= MAX_REPORT_EVIDENCE_IMAGES}
                  style={[styles.evidenceAddButton, { backgroundColor: colors.secondary }, (isFormLocked || isPickingEvidence || evidenceImageUris.length >= MAX_REPORT_EVIDENCE_IMAGES) && styles.disabledControl]}
                  activeOpacity={isFormLocked || isPickingEvidence || evidenceImageUris.length >= MAX_REPORT_EVIDENCE_IMAGES ? 1 : 0.75}
                  onPress={pickEvidenceImages}
                >
                  <ImagePlus size={16} color={colors.primary} />
                  <Text style={[styles.evidenceAddText, { color: colors.primary }]}>{isPickingEvidence ? "Opening..." : "Add"}</Text>
                </TouchableOpacity>
              </View>
              {evidenceImageUris.length > 0 ? (
                <View style={styles.evidenceGrid}>
                  {evidenceImageUris.map((uri) => (
                    <View key={uri} style={styles.evidenceThumbWrap}>
                      <Image source={{ uri }} style={styles.evidenceThumb} contentFit="cover" />
                      <TouchableOpacity
                        testID={`report-remove-evidence-${evidenceImageUris.indexOf(uri)}`}
                        accessibilityRole="button"
                        accessibilityLabel="Remove evidence photo"
                        accessibilityState={{ disabled: isFormLocked || isPickingEvidence, busy: isSubmitting || isPickingEvidence }}
                        aria-disabled={isFormLocked || isPickingEvidence}
                        disabled={isFormLocked || isPickingEvidence}
                        style={[styles.evidenceRemove, { backgroundColor: colors.background }, (isFormLocked || isPickingEvidence) && styles.disabledControl]}
                        activeOpacity={isFormLocked || isPickingEvidence ? 1 : 0.75}
                        onPress={() => { if (account.isCurrent() && !submitPending.current && !pickerPending.current && !reportAttempted.current) setEvidenceImageUris((current) => current.filter((item) => item !== uri)); }}
                      >
                        <X size={14} color={colors.foreground} />
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
            {submitError ? <Text testID="report-error" accessibilityRole="alert" style={[styles.errorText, { color: colors.destructive }]}>{submitError}</Text> : null}
            <TouchableOpacity
              testID="report-submit"
              accessibilityRole="button"
              accessibilityLabel={!hasValidTarget ? "Open content before submitting a report" : !hasSelectedReason ? "Choose a report reason" : "Submit report"}
              accessibilityState={{ disabled: submitDisabled, busy: isSubmitting || isCheckingTarget }}
              aria-disabled={submitDisabled}
              style={[styles.primaryButton, { backgroundColor: submitDisabled ? colors.border : colors.destructive }]}
              activeOpacity={submitDisabled ? 1 : 0.75}
              onPress={handleSubmit}
              disabled={submitDisabled}
            >
              <Flag size={16} color={submitContentColor} />
              <Text style={[styles.primaryText, { color: submitContentColor }]}>{submitLabel}</Text>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>
      <AppBottomNav active="profile" />
    </KeyboardAvoidingFrame>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  closeButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  content: { padding: 16, paddingBottom: 120, gap: 14 },
  contentCompact: { gap: 10 },
  recoveryPanel: { gap: 16, paddingVertical: 16 },
  hero: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 18, alignItems: "center", gap: 8 },
  heroCompact: { padding: 14, gap: 6 },
  title: { fontSize: 22, fontWeight: "900" as const },
  subtitle: { fontSize: 13, lineHeight: 18, textAlign: "center" as const },
  reasonGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  reasonPill: { minHeight: 44, borderRadius: 22, paddingHorizontal: 13, paddingVertical: 10, justifyContent: "center" },
  reasonText: { fontSize: 12, fontWeight: "900" as const },
  disabledControl: { opacity: 0.58 },
  detailsInput: { minHeight: 120, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 14, fontSize: 14 },
  detailsInputCompact: { minHeight: 72, paddingVertical: 11 },
  evidencePanel: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 12, gap: 10 },
  evidenceHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  evidenceTitleWrap: { flex: 1 },
  evidenceTitle: { fontSize: 14, fontWeight: "900" as const },
  evidenceCount: { fontSize: 12, fontWeight: "700" as const, marginTop: 2 },
  evidenceAddButton: { minHeight: 44, borderRadius: 8, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 6 },
  evidenceAddText: { fontSize: 12, fontWeight: "900" as const },
  evidenceGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  evidenceThumbWrap: { width: 88, height: 88, borderRadius: 8, overflow: "hidden" },
  evidenceThumb: { width: "100%", height: "100%" },
  evidenceRemove: { position: "absolute", right: 0, top: 0, width: 44, height: 44, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  errorText: { fontSize: 12, fontWeight: "700" as const, lineHeight: 17 },
  primaryButton: { borderRadius: 8, paddingVertical: 13, minHeight: 44, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7 },
  primaryText: { color: "#FFFFFF", fontSize: 14, fontWeight: "900" as const },
  doneButton: { alignSelf: "stretch", paddingHorizontal: 16 },
  successCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 20, alignItems: "center", gap: 10 },
  successTitle: { fontSize: 18, fontWeight: "900" as const },
  safetyActions: { alignSelf: "stretch", gap: 8, marginTop: 4 },
  safetyActionsTitle: { fontSize: 14, fontWeight: "900" as const, textAlign: "center" as const },
  safetyActionRow: { flexDirection: "row", gap: 8 },
  secondaryButton: { flex: 1, minHeight: 44, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, alignItems: "center", justifyContent: "center" },
  secondaryText: { fontSize: 12, fontWeight: "900" as const },
  safetyNotice: { fontSize: 12, fontWeight: "800" as const, textAlign: "center" as const },
});
