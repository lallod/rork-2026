import React, { useMemo } from "react";
import { Linking, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import { ArrowLeft, ExternalLink, Layers, MapPin, MessageCircle, Navigation, Star, Store } from "lucide-react-native";
import { useQuery } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import { serviceProviders, type ServiceProvider } from "@/mocks/services";
import { fetchLiveServiceProvider, fetchLiveServiceProviders } from "@/lib/api/services";
import { getApiBaseUrl } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { firstParam } from "@/lib/routing/params";
import { getServiceMapInfo } from "@/lib/services/mapInfo";
import { fetchLocalServiceProviders } from "@/lib/services/localServices";
import { fetchLocalServiceAdminState } from "@/lib/services/localServiceAdminState";
import { applyLocalServiceAdminStateToProviders } from "@/lib/services/publicServiceAdminState";
import { filterPublicServiceProviders, isPublicServiceProvider } from "@/lib/services/publicServiceVisibility";
import { fetchLocalServiceReviews } from "@/lib/services/localServiceReviews";
import { getFirstShareTarget } from "@/lib/routing/shareTarget";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { openChat } from "@/lib/routing/chat";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { showAppAlert } from "@/lib/ui/alerts";
import AppBottomNav from "@/components/AppBottomNav";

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

function normalizeLocationText(value: unknown) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function ProviderMapPreview({ provider }: { provider: ServiceProvider }) {
  const { colors } = useTheme();
  const mapInfo = getServiceMapInfo(provider.location);
  return (
    <View style={[styles.mapPanel, { backgroundColor: colors.secondary, borderColor: colors.cardBorder }]}>
      <View style={styles.mapGrid}>
        <View style={[styles.mapRoad, styles.mapRoadHorizontal, { backgroundColor: colors.card }]} />
        <View style={[styles.mapRoad, styles.mapRoadVertical, { backgroundColor: colors.card }]} />
        <View style={[styles.mapRoad, styles.mapRoadDiagonal, { backgroundColor: colors.card }]} />
      </View>
      <View style={[styles.pinBubble, { backgroundColor: colors.primary }]}>
        <MapPin size={22} color={colors.primaryButtonText} />
      </View>
      <View style={[styles.locationCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
        <Text style={[styles.locationTitle, { color: colors.foreground }]}>{mapInfo.area}</Text>
        <Text style={[styles.locationText, { color: colors.mutedForeground }]}>{mapInfo.address}</Text>
        <Text style={[styles.coordinateText, { color: colors.primary }]}>{mapInfo.coordinates}</Text>
      </View>
    </View>
  );
}

function ProviderMapOverview({ providers }: { providers: ServiceProvider[] }) {
  const { colors } = useTheme();
  const visibleProviders = providers.slice(0, 8);

  return (
    <View style={[styles.mapPanel, { backgroundColor: colors.secondary, borderColor: colors.cardBorder }]}>
      <View style={styles.mapGrid}>
        <View style={[styles.mapRoad, styles.mapRoadHorizontal, { backgroundColor: colors.card }]} />
        <View style={[styles.mapRoad, styles.mapRoadVertical, { backgroundColor: colors.card }]} />
        <View style={[styles.mapRoad, styles.mapRoadDiagonal, { backgroundColor: colors.card }]} />
      </View>
      {visibleProviders.map((provider, index) => {
        const pointStyle = overviewPinPositions[index % overviewPinPositions.length];
        return (
          <TouchableOpacity
            key={provider.id}
            testID={`service-map-overview-pin-${provider.id}`}
            accessibilityRole="button"
            accessibilityLabel={`Open ${provider.businessName} location`}
            style={[styles.overviewPin, pointStyle, { backgroundColor: colors.primary }]}
            activeOpacity={0.8}
            onPress={() => router.push({ pathname: "/service-map", params: { providerId: provider.id } } as never)}
          >
            <MapPin size={14} color={colors.primaryButtonText} />
          </TouchableOpacity>
        );
      })}
      <View style={[styles.locationCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
        <Text style={[styles.locationTitle, { color: colors.foreground }]}>Service locations</Text>
        <Text style={[styles.locationText, { color: colors.mutedForeground }]}>Browse providers by area, inspect locations, then open the full service profile.</Text>
        <Text style={[styles.coordinateText, { color: colors.primary }]}>{providers.length} provider{providers.length === 1 ? "" : "s"} nearby</Text>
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
  const params = useLocalSearchParams<{ providerId?: string | string[]; source?: string | string[] }>();
  const providerId = firstParam(params.providerId);
  const source = firstParam(params.source);
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser, profiles } = useAppData();
  const liveCurrentUserId = toLiveUserId(currentUser.id);
  const usingLiveProviders = dataSourceMode === "live";
  const hasApiBaseUrl = Boolean(getApiBaseUrl());
  const localDraftProvidersQuery = useQuery<ServiceProvider[]>({
    queryKey: queryKeys.services.localDrafts,
    queryFn: fetchLocalServiceProviders,
    initialData: [],
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const liveProvidersQuery = useQuery({
    queryKey: queryKeys.services.providers,
    queryFn: () => fetchLiveServiceProviders(),
    enabled: usingLiveProviders,
    staleTime: 30_000,
    retry: 1,
  });
  const localServiceAdminStateQuery = useQuery({
    queryKey: queryKeys.services.localAdminState,
    queryFn: fetchLocalServiceAdminState,
    enabled: !usingLiveProviders,
    refetchOnMount: "always",
    staleTime: 0,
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
  const providerFromSource = providerSource.find((item) => item.id === providerId);
  const fallbackProvider = serviceProviders.find((item) => item.id === providerId && isPublicServiceProvider(item, profiles, currentUser.id));
  const liveProviderQuery = useQuery({
    queryKey: queryKeys.services.provider(providerId ?? "unknown"),
    queryFn: () => fetchLiveServiceProvider(providerId ?? ""),
    enabled: Boolean(providerId) && !isLocalServiceProviderId(providerId) && !providerFromSource && !fallbackProvider && hasApiBaseUrl,
    staleTime: 30_000,
    retry: 1,
  });
  const liveProvider = liveProviderQuery.data;
  const provider = liveProvider ?? providerFromSource ?? fallbackProvider;
  const shareTarget = useMemo(() => getFirstShareTarget(currentUser, profiles), [currentUser, profiles]);
  const providerUsesLiveApi = Boolean(provider?.id && hasApiBaseUrl && (liveProvider?.id === provider.id || (usingLiveProviders && providerFromSource?.id === provider.id)));
  const localReviewsQuery = useQuery({
    queryKey: ["service-provider-reviews", "local", provider?.id ?? "unknown"] as const,
    queryFn: () => fetchLocalServiceReviews(provider?.id ?? ""),
    enabled: !providerUsesLiveApi && Boolean(provider?.id),
    refetchOnMount: "always",
  });

  if (!provider && !providerId) {
    const providersWithLocations = providerSource.filter(hasPhysicalLocation);
    const onlineProviderCount = providerSource.length - providersWithLocations.length;
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
          <View style={styles.header}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to services" style={[styles.iconButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => goBackOrReplace("/discover")}>
              <ArrowLeft size={20} color={colors.foreground} />
            </TouchableOpacity>
            <Text style={[styles.headerTitle, { color: colors.foreground }]}>Service map</Text>
            <TouchableOpacity testID="service-map-detail-open-services" accessibilityRole="button" accessibilityLabel="Open services" style={[styles.iconButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => router.push("/discover")}>
              <Layers size={18} color={colors.foreground} />
            </TouchableOpacity>
          </View>

          <ProviderMapOverview providers={providersWithLocations} />

          {onlineProviderCount > 0 ? (
            <View style={[styles.onlineNotice, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <Text style={[styles.onlineNoticeTitle, { color: colors.foreground }]}>Online services are not pinned</Text>
              <Text style={[styles.onlineNoticeText, { color: colors.mutedForeground }]}>
                {onlineProviderCount} online provider{onlineProviderCount === 1 ? "" : "s"} {onlineProviderCount === 1 ? "remains" : "remain"} available from Services and chat.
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
                  <Image source={{ uri: item.profileImage }} style={[styles.providerImage, { backgroundColor: colors.secondary }]} contentFit="cover" />
                  <View style={styles.providerInfo}>
                    <Text style={[styles.providerName, { color: colors.foreground }]} numberOfLines={1}>{item.businessName}</Text>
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
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to services" style={[styles.primaryButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => goBackOrReplace("/discover")}>
            <Text style={[styles.primaryButtonText, { color: colors.primaryButtonText }]}>Back to services</Text>
          </TouchableOpacity>
        </View>
        <AppBottomNav active="feed" />
      </View>
    );
  }

  const mapInfo = getServiceMapInfo(provider.location);
  const providerUserId = provider.ownerId ?? provider.id;
  const isOwnProvider = Boolean(provider.ownerId && isSameLiveUserId(provider.ownerId, liveCurrentUserId));
  const canContactProvider = Boolean(providerUserId) && !isOwnProvider;
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${provider.businessName}, ${mapInfo.query}`)}`;
  const openExternalMap = async () => {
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
    }
  };
  const reviewFeedback = providerUsesLiveApi ? [] : (localReviewsQuery.data ?? []);
  const displayedReviewCount = provider.reviews + reviewFeedback.length;
  const displayedRating = calculateDisplayedRating(provider.rating, provider.reviews, reviewFeedback);
  const ratingText = displayedReviewCount > 0 ? `${formatRatingValue(displayedRating)} (${displayedReviewCount})` : "New";

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to service profile" style={[styles.iconButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => {
            if (source === "profile") {
              router.replace({ pathname: "/service-profile", params: { providerId: provider.id } } as never);
              return;
            }
            goBackOrReplace("/service-map");
          }}>
            <ArrowLeft size={20} color={colors.foreground} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>Provider location</Text>
          <View style={styles.headerActions}>
            <TouchableOpacity testID="service-map-open-services" accessibilityRole="button" accessibilityLabel="Open services" style={[styles.iconButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => router.push("/discover")}>
              <Layers size={18} color={colors.foreground} />
            </TouchableOpacity>
            <TouchableOpacity testID="service-map-external" accessibilityRole="button" accessibilityLabel="Open provider in Google Maps" style={[styles.iconButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => { void openExternalMap(); }}>
              <ExternalLink size={18} color={colors.foreground} />
            </TouchableOpacity>
          </View>
        </View>

        <ProviderMapPreview provider={provider} />

        <View style={[styles.providerCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Image source={{ uri: provider.profileImage }} style={[styles.providerImage, { backgroundColor: colors.secondary }]} contentFit="cover" />
          <View style={styles.providerInfo}>
            <Text style={[styles.providerName, { color: colors.foreground }]}>{provider.businessName}</Text>
            <View style={styles.metaRow}>
              <MapPin size={13} color={colors.accent} />
              <Text style={[styles.metaText, { color: colors.textSecondary }]}>{provider.location}</Text>
              <View style={[styles.metaDot, { backgroundColor: colors.border }]} />
              <Star size={13} color={displayedReviewCount > 0 ? colors.warning : colors.mutedForeground} fill={displayedReviewCount > 0 ? colors.warning : "transparent"} />
              <Text style={[styles.metaText, { color: colors.textSecondary }]}>{ratingText}</Text>
            </View>
          </View>
        </View>

        <View style={styles.actionsRow}>
          <TouchableOpacity testID="service-map-message" accessibilityRole="button" accessibilityLabel={canContactProvider ? "Message service provider from map" : "This is your service listing"} accessibilityState={{ disabled: !canContactProvider }} aria-disabled={!canContactProvider} style={[styles.messageButton, { backgroundColor: canContactProvider ? colors.primary : colors.border }, !canContactProvider && styles.disabledAction]} activeOpacity={0.75} disabled={!canContactProvider} onPress={() => openChat({ userId: providerUserId, userName: provider.businessName, providerId: provider.id })}>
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
          onPress={() => router.replace({ pathname: "/service-profile", params: { providerId: provider.id } } as never)}
        >
          <Store size={17} color={colors.primary} />
          <Text style={[styles.profileButtonText, { color: colors.foreground }]}>View Profile</Text>
        </TouchableOpacity>

        <View style={[styles.infoCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={styles.infoRow}>
            <Navigation size={18} color={colors.primary} />
            <View style={styles.infoTextWrap}>
              <Text style={[styles.infoTitle, { color: colors.foreground }]}>{mapInfo.area}</Text>
              <Text style={[styles.infoText, { color: colors.mutedForeground }]}>{mapInfo.address}</Text>
            </View>
          </View>
          <View style={styles.infoDivider} />
          <Text style={[styles.noteText, { color: colors.mutedForeground }]}>Location is approximate until the provider adds an exact business address. Contact the provider in chat for visit details.</Text>
        </View>
      </ScrollView>
      <AppBottomNav active="feed" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, paddingTop: Platform.OS === "web" ? 18 : 54, paddingBottom: 112, gap: 16 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  iconButton: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 17, fontWeight: "900" as const },
  mapPanel: { height: 330, borderRadius: 28, overflow: "hidden", borderWidth: 1, position: "relative" },
  mapGrid: { ...StyleSheet.absoluteFillObject, opacity: 0.88 },
  mapRoad: { position: "absolute", borderRadius: 999 },
  mapRoadHorizontal: { left: -20, right: -20, top: 132, height: 34, transform: [{ rotate: "-7deg" }] },
  mapRoadVertical: { top: -30, bottom: -30, left: 156, width: 34, transform: [{ rotate: "13deg" }] },
  mapRoadDiagonal: { left: -30, right: -30, top: 220, height: 26, transform: [{ rotate: "31deg" }] },
  pinBubble: { position: "absolute", top: 126, left: "50%", marginLeft: -27, width: 54, height: 54, borderRadius: 27, alignItems: "center", justifyContent: "center" },
  locationCard: { position: "absolute", left: 18, right: 18, bottom: 18, borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: 14, zIndex: 1 },
  locationTitle: { fontSize: 16, fontWeight: "900" as const },
  locationText: { fontSize: 13, marginTop: 4 },
  coordinateText: { fontSize: 12, fontWeight: "900" as const, marginTop: 8 },
  providerCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 22, padding: 12, flexDirection: "row", alignItems: "center", gap: 12 },
  providerList: { gap: 10 },
  onlineNotice: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, padding: 14, gap: 4 },
  onlineNoticeTitle: { fontSize: 14, fontWeight: "900" as const },
  onlineNoticeText: { fontSize: 12, lineHeight: 17 },
  providerImage: { width: 58, height: 58, borderRadius: 20 },
  providerInfo: { flex: 1 },
  providerName: { fontSize: 16, fontWeight: "900" as const },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 7 },
  metaText: { fontSize: 12, fontWeight: "700" as const },
  metaDot: { width: 4, height: 4, borderRadius: 2, marginHorizontal: 2 },
  infoCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 22, padding: 14 },
  infoRow: { flexDirection: "row", gap: 11 },
  infoTextWrap: { flex: 1 },
  infoTitle: { fontSize: 15, fontWeight: "900" as const },
  infoText: { fontSize: 13, marginTop: 4 },
  infoDivider: { height: StyleSheet.hairlineWidth, backgroundColor: "rgba(0,0,0,0.08)", marginVertical: 13 },
  noteText: { fontSize: 13, lineHeight: 19 },
  actionsRow: { flexDirection: "row", gap: 10 },
  messageButton: { flex: 1.3, minHeight: 48, borderRadius: 24, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  messageButtonText: { fontSize: 14, fontWeight: "900" as const },
  secondaryButton: { flex: 1, minHeight: 48, borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center" },
  secondaryButtonText: { fontSize: 14, fontWeight: "900" as const },
  profileButton: { minHeight: 48, borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  profileButtonText: { fontSize: 14, fontWeight: "900" as const },
  disabledAction: { opacity: 0.5 },
  missingState: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32, gap: 10 },
  missingTitle: { fontSize: 20, fontWeight: "900" as const, textAlign: "center" as const },
  missingText: { fontSize: 14, lineHeight: 20, textAlign: "center" as const },
  primaryButton: { borderRadius: 22, paddingHorizontal: 20, paddingVertical: 12, marginTop: 4 },
  primaryButtonText: { fontSize: 14, fontWeight: "900" as const },
  overviewPin: { position: "absolute", width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", zIndex: 2 },
});

const overviewPinPositions = [
  { top: 70, left: 48 },
  { top: 102, right: 58 },
  { top: 164, left: 142 },
  { top: 150, right: 92 },
  { top: 128, left: 78 },
  { top: 58, left: 192 },
  { top: 178, right: 30 },
  { top: 118, left: 250 },
];
