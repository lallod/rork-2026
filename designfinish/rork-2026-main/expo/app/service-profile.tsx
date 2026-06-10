import React, { useEffect, useMemo, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Platform, TextInput } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { ArrowLeft, BadgeCheck, Bookmark, Camera, Flag, HeartHandshake, MapPin, MessageCircle, Navigation, Send, Star, Store, ThumbsUp } from "lucide-react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { serviceProviders, type ServiceProvider } from "@/mocks/services";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { createLiveServiceReview, fetchLiveServiceProvider, fetchLiveServiceProviders, fetchLiveServiceReviews, LiveServiceReview } from "@/lib/api/services";
import { getApiAuthToken, getApiBaseUrl } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { useAppData } from "@/contexts/AppDataContext";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { firstParam } from "@/lib/routing/params";
import { fetchLiveSavedItems, toggleLiveSavedItem } from "@/lib/api/social";
import { openChat } from "@/lib/routing/chat";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { getFirstShareTarget } from "@/lib/routing/shareTarget";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { fetchLocalServiceProvider, fetchLocalServiceProviders } from "@/lib/services/localServices";
import { fetchLocalServiceAdminState } from "@/lib/services/localServiceAdminState";
import { applyLocalServiceAdminStateToProviders } from "@/lib/services/publicServiceAdminState";
import { filterPublicServiceProviders, isPublicServiceProvider } from "@/lib/services/publicServiceVisibility";
import { fetchLocalServiceReviews, prependLocalServiceReview } from "@/lib/services/localServiceReviews";
import { fetchLocalSavedItems, toggleLocalSavedItem } from "@/lib/social/localSaved";
import { getServiceMapInfo } from "@/lib/services/mapInfo";
import ServiceMapCanvas from "../components/ServiceMapCanvas";
import { fetchLiveUserPreferences, type LiveUserPreference } from "@/lib/api/settings";
import { fetchLocalUserPreferences } from "@/lib/settings/localPreferences";

type ServiceReviewRow = { id: string; author: string; rating: number; body: string; date: string };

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

function mapLiveReview(review: LiveServiceReview) {
  return {
    id: review.id,
    author: review.author?.name ?? "Community member",
    rating: review.rating,
    body: review.body,
    date: formatReviewDate(review.createdAt),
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
  if (status === "active_preview") return "Preview listing";
  return "Preview listing";
}

function hasText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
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

function getServiceProviderLookupIds(providerId?: string) {
  if (!providerId) return [];
  const serviceId = providerId.match(/^\d+$/) ? `s${providerId}` : null;
  const legacyProviderId = providerId.match(/^\d+$/) ? `p${providerId}` : null;
  return Array.from(new Set([providerId, serviceId, legacyProviderId].filter(Boolean))) as string[];
}

export default function ServiceProfileScreen() {
  const params = useLocalSearchParams<{ providerId?: string | string[]; id?: string | string[] }>();
  const providerId = firstParam(params.providerId) ?? firstParam(params.id);
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser, profiles, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const usingLiveProviders = dataSourceMode === "live";
  const liveCurrentUserId = usingLiveProviders && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const hasApiBaseUrl = Boolean(getApiBaseUrl());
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
  const shareTarget = useMemo(
    () => getFirstShareTarget(currentUser, profiles, excludedShareProfileIds),
    [currentUser, excludedShareProfileIds, profiles]
  );
  const queryClient = useQueryClient();
  const localMockProvider = useMemo(
    () => usingLiveProviders ? undefined : serviceProviders.find((item) => providerLookupIds.includes(item.id)),
    [providerLookupIds, usingLiveProviders]
  );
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
    initialData: [],
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const localServiceAdminStateQuery = useQuery({
    queryKey: queryKeys.services.localAdminState,
    queryFn: fetchLocalServiceAdminState,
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
        applyLocalServiceAdminStateToProviders(
          [...(localDraftProvidersQuery.data ?? []), ...serviceProviders],
          localServiceAdminStateQuery.data,
        ),
        profiles,
        currentUser.id,
      ),
    [currentUser.id, liveProvidersQuery.data, localDraftProvidersQuery.data, localServiceAdminStateQuery.data, profiles, usingLiveProviders]
  );
  const providerFromSource = providerSource.find((item) => providerLookupIds.includes(item.id));
  const shouldFetchLiveProviderDetail = Boolean(
    providerId
    && !isLocalServiceProviderId(providerId)
    && !localMockProvider
    && !providerFromSource
    && hasApiBaseUrl
  );
  const liveProviderQuery = useQuery({
    queryKey: queryKeys.services.provider(providerId ?? "unknown"),
    queryFn: () => fetchLiveServiceProvider(providerId ?? ""),
    enabled: shouldFetchLiveProviderDetail,
    staleTime: 30_000,
    retry: (failureCount, error) => !isNotFoundError(error) && failureCount < 1,
  });
  const liveProvider = liveProviderQuery.data;
  const publicLocalProviderDetail = localProviderDetailQuery.data && isPublicServiceProvider(localProviderDetailQuery.data, profiles, currentUser.id)
    ? localProviderDetailQuery.data
    : null;
  const publicLocalMockProvider = !usingLiveProviders && localMockProvider && isPublicServiceProvider(localMockProvider, profiles, currentUser.id)
    ? localMockProvider
    : undefined;
  const provider = liveProvider
    ?? publicLocalProviderDetail
    ?? providerFromSource
    ?? publicLocalMockProvider;
  const providerUsesLiveApi = Boolean(
    provider
    && hasApiBaseUrl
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
  const [localSaved, setLocalSaved] = useState<boolean | null>(null);
  const [isSavedSaving, setIsSavedSaving] = useState(false);
  const [isSavingFeedback, setIsSavingFeedback] = useState(false);
  const activeProviderId = provider?.id ?? providerId ?? "";
  const isOwnProvider = Boolean(provider?.ownerId && isSameLiveUserId(provider.ownerId, liveCurrentUserId));
  useEffect(() => {
    setFeedbackText("");
    setFeedbackRating(5);
    setLocalFeedback([]);
    setFeedbackNotice(null);
    setServiceNotice(null);
    setLocalSaved(null);
    setIsSavingFeedback(false);
  }, [activeProviderId]);
  const savedItemsQuery = useQuery({
    queryKey: shouldUseLiveSavedItems ? queryKeys.saved.live(liveCurrentUserId) : queryKeys.saved.local(liveCurrentUserId),
    queryFn: () => shouldUseLiveSavedItems ? fetchLiveSavedItems(liveCurrentUserId) : fetchLocalSavedItems(liveCurrentUserId),
    enabled: usingLiveProviders ? shouldUseLiveSavedItems && !isCurrentUserLoading && Boolean(liveCurrentUserId) && Boolean(provider?.id) : Boolean(provider?.id),
    staleTime: 10_000,
    retry: 1,
  });
  const isSaved = localSaved ?? Boolean(provider?.id && savedItemsQuery.data?.some((item) => item.entityType === "service" && item.entityId === provider.id));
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
  const createReviewMutation = useMutation({
    mutationFn: ({ body, rating }: { body: string; rating: number }) => {
      if (!provider?.id) {
        throw new Error("Missing service provider");
      }
      if (!liveCurrentUserId) {
        throw new Error("Missing current user");
      }
      return createLiveServiceReview(provider.id, body, rating, liveCurrentUserId);
    },
    onSuccess: () => {
      if (!provider?.id) return;
      void queryClient.invalidateQueries({ queryKey: queryKeys.services.reviews(provider.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.services.provider(provider.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.services.providers });
    },
  });
  const isFeedbackBusy = isSavingFeedback || createReviewMutation.isPending;
  const isServiceActionBusy = isSavedSaving || isFeedbackBusy;
  const canSubmitFeedback = !isOwnProvider && feedbackText.trim().length >= 4 && !isFeedbackBusy;
  const liveReviews = useMemo(() => liveReviewsQuery.data?.map(mapLiveReview) ?? [], [liveReviewsQuery.data]);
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
  const canContactProvider = Boolean(providerMessageUserId) && !isOwnProvider;
  const openProviderMessage = (draftMessage?: string) => {
    if (!provider || !canContactProvider || isServiceActionBusy) return;
    openChat({ userId: providerMessageUserId, userName: provider.businessName, providerId: provider.id, draftMessage });
  };
  const askAboutService = (service: { name: string; price: string; duration?: string }) => {
    if (!provider) return;
    const priceText = service.price ? ` (${service.price})` : "";
    openProviderMessage(`Hi ${provider.businessName}, I want to ask about ${service.name}${priceText}.`);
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

    try {
      const result = await toggleLocalSavedItem({
        entityType: "service",
        entityId: provider.id,
        userId: liveCurrentUserId,
        entityTitle: provider.businessName,
        entityMeta: `${provider.location} - ${provider.priceIndication}`,
        route: "/service-profile",
      });
      setLocalSaved(result.saved);
      setServiceNotice(result.saved ? "Service saved" : "Service removed from saved");
      queryClient.setQueryData(queryKeys.saved.local(liveCurrentUserId), result.items);
    } catch {
      setLocalSaved(previousSaved);
      setServiceNotice("Could not update saved service");
    } finally {
      setIsSavedSaving(false);
    }
  };
  const openMap = () => {
    if (!provider) return;
    if (!providerHasPhysicalLocation) {
      openProviderMessage();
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
    if (isFeedbackBusy) return;
    if (!provider) return;
    const body = feedbackText.trim();
    if (body.length < 4) return;
    setIsSavingFeedback(true);
    const localReviewId = `local-review-${provider.id}-${liveCurrentUserId}`;
    const optimisticReview = {
      id: localReviewId,
      author: "You",
      rating: feedbackRating,
      body,
      date: "Just now",
      createdAt: new Date().toISOString(),
    };
    setFeedbackText("");

    const saveLocalFeedback = async (notice = "Feedback posted") => {
      const nextReviews = await prependLocalServiceReview(provider.id, optimisticReview);
      queryClient.setQueryData(["service-provider-reviews", "local", provider.id] as const, nextReviews);
      setLocalFeedback((items) => uniqueReviewRows([
        optimisticReview,
        ...items,
      ]));
      setFeedbackNotice(notice);
    };

    if (providerUsesLiveApi) {
      const authToken = await getApiAuthToken();
      if (!authToken) {
        try {
          await saveLocalFeedback("Feedback posted on this device");
        } catch {
          setFeedbackText(body);
          setFeedbackNotice("Could not save feedback. Try again.");
        } finally {
          setIsSavingFeedback(false);
        }
        return;
      }

      setLocalFeedback((items) => [
        optimisticReview,
        ...items,
      ]);
      setFeedbackNotice("Feedback posted");
      try {
        const savedReview = await createReviewMutation.mutateAsync({ body, rating: feedbackRating });
        const persistedReview = mapLiveReview(savedReview);
        setLocalFeedback((items) => [
          persistedReview,
          ...items.filter((item) => item.id !== optimisticReview.id && item.id !== persistedReview.id),
        ]);
      } catch {
        try {
          await saveLocalFeedback("Feedback posted on this device");
        } catch {
          setLocalFeedback((items) => items.filter((item) => item.id !== optimisticReview.id));
          setFeedbackText(body);
          setFeedbackNotice("Could not save feedback. Try again.");
        }
      } finally {
        setIsSavingFeedback(false);
      }
      return;
    }

    try {
      await saveLocalFeedback();
    } catch {
      setFeedbackText(body);
      setFeedbackNotice("Could not save feedback. Try again.");
    } finally {
      setIsSavingFeedback(false);
    }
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
      <View testID="service-profile-missing-state" style={[styles.screen, { backgroundColor: colors.background }]}>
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

  const displayedReviewCount = provider.reviews + (providerUsesLiveApi ? localFeedback.length : visibleLocalReviews.length);
  const displayedRating = calculateDisplayedRating(provider.rating, provider.reviews, providerUsesLiveApi ? localFeedback : visibleLocalReviews);
  const ratingLabel = formatServiceRating(displayedRating, displayedReviewCount);
  const hasReviews = displayedReviewCount > 0;

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView style={styles.scrollArea} showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <View style={styles.hero}>
          <Image source={{ uri: provider.coverImage }} style={[styles.cover, { backgroundColor: colors.secondary }]} contentFit="cover" />
          <LinearGradient colors={["rgba(0,0,0,0.1)", "rgba(0,0,0,0.65)"]} style={styles.heroOverlay} />
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to services" style={styles.backButton} activeOpacity={0.75} onPress={() => goBackOrReplace("/services")}>
            <ArrowLeft size={21} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={styles.brandOverlay}>
            <AppBrandBadge />
          </View>
          <View style={styles.heroInfo}>
            <Image source={{ uri: provider.profileImage }} style={[styles.logo, { borderColor: colors.background, backgroundColor: colors.secondary }]} contentFit="cover" />
            <View style={styles.heroText}>
              <View style={styles.nameRow}>
                <Text style={styles.name} numberOfLines={1}>{provider.businessName}</Text>
                {provider.verified && <BadgeCheck size={18} color={colors.info} />}
              </View>
              <View style={styles.heroMeta}>
                <MapPin size={13} color={colors.accent} />
                <Text style={styles.heroMetaText}>{provider.location}</Text>
                <Star size={13} color={hasReviews ? colors.warning : "#F0EDE8"} fill={hasReviews ? colors.warning : "transparent"} />
                <Text style={styles.heroMetaText}>{ratingLabel}</Text>
              </View>
            </View>
          </View>
        </View>

        <View style={styles.actions}>
          <TouchableOpacity testID="service-profile-message" accessibilityRole="button" accessibilityLabel={isOwnProvider ? "This is your service listing" : "Message service provider"} accessibilityState={{ disabled: !canContactProvider || isServiceActionBusy, busy: isServiceActionBusy }} aria-disabled={!canContactProvider || isServiceActionBusy} style={[styles.primaryAction, { backgroundColor: canContactProvider ? colors.primary : colors.border }, (!canContactProvider || isServiceActionBusy) && styles.disabledAction]} activeOpacity={!canContactProvider || isServiceActionBusy ? 1 : 0.75} disabled={!canContactProvider || isServiceActionBusy} onPress={() => openProviderMessage()}>
            <MessageCircle size={17} color={colors.primaryButtonText} />
            <Text style={[styles.primaryActionText, { color: colors.primaryButtonText }]} numberOfLines={1}>{isOwnProvider ? "Your Listing" : "Message"}</Text>
          </TouchableOpacity>
          <TouchableOpacity testID="service-profile-share" accessibilityRole="button" accessibilityLabel="Share service with match" accessibilityState={{ disabled: !shareTarget || isServiceActionBusy, busy: isServiceActionBusy }} aria-disabled={!shareTarget || isServiceActionBusy} style={[styles.secondaryAction, { backgroundColor: colors.card, borderColor: colors.cardBorder }, (!shareTarget || isServiceActionBusy) && styles.disabledAction]} activeOpacity={!shareTarget || isServiceActionBusy ? 1 : 0.75} disabled={!shareTarget || isServiceActionBusy} onPress={shareProvider}>
            <Send size={17} color={colors.primary} />
            <Text style={[styles.secondaryActionText, { color: colors.foreground }]} numberOfLines={1}>Share</Text>
          </TouchableOpacity>
          {!isOwnProvider ? (
            <>
              <TouchableOpacity testID="service-profile-save" accessibilityRole="button" accessibilityLabel={isSaved ? "Remove saved service" : "Save service"} accessibilityState={{ disabled: isSavedSaving, busy: isSavedSaving }} aria-disabled={isSavedSaving} style={[styles.iconAction, { backgroundColor: colors.card, borderColor: colors.cardBorder }, isSavedSaving && styles.disabledAction]} activeOpacity={isSavedSaving ? 1 : 0.75} onPress={toggleSaved} disabled={isSavedSaving}>
                <Bookmark size={18} color={isSaved ? colors.gold : colors.primary} fill={isSaved ? colors.gold : "transparent"} />
              </TouchableOpacity>
              <TouchableOpacity testID="service-profile-report" accessibilityRole="button" accessibilityLabel="Report service provider" accessibilityState={{ disabled: isServiceActionBusy, busy: isServiceActionBusy }} aria-disabled={isServiceActionBusy} disabled={isServiceActionBusy} style={[styles.iconAction, { backgroundColor: colors.card, borderColor: colors.cardBorder }, isServiceActionBusy && styles.disabledAction]} activeOpacity={isServiceActionBusy ? 1 : 0.75} onPress={() => router.push({ pathname: "/report", params: { targetType: "service", targetId: provider.id } })}>
                <Flag size={18} color={colors.destructive} />
              </TouchableOpacity>
            </>
          ) : null}
        </View>

        {serviceNotice ? (
          <View testID="service-profile-save-notice" style={[styles.noticeCard, { backgroundColor: colors.primary + "14", borderColor: colors.primary + "33" }]}>
            <Text style={[styles.noticeText, { color: colors.primary }]}>{serviceNotice}</Text>
          </View>
        ) : null}

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={styles.cardHeader}>
            <HeartHandshake size={17} color={colors.accent} />
            <Text style={[styles.cardTitle, { color: colors.foreground }]}>About</Text>
          </View>
          <Text style={[styles.bio, { color: colors.textSecondary }]}>{provider.bio}</Text>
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
              <TouchableOpacity
                key={tag}
                testID={`service-profile-tag-${normalizeServiceTagId(tag)}`}
                accessibilityRole="button"
                accessibilityLabel={`Find services tagged ${tag}`}
                style={[styles.tag, { backgroundColor: colors.accent + "12" }]}
                activeOpacity={0.75}
                onPress={() => openTagSearch(tag)}
              >
                <Text style={[styles.tagText, { color: colors.accent }]}>{tag}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>Services offered</Text>
          <Text style={[styles.cardSubtitle, { color: colors.mutedForeground }]}>All services from this provider. Contact happens through in-app messages.</Text>
          {provider.servicesOffered.map((service, index) => (
            <View key={service.name} style={[styles.serviceRow, index > 0 && { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth }]}>
              <View style={styles.serviceInfo}>
                <Text style={[styles.serviceName, { color: colors.foreground }]}>{service.name}</Text>
                {hasText(service.duration) ? <Text style={[styles.serviceDuration, { color: colors.mutedForeground }]}>{service.duration}</Text> : null}
              </View>
              <View style={styles.serviceActionWrap}>
                <Text style={[styles.servicePrice, { color: colors.primary }]}>{service.price}</Text>
                <TouchableOpacity testID={`service-profile-ask-${index}`} accessibilityRole="button" accessibilityLabel={isOwnProvider ? `This is your listed service ${service.name}` : `Ask about ${service.name}`} accessibilityState={{ disabled: !canContactProvider || isServiceActionBusy, busy: isServiceActionBusy }} aria-disabled={!canContactProvider || isServiceActionBusy} style={[styles.serviceMessageButton, { backgroundColor: colors.secondary }, (!canContactProvider || isServiceActionBusy) && styles.disabledAction]} activeOpacity={!canContactProvider || isServiceActionBusy ? 1 : 0.75} disabled={!canContactProvider || isServiceActionBusy} onPress={() => askAboutService(service)}>
                  <MessageCircle size={13} color={colors.primary} />
                  <Text style={[styles.serviceMessageText, { color: colors.primary }]}>{isOwnProvider ? "Listed" : "Ask"}</Text>
                </TouchableOpacity>
              </View>
            </View>
          ))}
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
                <Image source={{ uri: item.coverImage }} style={[styles.relatedImage, { backgroundColor: colors.secondary }]} contentFit="cover" />
                <View style={styles.relatedCopy}>
                  <Text style={[styles.relatedName, { color: colors.foreground }]} numberOfLines={1}>{item.businessName}</Text>
                  <Text style={[styles.relatedMeta, { color: colors.mutedForeground }]} numberOfLines={1}>{item.subcategories.slice(0, 2).join(" / ")}</Text>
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
            <View style={[styles.mapLabel, { backgroundColor: colors.card }]}>
              <Text style={[styles.mapLabelText, { color: colors.foreground }]} numberOfLines={1}>{provider.businessName}</Text>
            </View>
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
              testID="service-profile-feedback-input"
              accessibilityLabel="Service provider feedback"
              style={[styles.feedbackInput, { backgroundColor: colors.secondary, color: colors.foreground }, (isOwnProvider || isFeedbackBusy) && styles.disabledAction, WEB_TEXT_INPUT_RESET]}
              value={feedbackText}
              onChangeText={isOwnProvider || isFeedbackBusy ? () => {} : setFeedbackText}
              placeholder={isOwnProvider ? "Customer feedback appears here..." : "Write feedback for this provider..."}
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
                <Text style={[styles.reviewAuthor, { color: colors.foreground }]}>{review.author}</Text>
                <View style={styles.reviewStars}>
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Star key={star} size={11} color={colors.warning} fill={star <= review.rating ? colors.warning : "transparent"} />
                  ))}
                </View>
              </View>
              <Text style={[styles.reviewBody, { color: colors.textSecondary }]}>{review.body}</Text>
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
  scrollArea: { flex: 1, minHeight: 0, marginBottom: 70 },
  content: { paddingBottom: 24 },
  missingState: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32, gap: 12 },
  missingTitle: { fontSize: 20, fontWeight: "900" as const, textAlign: "center" as const },
  missingText: { fontSize: 14, lineHeight: 20, textAlign: "center" as const },
  missingButton: { minHeight: 44, borderRadius: 22, paddingHorizontal: 22, paddingVertical: 12, marginTop: 4, justifyContent: "center" },
  missingButtonText: { fontSize: 14, fontWeight: "900" as const },
  hero: { height: 330, position: "relative" },
  cover: { width: "100%", height: "100%" },
  heroOverlay: { ...StyleSheet.absoluteFillObject },
  backButton: { position: "absolute", top: Platform.OS === "web" ? 16 : 48, left: 16, width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(0,0,0,0.35)", alignItems: "center", justifyContent: "center" },
  brandOverlay: { position: "absolute", top: Platform.OS === "web" ? 18 : 50, right: 16 },
  heroInfo: { position: "absolute", left: 16, right: 16, bottom: 18, flexDirection: "row", alignItems: "center", gap: 12 },
  logo: { width: 68, height: 68, borderRadius: 22, borderWidth: 3 },
  heroText: { flex: 1 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  name: { flex: 1, color: "#FFFFFF", fontSize: 24, fontWeight: "900" as const },
  heroMeta: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 6 },
  heroMetaText: { color: "rgba(255,255,255,0.86)", fontSize: 12, fontWeight: "700" as const },
  actions: { flexDirection: "row", gap: 10, paddingHorizontal: 16, paddingVertical: 14 },
  primaryAction: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: 22, paddingVertical: 12 },
  primaryActionText: { fontSize: 14, fontWeight: "800" as const },
  secondaryAction: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: 22, paddingVertical: 12, borderWidth: 1 },
  disabledAction: { opacity: 0.5 },
  secondaryActionText: { fontSize: 13, fontWeight: "800" as const },
  iconAction: { width: 48, minHeight: 46, borderRadius: 22, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  card: { marginHorizontal: 16, marginBottom: 12, borderRadius: 20, borderWidth: 1, padding: 15 },
  cardHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 10 },
  cardTitle: { fontSize: 16, fontWeight: "900" as const },
  cardSubtitle: { fontSize: 12, lineHeight: 18, marginTop: 5, marginBottom: 4 },
  bio: { fontSize: 14, lineHeight: 21 },
  listingMetaRow: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 12 },
  listingMetaPill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  listingMetaText: { fontSize: 11, fontWeight: "900" as const },
  tagRow: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 12 },
  tag: { minHeight: 40, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8, justifyContent: "center" },
  tagText: { fontSize: 11, fontWeight: "800" as const },
  serviceRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 12 },
  serviceInfo: { flex: 1 },
  serviceName: { fontSize: 14, fontWeight: "800" as const },
  serviceDuration: { fontSize: 12, marginTop: 3 },
  serviceActionWrap: { alignItems: "flex-end", gap: 7, marginLeft: 10 },
  servicePrice: { fontSize: 13, fontWeight: "900" as const },
  serviceMessageButton: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  serviceMessageText: { fontSize: 11, fontWeight: "900" as const },
  noticeCard: { marginHorizontal: 16, marginBottom: 12, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 14, paddingVertical: 10 },
  noticeText: { fontSize: 12, fontWeight: "900" as const, textAlign: "center" as const },
  relatedRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 11, borderTopWidth: StyleSheet.hairlineWidth },
  relatedImage: { width: 54, height: 54, borderRadius: 14 },
  relatedCopy: { flex: 1 },
  relatedName: { fontSize: 14, fontWeight: "900" as const },
  relatedMeta: { fontSize: 12, marginTop: 2 },
  relatedPrice: { fontSize: 12, fontWeight: "900" as const },
  mapPreview: { height: 132, borderRadius: 18, overflow: "hidden", position: "relative", marginTop: 2 },
  mapLabel: { position: "absolute", left: 16, right: 16, bottom: 12, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  mapLabelText: { fontSize: 12, fontWeight: "900" as const, textAlign: "center" as const },
  locationInfo: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 12 },
  locationCopy: { flex: 1 },
  locationArea: { fontSize: 15, fontWeight: "900" as const },
  locationAddress: { fontSize: 12, fontWeight: "700" as const, marginTop: 3 },
  locationCoordinates: { fontSize: 11, marginTop: 2 },
  openMapButton: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 8 },
  openMapText: { fontSize: 12, fontWeight: "900" as const },
  gallery: { flexDirection: "row", gap: 7 },
  galleryImage: { flex: 1, height: 104, borderRadius: 14 },
  ratingSummary: { flexDirection: "row", gap: 12, alignItems: "center" },
  ratingScoreBox: { width: 104, borderRadius: 18, padding: 12, alignItems: "center" },
  ratingScore: { fontSize: 28, fontWeight: "900" as const },
  ratingStars: { flexDirection: "row", gap: 2, marginTop: 4 },
  ratingCount: { fontSize: 11, fontWeight: "700" as const, marginTop: 5 },
  ratingCopy: { flex: 1 },
  feedbackComposer: { marginTop: 15, gap: 9 },
  feedbackRatingRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  feedbackRatingLabel: { fontSize: 13, fontWeight: "900" as const },
  feedbackRatingStars: { flexDirection: "row", alignItems: "center", gap: 2 },
  feedbackRatingButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  feedbackInput: { minHeight: 78, borderRadius: 16, paddingHorizontal: 13, paddingVertical: 11, fontSize: 14, textAlignVertical: "top" as const },
  feedbackButton: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: 22, paddingVertical: 11 },
  feedbackButtonText: { fontSize: 13, fontWeight: "900" as const },
  feedbackNotice: { fontSize: 12, fontWeight: "800" as const },
  reviewRow: { paddingTop: 13, marginTop: 13 },
  reviewHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  reviewAuthor: { fontSize: 14, fontWeight: "900" as const },
  reviewStars: { flexDirection: "row", gap: 2 },
  reviewBody: { fontSize: 13, lineHeight: 19, marginTop: 6 },
  reviewDate: { fontSize: 11, fontWeight: "700" as const, marginTop: 5 },
});
