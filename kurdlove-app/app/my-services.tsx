import React, { useMemo } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { LocalizedActivityIndicator as ActivityIndicator, LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";
import { Stack, router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useIsFocused } from "expo-router/react-navigation";
import { BadgeCheck, BriefcaseBusiness, CalendarClock, ChevronRight, MapPin, Pencil, Plus, RefreshCw, Star, Trash2 } from "lucide-react-native";
import AppBottomNav from "@/components/AppBottomNav";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import AppBrandBadge from "@/components/AppBrandBadge";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import Avatar from "@/components/Avatar";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { fetchLiveOwnServiceProviders } from "@/lib/api/services";
import { queryKeys } from "@/lib/api/queryKeys";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { fetchLocalServiceProviders } from "@/lib/services/localServices";
import { useServiceRemoval } from "@/lib/services/useServiceRemoval";
import { serviceListingStatusAt, serviceListingStatusLabel } from "@/lib/services/listingState";
import { useListingClock } from "@/lib/services/useListingClock";
import { showAppAlert } from "@/lib/ui/alerts";
import type { ServiceProvider } from "@/types/domain";

function uniqueProviders(providers: ServiceProvider[]) {
  const seen = new Set<string>();
  return providers.filter((provider) => {
    if (seen.has(provider.id)) return false;
    seen.add(provider.id);
    return true;
  });
}

function isOwnedProvider(provider: ServiceProvider, currentUserId: string, liveCurrentUserId: string) {
  return Boolean(provider.ownerId)
    && (isSameLiveUserId(provider.ownerId, currentUserId) || isSameLiveUserId(provider.ownerId, liveCurrentUserId));
}

function MyServiceCard({ provider, canEdit, canRemove, pending, onRemove, canViewListing = false, now }: { provider: ServiceProvider; canEdit: boolean; canRemove: boolean; pending: boolean; onRemove: (provider: ServiceProvider) => void; canViewListing?: boolean; now: number }) {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const statusLabel = provider.moderationStatus === "pending"
    ? "Pending review"
    : provider.moderationStatus && provider.moderationStatus !== "approved"
      ? "Not active"
      : serviceListingStatusLabel(serviceListingStatusAt({ status: provider.listingStoredStatus ?? provider.listingStatus, starts_at: provider.listingStartsAt, expires_at: provider.listingExpiresAt }, now));
  return (
    <View
      testID={`my-service-card-${provider.id}`}
      style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}
    >
      <Avatar uri={provider.coverImage} name={provider.businessName} style={[styles.cover, { backgroundColor: colors.secondary }]} />
      <View style={styles.cardBody}>
        <View style={styles.cardTop}>
          <Avatar uri={provider.profileImage} name={provider.businessName} style={[styles.logo, { backgroundColor: colors.secondary, borderColor: colors.card }]} />
          <View style={styles.cardTitleWrap}>
            <View style={styles.nameRow}>
              <Text translate={false} style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>{provider.businessName}</Text>
              {provider.verified ? <BadgeCheck size={15} color={colors.info} /> : null}
            </View>
            <Text style={[styles.meta, { color: colors.mutedForeground }]} numberOfLines={1}>{provider.subcategories.length > 0 ? provider.subcategories.slice(0, 2).map((value) => t(value)).join(" / ") : t(provider.category)}</Text>
          </View>
          <ChevronRight size={18} color={colors.mutedForeground} />
        </View>

        <View style={styles.infoRow}>
          <View style={styles.infoItem}>
            <MapPin size={13} color={colors.destructive} />
            <Text style={[styles.infoText, { color: colors.textSecondary }]} numberOfLines={1}>{provider.location}</Text>
          </View>
          <View style={styles.infoItem}>
            <Star size={13} color={colors.gold} />
            <Text style={[styles.infoText, { color: colors.textSecondary }]}>{provider.rating.toFixed(1)} ({provider.reviews})</Text>
          </View>
        </View>

        <View style={styles.footer}>
          <Text style={[styles.price, { color: colors.foreground }]} numberOfLines={1}>{provider.priceIndication}</Text>
          <View style={[styles.statusPill, { backgroundColor: colors.primary + "14" }]}>
            <Text style={[styles.statusText, { color: colors.primary }]}>{statusLabel}</Text>
          </View>
        </View>
        <View style={styles.actionRow}>
          {canEdit ? <TouchableOpacity
            testID={`my-service-edit-${provider.id}`}
            accessibilityRole="button"
            accessibilityLabel="Edit service details"
            accessibilityState={{ disabled: pending }}
            disabled={pending}
            style={[styles.editAction, { backgroundColor: colors.secondary }]}
            onPress={() => router.push({ pathname: provider.moderationStatus === "approved" ? "/prepare-service-edit" : "/edit-service-profile", params: { providerId: provider.id } })}
          ><Pencil size={18} color={colors.primary} /></TouchableOpacity> : null}
          <TouchableOpacity
            testID={`my-service-open-${provider.id}`}
            accessibilityRole="button"
            accessibilityLabel={`View service profile ${provider.businessName}`}
            accessibilityState={{ disabled: pending }}
            disabled={pending}
            style={[styles.secondaryAction, { backgroundColor: colors.secondary }]}
            activeOpacity={0.78}
            onPress={() => router.push({ pathname: "/service-profile", params: { providerId: provider.id } })}
          >
            <Text style={[styles.secondaryActionText, { color: colors.primary }]}>View profile</Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID={`my-service-remove-${provider.id}`}
            accessibilityRole="button"
            accessibilityLabel={canRemove ? `Remove service profile ${provider.businessName}` : "Service removal is unavailable"}
            accessibilityState={{ disabled: !canRemove, busy: pending }}
            aria-busy={pending}
            aria-disabled={!canRemove}
            style={[styles.removeAction, { backgroundColor: colors.destructive + "12" }, !canRemove && styles.disabledAction]}
            activeOpacity={canRemove ? 0.78 : 1}
            disabled={!canRemove}
            onPress={() => onRemove(provider)}
          >
            {pending ? <ActivityIndicator size="small" color={colors.destructive} accessibilityLabel="Please wait" /> : <Trash2 size={14} color={colors.destructive} />}
            <Text style={[styles.removeActionText, { color: colors.destructive }]}>Remove</Text>
          </TouchableOpacity>
        </View>
        {canViewListing ? <TouchableOpacity
          testID={`my-service-listing-${provider.id}`} accessibilityRole="button" accessibilityLabel="Listing and renewal"
          disabled={pending} accessibilityState={{ disabled: pending }} style={styles.listingAction}
          onPress={() => router.push({ pathname: "/service-listing", params: { providerId: provider.id } })}
        ><CalendarClock size={18} color={colors.primary} /><Text style={[styles.secondaryActionText, { flex: 1, color: colors.primary }]}>Listing and renewal</Text><ChevronRight size={18} color={colors.mutedForeground} /></TouchableOpacity> : null}
      </View>
    </View>
  );
}

export default function MyServicesScreen() {
  const { topInset } = useMobileLayout();
  const { colors } = useTheme();
  const { dataSourceMode, authUserId } = useAppAccess();
  const isFocused = useIsFocused();
  const now = useListingClock(isFocused);
  const { currentUser, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const localProvidersQuery = useQuery<ServiceProvider[]>({
    queryKey: queryKeys.services.localDrafts,
    queryFn: fetchLocalServiceProviders,
    enabled: !isLiveMode,
    retry: false,
    refetchOnMount: "always",
  });
  const liveProvidersQuery = useQuery<ServiceProvider[]>({
    queryKey: queryKeys.services.ownProviders(liveCurrentUserId),
    queryFn: () => fetchLiveOwnServiceProviders(liveCurrentUserId),
    enabled: isLiveMode && !isCurrentUserLoading && !isCurrentUserError && Boolean(liveCurrentUserId),
    retry: false,
    staleTime: 30_000,
  });
  const serviceRemoval = useServiceRemoval(liveCurrentUserId, isLiveMode,
    isFocused && !isCurrentUserLoading && !isCurrentUserError && (isLiveMode || localProvidersQuery.isSuccess),
    JSON.stringify([authUserId, dataSourceMode, isFocused]));
  const ownedProviders = useMemo(() => {
    const source = isLiveMode ? (liveProvidersQuery.data ?? []) : uniqueProviders(localProvidersQuery.data ?? []);
    return source.filter((provider) => isOwnedProvider(provider, currentUser.id, liveCurrentUserId));
  }, [currentUser.id, isLiveMode, liveCurrentUserId, liveProvidersQuery.data, localProvidersQuery.data]).filter((provider) => !serviceRemoval.isRemoved(provider.id));
  const handleRemoveProvider = (provider: ServiceProvider) => {
    serviceRemoval.request(provider, () => {
      showAppAlert("Service removed", isLiveMode
        ? `${provider.businessName} was removed from your service profiles.`
        : `${provider.businessName} was removed from your local service profiles.`);
    });
  };

  if (isLiveMode && (isCurrentUserLoading || isCurrentUserError)) {
    return <LiveCurrentUserState activeTab="profile" isError={isCurrentUserError} errorMessage={errorMessage} />;
  }

  const isLoading = isLiveMode ? liveProvidersQuery.isLoading : localProvidersQuery.isLoading;
  const isError = isLiveMode ? liveProvidersQuery.isError : localProvidersQuery.isError;
  const providersQuery = isLiveMode ? liveProvidersQuery : localProvidersQuery;

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: topInset + 18 }]} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <AppBrandBadge />
          <TouchableOpacity
            testID="my-services-create"
            accessibilityRole="button"
            accessibilityLabel="Create a service profile"
            style={[styles.createButton, { backgroundColor: colors.primary }]}
            activeOpacity={0.78}
            onPress={() => router.push("/create-service-profile")}
          >
            <Plus size={16} color={colors.primaryButtonText} />
            <Text style={[styles.createText, { color: colors.primaryButtonText }]}>Create</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.titleBlock}>
          <Text style={[styles.title, { color: colors.foreground }]}>My services</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>Manage your provider profiles, listings, and marketplace visibility.</Text>
        </View>

        {isLoading ? (
          <View style={[styles.stateCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <ActivityIndicator accessibilityLabel="Loading service listings" aria-label="Loading service listings" color={colors.primary} />
            <Text style={[styles.stateTitle, { color: colors.foreground }]}>Loading listings...</Text>
          </View>
        ) : isError ? (
          <View style={[styles.stateCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <BriefcaseBusiness size={24} color={colors.destructive} />
            <Text style={[styles.stateTitle, { color: colors.foreground }]}>Could not load services</Text>
            <Text style={[styles.stateSubtitle, { color: colors.mutedForeground }]}>Check your connection and try again.</Text>
            <TouchableOpacity
              testID="my-services-retry"
              accessibilityRole="button"
              accessibilityLabel="Try again"
              accessibilityState={{ disabled: providersQuery.isFetching, busy: providersQuery.isFetching }}
              aria-busy={providersQuery.isFetching}
              disabled={providersQuery.isFetching}
              style={[styles.emptyButton, { backgroundColor: colors.primary }]}
              onPress={() => { if (isFocused) void providersQuery.refetch({ cancelRefetch: false }); }}
            >
              <RefreshCw size={16} color={colors.primaryButtonText} />
              <Text style={[styles.emptyButtonText, { color: colors.primaryButtonText }]}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : ownedProviders.length === 0 ? (
          <View style={[styles.stateCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <BriefcaseBusiness size={28} color={colors.primary} />
            <Text style={[styles.stateTitle, { color: colors.foreground }]}>No service profiles yet</Text>
            <Text style={[styles.stateSubtitle, { color: colors.mutedForeground }]}>Create a provider profile to advertise services and receive messages from users.</Text>
            <TouchableOpacity
              testID="my-services-empty-create"
              accessibilityRole="button"
              accessibilityLabel="Create first service profile"
              style={[styles.emptyButton, { backgroundColor: colors.primary }]}
              activeOpacity={0.78}
              onPress={() => router.push("/create-service-profile")}
            >
              <Plus size={16} color={colors.primaryButtonText} />
              <Text style={[styles.emptyButtonText, { color: colors.primaryButtonText }]}>Create service profile</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View>
            <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>{ownedProviders.length} listing{ownedProviders.length === 1 ? "" : "s"}</Text>
            {ownedProviders.map((provider) => <MyServiceCard key={provider.id} provider={provider} now={now} canViewListing={isLiveMode && !provider.isSynthetic} canEdit={isLiveMode && (provider.moderationStatus === "pending" || provider.moderationStatus === "approved")} canRemove={!serviceRemoval.isPending(provider.id)} pending={serviceRemoval.isPending(provider.id)} onRemove={handleRemoveProvider} />)}
          </View>
        )}
      </ScrollView>
      <AppBottomNav active="profile" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingTop: 18, paddingHorizontal: 16, paddingBottom: 122 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 22 },
  createButton: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 15, borderRadius: 999 },
  createText: { fontSize: 13, fontWeight: "700" as const },
  titleBlock: { marginBottom: 18 },
  title: { fontSize: 22, lineHeight: 32, fontWeight: "700" as const },
  subtitle: { fontSize: 14, lineHeight: 20, marginTop: 6 },
  sectionLabel: { fontSize: 12, fontWeight: "700" as const, textTransform: "uppercase", letterSpacing: 0, marginBottom: 10 },
  card: { borderRadius: 20, borderWidth: 1, overflow: "hidden", marginBottom: 14 },
  cover: { width: "100%", height: 142 },
  cardBody: { padding: 13 },
  cardTop: { flexDirection: "row", alignItems: "center", gap: 10 },
  logo: { width: 44, height: 44, borderRadius: 16, borderWidth: 2 },
  cardTitleWrap: { flex: 1 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  name: { flex: 1, fontSize: 16, fontWeight: "700" as const },
  meta: { fontSize: 12, marginTop: 2 },
  infoRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 12 },
  infoItem: { minWidth: 0, flexDirection: "row", alignItems: "center", gap: 4 },
  infoText: { fontSize: 12, fontWeight: "700" as const },
  footer: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 13 },
  price: { flex: 1, fontSize: 13, fontWeight: "700" as const },
  statusPill: { minHeight: 30, justifyContent: "center", paddingHorizontal: 10, borderRadius: 15 },
  statusText: { fontSize: 12, fontWeight: "700" as const },
  actionRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 12 },
  listingAction: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6 },
  secondaryAction: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 999 },
  editAction: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  secondaryActionText: { fontSize: 13, fontWeight: "700" as const },
  removeAction: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 13, borderRadius: 999 },
  removeActionText: { fontSize: 13, fontWeight: "700" as const },
  disabledAction: { opacity: 0.45 },
  stateCard: { minHeight: 220, alignItems: "center", justifyContent: "center", borderRadius: 20, borderWidth: 1, padding: 20 },
  stateTitle: { fontSize: 17, fontWeight: "700" as const, marginTop: 12, textAlign: "center" },
  stateSubtitle: { fontSize: 13, lineHeight: 19, marginTop: 6, textAlign: "center" },
  emptyButton: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 16, borderRadius: 999, marginTop: 18 },
  emptyButtonText: { fontSize: 13, fontWeight: "700" as const },
});
