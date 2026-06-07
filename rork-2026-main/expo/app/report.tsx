import React, { useEffect, useMemo, useState } from "react";
import { Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, useWindowDimensions, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Flag, ShieldAlert } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import AppBottomNav from "@/components/AppBottomNav";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { getApiAuthToken, getApiBaseUrl } from "@/lib/api/client";
import { fetchLiveEvent } from "@/lib/api/events";
import { fetchLiveProfile } from "@/lib/api/profiles";
import { fetchLiveQuestion } from "@/lib/api/questions";
import { createLiveReport } from "@/lib/api/reports";
import { queryKeys } from "@/lib/api/queryKeys";
import { fetchLiveServiceProvider } from "@/lib/api/services";
import { fetchLiveFeedPost } from "@/lib/api/social";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { firstParam } from "@/lib/routing/params";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { mockModerationQueue, type ModerationItem } from "@/mocks/moderation";
import { dedupeLocalModerationItems, fetchLocalModerationItemsForWrite, saveLocalModerationItems } from "@/lib/moderation/localModeration";
import { mockPosts } from "@/mocks/posts";
import { mockQuestions } from "@/mocks/questions";
import { mockEvents } from "@/mocks/events";
import { serviceProviders } from "@/mocks/services";
import { fetchLocalFeedPosts } from "@/lib/feed/localFeed";
import { fetchLocalQuestions } from "@/lib/questions/localQuestions";
import { fetchLocalEvents } from "@/lib/events/localEvents";
import { fetchLocalEventAdminState } from "@/lib/events/localEventAdminState";
import { getPublicEvents } from "@/lib/events/publicEventVisibility";
import { fetchLocalServiceProviders } from "@/lib/services/localServices";
import { isPublicProfile } from "@/lib/profiles/publicProfileVisibility";

const REASONS = ["Harassment", "Fake profile", "Spam", "Unsafe behavior", "Hate speech", "Other"];
const VALID_TARGET_TYPES = new Set(["post", "question", "service", "event", "profile"]);
type ReportTargetType = "post" | "question" | "service" | "event" | "profile";

function hasSupportedTarget(value?: string): value is ReportTargetType {
  return Boolean(value && VALID_TARGET_TYPES.has(value));
}

function targetMatchesProfileId(profileId: string, targetId: string) {
  return profileId === targetId || isSameLiveUserId(profileId, targetId);
}

function getReportSubmitError(error: unknown, fallback: string) {
  return error instanceof Error && error.message.trim() ? error.message : fallback;
}

function getReportTargetLookupIds(targetType?: string, targetId?: string) {
  if (!targetId) return [];
  const prefix = targetType === "post"
    ? "p"
    : targetType === "question"
      ? "q"
      : targetType === "event"
        ? "e"
        : targetType === "service"
          ? "s"
          : null;
  const prefixedId = prefix && targetId.match(/^\d+$/) ? `${prefix}${targetId}` : null;
  return Array.from(new Set([targetId, prefixedId].filter(Boolean))) as string[];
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
  const { colors } = useTheme();
  const { height: windowHeight } = useWindowDimensions();
  const { dataSourceMode } = useAppAccess();
  const { currentUser, profiles, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const queryClient = useQueryClient();
  const [reason, setReason] = useState<string | null>(null);
  const [details, setDetails] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const hasRecognizedTarget = Boolean(targetId && hasSupportedTarget(targetType));
  const targetLookupIds = useMemo(() => getReportTargetLookupIds(targetType, targetId), [targetId, targetType]);
  const hasApiBaseUrl = Boolean(getApiBaseUrl());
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
  const localEventsQuery = useQuery({
    queryKey: queryKeys.events.localDrafts,
    queryFn: fetchLocalEvents,
    enabled: !isLiveMode && targetType === "event",
    initialData: [],
  });
  const localEventAdminStateQuery = useQuery({
    queryKey: queryKeys.events.localAdminState,
    queryFn: fetchLocalEventAdminState,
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
  const canShowProfileId = (profileId?: string) => {
    if (!profileId || isSameLiveUserId(profileId, currentUser.id) || isSameLiveUserId(profileId, liveCurrentUserId)) {
      return true;
    }

    const profile = profiles.find((item) => isSameLiveUserId(item.id, profileId));
    return !profile || isPublicProfile(profile);
  };
  const localLookupLoading = !isLiveMode && hasRecognizedTarget && (
    (targetType === "post" && localPostsQuery.isLoading)
    || (targetType === "question" && localQuestionsQuery.isLoading)
    || (targetType === "event" && (localEventsQuery.isLoading || localEventAdminStateQuery.isLoading))
    || (targetType === "service" && localServicesQuery.isLoading)
  );
  const rawLocalPosts = useMemo(() => isLiveMode ? [] : [...localPostsQuery.data, ...mockPosts], [isLiveMode, localPostsQuery.data]);
  const rawLocalQuestions = useMemo(() => isLiveMode ? [] : [...localQuestionsQuery.data, ...mockQuestions], [isLiveMode, localQuestionsQuery.data]);
  const rawLocalEvents = useMemo(() => isLiveMode ? [] : [...localEventsQuery.data, ...mockEvents], [isLiveMode, localEventsQuery.data]);
  const rawLocalServices = useMemo(() => isLiveMode ? [] : [...localServicesQuery.data, ...serviceProviders], [isLiveMode, localServicesQuery.data]);
  const localPosts = rawLocalPosts.filter((item) => canShowProfileId(item.userId));
  const localQuestions = rawLocalQuestions.filter((item) => {
    const isOwnQuestion = isSameLiveUserId(item.authorId, currentUser.id);
    return (item.status === "published" || isOwnQuestion) && canShowProfileId(item.authorId);
  });
  const localEvents = getPublicEvents(rawLocalEvents, localEventAdminStateQuery.data);
  const localServices = rawLocalServices.filter((item) => !item.ownerId || canShowProfileId(item.ownerId));
  const localTargetId = useMemo(() => {
    if (!targetId || !hasSupportedTarget(targetType)) return undefined;
    if (targetType === "post") return rawLocalPosts.find((item) => targetLookupIds.includes(item.id))?.id;
    if (targetType === "question") return rawLocalQuestions.find((item) => targetLookupIds.includes(item.id))?.id;
    if (targetType === "event") return rawLocalEvents.find((item) => targetLookupIds.includes(item.id))?.id;
    if (targetType === "service") return rawLocalServices.find((item) => targetLookupIds.includes(item.id))?.id;
    if (targetType === "profile") return [currentUser, ...profiles].find((item) => targetMatchesProfileId(item.id, targetId))?.id;
    return undefined;
  }, [currentUser, profiles, rawLocalEvents, rawLocalPosts, rawLocalQuestions, rawLocalServices, targetId, targetLookupIds, targetType]);
  const localTargetExists = Boolean(targetId && hasSupportedTarget(targetType) && (
    (targetType === "post" && localPosts.some((item) => targetLookupIds.includes(item.id)))
    || (targetType === "question" && localQuestions.some((item) => targetLookupIds.includes(item.id)))
    || (targetType === "event" && localEvents.some((item) => targetLookupIds.includes(item.id)))
    || (targetType === "service" && localServices.some((item) => targetLookupIds.includes(item.id)))
    || (targetType === "profile" && [currentUser, ...profiles].some((item) => targetMatchesProfileId(item.id, targetId)))
  ));
  const isOwnTarget = Boolean(targetId && hasSupportedTarget(targetType) && (
    (targetType === "post" && localPosts.some((item) => targetLookupIds.includes(item.id) && isSameLiveUserId(item.userId, currentUser.id)))
    || (targetType === "question" && localQuestions.some((item) => targetLookupIds.includes(item.id) && isSameLiveUserId(item.authorId, currentUser.id)))
    || (targetType === "event" && localEvents.some((item) => targetLookupIds.includes(item.id) && isSameLiveUserId(item.organizerId, currentUser.id)))
    || (targetType === "service" && localServices.some((item) => targetLookupIds.includes(item.id) && item.ownerId && isSameLiveUserId(item.ownerId, currentUser.id)))
    || (targetType === "profile" && targetMatchesProfileId(currentUser.id, targetId))
  ));
  const shouldLookupLiveTarget = hasRecognizedTarget && hasApiBaseUrl && (!isLiveMode || (!isCurrentUserLoading && Boolean(liveCurrentUserId))) && (isLiveMode || !localTargetExists);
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
  const liveEventQuery = useQuery({
    queryKey: queryKeys.events.detail(targetId ?? "unknown"),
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
  const liveProfileQuery = useQuery({
    queryKey: queryKeys.profiles.detail(targetId ?? "unknown"),
    queryFn: () => fetchLiveProfile(targetId ?? ""),
    enabled: shouldLookupLiveTarget && targetType === "profile",
    retry: false,
  });
  const liveLookupLoading = shouldLookupLiveTarget && (
    (targetType === "post" && livePostQuery.isLoading)
    || (targetType === "question" && liveQuestionQuery.isLoading)
    || (targetType === "event" && liveEventQuery.isLoading)
    || (targetType === "service" && liveServiceQuery.isLoading)
    || (targetType === "profile" && liveProfileQuery.isLoading)
  );
  const liveTargetExists = Boolean(
    (targetType === "post" && livePostQuery.data?.id)
    || (targetType === "question" && liveQuestionQuery.data?.id)
    || (targetType === "event" && liveEventQuery.data?.id)
    || (targetType === "service" && liveServiceQuery.data?.id)
    || (targetType === "profile" && liveProfileQuery.data?.id)
  );
  const liveTargetOwnerId =
    targetType === "post" ? livePostQuery.data?.authorId
      : targetType === "question" ? liveQuestionQuery.data?.authorId
        : targetType === "event" ? liveEventQuery.data?.organizerId
          : targetType === "service" ? liveServiceQuery.data?.ownerId
            : targetType === "profile" ? liveProfileQuery.data?.id
              : undefined;
  const isOwnLiveTarget = Boolean(liveTargetOwnerId && (
    isSameLiveUserId(liveTargetOwnerId, currentUser.id)
    || isSameLiveUserId(liveTargetOwnerId, liveCurrentUserId)
  ));
  const isCheckingTarget = localLookupLoading || liveLookupLoading;
  const targetExists = isLiveMode ? liveTargetExists : (localTargetExists || liveTargetExists);
  const hasValidTarget = hasRecognizedTarget && targetExists && !isOwnTarget && !isOwnLiveTarget;
  const hasSelectedReason = Boolean(reason);
  const submitDisabled = isSubmitting || isCheckingTarget || isOwnTarget || isOwnLiveTarget || !hasValidTarget || !hasSelectedReason;
  const submitLabel = isCheckingTarget ? "Checking content..." : isOwnTarget || isOwnLiveTarget ? "Cannot report your own content" : !hasValidTarget ? "Open content first" : !hasSelectedReason ? "Choose a reason" : isSubmitting ? "Submitting..." : "Submit report";
  const submitContentColor = submitDisabled ? colors.mutedForeground : "#FFFFFF";
  const activeTargetKey = `${targetType ?? ""}:${targetId ?? ""}`;
  const isShortWeb = Platform.OS === "web" && windowHeight < 620;
  const closeReport = () => goBackOrReplace("/");

  useEffect(() => {
    setReason(null);
    setDetails("");
    setSubmitted(false);
    setIsSubmitting(false);
    setSubmitError(null);
  }, [activeTargetKey]);

  const handleSubmit = async () => {
    if (isSubmitting) {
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
    const reportReason = details.trim() ? `${reason}: ${details.trim()}` : reason;
    const reportTargetType = targetType as ReportTargetType;

    setSubmitError(null);

    const saveLocalReport = async () => {
      const localReport: ModerationItem = {
        id: `local-report-${Date.now()}`,
        category: reportTargetType,
        title: `${reason} report`,
        reason: reportReason,
        reportedBy: currentUser.name,
        reportedAt: "Just now",
        severity: "medium",
        status: "open",
        target: localTargetId ?? targetId,
      };
      const previousReports = await fetchLocalModerationItemsForWrite().catch(() => queryClient.getQueryData<ModerationItem[]>(queryKeys.admin.moderationLocal) ?? mockModerationQueue);
      const nextReports = dedupeLocalModerationItems([localReport, ...previousReports]);
      queryClient.setQueryData<ModerationItem[]>(queryKeys.admin.moderationLocal, nextReports);
      await saveLocalModerationItems(nextReports);
    };

    setIsSubmitting(true);
    if (dataSourceMode === "live" || liveTargetExists) {
      let authToken: string | null = null;
      try {
        authToken = await getApiAuthToken();
      } catch {
        authToken = null;
      }

      if (!authToken) {
        if (dataSourceMode === "live") {
          setSubmitError("Sign in before submitting reports to moderation.");
          setIsSubmitting(false);
          return;
        }

        try {
          await saveLocalReport();
        } catch {
          setSubmitError("Could not save this report. Try again.");
          setIsSubmitting(false);
          return;
        }
        setIsSubmitting(false);
        setSubmitted(true);
        return;
      }

      try {
        await createLiveReport({
          entityType: reportTargetType,
          entityId: localTargetId ?? targetId,
          reason: reportReason,
        });
        void queryClient.invalidateQueries({ queryKey: queryKeys.admin.moderation });
      } catch (error) {
        setSubmitError(getReportSubmitError(error, "Could not save this report. Check your connection and try again."));
        setIsSubmitting(false);
        return;
      }
    } else {
      try {
        await saveLocalReport();
      } catch {
        setSubmitError("Could not save this report. Try again.");
        setIsSubmitting(false);
        return;
      }
    }
    setIsSubmitting(false);

    setSubmitted(true);
  };

  if (isLiveMode && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="profile" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ title: "Report", headerShown: true }} />
      <ScrollView contentContainerStyle={[styles.content, isShortWeb && styles.contentCompact]}>
        <View style={[styles.hero, isShortWeb && styles.heroCompact, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <ShieldAlert size={28} color={colors.destructive} />
          <Text style={[styles.title, { color: colors.foreground }]}>Report {targetType ?? "content"}</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
            {isCheckingTarget ? "Checking that this content exists before sending it to moderation." : isOwnTarget || isOwnLiveTarget ? "You cannot report your own content." : hasValidTarget ? "Reports are sent to moderation for review." : hasRecognizedTarget ? "This content could not be found. Open report from the item itself." : "Open this screen from the content or profile you want moderators to review."}
          </Text>
        </View>

        {submitted ? (
          <View testID="report-success" style={[styles.successCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <CheckCircle2 size={30} color={colors.success} />
            <Text style={[styles.successTitle, { color: colors.foreground }]}>Report submitted</Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>Target: {targetId ?? "unknown"}</Text>
            <TouchableOpacity testID="report-done" accessibilityRole="button" accessibilityLabel="Close submitted report" style={[styles.primaryButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={closeReport}>
              <Text style={[styles.primaryText, { color: colors.primaryButtonText }]}>Done</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <View style={styles.reasonGrid}>
              {REASONS.map((item) => {
                const active = item === reason;
                return (
                  <TouchableOpacity
                    key={item}
                    testID={`report-reason-${item.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                    accessibilityRole="radio"
                    accessibilityLabel={`Report reason ${item}`}
                    accessibilityState={{ checked: active, disabled: isSubmitting, busy: isSubmitting }}
                    aria-checked={active}
                    aria-disabled={isSubmitting}
                    disabled={isSubmitting}
                    style={[styles.reasonPill, { backgroundColor: active ? colors.primary : colors.secondary }, isSubmitting && styles.disabledControl]}
                    activeOpacity={isSubmitting ? 1 : 0.75}
                    onPress={() => setReason(item)}
                  >
                    <Text style={[styles.reasonText, { color: active ? colors.primaryButtonText : colors.primary }]}>{item}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <TextInput
              testID="report-details"
              accessibilityLabel="Report details"
              accessibilityState={{ disabled: isSubmitting, busy: isSubmitting }}
              aria-disabled={isSubmitting}
              editable={!isSubmitting}
              style={[styles.detailsInput, isShortWeb && styles.detailsInputCompact, { backgroundColor: colors.card, borderColor: colors.cardBorder, color: colors.foreground }, isSubmitting && styles.disabledControl, WEB_TEXT_INPUT_RESET]}
              placeholder="Add details for moderators..."
              placeholderTextColor={colors.mutedForeground}
              value={details}
              onChangeText={isSubmitting ? () => {} : setDetails}
              multiline
              maxLength={900}
              textAlignVertical="top"
            />
            {submitError ? <Text style={[styles.errorText, { color: colors.destructive }]}>{submitError}</Text> : null}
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
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, paddingBottom: 120, gap: 14 },
  contentCompact: { gap: 10 },
  hero: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: 18, alignItems: "center", gap: 8 },
  heroCompact: { padding: 14, gap: 6 },
  title: { fontSize: 22, fontWeight: "900" as const },
  subtitle: { fontSize: 13, lineHeight: 18, textAlign: "center" as const },
  reasonGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  reasonPill: { minHeight: 40, borderRadius: 20, paddingHorizontal: 13, paddingVertical: 9, justifyContent: "center" },
  reasonText: { fontSize: 12, fontWeight: "900" as const },
  disabledControl: { opacity: 0.58 },
  detailsInput: { minHeight: 120, borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, padding: 14, fontSize: 14 },
  detailsInputCompact: { minHeight: 72, paddingVertical: 11 },
  errorText: { fontSize: 12, fontWeight: "700" as const, lineHeight: 17 },
  primaryButton: { borderRadius: 18, paddingVertical: 13, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7 },
  primaryText: { color: "#FFFFFF", fontSize: 14, fontWeight: "900" as const },
  successCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: 20, alignItems: "center", gap: 10 },
  successTitle: { fontSize: 18, fontWeight: "900" as const },
});
