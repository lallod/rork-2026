import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View, StyleSheet, ScrollView, Platform, type TextInput as NativeTextInput } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text, LocalizedTextInput as TextInput } from "@/components/LocalizedText";

import { Stack, router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { BadgeCheck, Bookmark, Camera, Flag, HeartHandshake, MapPin, MessageCircle, Navigation, Send, Star, Store, ThumbsUp, Trash2 } from "lucide-react-native";
import BackIcon from "@/components/BackIcon";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import type { ServiceProvider } from "@/types/domain";
import AppBottomNav from "@/components/AppBottomNav";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import AppBrandBadge from "@/components/AppBrandBadge";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import Avatar from "@/components/Avatar";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { createLiveServiceContact, createLiveServiceReview, deleteLiveServiceReview, fetchLiveServiceProvider, fetchLiveServiceProviders, fetchLiveServiceReviews, LiveServiceReview } from "@/lib/api/services";
import { getApiAuthToken, getApiBaseUrl } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { useAppData } from "@/contexts/AppDataContext";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { firstParam } from "@/lib/routing/params";
import { fetchLiveMatches, fetchLiveSavedItems, toggleLiveSavedItem } from "@/lib/api/social";
import { openChat } from "@/lib/routing/chat";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { getFirstShareTarget } from "@/lib/routing/shareTarget";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { fetchLocalServiceProvider, fetchLocalServiceProviders } from "@/lib/services/localServices";
import { fetchLocalServiceReviewState } from "@/lib/services/localServiceReviewState";
import { applyLocalServiceReviewStateToProviders } from "@/lib/services/publicServiceReviewState";
import { filterPublicServiceProviders, isPublicServiceProvider } from "@/lib/services/publicServiceVisibility";
import { fetchLocalServiceReviews, prependLocalServiceReview, removeLocalServiceReview } from "@/lib/services/localServiceReviews";
import { useLocalSavedItem } from "@/lib/social/useLocalSavedItem";
import LocalSavedFeedback from "@/components/LocalSavedFeedback";
import { getServiceMapInfo } from "@/lib/services/mapInfo";
import ServiceMapCanvas, { isServiceMapAvailable } from "../components/ServiceMapCanvas";
import { fetchLiveUserPreferences, type LiveUserPreference } from "@/lib/api/settings";
import { fetchLocalUserPreferences } from "@/lib/settings/localPreferences";
import { confirmAppAction } from "@/lib/ui/alerts";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { MemberTranslationField } from "@/components/translation/MemberTranslationField";
import { ServiceDurationText } from "@/components/translation/ServiceDurationText";
import { ServiceBioTranslation, ServiceOfferingTranslation } from "@/components/translation/ServiceOfferingTranslation";
import { SyntheticServiceTranslation } from "@/components/translation/SyntheticServiceTranslation";
import { AiServiceMemberReviewTranslation } from "@/components/translation/AiServiceMemberReviewTranslation";
import { serviceTagLabel } from "@/lib/services/serviceTagLabel";
import { useCommentComposerScroll } from "@/lib/ui/useCommentComposerScroll";

type ServiceReviewRow = { id: string; author: string; rating: number; body: string; date: string; authorId?: string; isOwn?: boolean; isSynthetic?: boolean; serviceId?: string; status?: LiveServiceReview["status"]; translationSource?: LiveServiceReview["translationSource"] };

function formatReviewDate(createdAt?: string) {
  if (!createdAt) return "Just now";
  const createdTime = new Date(createdAt).getTime();
  if (!Number.isFinite(createdTime)) return "Just now";
  const minutes = Math.max(0, Math.floor((Date.now() - createdTime) / 60_000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function mapLiveReview(review: LiveServiceReview, currentUserId?: string): ServiceReviewRow {
  return {
    id: review.id,
    authorId: review.authorId,
    author: review.author?.name ?? "Community member",
    rating: review.rating,
    body: review.body,
    date: formatReviewDate(review.createdAt),
    isOwn: currentUserId ? isSameLiveUserId(review.authorId, currentUserId) : false,
    status: review.status,
    isSynthetic: review.isSynthetic === true,
    serviceId: review.serviceId,
    translationSource: !review.isSynthetic && review.status === "published" ? review.translationSource : undefined,
  };
}

function uniqueReviewRows(reviews: ServiceReviewRow[]) {
  const seen = new Set<string>();
  return reviews.filter((review) => {
    if (!review.id) return true;
    if (seen.has(review.id)) return false;
    seen.add(review.id);
    return true;
  });
}

function formatRatingValue(rating: number) {
  return rating.toFixed(1).replace(/\.0$/, "");
}

function formatServiceRating(rating: number, reviews: number) {
  return reviews > 0 ? `${formatRatingValue(rating)} (${reviews})` : "New";
}

function formatReviewCount(count: number) {
  return `${count} ${count === 1 ? "review" : "reviews"}`;
}

function formatListingPeriod(period?: ServiceProvider["listingPeriod"]) {
  if (period === "day") return "Daily listing";
  if (period === "week") return "Weekly listing";
  if (period === "month") return "Monthly listing";
  if (period === "year") return "Yearly listing";
  return "Listing period not set";
}

function formatListingStatus(status?: ServiceProvider["listingStatus"]) {
  if (status === "pending_payment") return "Payment pending";
  if (status === "active") return "Active listing";
  if (status === "pending_review") return "Pending review";
  if (status === "rejected") return "Rejected";
  if (status === "expired") return "Expired";
  if (status === "cancelled") return "Cancelled";
  return "Listing not active";
}

function hasPhysicalServiceLocation(provider?: ServiceProvider | null) {
  const location = provider?.location.trim().toLowerCase() ?? "";
  return Boolean(location) && location !== "online" && location !== "remote" && !location.includes("online service");
}

function normalizeServiceTagId(tag: string) {
  return tag.trim().toLowerCase().replace(/^#+/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "tag";
}

function isLocalServiceProviderId(value?: string) {
  return Boolean(value?.startsWith("local-service-"));
}

function isNotFoundError(error: unknown) {
  return error instanceof Error && /not found|removed|404/i.test(error.message);
}

function calculateDisplayedRating(baseRating: number, baseReviewCount: number, feedback: { rating: number }[]) {
  const totalReviewCount = baseReviewCount + feedback.length;
  if (totalReviewCount === 0) {
    return 0;
  }

  const feedbackTotal = feedback.reduce((sum, review) => sum + review.rating, 0);
  return ((baseRating * baseReviewCount) + feedbackTotal) / totalReviewCount;
}

function calculateReviewRowsRating(reviews: { rating: number }[]) {
  if (reviews.length === 0) {
    return 0;
  }

  return reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length;
}

function getServiceProviderLookupIds(providerId?: string) {
  if (!providerId) return [];
  const serviceId = providerId.match(/^\d+$/) ? `s${providerId}` : null;
  const legacyProviderId = providerId.match(/^\d+$/) ? `p${providerId}` : null;
  return Array.from(new Set([providerId, serviceId, legacyProviderId].filter(Boolean))) as string[];
}

function ServiceRequestChoice({ service, providerId, ownerId, index, isSynthetic, selected, disabled, onSelect, translation }: {
  service: ServiceProvider["servicesOffered"][number];
  providerId: string;
  ownerId?: string; index?: number; isSynthetic?: boolean;
  selected: boolean;
  disabled: boolean;
  onSelect: (name: string) => void;
  translation: { memberId: string; eligible: boolean; isAccessible: () => boolean };
}) {
  const { colors } = useTheme();
  return <View style={styles.requestServiceChoice}>
    <ServiceOfferingTranslation service={service} providerId={providerId} ownerId={ownerId} index={index} isSynthetic={isSynthetic}
      field="name" translation={translation} compact>
      {(text) => <TouchableOpacity
        testID={`service-profile-request-service-${normalizeServiceTagId(service.name)}`}
        accessibilityRole="radio" accessibilityLabel={`Request ${text}`}
        accessibilityState={{ checked: selected, disabled }} aria-checked={selected} aria-disabled={disabled}
        disabled={disabled} activeOpacity={disabled ? 1 : 0.75}
        style={[styles.requestServiceChip, { backgroundColor: selected ? colors.primary : colors.secondary }, disabled && styles.disabledAction]}
        onPress={() => onSelect(service.name)}>
        <Text translate={false} style={[styles.requestServiceText, { color: selected ? colors.primaryButtonText : colors.primary }]} numberOfLines={2}>{text}</Text>
      </TouchableOpacity>}
    </ServiceOfferingTranslation>
  </View>;
}

function ServiceTagButton({ tag, onSearch }: { tag: string; onSearch: (tag: string) => void }) {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const label = serviceTagLabel(tag, t);
  return <TouchableOpacity testID={`service-profile-tag-${normalizeServiceTagId(tag)}`}
    accessibilityRole="button" accessibilityLabel={t("Find services tagged {{tag}}", { tag: label })}
    style={[styles.tag, { backgroundColor: colors.accent + "12" }]} activeOpacity={0.75} onPress={() => onSearch(tag)}>
    <Text translate={false} style={[styles.tagText, { color: colors.accent }]}>{label}</Text>
  </TouchableOpacity>;
}

function ServiceReviewBody({ review, providerId, providerOwnerId, isSyntheticProvider, translation }: {
  review: ServiceReviewRow; providerId: string; providerOwnerId?: string; isSyntheticProvider?: boolean;
  translation: { memberId: string; eligible: boolean; isAccessible: () => boolean };
}) {
  const { colors } = useTheme();
  const source = review.translationSource;
  if (review.isSynthetic) return <SyntheticServiceTranslation {...translation} kind="synthetic-service-review" id={review.id}
    field="body" original={review.body} ownerId={review.authorId ?? ""} providerId={providerId} providerOwnerId={providerOwnerId ?? ""}
    eligible={translation.eligible && isSyntheticProvider === true && review.status === "published" && review.serviceId === providerId}>
    {text => <Text translate={false} style={[styles.reviewBody, { color: colors.textSecondary }]}>{text}</Text>}
  </SyntheticServiceTranslation>;
  if (isSyntheticProvider) return <AiServiceMemberReviewTranslation {...translation} id={review.id} parentId={providerId}
    ownerId={review.authorId ?? ""} providerOwnerId={providerOwnerId ?? ""} original={review.body} displayText={review.body}
    eligible={translation.eligible && review.status === "published" && review.serviceId === providerId}>
    {text => <Text translate={false} style={[styles.reviewBody, { color: colors.textSecondary }]}>{text}</Text>}
  </AiServiceMemberReviewTranslation>;
  return <MemberTranslationField {...translation} kind="service-review" id={review.id}
    parentId={source?.serviceId} field="body" original={review.body}
    eligible={translation.eligible && review.status === "published" && source?.id === review.id
      && source.providerId === providerId && source.authorId === review.authorId}>
    {(text) => <Text translate={false} style={[styles.reviewBody, { color: colors.textSecondary }]}>{text}</Text>}
  </MemberTranslationField>;
}

export default function ServiceProfileScreen() {
  const { topInset, bottomNavHeight } = useMobileLayout();
  const scrollRef = useRef<ScrollView>(null);
  const preferredTimeRef = useRef<NativeTextInput>(null);
  const requestDetailsRef = useRef<NativeTextInput>(null);
  const feedbackInputRef = useRef<NativeTextInput>(null);
  const scrollToInput = useCallback((offset: number, animated: boolean) => {
    scrollRef.current?.scrollTo({ y: offset, animated });
  }, []);
  const { onComposerFocus, onScroll: onInputScroll, onContentSizeChange: onInputContentSizeChange, keyboardInset } = useCommentComposerScroll(scrollToInput);
  const params = useLocalSearchParams<{ providerId?: string | string[]; id?: string | string[] }>();
  const providerId = firstParam(params.providerId) ?? firstParam(params.id);
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { dataSourceMode, authUserId } = useAppAccess();
  const translationAccount = useSettingsAccount(authUserId ?? "", JSON.stringify([dataSourceMode, providerId]));
  const { currentUser, profiles, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const usingLiveProviders = dataSourceMode === "live";
  const liveCurrentUserId = usingLiveProviders && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const hasApiBaseUrl = Boolean(getApiBaseUrl());
  const hasLiveServiceBackend = hasApiBaseUrl || isSupabaseAuthEnabled();
  const providerLookupIds = useMemo(() => getServiceProviderLookupIds(providerId), [providerId]);
  const preferencesQuery = useQuery<LiveUserPreference>({
    queryKey: queryKeys.settings.preferences(liveCurrentUserId, dataSourceMode),
    queryFn: () => usingLiveProviders ? fetchLiveUserPreferences(liveCurrentUserId) : fetchLocalUserPreferences(liveCurrentUserId),
    enabled: !usingLiveProviders || (!isCurrentUserLoading && Boolean(liveCurrentUserId)),
    staleTime: 10_000,
  });
  const excludedShareProfileIds = useMemo(
    () => [...(preferencesQuery.data?.hiddenProfileIds ?? []), ...(preferencesQuery.data?.blockedProfileIds ?? [])],
    [preferencesQuery.data?.blockedProfileIds, preferencesQuery.data?.hiddenProfileIds]
  );
  const liveShareMatchesQuery = useQuery({
    queryKey: queryKeys.messages.matches(liveCurrentUserId),
    queryFn: () => fetchLiveMatches(liveCurrentUserId),
    enabled: usingLiveProviders && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 30_000,
  });
  const shareTarget = useMemo(
    () => getFirstShareTarget(
      currentUser,
      profiles,
      excludedShareProfileIds,
      usingLiveProviders ? (liveShareMatchesQuery.data ?? []).map((match) => match.id) : undefined,
    ),
    [currentUser, excludedShareProfileIds, liveShareMatchesQuery.data, profiles, usingLiveProviders]
  );
  const queryClient = useQueryClient();
  const liveProvidersQuery = useQuery({
    queryKey: queryKeys.services.providers,
    queryFn: () => fetchLiveServiceProviders({ limit: 100 }),
    enabled: usingLiveProviders && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 30_000,
    retry: 1,
  });
  const localDraftProvidersQuery = useQuery<ServiceProvider[]>({
    queryKey: queryKeys.services.localDrafts,
    queryFn: fetchLocalServiceProviders,
    enabled: !usingLiveProviders,
    initialData: [],
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const localServiceReviewStateQuery = useQuery({
    queryKey: queryKeys.services.localReviewState,
    queryFn: fetchLocalServiceReviewState,
    enabled: !usingLiveProviders,
    refetchOnMount: "always",
    staleTime: 0,
  });
  const localProviderDetailQuery = useQuery<ServiceProvider | null>({
    queryKey: queryKeys.services.localProvider(providerId ?? "unknown"),
    queryFn: async () => (await fetchLocalServiceProvider(providerId ?? "")) ?? null,
    enabled: !usingLiveProviders && Boolean(providerId),
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const providerSource = useMemo(
    () => usingLiveProviders
      ? (liveProvidersQuery.data ?? [])
      : filterPublicServiceProviders(
        applyLocalServiceReviewStateToProviders(
          localDraftProvidersQuery.data ?? [],
          localServiceReviewStateQuery.data,
        ),
        profiles,
        [currentUser.id, liveCurrentUserId],
      ),
    [currentUser.id, liveCurrentUserId, liveProvidersQuery.data, localDraftProvidersQuery.data, localServiceReviewStateQuery.data, profiles, usingLiveProviders]
  );
  const providerFromSource = providerSource.find((item) => providerLookupIds.includes(item.id));
  const shouldFetchLiveProviderDetail = Boolean(
    providerId
    && !isLocalServiceProviderId(providerId)
    && !providerFromSource
    && hasLiveServiceBackend
  );
  const liveProviderQuery = useQuery({
    queryKey: queryKeys.services.provider(providerId ?? "unknown"),
    queryFn: () => fetchLiveServiceProvider(providerId ?? ""),
    enabled: shouldFetchLiveProviderDetail,
    staleTime: 30_000,
    retry: (failureCount, error) => !isNotFoundError(error) && failureCount < 1,
  });
  const liveProvider = liveProviderQuery.data;
  const publicLocalProviderDetail = localProviderDetailQuery.data && isPublicServiceProvider(localProviderDetailQuery.data, profiles, [currentUser.id, liveCurrentUserId])
    ? localProviderDetailQuery.data
    : null;
  const provider = liveProvider
    ?? publicLocalProviderDetail
    ?? providerFromSource;
  const providerUsesLiveApi = Boolean(
    provider
    && hasLiveServiceBackend
    && (liveProvider?.id === provider.id || (usingLiveProviders && providerFromSource?.id === provider.id))
  );
  const shouldUseLiveSavedItems = usingLiveProviders && providerUsesLiveApi;
  const sameProviderListings = useMemo(
    () => {
      if (!provider) return [];
      const providerBusinessName = provider.businessName.trim().toLowerCase();
      return providerSource.filter((item) => {
        if (item.id === provider.id) return false;
        const sameOwner = Boolean(provider.ownerId && item.ownerId && isSameLiveUserId(item.ownerId, provider.ownerId));
        const sameBusiness = item.businessName.trim().toLowerCase() === providerBusinessName;
        return sameOwner || sameBusiness;
      });
    },
    [provider, providerSource]
  );
  const similarProviders = useMemo(
    () => {
      if (!provider) return [];
      const sameProviderIds = new Set(sameProviderListings.map((item) => item.id));
      return providerSource.filter((item) => item.id !== provider.id && item.category === provider.category && !sameProviderIds.has(item.id)).slice(0, 3);
    },
    [provider, providerSource, sameProviderListings]
  );
  const relatedProviders = sameProviderListings.length > 0 ? sameProviderListings : similarProviders;
  const hasSameBusinessListings = Boolean(provider && sameProviderListings.some((item) => (
    item.businessName.trim().toLowerCase() === provider.businessName.trim().toLowerCase()
  )));
  const relatedProvidersTitle = sameProviderListings.length > 0
    ? hasSameBusinessListings ? "More services from this provider" : "More listings from this owner"
    : "Similar providers";
  const [feedbackText, setFeedbackText] = useState("");
  const [feedbackRating, setFeedbackRating] = useState(5);
  const [localFeedback, setLocalFeedback] = useState<ServiceReviewRow[]>([]);
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);
  const [serviceNotice, setServiceNotice] = useState<string | null>(null);
  const [contactErrorLocation, setContactErrorLocation] = useState<"offering" | "request" | null>(null);
  const [localSaved, setLocalSaved] = useState<boolean | null>(null);
  const [isSavedSaving, setIsSavedSaving] = useState(false);
  const [isSavingFeedback, setIsSavingFeedback] = useState(false);
  const [isCreatingContact, setIsCreatingContact] = useState(false);
  const [requestServiceName, setRequestServiceName] = useState("");
  const [requestPreferredTime, setRequestPreferredTime] = useState("");
  const [requestDetails, setRequestDetails] = useState("");
  const activeProviderId = provider?.id ?? providerId ?? "";
  const serviceActionAccount = useSettingsAccount(liveCurrentUserId, JSON.stringify([dataSourceMode, authUserId, activeProviderId]));
  const serviceActionPending = useRef<typeof serviceActionAccount | null>(null);
  const serviceActionReady = Boolean(liveCurrentUserId) && (!providerUsesLiveApi || (
    !isCurrentUserLoading && !isCurrentUserError
    && (!isSupabaseAuthEnabled() || isSameLiveUserId(authUserId, liveCurrentUserId))
  ));
  const isOwnProvider = Boolean(provider?.ownerId && isSameLiveUserId(provider.ownerId, liveCurrentUserId));
  const isSyntheticProvider = provider?.isSynthetic === true;
  const serviceTranslation = {
    memberId: authUserId ?? "",
    eligible: Boolean(usingLiveProviders && providerUsesLiveApi && provider?.listingStatus === "active"
      && (isSyntheticProvider || provider.translationSource && provider.translationSource.id === provider.id
        && provider.translationSource.ownerId === provider.ownerId && provider.verified)),
    isAccessible: () => translationAccount.isCurrent() && !isCurrentUserLoading && !isCurrentUserError
      && isSameLiveUserId(authUserId, liveCurrentUserId)
      && (provider === liveProvider
        ? liveProviderQuery.isSuccess && !liveProviderQuery.isFetching
        : provider === providerFromSource && liveProvidersQuery.isSuccess && !liveProvidersQuery.isFetching)
      && preferencesQuery.isSuccess && !preferencesQuery.isFetching
      && !excludedShareProfileIds.some((id) => isSameLiveUserId(id, provider?.ownerId)),
  };
  useEffect(() => {
    setFeedbackText("");
    setFeedbackRating(5);
    setLocalFeedback([]);
    setFeedbackNotice(null);
    setServiceNotice(null);
    setContactErrorLocation(null);
    setLocalSaved(null);
    setIsSavingFeedback(false);
    setIsCreatingContact(false);
    setRequestPreferredTime("");
    setRequestDetails("");
  }, [serviceActionAccount]);
  useEffect(() => {
    if (!provider) return;
    setRequestServiceName((current) => (
      provider.servicesOffered.some((service) => service.name === current)
        ? current
        : provider.servicesOffered[0]?.name ?? ""
    ));
  }, [provider]);
  const localBookmark = useLocalSavedItem(dataSourceMode === "live" && isSupabaseAuthEnabled() ? authUserId ?? "" : liveCurrentUserId, "service", provider?.id ?? "", !shouldUseLiveSavedItems);
  const saveDisabled = shouldUseLiveSavedItems ? isSavedSaving : localBookmark.blocked;
  const savedItemsQuery = useQuery({
    queryKey: queryKeys.saved.live(liveCurrentUserId),
    queryFn: () => fetchLiveSavedItems(liveCurrentUserId),
    enabled: shouldUseLiveSavedItems && !isCurrentUserLoading && Boolean(liveCurrentUserId && provider?.id),
    staleTime: 10_000,
    refetchOnMount: "always",
    retry: 1,
  });
  const isSaved = !shouldUseLiveSavedItems ? localBookmark.saved : localSaved ?? Boolean(provider?.saved || (provider?.id && savedItemsQuery.data?.some((item) => item.entityType === "service" && item.entityId === provider.id)));
  const liveReviewsQuery = useQuery({
    queryKey: queryKeys.services.reviews(provider?.id ?? "unknown"),
    queryFn: () => fetchLiveServiceReviews(provider?.id ?? ""),
    enabled: providerUsesLiveApi && !isCurrentUserLoading && Boolean(liveCurrentUserId) && Boolean(provider?.id),
    staleTime: 10_000,
    retry: 1,
  });
  const localReviewsQuery = useQuery({
    queryKey: ["service-provider-reviews", "local", provider?.id ?? "unknown"] as const,
    queryFn: () => fetchLocalServiceReviews(provider?.id ?? ""),
    enabled: !usingLiveProviders && !providerUsesLiveApi && Boolean(provider?.id),
    refetchOnMount: "always",
  });
  const isFeedbackBusy = isSavingFeedback;
  const isServiceActionBusy = isSavedSaving || localBookmark.isPending || isFeedbackBusy || isCreatingContact;
  const canSubmitFeedback = serviceActionReady && !isOwnProvider && feedbackText.trim().length >= 4 && !isFeedbackBusy;
  const selectedRequestService = provider?.servicesOffered.find((service) => service.name === requestServiceName) ?? provider?.servicesOffered[0];
  const liveReviews = useMemo(() => liveReviewsQuery.data?.map((review) => mapLiveReview(review, liveCurrentUserId)) ?? [], [liveCurrentUserId, liveReviewsQuery.data]);
  const liveReviewIds = useMemo(() => new Set(liveReviews.map((review) => review.id)), [liveReviews]);
  const localReviews = localReviewsQuery.data ?? [];
  useEffect(() => {
    if (!providerUsesLiveApi || localFeedback.length === 0 || liveReviewIds.size === 0) return;
    setLocalFeedback((items) => items.filter((item) => !liveReviewIds.has(item.id)));
  }, [providerUsesLiveApi, localFeedback.length, liveReviewIds]);
  const visibleLocalReviews = uniqueReviewRows([...localFeedback, ...localReviews]);
  const visibleReviews = providerUsesLiveApi
    ? uniqueReviewRows([...localFeedback, ...liveReviews])
    : uniqueReviewRows([...visibleLocalReviews, ...(provider?.reviewHighlights ?? [])]);
  const mapInfo = getServiceMapInfo(provider?.location ?? "Online");
  const providerHasPhysicalLocation = hasPhysicalServiceLocation(provider);
  const providerMessageUserId = provider?.ownerId ?? provider?.id ?? "";
  const canContactProvider = serviceActionReady && Boolean(providerMessageUserId) && !isOwnProvider;
  const canSendServiceRequest = Boolean(provider && canContactProvider && selectedRequestService && !isServiceActionBusy);
  const openProviderMessage = async (draftMessage?: string, serviceName?: string, errorLocation: "header" | "offering" | "request" = "header") => {
    if (!provider || !canContactProvider || isServiceActionBusy) return;
    if (!serviceActionReady || !serviceActionAccount.isCurrent() || serviceActionPending.current === serviceActionAccount) return;
    serviceActionPending.current = serviceActionAccount;
    setContactErrorLocation(null);
    setServiceNotice(null);
    setIsCreatingContact(true);
    try {
      if (providerUsesLiveApi) {
        await createLiveServiceContact({
          providerId: provider.id,
          userId: liveCurrentUserId,
          serviceName,
          message: draftMessage ?? `Interested in ${provider.businessName}`,
        });
        if (!serviceActionAccount.isCurrent()) return;
        setServiceNotice(isSyntheticProvider
          ? "AI test request saved. No real provider receives it."
          : "Request sent to provider");
      }
      if (!serviceActionAccount.isCurrent()) return;
      openChat({ userId: providerMessageUserId, userName: provider.businessName, providerId: provider.id, draftMessage });
    } catch {
      if (!serviceActionAccount.isCurrent()) return;
      if (errorLocation === "header") {
        setServiceNotice("Could not create a service request for this provider");
      } else {
        setContactErrorLocation(errorLocation);
      }
    } finally {
      if (serviceActionPending.current === serviceActionAccount) serviceActionPending.current = null;
      if (serviceActionAccount.isCurrent()) setIsCreatingContact(false);
    }
  };
  const askAboutService = (service: { name: string; price: string; duration?: string }) => {
    if (!provider) return;
    const priceText = service.price ? ` (${service.price})` : "";
    void openProviderMessage(`Hi ${provider.businessName}, I want to ask about ${service.name}${priceText}.`, service.name, "offering");
  };
  const sendStructuredServiceRequest = () => {
    if (!provider || !selectedRequestService || !canSendServiceRequest) return;
    const preferredTime = requestPreferredTime.trim() || t("Flexible");
    const details = requestDetails.trim() || t("Please let me know availability, price, and next steps.");
    const serviceName = selectedRequestService.name;
    const priceLine = selectedRequestService.price ? `\n${t("Price seen: {{price}}", { price: selectedRequestService.price })}` : "";
    const durationLine = selectedRequestService.duration ? `\n${t("Duration: {{duration}}", { duration: selectedRequestService.duration })}` : "";
    const draftMessage = [
      t("Hi {{provider}}, I would like to request {{service}}.", { provider: provider.businessName, service: serviceName }),
      `${t("Preferred time: {{time}}.", { time: preferredTime })}${priceLine}${durationLine}`,
      t("Details: {{details}}", { details }),
    ].join("\n\n");
    void openProviderMessage(draftMessage, selectedRequestService.name, "request");
  };
  const shareProvider = () => {
    if (!provider || !shareTarget || isServiceActionBusy) return;
    openChat({
      userId: shareTarget.id,
      userName: shareTarget.name,
      sharedServiceId: provider.id,
      sharedServiceName: provider.businessName,
      sharedServiceImage: provider.coverImage,
      draftMessage: `Want to try ${provider.businessName} together?`,
    });
  };
  const toggleSaved = async () => {
    if (isSavedSaving) return;
    if (!provider) return;
    if (!shouldUseLiveSavedItems) {
      setServiceNotice(null);
      const result = await localBookmark.toggle({ entityTitle: provider.businessName, entityMeta: `${provider.location} - ${provider.priceIndication}`, route: "/service-profile" });
      if (result !== undefined) setServiceNotice(result ? "Service saved" : "Service removed from saved");
      return;
    }
    setIsSavedSaving(true);
    const previousSaved = isSaved;
    const nextSaved = !previousSaved;
    setLocalSaved(nextSaved);
    setServiceNotice(nextSaved ? "Service saved" : "Service removed from saved");
    if (shouldUseLiveSavedItems) {
      if (!liveCurrentUserId) {
        setLocalSaved(previousSaved);
        setServiceNotice("Could not update saved service");
        setIsSavedSaving(false);
        return;
      }
      try {
        const syncedSaved = await toggleLiveSavedItem("service", provider.id, liveCurrentUserId);
        setLocalSaved(syncedSaved);
        setServiceNotice(syncedSaved ? "Service saved" : "Service removed from saved");
        void queryClient.invalidateQueries({ queryKey: queryKeys.saved.live(liveCurrentUserId) });
      } catch {
        setLocalSaved(previousSaved);
        setServiceNotice("Could not update saved service");
      } finally {
        setIsSavedSaving(false);
      }
      return;
    }


  };
  const openMap = () => {
    if (!provider) return;
    if (!providerHasPhysicalLocation) {
      void openProviderMessage();
      return;
    }
    const mapPath = `/service-map?providerId=${encodeURIComponent(provider.id)}&source=profile`;
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.location.assign(mapPath);
      return;
    }
    router.push(mapPath as never);
  };
  const openTagSearch = (tag: string) => {
    const normalizedTag = tag.trim().replace(/^#+/, "");
    const query = normalizedTag ? `#${normalizedTag}` : "";
    router.push({ pathname: "/search", params: { query, filter: "hashtags" } } as never);
  };
  const submitFeedback = async () => {
    if (isFeedbackBusy || isOwnProvider) return;
    if (!provider) return;
    if (!serviceActionReady || !serviceActionAccount.isCurrent() || serviceActionPending.current === serviceActionAccount) return;
    const body = feedbackText.trim();
    if (body.length < 4) return;
    serviceActionPending.current = serviceActionAccount;
    setIsSavingFeedback(true);
    setFeedbackNotice(null);
    const localReviewId = `local-review-${provider.id}-${liveCurrentUserId}`;
    const optimisticReview = {
      id: localReviewId,
      authorId: liveCurrentUserId,
      author: "You",
      rating: feedbackRating,
      body,
      date: "Just now",
      isOwn: true,
      status: providerUsesLiveApi && !isSyntheticProvider ? "pending" as const : "published" as const,
      createdAt: new Date().toISOString(),
    };
    try {
      if (providerUsesLiveApi) {
        if (!isSupabaseAuthEnabled()) {
          const authToken = await getApiAuthToken();
          if (!serviceActionAccount.isCurrent()) return;
          if (!authToken) {
            setFeedbackNotice("Sign in before submitting service feedback.");
            return;
          }
        }
        const savedReview = await createLiveServiceReview(provider.id, body, feedbackRating, liveCurrentUserId);
        if (!serviceActionAccount.isCurrent()) return;
        const persistedReview = mapLiveReview(savedReview, liveCurrentUserId);
        setLocalFeedback((items) => [
          persistedReview,
          ...items.filter((item) => item.id !== optimisticReview.id && item.id !== persistedReview.id),
        ]);
        setFeedbackNotice(isSyntheticProvider ? "Review posted on AI test service" : "Feedback submitted for review");
        void queryClient.invalidateQueries({ queryKey: queryKeys.services.reviews(provider.id) });
        void queryClient.invalidateQueries({ queryKey: queryKeys.services.provider(provider.id) });
        void queryClient.invalidateQueries({ queryKey: queryKeys.services.providers });
      } else {
        const nextReviews = await prependLocalServiceReview(provider.id, optimisticReview);
        if (!serviceActionAccount.isCurrent()) return;
        queryClient.setQueryData(["service-provider-reviews", "local", provider.id] as const, nextReviews);
        setLocalFeedback((items) => uniqueReviewRows([optimisticReview, ...items]));
        setFeedbackNotice("Feedback posted");
      }
      setFeedbackText("");
    } catch {
      if (!serviceActionAccount.isCurrent()) return;
      setFeedbackNotice(providerUsesLiveApi
        ? "Could not submit feedback for review. Try again."
        : "Could not save feedback. Try again.");
    } finally {
      if (serviceActionPending.current === serviceActionAccount) serviceActionPending.current = null;
      if (serviceActionAccount.isCurrent()) setIsSavingFeedback(false);
    }
  };

  const deleteFeedbackAfterConfirmation = async (review: ServiceReviewRow) => {
    if (!provider || isFeedbackBusy) return;
    if (!review.isOwn && review.author !== "You") return;
    if (!serviceActionReady || !serviceActionAccount.isCurrent() || serviceActionPending.current === serviceActionAccount) return;
    serviceActionPending.current = serviceActionAccount;
    setIsSavingFeedback(true);
    const previousLocalFeedback = localFeedback;
    const previousLocalReviews = localReviewsQuery.data ?? [];
    setFeedbackNotice(null);
    setLocalFeedback((items) => items.filter((item) => item.id !== review.id));
    queryClient.setQueryData(
      ["service-provider-reviews", "local", provider.id] as const,
      previousLocalReviews.filter((item) => item.id !== review.id),
    );

    try {
      if (providerUsesLiveApi && !review.id.startsWith("local-review-")) {
        await deleteLiveServiceReview(provider.id, review.id, liveCurrentUserId);
        if (!serviceActionAccount.isCurrent()) return;
        void queryClient.invalidateQueries({ queryKey: queryKeys.services.reviews(provider.id) });
        void queryClient.invalidateQueries({ queryKey: queryKeys.services.provider(provider.id) });
        void queryClient.invalidateQueries({ queryKey: queryKeys.services.providers });
      } else {
        const nextReviews = await removeLocalServiceReview(provider.id, review.id, liveCurrentUserId);
        if (!serviceActionAccount.isCurrent()) return;
        queryClient.setQueryData(["service-provider-reviews", "local", provider.id] as const, nextReviews);
      }
      setFeedbackNotice("Feedback deleted");
    } catch {
      if (!serviceActionAccount.isCurrent()) return;
      setLocalFeedback(previousLocalFeedback);
      queryClient.setQueryData(["service-provider-reviews", "local", provider.id] as const, previousLocalReviews);
      if (providerUsesLiveApi) void queryClient.invalidateQueries({ queryKey: queryKeys.services.reviews(provider.id) });
      setFeedbackNotice("Could not delete feedback. Try again.");
    } finally {
      if (serviceActionPending.current === serviceActionAccount) serviceActionPending.current = null;
      if (serviceActionAccount.isCurrent()) setIsSavingFeedback(false);
    }
  };

  const deleteFeedback = (review: ServiceReviewRow) => {
    const isLiveReview = providerUsesLiveApi && !review.id.startsWith("local-review-");
    confirmAppAction(
      "Delete feedback?",
      isLiveReview ? "This removes your feedback from the live service profile." : "This removes your local feedback from this device.",
      "Delete",
      () => {
        void deleteFeedbackAfterConfirmation(review);
      },
    );
  };

  if (usingLiveProviders && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="feed" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  const providerNotFound = !provider && (
    isNotFoundError(liveProviderQuery.error)
    || isNotFoundError(liveProvidersQuery.error)
  );
  const hasProviderConnectionError = !provider && (
    !providerNotFound
    && ((liveProvidersQuery.isError && !liveProvidersQuery.data)
      || liveProviderQuery.isError)
  );
  const isProviderMissingLoading = !provider && !providerNotFound && !hasProviderConnectionError && (
    (liveProviderQuery.isLoading && !liveProviderQuery.isError)
    || (liveProvidersQuery.isLoading && !liveProvidersQuery.isError && !liveProvidersQuery.data)
  );

  if (!provider) {
    return (
      <View testID="service-profile-missing-state" style={[styles.screen, { backgroundColor: colors.background, paddingTop: topInset }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.missingState}>
          <AppBrandBadge />
          <Store size={36} color={colors.mutedForeground} />
          <Text style={[styles.missingTitle, { color: colors.foreground }]}>
            {isProviderMissingLoading ? "Loading service profile..." : "Service profile not found"}
          </Text>
          <Text style={[styles.missingText, { color: colors.mutedForeground }]}>
            {hasProviderConnectionError ? "Connection unavailable. Go back and try again." : "This provider may have been removed or is not available."}
          </Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to services" style={[styles.missingButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => goBackOrReplace("/services")}>
            <Text style={[styles.missingButtonText, { color: colors.primaryButtonText }]}>Go Back</Text>
          </TouchableOpacity>
        </View>
        <AppBottomNav active="feed" />
      </View>
    );
  }

  const displayedReviewCount = providerUsesLiveApi
    ? Math.max(provider.reviews, visibleReviews.length)
    : provider.reviews + visibleLocalReviews.length;
  const displayedRating = providerUsesLiveApi && visibleReviews.length > 0
    ? calculateReviewRowsRating(visibleReviews)
    : calculateDisplayedRating(provider.rating, provider.reviews, visibleLocalReviews);
  const ratingLabel = formatServiceRating(displayedRating, displayedReviewCount);
  const hasReviews = displayedReviewCount > 0;

  return (
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: topInset }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView ref={scrollRef} style={[styles.scrollArea, { marginBottom: bottomNavHeight }]}
        onScroll={onInputScroll} onContentSizeChange={onInputContentSizeChange} scrollEventThrottle={16}
        showsVerticalScrollIndicator={false} contentContainerStyle={[styles.content, { paddingBottom: 24 + keyboardInset }]}
        automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled">
        <View style={styles.hero}>
          <Avatar uri={provider.coverImage} name={provider.businessName} style={[styles.cover, { backgroundColor: colors.secondary }]} />
          <LinearGradient colors={["rgba(0,0,0,0.1)", "rgba(0,0,0,0.65)"]} style={styles.heroOverlay} />
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to services" style={styles.backButton} activeOpacity={0.75} onPress={() => goBackOrReplace("/services")}>
            <BackIcon size={21} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={styles.brandOverlay}>
            <AppBrandBadge />
          </View>
          <View style={styles.heroInfo}>
            <Avatar uri={provider.profileImage} name={provider.businessName} style={[styles.logo, { borderColor: colors.background, backgroundColor: colors.secondary }]} />
            <View style={styles.heroText}>
              <View style={styles.nameRow}>
                <Text translate={false} style={styles.name} numberOfLines={1}>{provider.businessName}</Text>
                {provider.verified && <BadgeCheck size={18} color={colors.info} />}
              </View>
              <View style={styles.heroMeta}>
                <MapPin size={13} color={colors.accent} />
                <Text style={styles.heroMetaText}>{provider.location}</Text>
                <Star size={13} color={hasReviews ? colors.warning : "#F5F7F2"} fill={hasReviews ? colors.warning : "transparent"} />
                <Text style={styles.heroMetaText}>{ratingLabel}</Text>
              </View>
            </View>
          </View>
        </View>

        <View style={styles.actions}>
          <TouchableOpacity testID="service-profile-message" accessibilityRole="button" accessibilityLabel={isOwnProvider ? "This is your service listing" : "Message service provider"} accessibilityState={{ disabled: !canContactProvider || isServiceActionBusy, busy: isServiceActionBusy }} aria-disabled={!canContactProvider || isServiceActionBusy} style={[styles.primaryAction, { backgroundColor: canContactProvider ? colors.primary : colors.border }, (!canContactProvider || isServiceActionBusy) && styles.disabledAction]} activeOpacity={!canContactProvider || isServiceActionBusy ? 1 : 0.75} disabled={!canContactProvider || isServiceActionBusy} onPress={() => void openProviderMessage()}>
            <MessageCircle size={17} color={colors.primaryButtonText} />
            <Text style={[styles.primaryActionText, { color: colors.primaryButtonText }]} numberOfLines={1}>{isOwnProvider ? "Your Listing" : "Message"}</Text>
          </TouchableOpacity>
          <TouchableOpacity testID="service-profile-share" accessibilityRole="button" accessibilityLabel="Share service with match" accessibilityState={{ disabled: !shareTarget || isServiceActionBusy, busy: isServiceActionBusy }} aria-disabled={!shareTarget || isServiceActionBusy} style={[styles.secondaryAction, { backgroundColor: colors.card, borderColor: colors.cardBorder }, (!shareTarget || isServiceActionBusy) && styles.disabledAction]} activeOpacity={!shareTarget || isServiceActionBusy ? 1 : 0.75} disabled={!shareTarget || isServiceActionBusy} onPress={shareProvider}>
            <Send size={17} color={colors.primary} />
            <Text style={[styles.secondaryActionText, { color: colors.foreground }]}>Share</Text>
          </TouchableOpacity>
          {!isOwnProvider ? (
            <>
              <TouchableOpacity testID="service-profile-save" accessibilityRole="button" accessibilityLabel={isSaved ? "Remove saved service" : "Save service"} accessibilityState={{ disabled: saveDisabled, busy: shouldUseLiveSavedItems ? isSavedSaving : localBookmark.isPending || localBookmark.query.isFetching }} aria-disabled={saveDisabled} style={[styles.iconAction, { backgroundColor: colors.card, borderColor: colors.cardBorder }, saveDisabled && styles.disabledAction]} activeOpacity={saveDisabled ? 1 : 0.75} onPress={toggleSaved} disabled={saveDisabled}>
                <Bookmark size={18} color={isSaved ? colors.gold : colors.primary} fill={isSaved ? colors.gold : "transparent"} />
              </TouchableOpacity>
              <TouchableOpacity testID="service-profile-report" accessibilityRole="button" accessibilityLabel="Report service provider" accessibilityState={{ disabled: isServiceActionBusy, busy: isServiceActionBusy }} aria-disabled={isServiceActionBusy} disabled={isServiceActionBusy} style={[styles.iconAction, { backgroundColor: colors.card, borderColor: colors.cardBorder }, isServiceActionBusy && styles.disabledAction]} activeOpacity={isServiceActionBusy ? 1 : 0.75} onPress={() => router.push({ pathname: "/report", params: { targetType: "service", targetId: provider.id } })}>
                <Flag size={18} color={colors.destructive} />
              </TouchableOpacity>
            </>
          ) : null}
        </View>

        {!shouldUseLiveSavedItems && <LocalSavedFeedback readError={localBookmark.query.isError} writeError={localBookmark.error} fetching={localBookmark.query.isFetching} onRetry={() => { void localBookmark.query.refetch(); }} />}

        {serviceNotice ? (
          <View testID="service-profile-save-notice" style={[styles.noticeCard, { backgroundColor: colors.primary + "14", borderColor: colors.primary + "33" }]}>
            <Text style={[styles.noticeText, { color: colors.primary }]}>{serviceNotice}</Text>
          </View>
        ) : null}
        {isSyntheticProvider ? (
          <View style={[styles.noticeCard, { backgroundColor: colors.secondary, borderColor: colors.cardBorder }]}>
            <Text style={[styles.noticeText, { color: colors.mutedForeground }]}>AI test service. You can save, share, review and send test requests. No real provider receives or replies to them.</Text>
          </View>
        ) : null}

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={styles.cardHeader}>
            <HeartHandshake size={17} color={colors.accent} />
            <Text style={[styles.cardTitle, { color: colors.foreground }]}>About</Text>
          </View>
          <ServiceBioTranslation {...serviceTranslation} id={provider.id} isSynthetic={isSyntheticProvider}
            parentId={provider.ownerId} original={provider.bio}>
            {(text) => <Text translate={false} style={[styles.bio, { color: colors.textSecondary }]}>{text}</Text>}
          </ServiceBioTranslation>
          <View style={styles.listingMetaRow}>
            <View style={[styles.listingMetaPill, { backgroundColor: colors.secondary }]}>
              <Text style={[styles.listingMetaText, { color: colors.primary }]}>{formatListingPeriod(provider.listingPeriod)}</Text>
            </View>
            <View style={[styles.listingMetaPill, { backgroundColor: provider.listingStatus === "pending_payment" ? colors.warning + "16" : colors.secondary }]}>
              <Text style={[styles.listingMetaText, { color: provider.listingStatus === "pending_payment" ? colors.warning : colors.primary }]}>{formatListingStatus(provider.listingStatus)}</Text>
            </View>
            <View style={[styles.listingMetaPill, { backgroundColor: colors.secondary }]}>
              <Text style={[styles.listingMetaText, { color: colors.primary }]}>{provider.servicesOffered.length} service{provider.servicesOffered.length === 1 ? "" : "s"}</Text>
            </View>
          </View>
          <View style={styles.tagRow}>
            {provider.tags.map((tag) => (
              <ServiceTagButton key={tag} tag={tag} onSearch={openTagSearch} />
            ))}
          </View>
        </View>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>Services offered</Text>
          <Text style={[styles.cardSubtitle, { color: colors.mutedForeground }]}>All services from this provider. Contact happens through in-app messages.</Text>
          {provider.servicesOffered.map((service, index) => (
            <View key={service.translationSource?.id ?? service.name} style={[styles.serviceRow, index > 0 && { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth }]}>
              <View style={styles.serviceInfo}>
                <ServiceOfferingTranslation service={service} providerId={provider.id} ownerId={provider.ownerId}
                  index={index} isSynthetic={isSyntheticProvider} field="name" translation={serviceTranslation}>
                  {(text) => <Text translate={false} style={[styles.serviceName, { color: colors.foreground }]} numberOfLines={2}>{text}</Text>}
                </ServiceOfferingTranslation>
                <ServiceDurationText service={service} providerId={provider.id} ownerId={provider.ownerId}
                  index={index} isSynthetic={isSyntheticProvider} translation={serviceTranslation}>
                  {(text) => <Text translate={false} style={[styles.serviceDuration, { color: colors.mutedForeground }]}>{text}</Text>}
                </ServiceDurationText>
              </View>
              <View style={styles.serviceActionWrap}>
                <Text translate={false} style={[styles.servicePrice, { color: colors.primary }]} numberOfLines={1}>{service.price}</Text>
                <TouchableOpacity testID={`service-profile-ask-${index}`} accessibilityRole="button" accessibilityLabel={isOwnProvider ? `This is your listed service ${service.name}` : `Ask about ${service.name}`} accessibilityState={{ disabled: !canContactProvider || isServiceActionBusy, busy: isServiceActionBusy }} aria-disabled={!canContactProvider || isServiceActionBusy} style={[styles.serviceMessageButton, { backgroundColor: colors.secondary }, (!canContactProvider || isServiceActionBusy) && styles.disabledAction]} activeOpacity={!canContactProvider || isServiceActionBusy ? 1 : 0.75} disabled={!canContactProvider || isServiceActionBusy} onPress={() => askAboutService(service)}>
                  <MessageCircle size={13} color={colors.primary} />
                  <Text style={[styles.serviceMessageText, { color: colors.primary }]}>{isOwnProvider ? "Listed" : "Ask"}</Text>
                </TouchableOpacity>
              </View>
            </View>
          ))}
          {contactErrorLocation === "offering" ? (
            <Text testID="service-profile-offering-error" accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.feedbackNotice, { color: colors.destructive }]}>
              Could not create a service request for this provider
            </Text>
          ) : null}
        </View>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={styles.cardHeader}>
            <MessageCircle size={17} color={colors.accent} />
            <Text style={[styles.cardTitle, { color: colors.foreground }]}>Request quote or booking</Text>
          </View>
          <Text style={[styles.cardSubtitle, { color: colors.mutedForeground }]}>
            Send a structured request so the provider can reply with availability, price, and next steps.
          </Text>
          <View style={styles.requestServiceGrid}>
            {provider.servicesOffered.map((service, index) => <ServiceRequestChoice
              key={JSON.stringify([authUserId, provider.id, provider.ownerId, service.translationSource?.id ?? index])}
              service={service} providerId={provider.id} ownerId={provider.ownerId} index={index} isSynthetic={isSyntheticProvider}
              selected={service.name === selectedRequestService?.name}
              disabled={isOwnProvider || isServiceActionBusy} onSelect={setRequestServiceName} translation={serviceTranslation} />)}
          </View>
          <Text nativeID="service-request-time-label" testID="service-profile-request-time-label" style={[styles.requestTimeLabel, { color: colors.mutedForeground }]}>
            Preferred time, for example Saturday afternoon
          </Text>
          <TextInput
            ref={preferredTimeRef}
            testID="service-profile-request-time"
            onFocus={() => onComposerFocus(preferredTimeRef.current)}
            accessibilityLabel="Preferred service time"
            accessibilityLabelledBy="service-request-time-label"
            style={[styles.requestInput, { backgroundColor: colors.secondary, color: colors.foreground }, (isOwnProvider || isServiceActionBusy) && styles.disabledAction, WEB_TEXT_INPUT_RESET]}
            value={requestPreferredTime}
            onChangeText={isOwnProvider || isServiceActionBusy ? () => {} : setRequestPreferredTime}
            placeholder="Optional"
            placeholderTextColor={colors.mutedForeground}
            maxLength={120}
            editable={!isOwnProvider && !isServiceActionBusy}
          />
          <TextInput
            ref={requestDetailsRef}
            testID="service-profile-request-details"
            onFocus={() => onComposerFocus(requestDetailsRef.current)}
            onContentSizeChange={() => onComposerFocus(requestDetailsRef.current)}
            accessibilityLabel="Service request details"
            style={[styles.requestInput, styles.requestDetailsInput, { backgroundColor: colors.secondary, color: colors.foreground }, (isOwnProvider || isServiceActionBusy) && styles.disabledAction, WEB_TEXT_INPUT_RESET]}
            value={requestDetails}
            onChangeText={isOwnProvider || isServiceActionBusy ? () => {} : setRequestDetails}
            placeholder="What do you need? Add location, group size, preferences, or questions."
            placeholderTextColor={colors.mutedForeground}
            multiline
            maxLength={600}
            textAlignVertical="top"
            editable={!isOwnProvider && !isServiceActionBusy}
          />
          <TouchableOpacity
            testID="service-profile-send-request"
            accessibilityRole="button"
            accessibilityLabel={isOwnProvider ? "Cannot request your own service" : "Send service request"}
            accessibilityState={{ disabled: !canSendServiceRequest, busy: isServiceActionBusy }}
            aria-disabled={!canSendServiceRequest}
            disabled={!canSendServiceRequest}
            style={[styles.feedbackButton, { backgroundColor: canSendServiceRequest ? colors.primary : colors.border }]}
            activeOpacity={canSendServiceRequest ? 0.75 : 1}
            onPress={sendStructuredServiceRequest}
          >
            <Send size={15} color={canSendServiceRequest ? colors.primaryButtonText : colors.mutedForeground} />
            <Text style={[styles.feedbackButtonText, { color: canSendServiceRequest ? colors.primaryButtonText : colors.mutedForeground }]}>
              {isOwnProvider ? "Your listing" : "Send request"}
            </Text>
          </TouchableOpacity>
          {contactErrorLocation === "request" ? (
            <Text testID="service-profile-request-error" accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.feedbackNotice, { color: colors.destructive }]}>
              Could not create a service request for this provider
            </Text>
          ) : null}
        </View>

        {relatedProviders.length > 0 ? (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={styles.cardHeader}>
              <Store size={17} color={colors.accent} />
              <Text style={[styles.cardTitle, { color: colors.foreground }]}>{relatedProvidersTitle}</Text>
            </View>
            {relatedProviders.map((item) => (
              <TouchableOpacity
                key={item.id}
                testID={`service-profile-related-${item.id}`}
                accessibilityRole="button"
                accessibilityLabel={`Open service profile for ${item.businessName}`}
                style={[styles.relatedRow, { borderTopColor: colors.border }]}
                activeOpacity={0.75}
                onPress={() => router.push({ pathname: "/service-profile", params: { providerId: item.id } })}
              >
                <Avatar uri={item.coverImage} name={item.businessName} style={[styles.relatedImage, { backgroundColor: colors.secondary }]} />
                <View style={styles.relatedCopy}>
                  <Text translate={false} style={[styles.relatedName, { color: colors.foreground }]} numberOfLines={1}>{item.businessName}</Text>
                  <Text style={[styles.relatedMeta, { color: colors.mutedForeground }]} numberOfLines={1}>{item.subcategories.slice(0, 2).map((value) => t(value)).join(" / ")}</Text>
                </View>
                <Text style={[styles.relatedPrice, { color: colors.primary }]}>{item.priceIndication}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={styles.cardHeader}>
            <MapPin size={17} color={colors.accent} />
            <Text style={[styles.cardTitle, { color: colors.foreground }]}>Location</Text>
          </View>
          <View style={[styles.mapPreview, { backgroundColor: colors.secondary }]}>
            <ServiceMapCanvas providers={[provider]} selectedProviderId={provider.id} />
            {isServiceMapAvailable() ? (
              <View style={[styles.mapLabel, { backgroundColor: colors.card }]}>
                <Text translate={false} style={[styles.mapLabelText, { color: colors.foreground }]} numberOfLines={1}>{provider.businessName}</Text>
              </View>
            ) : null}
          </View>
          <View style={styles.locationInfo}>
            <View style={styles.locationCopy}>
              <Text style={[styles.locationArea, { color: colors.foreground }]}>{mapInfo.area}</Text>
              <Text style={[styles.locationAddress, { color: colors.mutedForeground }]}>{mapInfo.address}</Text>
              <Text style={[styles.locationCoordinates, { color: colors.mutedForeground }]}>{mapInfo.coordinates}</Text>
            </View>
            <TouchableOpacity testID="service-profile-map" accessibilityRole="button" accessibilityLabel={!providerHasPhysicalLocation ? (canContactProvider ? "Message online service provider" : "This online service is your listing") : "Open service map location"} accessibilityState={{ disabled: (!providerHasPhysicalLocation && !canContactProvider) || isServiceActionBusy, busy: isServiceActionBusy }} aria-disabled={(!providerHasPhysicalLocation && !canContactProvider) || isServiceActionBusy} style={[styles.openMapButton, { backgroundColor: colors.secondary }, ((!providerHasPhysicalLocation && !canContactProvider) || isServiceActionBusy) && styles.disabledAction]} activeOpacity={(!providerHasPhysicalLocation && !canContactProvider) || isServiceActionBusy ? 1 : 0.75} disabled={(!providerHasPhysicalLocation && !canContactProvider) || isServiceActionBusy} onPress={openMap}>
              {!providerHasPhysicalLocation ? <MessageCircle size={15} color={colors.primary} /> : <Navigation size={15} color={colors.primary} />}
              <Text style={[styles.openMapText, { color: colors.primary }]}>{!providerHasPhysicalLocation ? "Message" : "Map"}</Text>
            </TouchableOpacity>
          </View>
        </View>

        {provider.gallery.length > 0 ? (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={styles.cardHeader}>
              <Camera size={17} color={colors.accent} />
              <Text style={[styles.cardTitle, { color: colors.foreground }]}>Gallery</Text>
            </View>
            <View style={styles.gallery}>
              {provider.gallery.map((photo) => (
                <Image key={photo} source={{ uri: photo }} style={[styles.galleryImage, { backgroundColor: colors.secondary }]} contentFit="cover" />
              ))}
            </View>
          </View>
        ) : null}

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={styles.ratingSummary}>
            <View style={[styles.ratingScoreBox, { backgroundColor: colors.secondary }]}>
              <Text style={[styles.ratingScore, { color: colors.foreground }]}>{hasReviews ? formatRatingValue(displayedRating) : "New"}</Text>
              <View style={styles.ratingStars}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <Star key={star} size={12} color={hasReviews ? colors.warning : colors.mutedForeground} fill={hasReviews && star <= Math.round(displayedRating) ? colors.warning : "transparent"} />
                ))}
              </View>
              <Text style={[styles.ratingCount, { color: colors.mutedForeground }]}>{hasReviews ? formatReviewCount(displayedReviewCount) : "No reviews yet"}</Text>
            </View>
            <View style={styles.ratingCopy}>
              <Text style={[styles.cardTitle, { color: colors.foreground }]}>Reviews and feedback</Text>
              <Text style={[styles.cardSubtitle, { color: colors.mutedForeground }]}>Users can rate providers and leave feedback after contacting or trying a service.</Text>
            </View>
          </View>

          <View style={styles.feedbackComposer}>
            <View style={styles.feedbackRatingRow}>
              <Text style={[styles.feedbackRatingLabel, { color: colors.foreground }]}>Your rating</Text>
              <View style={styles.feedbackRatingStars}>
                {[1, 2, 3, 4, 5].map((star) => {
                  const selected = star <= feedbackRating;
                  return (
                    <TouchableOpacity
                      key={star}
                      testID={`service-profile-feedback-rating-${star}`}
                      accessibilityRole="radio"
                      accessibilityLabel={`Rate ${star} star${star === 1 ? "" : "s"}`}
                      accessibilityState={{ checked: star === feedbackRating, disabled: isOwnProvider || isFeedbackBusy, busy: isFeedbackBusy }}
                      aria-checked={star === feedbackRating}
                      aria-disabled={isOwnProvider || isFeedbackBusy}
                      disabled={isOwnProvider || isFeedbackBusy}
                      style={[styles.feedbackRatingButton, (isOwnProvider || isFeedbackBusy) && styles.disabledAction]}
                      activeOpacity={isOwnProvider || isFeedbackBusy ? 1 : 0.72}
                      onPress={() => setFeedbackRating(star)}
                    >
                      <Star size={22} color={colors.warning} fill={selected ? colors.warning : "transparent"} />
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
            <TextInput
              ref={feedbackInputRef}
              testID="service-profile-feedback-input"
              onFocus={() => onComposerFocus(feedbackInputRef.current)}
              onContentSizeChange={() => onComposerFocus(feedbackInputRef.current)}
              accessibilityLabel="Service provider feedback"
              style={[styles.feedbackInput, { backgroundColor: colors.secondary, color: colors.foreground }, (isOwnProvider || isFeedbackBusy) && styles.disabledAction, WEB_TEXT_INPUT_RESET]}
              value={feedbackText}
              onChangeText={isOwnProvider || isFeedbackBusy ? () => {} : setFeedbackText}
              placeholder={isOwnProvider ? "Customer feedback appears here..." : isSyntheticProvider ? "Write a review for this AI test service..." : "Write feedback for this provider..."}
              placeholderTextColor={colors.mutedForeground}
              multiline
              maxLength={1000}
              accessibilityState={{ disabled: isOwnProvider || isFeedbackBusy, busy: isFeedbackBusy }}
              aria-disabled={isOwnProvider || isFeedbackBusy}
              editable={!isOwnProvider && !isFeedbackBusy}
            />
            <TouchableOpacity
              testID="service-profile-feedback-submit"
              accessibilityRole="button"
              accessibilityLabel={isOwnProvider ? "Cannot review your own service listing" : "Submit service feedback"}
              accessibilityState={{ disabled: !canSubmitFeedback, busy: isFeedbackBusy }}
              aria-disabled={!canSubmitFeedback}
              style={[styles.feedbackButton, { backgroundColor: canSubmitFeedback ? colors.primary : colors.border }]}
              activeOpacity={canSubmitFeedback ? 0.75 : 1}
              disabled={!canSubmitFeedback}
              onPress={submitFeedback}
            >
              <ThumbsUp size={15} color={canSubmitFeedback ? colors.primaryButtonText : colors.mutedForeground} />
              <Text style={[styles.feedbackButtonText, { color: canSubmitFeedback ? colors.primaryButtonText : colors.mutedForeground }]}>{isOwnProvider ? "Your listing" : isFeedbackBusy ? "Posting..." : "Post feedback"}</Text>
            </TouchableOpacity>
            {feedbackNotice ? <Text style={[styles.feedbackNotice, { color: colors.mutedForeground }]}>{feedbackNotice}</Text> : null}
          </View>

          {visibleReviews.map((review, index) => (
            <View key={review.id} style={[styles.reviewRow, index > 0 && { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth }]}>
              <View style={styles.reviewHeader}>
                <View style={styles.reviewAuthorWrap}>
                  <Text translate={false} style={[styles.reviewAuthor, { color: colors.foreground }]}>{review.author}</Text>
                  {review.status === "pending" ? (
                    <View style={[styles.reviewStatusPill, { backgroundColor: colors.warning + "14" }]}>
                      <Text style={[styles.reviewStatusText, { color: colors.warning }]}>Review</Text>
                    </View>
                  ) : null}
                </View>
                <View style={styles.reviewHeaderActions}>
                  <View style={styles.reviewStars}>
                    {[1, 2, 3, 4, 5].map((star) => (
                      <Star key={star} size={11} color={colors.warning} fill={star <= review.rating ? colors.warning : "transparent"} />
                    ))}
                  </View>
                  {!review.isOwn && review.author !== "You" ? (
                    <TouchableOpacity
                      testID={`service-profile-review-report-${review.id}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Report ${review.author}'s service review`}
                      style={styles.reviewReportButton}
                      activeOpacity={0.7}
                      onPress={() => router.push({ pathname: "/report", params: { targetType: "service_review", targetId: review.id, providerId: provider.id } })}
                    >
                      <Flag size={13} color={colors.destructive} />
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      testID={`service-profile-review-delete-${review.id}`}
                      accessibilityRole="button"
                      accessibilityLabel="Delete your service review"
                      accessibilityState={{ disabled: isFeedbackBusy, busy: isFeedbackBusy }}
                      aria-disabled={isFeedbackBusy}
                      disabled={isFeedbackBusy}
                      style={[styles.reviewReportButton, isFeedbackBusy && styles.disabledAction]}
                      activeOpacity={isFeedbackBusy ? 1 : 0.7}
                      onPress={() => deleteFeedback(review)}
                    >
                      <Trash2 size={13} color={colors.destructive} />
                    </TouchableOpacity>
                  )}
                </View>
              </View>
              <ServiceReviewBody review={review} providerId={provider.id} providerOwnerId={provider.ownerId}
                isSyntheticProvider={isSyntheticProvider} translation={{ ...serviceTranslation,
                isAccessible: () => serviceTranslation.isAccessible() && liveReviewsQuery.isSuccess && !liveReviewsQuery.isFetching
                  && !isFeedbackBusy && liveReviews.includes(review)
                  && !excludedShareProfileIds.some((id) => isSameLiveUserId(id, review.authorId)),
              }} />
              <Text style={[styles.reviewDate, { color: colors.mutedForeground }]}>{review.date}</Text>
            </View>
          ))}
        </View>
      </ScrollView>
      <AppBottomNav active="feed" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scrollArea: { flex: 1, minHeight: 0 },
  content: { paddingBottom: 24 },
  missingState: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32, gap: 12 },
  missingTitle: { fontSize: 20, fontWeight: "900" as const, textAlign: "center" as const },
  missingText: { fontSize: 14, lineHeight: 20, textAlign: "center" as const },
  missingButton: { minHeight: 44, borderRadius: 8, paddingHorizontal: 22, paddingVertical: 12, marginTop: 4, justifyContent: "center" },
  missingButtonText: { fontSize: 14, fontWeight: "900" as const },
  hero: { height: 330, position: "relative" },
  cover: { width: "100%", height: "100%" },
  heroOverlay: { ...StyleSheet.absoluteFill },
  backButton: { position: "absolute", top: 16, left: 16, width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(0,0,0,0.35)", alignItems: "center", justifyContent: "center" },
  brandOverlay: { position: "absolute", top: 18, right: 16 },
  heroInfo: { position: "absolute", left: 16, right: 16, bottom: 18, flexDirection: "row", alignItems: "center", gap: 12 },
  logo: { width: 68, height: 68, borderRadius: 22, borderWidth: 3 },
  heroText: { flex: 1 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  name: { flex: 1, color: "#FFFFFF", fontSize: 24, fontWeight: "900" as const },
  heroMeta: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 6 },
  heroMetaText: { color: "rgba(255,255,255,0.86)", fontSize: 12, fontWeight: "700" as const },
  actions: { flexDirection: "row", gap: 10, paddingHorizontal: 16, paddingVertical: 14 },
  primaryAction: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: 8, paddingVertical: 12 },
  primaryActionText: { fontSize: 14, fontWeight: "800" as const },
  secondaryAction: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: 8, paddingVertical: 12, borderWidth: 1 },
  disabledAction: { opacity: 0.5 },
  secondaryActionText: { fontSize: 13, fontWeight: "800" as const },
  iconAction: { width: 48, minHeight: 46, borderRadius: 22, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  card: { marginHorizontal: 16, marginBottom: 12, borderRadius: 8, borderWidth: 1, padding: 15 },
  cardHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 10 },
  cardTitle: { fontSize: 16, fontWeight: "900" as const },
  cardSubtitle: { fontSize: 12, lineHeight: 18, marginTop: 5, marginBottom: 4 },
  bio: { fontSize: 14, lineHeight: 21 },
  listingMetaRow: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 12 },
  listingMetaPill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  listingMetaText: { fontSize: 11, fontWeight: "900" as const },
  tagRow: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 12 },
  tag: { minHeight: 44, maxWidth: "100%", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8, justifyContent: "center" },
  tagText: { fontSize: 11, fontWeight: "800" as const },
  serviceRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 12 },
  serviceInfo: { flex: 1 },
  serviceName: { fontSize: 14, fontWeight: "800" as const },
  serviceDuration: { fontSize: 12, marginTop: 3 },
  serviceActionWrap: { alignItems: "flex-end", gap: 7, marginLeft: 10 },
  servicePrice: { fontSize: 13, fontWeight: "900" as const },
  serviceMessageButton: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  serviceMessageText: { fontSize: 11, fontWeight: "900" as const },
  requestServiceGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
  requestServiceChoice: { maxWidth: "100%", minWidth: 0, flexShrink: 1 },
  requestServiceChip: { minHeight: 44, maxWidth: "100%", borderRadius: 22, paddingHorizontal: 13, paddingVertical: 10, justifyContent: "center" },
  requestServiceText: { fontSize: 12, fontWeight: "900" as const },
  requestTimeLabel: { fontSize: 12, fontWeight: "600" as const, marginTop: 10 },
  requestInput: { minHeight: 48, borderRadius: 8, paddingHorizontal: 13, paddingVertical: 11, fontSize: 14, marginTop: 10 },
  requestDetailsInput: { minHeight: 92 },
  noticeCard: { marginHorizontal: 16, marginBottom: 12, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 14, paddingVertical: 10 },
  noticeText: { fontSize: 12, fontWeight: "900" as const, textAlign: "center" as const },
  relatedRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 11, borderTopWidth: StyleSheet.hairlineWidth },
  relatedImage: { width: 54, height: 54, borderRadius: 14 },
  relatedCopy: { flex: 1 },
  relatedName: { fontSize: 14, fontWeight: "900" as const },
  relatedMeta: { fontSize: 12, marginTop: 2 },
  relatedPrice: { fontSize: 12, fontWeight: "900" as const },
  mapPreview: { height: 132, borderRadius: 8, overflow: "hidden", position: "relative", marginTop: 2 },
  mapLabel: { position: "absolute", left: 16, right: 16, bottom: 12, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  mapLabelText: { fontSize: 12, fontWeight: "900" as const, textAlign: "center" as const },
  locationInfo: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 12 },
  locationCopy: { flex: 1 },
  locationArea: { fontSize: 15, fontWeight: "900" as const },
  locationAddress: { fontSize: 12, fontWeight: "700" as const, marginTop: 3 },
  locationCoordinates: { fontSize: 11, marginTop: 2 },
  openMapButton: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  openMapText: { fontSize: 12, fontWeight: "900" as const },
  gallery: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  galleryImage: { flexBasis: "48%", flexGrow: 1, height: 104, borderRadius: 14 },
  ratingSummary: { flexDirection: "row", gap: 12, alignItems: "center" },
  ratingScoreBox: { width: 104, borderRadius: 8, padding: 12, alignItems: "center" },
  ratingScore: { fontSize: 28, fontWeight: "900" as const },
  ratingStars: { flexDirection: "row", gap: 2, marginTop: 4 },
  ratingCount: { fontSize: 11, fontWeight: "700" as const, marginTop: 5 },
  ratingCopy: { flex: 1 },
  feedbackComposer: { marginTop: 15, gap: 9 },
  feedbackRatingRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 },
  feedbackRatingLabel: { fontSize: 13, fontWeight: "900" as const },
  feedbackRatingStars: { flexDirection: "row", alignItems: "center", gap: 2 },
  feedbackRatingButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  feedbackInput: { minHeight: 78, borderRadius: 8, paddingHorizontal: 13, paddingVertical: 11, fontSize: 14, textAlignVertical: "top" as const },
  feedbackButton: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: 8, paddingVertical: 11 },
  feedbackButtonText: { fontSize: 13, fontWeight: "900" as const },
  feedbackNotice: { fontSize: 12, fontWeight: "800" as const },
  reviewRow: { paddingTop: 13, marginTop: 13 },
  reviewHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  reviewAuthorWrap: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8 },
  reviewAuthor: { fontSize: 14, fontWeight: "900" as const },
  reviewStatusPill: { minHeight: 24, justifyContent: "center", paddingHorizontal: 8, borderRadius: 12 },
  reviewStatusText: { fontSize: 10, fontWeight: "900" as const },
  reviewHeaderActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  reviewStars: { flexDirection: "row", gap: 2 },
  reviewReportButton: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 22 },
  reviewBody: { fontSize: 13, lineHeight: 19, marginTop: 6 },
  reviewDate: { fontSize: 11, fontWeight: "700" as const, marginTop: 5 },
});
