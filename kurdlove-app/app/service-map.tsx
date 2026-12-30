import React, { useEffect, useMemo, useRef, useState } from "react";
import { Linking, Platform, ScrollView, StyleSheet, View } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { ExternalLink, Layers, MapPin, MessageCircle, Navigation, Star, Store } from "lucide-react-native";
import BackIcon from "@/components/BackIcon";
import { useQuery } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import type { ServiceProvider } from "@/types/domain";
import { createLiveServiceContact, fetchLiveServiceProvider, fetchLiveServiceProviders, fetchLiveServiceReviews } from "@/lib/api/services";
import { fetchLiveMatches } from "@/lib/api/social";
import { getApiBaseUrl } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { firstParam } from "@/lib/routing/params";
import { getServiceMapInfo } from "@/lib/services/mapInfo";
import { fetchLocalServiceProviders } from "@/lib/services/localServices";
import { fetchLocalServiceReviewState } from "@/lib/services/localServiceReviewState";
import { applyLocalServiceReviewStateToProviders } from "@/lib/services/publicServiceReviewState";
import { filterPublicServiceProviders } from "@/lib/services/publicServiceVisibility";
import { fetchLocalServiceReviews } from "@/lib/services/localServiceReviews";
import { getFirstShareTarget } from "@/lib/routing/shareTarget";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { openChat } from "@/lib/routing/chat";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { showAppAlert } from "@/lib/ui/alerts";
import AppBottomNav from "@/components/AppBottomNav";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import ServiceMapCanvas, { isServiceMapAvailable } from "../components/ServiceMapCanvas";
import Avatar from "@/components/Avatar";
import { fetchLiveUserPreferences, type LiveUserPreference } from "@/lib/api/settings";
import { fetchLocalUserPreferences } from "@/lib/settings/localPreferences";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";

function formatRatingValue(rating: number) {
  return rating.toFixed(1).replace(/\.0$/, "");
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

function normalizeLocationText(value: unknown) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function ProviderMapPreview({ provider }: { provider: ServiceProvider }) {
  const { colors } = useTheme();
  const mapInfo = getServiceMapInfo(provider.location);
  return (
    <View style={[styles.mapPanel, { backgroundColor: colors.secondary, borderColor: colors.cardBorder }]}>
      <View style={styles.mapViewport}>
        <ServiceMapCanvas providers={[provider]} selectedProviderId={provider.id} />
      </View>
      <View style={[styles.locationCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
        <Text style={[styles.locationTitle, { color: colors.foreground }]}>{mapInfo.area}</Text>
        <Text style={[styles.locationText, { color: colors.mutedForeground }]}>{mapInfo.address}</Text>
        <Text style={[styles.coordinateText, { color: colors.primary }]}>{mapInfo.coordinates}</Text>
      </View>
    </View>
  );
}

function ProviderMapOverview({ providers, unavailable, onUnavailableChange }: {
  providers: ServiceProvider[];
  unavailable?: boolean;
  onUnavailableChange?: (value: boolean) => void;
}) {
  const { colors } = useTheme();
  const visibleProviders = providers.slice(0, 8);
  const mappedProviderCount = visibleProviders.filter((provider) => {
    const info = getServiceMapInfo(provider.location);
    return typeof info.latitude === "number" && typeof info.longitude === "number";
  }).length;

  return (
    <View style={[styles.mapPanel, { backgroundColor: colors.secondary, borderColor: colors.cardBorder }]}>
      <View style={styles.mapViewport}>
        <ServiceMapCanvas
          providers={visibleProviders}
          onUnavailableChange={onUnavailableChange}
          onProviderPress={(nextProviderId) => router.push({ pathname: "/service-map", params: { providerId: nextProviderId } } as never)}
        />
      </View>
      <View style={[styles.locationCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
        <Text style={[styles.locationTitle, { color: colors.foreground }]}>Service locations</Text>
        <Text style={[styles.locationText, { color: colors.mutedForeground }]}>Browse providers by area, inspect locations, then open the full service profile.</Text>
        <Text style={[styles.coordinateText, { color: colors.primary }]}>
          {isServiceMapAvailable() && !unavailable ? `${mappedProviderCount} of ${providers.length} locations on map` : "Map unavailable"}
        </Text>
      </View>
    </View>
  );
}

function hasPhysicalLocation(provider: ServiceProvider) {
  const location = normalizeLocationText(provider.location);
  return Boolean(location) && location !== "online" && location !== "remote" && !location.includes("online service");
}

function isLocalServiceProviderId(value?: string) {
  return Boolean(value?.startsWith("local-service-"));
}

function getServiceProviderLookupIds(providerId?: string) {
  if (!providerId) return [];
  const serviceId = providerId.match(/^\d+$/) ? `s${providerId}` : null;
  const legacyProviderId = providerId.match(/^\d+$/) ? `p${providerId}` : null;
  return Array.from(new Set([providerId, serviceId, legacyProviderId].filter(Boolean))) as string[];
}

type WebAnchorLike = {
  href: string;
  target: string;
  rel: string;
  style?: { display: string };
  click: () => void;
  remove: () => void;
};

function openWebUrl(url: string) {
  const webWindow = globalThis as typeof globalThis & {
    document?: {
      createElement?: (tagName: "a") => WebAnchorLike;
      body?: { appendChild?: (node: WebAnchorLike) => void };
    };
    location?: { assign?: (nextUrl: string) => void };
    open?: (nextUrl: string, target?: string, features?: string) => unknown;
  };
  const link = webWindow.document?.createElement?.("a");
  if (link && webWindow.document?.body?.appendChild) {
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    if (link.style) {
      link.style.display = "none";
    }
    webWindow.document.body.appendChild(link);
    link.click();
    link.remove();
    return;
  }

  const opened = webWindow.open?.(url, "_blank", "noopener,noreferrer");
  if (opened === null) {
    webWindow.location?.assign?.(url);
  }
}

export default function ServiceMapScreen() {
  const { topInset } = useMobileLayout();
  const params = useLocalSearchParams<{ providerId?: string | string[] }>();
  const [isOpeningExternalMap, setIsOpeningExternalMap] = useState(false);
  const [mapUnavailable, setMapUnavailable] = useState(false);
  const [isCreatingContact, setIsCreatingContact] = useState(false);
  const providerId = firstParam(params.providerId);
  const { colors } = useTheme();
  const { dataSourceMode, authUserId } = useAppAccess();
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
  const localDraftProvidersQuery = useQuery<ServiceProvider[]>({
    queryKey: queryKeys.services.localDrafts,
    queryFn: fetchLocalServiceProviders,
    enabled: !usingLiveProviders,
    initialData: [],
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const liveProvidersQuery = useQuery({
    queryKey: queryKeys.services.providers,
    queryFn: () => fetchLiveServiceProviders({ limit: 100 }),
    enabled: usingLiveProviders && !isCurrentUserLoading && Boolean(liveCurrentUserId),
    staleTime: 30_000,
    retry: 1,
  });
  const localServiceReviewStateQuery = useQuery({
    queryKey: queryKeys.services.localReviewState,
    queryFn: fetchLocalServiceReviewState,
    enabled: !usingLiveProviders,
    refetchOnMount: "always",
    staleTime: 0,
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
  const liveProviderQuery = useQuery({
    queryKey: queryKeys.services.provider(providerId ?? "unknown"),
    queryFn: () => fetchLiveServiceProvider(providerId ?? ""),
    enabled: Boolean(providerId) && !isLocalServiceProviderId(providerId) && !providerFromSource && hasLiveServiceBackend && (!usingLiveProviders || (!isCurrentUserLoading && Boolean(liveCurrentUserId))),
    staleTime: 30_000,
    retry: 1,
  });
  const liveProvider = liveProviderQuery.data;
  const provider = liveProvider ?? providerFromSource;
  const shareTarget = useMemo(
    () => getFirstShareTarget(
      currentUser,
      profiles,
      excludedShareProfileIds,
      usingLiveProviders ? (liveShareMatchesQuery.data ?? []).map((match) => match.id) : undefined,
    ),
    [currentUser, excludedShareProfileIds, liveShareMatchesQuery.data, profiles, usingLiveProviders]
  );
  const providerUsesLiveApi = Boolean(provider?.id && hasLiveServiceBackend && (liveProvider?.id === provider.id || (usingLiveProviders && providerFromSource?.id === provider.id)));
  const contactAccount = useSettingsAccount(liveCurrentUserId, JSON.stringify([dataSourceMode, authUserId, provider?.id ?? providerId]));
  const contactPending = useRef<typeof contactAccount | null>(null);
  const contactReady = Boolean(liveCurrentUserId) && (!providerUsesLiveApi || (
    !isCurrentUserLoading && !isCurrentUserError
    && (!isSupabaseAuthEnabled() || isSameLiveUserId(authUserId, liveCurrentUserId))
  ));
  useEffect(() => { setIsCreatingContact(false); }, [contactAccount]);
  const liveReviewsQuery = useQuery({
    queryKey: queryKeys.services.reviews(provider?.id ?? "unknown"),
    queryFn: () => fetchLiveServiceReviews(provider?.id ?? ""),
    enabled: providerUsesLiveApi && Boolean(provider?.id),
    staleTime: 30_000,
    retry: 1,
  });
  const localReviewsQuery = useQuery({
    queryKey: ["service-provider-reviews", "local", provider?.id ?? "unknown"] as const,
    queryFn: () => fetchLocalServiceReviews(provider?.id ?? ""),
    enabled: !providerUsesLiveApi && Boolean(provider?.id),
    refetchOnMount: "always",
  });

  if (usingLiveProviders && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="feed" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  if (!provider && !providerId) {
    const providersWithLocations = providerSource.filter(hasPhysicalLocation);
    const onlineProviderCount = providerSource.length - providersWithLocations.length;
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.content, { paddingTop: topInset + 18 }]}>
          <View style={styles.header}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to services" style={[styles.iconButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => goBackOrReplace("/services")}>
              <BackIcon size={20} color={colors.foreground} />
            </TouchableOpacity>
            <Text style={[styles.headerTitle, { color: colors.foreground }]}>Service map</Text>
            <TouchableOpacity testID="service-map-detail-open-services" accessibilityRole="button" accessibilityLabel="Open services" style={[styles.iconButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => router.push("/services")}>
              <Layers size={18} color={colors.foreground} />
            </TouchableOpacity>
          </View>

          <ProviderMapOverview providers={providersWithLocations} unavailable={mapUnavailable} onUnavailableChange={setMapUnavailable} />

          {onlineProviderCount > 0 ? (
            <View style={[styles.onlineNotice, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <Text style={[styles.onlineNoticeTitle, { color: colors.foreground }]}>Online services are not pinned</Text>
              <Text style={[styles.onlineNoticeText, { color: colors.mutedForeground }]}>
                {`${onlineProviderCount} online ${onlineProviderCount === 1 ? "provider remains" : "providers remain"} available from Services and chat.`}
              </Text>
            </View>
          ) : null}

          <View style={styles.providerList}>
            {providersWithLocations.map((item) => {
              const mapInfo = getServiceMapInfo(item.location);
              return (
                <TouchableOpacity
                  key={item.id}
                  testID={`service-map-provider-${item.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Open map location for ${item.businessName}`}
                  style={[styles.providerCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}
                  activeOpacity={0.75}
                  onPress={() => router.push({ pathname: "/service-map", params: { providerId: item.id } } as never)}
                >
                  <Avatar uri={item.profileImage} name={item.businessName} style={[styles.providerImage, { backgroundColor: colors.secondary }]} />
                  <View style={styles.providerInfo}>
                    <Text translate={false} style={[styles.providerName, { color: colors.foreground }]} numberOfLines={1}>{item.businessName}</Text>
                    <View style={styles.metaRow}>
                      <MapPin size={13} color={colors.accent} />
                      <Text style={[styles.metaText, { color: colors.textSecondary }]} numberOfLines={1}>{mapInfo.area}</Text>
                      <View style={[styles.metaDot, { backgroundColor: colors.border }]} />
                      <Star size={13} color={colors.warning} fill={colors.warning} />
                      <Text style={[styles.metaText, { color: colors.textSecondary }]}>{formatRatingValue(item.rating)}</Text>
                    </View>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        </ScrollView>
        <AppBottomNav active="feed" />
      </View>
    );
  }

  if (!provider && liveProviderQuery.isLoading && !liveProviderQuery.isError) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.missingState}>
          <MapPin size={38} color={colors.mutedForeground} />
          <Text style={[styles.missingTitle, { color: colors.foreground }]}>Loading location...</Text>
          <Text style={[styles.missingText, { color: colors.mutedForeground }]}>Checking this provider before opening the map.</Text>
        </View>
        <AppBottomNav active="feed" />
      </View>
    );
  }

  if (!provider) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.missingState}>
          <MapPin size={38} color={colors.mutedForeground} />
          <Text style={[styles.missingTitle, { color: colors.foreground }]}>Location not found</Text>
          <Text style={[styles.missingText, { color: colors.mutedForeground }]}>This provider may have been removed or is not available.</Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to services" style={[styles.primaryButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => goBackOrReplace("/services")}>
            <Text style={[styles.primaryButtonText, { color: colors.primaryButtonText }]}>Back to services</Text>
          </TouchableOpacity>
        </View>
        <AppBottomNav active="feed" />
      </View>
    );
  }

  const mapInfo = getServiceMapInfo(provider.location);
  const providerHasPhysicalLocation = hasPhysicalLocation(provider);
  const providerUserId = provider.ownerId ?? provider.id;
  const isOwnProvider = Boolean(provider.ownerId && isSameLiveUserId(provider.ownerId, liveCurrentUserId));
  const canContactProvider = contactReady && Boolean(providerUserId) && !isOwnProvider && !isCreatingContact;
  const openProviderMessage = async () => {
    if (!canContactProvider) return;
    if (!contactReady || !contactAccount.isCurrent() || contactPending.current === contactAccount) return;
    contactPending.current = contactAccount;
    setIsCreatingContact(true);
    try {
      if (providerUsesLiveApi) {
        await createLiveServiceContact({
          providerId: provider.id,
          userId: liveCurrentUserId,
          message: `Interested in ${provider.businessName}`,
        });
      }
      if (!contactAccount.isCurrent()) return;
      openChat({ userId: providerUserId, userName: provider.businessName, providerId: provider.id });
    } catch {
      if (contactAccount.isCurrent()) showAppAlert("Message not started", "Could not create a service contact request for this provider.");
    } finally {
      if (contactPending.current === contactAccount) contactPending.current = null;
      if (contactAccount.isCurrent()) setIsCreatingContact(false);
    }
  };
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${provider.businessName}, ${mapInfo.query}`)}`;
  const openExternalMap = async () => {
    if (isOpeningExternalMap) {
      return;
    }
    if (!providerHasPhysicalLocation) {
      showAppAlert("Online service", "This provider is available through in-app chat and does not have a public map location.");
      return;
    }

    setIsOpeningExternalMap(true);
    try {
      if (Platform.OS === "web") {
        openWebUrl(mapsUrl);
        return;
      }

      const canOpen = await Linking.canOpenURL(mapsUrl);
      if (!canOpen) {
        showAppAlert("Map unavailable", "Open the provider details in chat for location help.");
        return;
      }

      await Linking.openURL(mapsUrl);
    } catch {
      showAppAlert("Map unavailable", "Could not open Google Maps right now.");
    } finally {
      setIsOpeningExternalMap(false);
    }
  };
  const reviewFeedback = providerUsesLiveApi ? (liveReviewsQuery.data ?? []) : (localReviewsQuery.data ?? []);
  const displayedReviewCount = providerUsesLiveApi
    ? Math.max(provider.reviews, reviewFeedback.length)
    : provider.reviews + reviewFeedback.length;
  const displayedRating = providerUsesLiveApi && reviewFeedback.length > 0
    ? calculateReviewRowsRating(reviewFeedback)
    : calculateDisplayedRating(provider.rating, provider.reviews, reviewFeedback);
  const ratingText = displayedReviewCount > 0 ? `${formatRatingValue(displayedRating)} (${displayedReviewCount})` : "New";

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.content, { paddingTop: topInset + 18 }]}>
        <View style={styles.header}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to service profile" style={[styles.iconButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => {
            goBackOrReplace(`/service-profile?providerId=${encodeURIComponent(provider.id)}`);
          }}>
            <BackIcon size={20} color={colors.foreground} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>Provider location</Text>
          <View style={styles.headerActions}>
            <TouchableOpacity testID="service-map-open-services" accessibilityRole="button" accessibilityLabel="Open services" style={[styles.iconButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => router.push("/services")}>
              <Layers size={18} color={colors.foreground} />
            </TouchableOpacity>
            <TouchableOpacity testID="service-map-external" accessibilityRole="button" accessibilityLabel={providerHasPhysicalLocation ? "Open provider in Google Maps" : "Online provider has no map location"} accessibilityState={{ disabled: isOpeningExternalMap || !providerHasPhysicalLocation, busy: isOpeningExternalMap }} aria-disabled={isOpeningExternalMap || !providerHasPhysicalLocation} disabled={isOpeningExternalMap || !providerHasPhysicalLocation} style={[styles.iconButton, { backgroundColor: colors.secondary }, (isOpeningExternalMap || !providerHasPhysicalLocation) && styles.disabledAction]} activeOpacity={0.75} onPress={() => { void openExternalMap(); }}>
              <ExternalLink size={18} color={colors.foreground} />
            </TouchableOpacity>
          </View>
        </View>

        {providerHasPhysicalLocation ? (
          <ProviderMapPreview provider={provider} />
        ) : (
          <View style={[styles.onlineNotice, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.onlineNoticeTitle, { color: colors.foreground }]}>Online service</Text>
            <Text style={[styles.onlineNoticeText, { color: colors.mutedForeground }]}>This provider works remotely through in-app chat and does not publish a physical map location.</Text>
          </View>
        )}

        <View style={[styles.providerCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Avatar uri={provider.profileImage} name={provider.businessName} style={[styles.providerImage, { backgroundColor: colors.secondary }]} />
          <View style={styles.providerInfo}>
            <Text translate={false} style={[styles.providerName, { color: colors.foreground }]}>{provider.businessName}</Text>
            <View style={styles.metaRow}>
              <MapPin size={13} color={colors.accent} />
              <Text translate={!providerHasPhysicalLocation} style={[styles.metaText, { color: colors.textSecondary }]} numberOfLines={1}>{providerHasPhysicalLocation ? provider.location : "Online"}</Text>
              <View style={[styles.metaDot, { backgroundColor: colors.border }]} />
              <Star size={13} color={displayedReviewCount > 0 ? colors.warning : colors.mutedForeground} fill={displayedReviewCount > 0 ? colors.warning : "transparent"} />
              <Text style={[styles.metaText, { color: colors.textSecondary }]}>{ratingText}</Text>
            </View>
          </View>
        </View>

        <View style={styles.actionsRow}>
          <TouchableOpacity testID="service-map-message" accessibilityRole="button" accessibilityLabel={canContactProvider ? "Message service provider from map" : "This is your service listing"} accessibilityState={{ disabled: !canContactProvider, busy: isCreatingContact }} aria-disabled={!canContactProvider} style={[styles.messageButton, { backgroundColor: canContactProvider ? colors.primary : colors.border }, !canContactProvider && styles.disabledAction]} activeOpacity={0.75} disabled={!canContactProvider} onPress={() => void openProviderMessage()}>
            <MessageCircle size={18} color={colors.primaryButtonText} />
            <Text style={[styles.messageButtonText, { color: colors.primaryButtonText }]}>{isOwnProvider ? "Your listing" : "Message"}</Text>
          </TouchableOpacity>
          <TouchableOpacity testID="service-map-share" accessibilityRole="button" accessibilityLabel="Share provider location with match" accessibilityState={{ disabled: !shareTarget }} aria-disabled={!shareTarget} style={[styles.secondaryButton, { backgroundColor: colors.card, borderColor: colors.cardBorder }, !shareTarget && styles.disabledAction]} activeOpacity={0.75} disabled={!shareTarget} onPress={() => {
            if (!shareTarget) return;
            openChat({
              userId: shareTarget.id,
              userName: shareTarget.name,
              sharedServiceId: provider.id,
              sharedServiceName: provider.businessName,
              sharedServiceImage: provider.coverImage,
              draftMessage: `Want to try ${provider.businessName} in ${provider.location} together?`,
            });
          }}>
            <Text style={[styles.secondaryButtonText, { color: colors.primary }]}>Share</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          testID="service-map-view-profile"
          accessibilityRole="button"
          accessibilityLabel={`Open ${provider.businessName} service profile`}
          style={[styles.profileButton, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}
          activeOpacity={0.75}
          onPress={() => router.push({ pathname: "/service-profile", params: { providerId: provider.id } } as never)}
        >
          <Store size={17} color={colors.primary} />
          <Text style={[styles.profileButtonText, { color: colors.foreground }]}>View Profile</Text>
        </TouchableOpacity>

        <View style={[styles.infoCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={styles.infoRow}>
            <Navigation size={18} color={colors.primary} />
            <View style={styles.infoTextWrap}>
              <Text style={[styles.infoTitle, { color: colors.foreground }]} numberOfLines={1}>{providerHasPhysicalLocation ? mapInfo.area : "Remote service"}</Text>
              <Text style={[styles.infoText, { color: colors.mutedForeground }]} numberOfLines={2}>{mapInfo.address}</Text>
            </View>
          </View>
          <View style={[styles.infoDivider, { backgroundColor: colors.border }]} />
          <Text style={[styles.noteText, { color: colors.mutedForeground }]}>{providerHasPhysicalLocation ? "Location is approximate until the provider adds an exact business address. Contact the provider in chat for visit details." : "Contact the provider in chat for availability, delivery area, or online service details."}</Text>
        </View>
      </ScrollView>
      <AppBottomNav active="feed" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { width: "100%", padding: 16, paddingTop: Platform.OS === "web" ? 18 : 54, paddingBottom: 112, gap: 16, maxWidth: Platform.OS === "web" ? 640 : undefined as unknown as number, alignSelf: Platform.OS === "web" ? ("center" as const) : undefined as unknown as "center" },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  iconButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  headerTitle: { flex: 1, minWidth: 0, fontSize: 17, fontWeight: "700" as const, textAlign: "center" },
  mapPanel: { height: Platform.OS === "android" ? undefined : 330, borderRadius: 8, overflow: "hidden", borderWidth: 1, position: "relative" },
  mapViewport: Platform.OS === "android" ? { height: 242 } : StyleSheet.absoluteFill,
  locationCard: Platform.OS === "android" ? { padding: 14 } : { position: "absolute", left: 18, right: 18, bottom: 18, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 14, zIndex: 1 },
  locationTitle: { fontSize: 16, fontWeight: "700" as const },
  locationText: { fontSize: 13, marginTop: 4 },
  coordinateText: { fontSize: 12, fontWeight: "700" as const, marginTop: 8 },
  providerCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: 12, flexDirection: "row", alignItems: "center", gap: 12 },
  providerList: { gap: 10 },
  onlineNotice: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 14, gap: 4 },
  onlineNoticeTitle: { fontSize: 14, fontWeight: "700" as const },
  onlineNoticeText: { fontSize: 12, lineHeight: 17 },
  providerImage: { width: 58, height: 58, borderRadius: 20 },
  providerInfo: { flex: 1, minWidth: 0 },
  providerName: { fontSize: 16, fontWeight: "700" as const },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 7 },
  metaText: { fontSize: 12, fontWeight: "700" as const, flexShrink: 1 },
  metaDot: { width: 4, height: 4, borderRadius: 2, marginHorizontal: 2 },
  infoCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: 14 },
  infoRow: { flexDirection: "row", gap: 11 },
  infoTextWrap: { flex: 1 },
  infoTitle: { fontSize: 15, fontWeight: "700" as const, flexShrink: 1 },
  infoText: { fontSize: 13, marginTop: 4, flexShrink: 1 },
  infoDivider: { height: StyleSheet.hairlineWidth, backgroundColor: "rgba(0,0,0,0.08)", marginVertical: 13 },
  noteText: { fontSize: 13, lineHeight: 19 },
  actionsRow: { flexDirection: "row", gap: 10 },
  messageButton: { flex: 1.3, minHeight: 48, borderRadius: 999, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  messageButtonText: { fontSize: 14, fontWeight: "700" as const },
  secondaryButton: { flex: 1, minHeight: 48, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center" },
  secondaryButtonText: { fontSize: 14, fontWeight: "700" as const },
  profileButton: { minHeight: 48, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  profileButtonText: { fontSize: 14, fontWeight: "700" as const },
  disabledAction: { opacity: 0.5 },
  missingState: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32, gap: 10 },
  missingTitle: { fontSize: 20, fontWeight: "800" as const, textAlign: "center" as const },
  missingText: { fontSize: 14, lineHeight: 20, textAlign: "center" as const },
  primaryButton: { borderRadius: 8, paddingHorizontal: 20, paddingVertical: 12, marginTop: 4 },
  primaryButtonText: { fontSize: 14, fontWeight: "700" as const },
});
