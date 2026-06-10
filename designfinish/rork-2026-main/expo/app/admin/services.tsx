import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View, Image, Platform } from "react-native";
import * as Haptics from "@/lib/ui/haptics";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Crown, Eye, Filter, MapPin, MessageCircle, Sparkles, Star } from "lucide-react-native";
import { router } from "expo-router";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import AdminLockedView from "@/components/AdminLockedView";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import { fetchLiveServiceProviders } from "@/lib/api/services";
import { updateLiveServiceAdminState } from "@/lib/api/admin";
import { queryKeys } from "@/lib/api/queryKeys";
import { fetchLocalServiceProviders, fetchLocalServiceProvidersForWrite, saveLocalServiceProviders } from "@/lib/services/localServices";
import {
  fetchLocalServiceAdminState,
  mergeLocalServiceAdminState,
  updateLocalServiceAdminState,
  type LocalServiceAdminAction,
  type LocalServiceAdminState,
} from "@/lib/services/localServiceAdminState";
import { serviceCategories, serviceProviders, type ServiceProvider } from "@/mocks/services";

type ServiceFilter = "all" | "featured" | "trending" | "verified" | "listing";

function uniqueProviders(providers: ServiceProvider[]) {
  const seen = new Set<string>();
  return providers.filter((provider) => {
    if (seen.has(provider.id)) return false;
    seen.add(provider.id);
    return true;
  });
}

function categoryLabel(categoryId: ServiceProvider["category"]) {
  return serviceCategories.find((category) => category.id === categoryId)?.label ?? categoryId;
}

function hasListingPeriod(provider: ServiceProvider) {
  return Boolean(provider.listingPeriod);
}

function formatListingPeriod(period: ServiceProvider["listingPeriod"]) {
  if (period === "day") return "Daily listing";
  if (period === "week") return "Weekly listing";
  if (period === "month") return "Monthly listing";
  if (period === "year") return "Yearly listing";
  return "No listing period";
}

function formatListingStatus(status?: ServiceProvider["listingStatus"]) {
  if (status === "pending_payment") return "Payment pending";
  if (status === "active_preview") return "Preview active";
  return "Preview active";
}

function normalizeAdminTag(tag: string) {
  return `#${tag.toLowerCase().replace(/^#+/, "")}`;
}

function hasAdminTag(provider: ServiceProvider, tag: string) {
  const normalizedTag = normalizeAdminTag(tag);
  return provider.tags.some((item) => normalizeAdminTag(item) === normalizedTag);
}

function withAdminTag(provider: ServiceProvider, tag: string) {
  const normalizedTag = normalizeAdminTag(tag);
  const tags = hasAdminTag(provider, tag) ? provider.tags : [...provider.tags, normalizedTag];
  return { ...provider, tags };
}

function providerIsFeatured(provider: ServiceProvider, localState: LocalServiceAdminState) {
  return Boolean(provider.featured || hasAdminTag(provider, "featured") || localState[provider.id]?.featured);
}

function providerIsReviewed(provider: ServiceProvider, localState: LocalServiceAdminState) {
  return Boolean(provider.adminReviewed || hasAdminTag(provider, "reviewed") || localState[provider.id]?.reviewed);
}

function applyProviderAdminState(provider: ServiceProvider, action: LocalServiceAdminAction) {
  const taggedProvider = withAdminTag(provider, action === "featured" ? "featured" : "reviewed");
  return {
    ...taggedProvider,
    featured: action === "featured" ? true : taggedProvider.featured,
    adminReviewed: action === "reviewed" ? true : taggedProvider.adminReviewed,
  };
}

export default function AdminServicesScreen() {
  const { colors } = useTheme();
  const { isAdmin, dataSourceMode, hasLoadedStoredAccess } = useAppAccess();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<ServiceFilter>("all");
  const [localState, setLocalState] = useState<LocalServiceAdminState>({});
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [pendingActionKeys, setPendingActionKeys] = useState<Set<string>>(() => new Set());
  const isLiveMode = dataSourceMode === "live";

  const liveServicesQuery = useQuery({
    queryKey: queryKeys.services.providers,
    queryFn: () => fetchLiveServiceProviders({ limit: 100 }),
    enabled: isLiveMode && isAdmin,
    staleTime: 30_000,
    retry: 1,
  });
  const localServicesQuery = useQuery({
    queryKey: queryKeys.services.localDrafts,
    queryFn: fetchLocalServiceProviders,
    enabled: !isLiveMode && isAdmin,
    staleTime: 0,
    refetchOnMount: "always",
  });
  const localAdminStateQuery = useQuery({
    queryKey: queryKeys.services.localAdminState,
    queryFn: fetchLocalServiceAdminState,
    enabled: !isLiveMode && isAdmin,
    staleTime: 0,
    refetchOnMount: "always",
  });

  const effectiveLocalState = useMemo(() => (
    mergeLocalServiceAdminState(localAdminStateQuery.data ?? {}, localState)
  ), [localAdminStateQuery.data, localState]);

  const providers = useMemo(() => {
    if (isLiveMode) return liveServicesQuery.data ?? [];
    return uniqueProviders([...(localServicesQuery.data ?? []), ...serviceProviders]);
  }, [isLiveMode, liveServicesQuery.data, localServicesQuery.data]);

  const filtered = useMemo(() => providers.filter((provider) => {
    if (filter === "featured") return providerIsFeatured(provider, effectiveLocalState);
    if (filter === "trending") return provider.trending;
    if (filter === "verified") return provider.verified;
    if (filter === "listing") return hasListingPeriod(provider);
    return true;
  }), [effectiveLocalState, filter, providers]);

  const stats = useMemo(() => ({
    providers: providers.length,
    featured: providers.filter((provider) => providerIsFeatured(provider, effectiveLocalState)).length,
    listingPeriods: providers.filter(hasListingPeriod).length,
  }), [effectiveLocalState, providers]);

  const triggerHaptic = () => {
    if (Platform.OS !== "web") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const markProvider = async (provider: ServiceProvider, action: LocalServiceAdminAction) => {
    const actionKey = `${provider.id}:${action}`;
    if (pendingActionKeys.has(actionKey)) return;
    setPendingActionKeys((previous) => new Set(previous).add(actionKey));
    triggerHaptic();
    const previousState = localState[provider.id];
    setLocalState((current) => mergeLocalServiceAdminState(current, { [provider.id]: { [action]: true } }));

    if (isLiveMode) {
      void updateLiveServiceAdminState(provider.id, action === "featured" ? "feature" : "review").then((updatedProvider) => {
        queryClient.setQueryData<ServiceProvider[]>(queryKeys.services.providers, (previous = []) => (
          previous.map((item) => item.id === updatedProvider.id ? updatedProvider : item)
        ));
        queryClient.setQueryData(queryKeys.services.provider(updatedProvider.id), updatedProvider);
        void queryClient.invalidateQueries({ queryKey: queryKeys.services.providers });
        setActionNotice(`${updatedProvider.businessName} ${action} saved`);
      }).catch(() => {
        setLocalState((current) => {
          const next = { ...current };
          if (previousState) next[provider.id] = previousState;
          else delete next[provider.id];
          return next;
        });
        setActionNotice(`Could not save ${provider.businessName}`);
      }).finally(() => {
        setPendingActionKeys((previous) => {
          const next = new Set(previous);
          next.delete(actionKey);
          return next;
        });
      });
      return;
    }

    const visibleLocalProviders = localServicesQuery.data ?? [];
    const localProviders = await fetchLocalServiceProvidersForWrite().catch(() => visibleLocalProviders);
    if (localProviders.some((item) => item.id === provider.id)) {
      const nextProviders = localProviders.map((item) => item.id === provider.id ? applyProviderAdminState(item, action) : item);
      const nextVisibleProviders = visibleLocalProviders.map((item) => item.id === provider.id ? applyProviderAdminState(item, action) : item);
      queryClient.setQueryData<ServiceProvider[]>(queryKeys.services.localDrafts, nextVisibleProviders);
      void saveLocalServiceProviders(nextProviders).then(() => {
        setActionNotice(`${provider.businessName} ${action} saved`);
      }).catch(() => {
        queryClient.setQueryData<ServiceProvider[]>(queryKeys.services.localDrafts, visibleLocalProviders);
        setLocalState((current) => {
          const next = { ...current };
          if (previousState) next[provider.id] = previousState;
          else delete next[provider.id];
          return next;
        });
        setActionNotice(`Could not save ${provider.businessName}`);
      }).finally(() => {
        setPendingActionKeys((previous) => {
          const next = new Set(previous);
          next.delete(actionKey);
          return next;
        });
      });
      return;
    }

    void updateLocalServiceAdminState(provider.id, action).then((nextState) => {
      queryClient.setQueryData<LocalServiceAdminState>(queryKeys.services.localAdminState, nextState);
      setActionNotice(`${provider.businessName} ${action} saved`);
    }).catch(() => {
      setLocalState((current) => {
        const next = { ...current };
        if (previousState) next[provider.id] = previousState;
        else delete next[provider.id];
        return next;
      });
      setActionNotice(`Could not save ${provider.businessName}`);
    }).finally(() => {
      setPendingActionKeys((previous) => {
        const next = new Set(previous);
        next.delete(actionKey);
        return next;
      });
    });
  };

  const filters: { id: ServiceFilter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "featured", label: "Featured" },
    { id: "trending", label: "Trending" },
    { id: "verified", label: "Verified" },
    { id: "listing", label: "Listings" },
  ];

  if (!hasLoadedStoredAccess) return <AdminLockedView loading title="Checking admin access" subtitle="Loading saved access before opening service admin." />;
  if (!isAdmin) return <AdminLockedView title="Admin - Services" subtitle="Ask a super admin to unlock service listing tools." />;

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <View style={styles.brandRow}>
          <AppBrandBadge />
        </View>

        <View style={styles.statsRow}>
          <View style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.statValue, { color: colors.foreground }]}>{stats.providers}</Text>
            <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Providers</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.statValue, { color: colors.foreground }]}>{stats.featured}</Text>
            <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Featured</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.statValue, { color: colors.foreground }]}>{stats.listingPeriods}</Text>
            <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Listing periods</Text>
          </View>
        </View>

        <View style={styles.filterRow}>
          <Filter size={14} color={colors.mutedForeground} />
          {filters.map((item) => {
            const active = filter === item.id;
            return (
              <TouchableOpacity
                key={item.id}
                testID={`admin-services-filter-${item.id}`}
                accessibilityRole="radio"
                accessibilityLabel={`Filter admin services by ${item.label}`}
                accessibilityState={{ checked: active }}
                aria-checked={active}
                style={[styles.filterChip, { backgroundColor: active ? colors.primary : colors.card, borderColor: active ? colors.primary : colors.cardBorder }]}
                activeOpacity={0.7}
                onPress={() => {
                  triggerHaptic();
                  setFilter(item.id);
                }}
              >
                <Text style={[styles.filterChipText, { color: active ? colors.primaryButtonText : colors.foreground }]}>{item.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {actionNotice ? (
          <View style={[styles.noticeCard, { backgroundColor: colors.primary + "14", borderColor: colors.primary + "33" }]}>
            <Text style={[styles.noticeText, { color: colors.primary }]}>{actionNotice}</Text>
          </View>
        ) : null}

        {isLiveMode && liveServicesQuery.isLoading ? (
          <View style={[styles.noticeCard, { backgroundColor: colors.info + "12", borderColor: colors.info + "33" }]}>
            <Text style={[styles.noticeText, { color: colors.info }]}>Loading service providers...</Text>
          </View>
        ) : null}

        {isLiveMode && liveServicesQuery.isError ? (
          <View style={[styles.noticeCard, { backgroundColor: colors.destructive + "12", borderColor: colors.destructive + "33" }]}>
            <Text style={[styles.noticeText, { color: colors.destructive }]}>Could not load services.</Text>
          </View>
        ) : null}

        <View style={styles.list}>
          {filtered.length === 0 && !(isLiveMode && liveServicesQuery.isLoading) ? (
            <View style={[styles.emptyState, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <Sparkles size={24} color={colors.mutedForeground} />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{isLiveMode && liveServicesQuery.isError ? "Services unavailable" : "No services found"}</Text>
              <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>{isLiveMode && liveServicesQuery.isError ? "Connection unavailable. Try again in a moment." : "Try another admin filter or create a service profile first."}</Text>
            </View>
          ) : null}
          {filtered.map((provider) => {
            const listingLabel = formatListingPeriod(provider.listingPeriod);
            const listingStatusLabel = formatListingStatus(provider.listingStatus);
            const isPaymentPending = provider.listingStatus === "pending_payment";
            const isFeatured = providerIsFeatured(provider, effectiveLocalState);
            const isReviewed = providerIsReviewed(provider, effectiveLocalState);
            const isFeaturePending = pendingActionKeys.has(`${provider.id}:featured`);
            const isReviewPending = pendingActionKeys.has(`${provider.id}:reviewed`);
            return (
              <View key={provider.id} testID={`admin-service-${provider.id}`} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
                <Image source={{ uri: provider.coverImage }} style={[styles.cover, { backgroundColor: colors.secondary }]} />
                <View style={styles.cardBody}>
                  <View style={styles.titleRow}>
                    <Text style={[styles.title, { color: colors.foreground }]} numberOfLines={1}>{provider.businessName}</Text>
                    {provider.verified ? <BadgeCheck size={15} color={colors.info} /> : null}
                    {isFeatured ? <Crown size={15} color={colors.accent} /> : null}
                  </View>
                  <View style={styles.metaRow}>
                    <MapPin size={12} color={colors.mutedForeground} />
                    <Text style={[styles.metaText, { color: colors.mutedForeground }]}>{provider.location}</Text>
                    <Text style={[styles.metaDot, { color: colors.mutedForeground }]}>-</Text>
                    <Text style={[styles.metaText, { color: colors.mutedForeground }]}>{categoryLabel(provider.category)}</Text>
                  </View>
                  <Text style={[styles.bio, { color: colors.textSecondary }]} numberOfLines={2}>{provider.bio}</Text>
                  <View style={styles.pillRow}>
                    <View style={[styles.pill, { backgroundColor: colors.accent + "16" }]}>
                      <Star size={11} color={colors.accent} />
                      <Text style={[styles.pillText, { color: colors.accent }]}>{provider.rating.toFixed(1)} ({provider.reviews})</Text>
                    </View>
                    <View style={[styles.pill, { backgroundColor: hasListingPeriod(provider) ? colors.success + "16" : colors.warning + "16" }]}>
                      <Text style={[styles.pillText, { color: hasListingPeriod(provider) ? colors.success : colors.warning }]}>{listingLabel}</Text>
                    </View>
                    <View style={[styles.pill, { backgroundColor: isPaymentPending ? colors.warning + "16" : colors.info + "14" }]}>
                      <Text style={[styles.pillText, { color: isPaymentPending ? colors.warning : colors.info }]}>{listingStatusLabel}</Text>
                    </View>
                    {isFeatured ? (
                      <View style={[styles.pill, { backgroundColor: colors.primary + "14" }]}>
                        <Text style={[styles.pillText, { color: colors.primary }]}>featured</Text>
                      </View>
                    ) : null}
                    {isReviewed ? (
                      <View style={[styles.pill, { backgroundColor: colors.info + "14" }]}>
                        <Text style={[styles.pillText, { color: colors.info }]}>reviewed</Text>
                      </View>
                    ) : null}
                  </View>
                  <View style={styles.actionRow}>
                    <TouchableOpacity
                      testID={`admin-service-open-${provider.id}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${provider.businessName}`}
                      style={[styles.secondaryButton, { backgroundColor: colors.secondary }]}
                      activeOpacity={0.75}
                      onPress={() => router.push({ pathname: "/service-profile", params: { providerId: provider.id } } as never)}
                    >
                      <Eye size={14} color={colors.primary} />
                      <Text style={[styles.secondaryText, { color: colors.primary }]}>Open</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      testID={`admin-service-feature-${provider.id}`}
                      accessibilityRole="button"
                      accessibilityLabel={isFeatured ? `${provider.businessName} is featured` : `Feature ${provider.businessName}`}
                      style={[styles.secondaryButton, { backgroundColor: colors.secondary }, (isFeatured || isFeaturePending) && styles.disabledActionButton]}
                      activeOpacity={isFeatured || isFeaturePending ? 1 : 0.75}
                      disabled={isFeatured || isFeaturePending}
                      accessibilityState={{ disabled: isFeatured || isFeaturePending, busy: isFeaturePending }}
                      aria-disabled={isFeatured || isFeaturePending}
                      onPress={() => { void markProvider(provider, "featured"); }}
                    >
                      <Sparkles size={14} color={isFeatured || isFeaturePending ? colors.mutedForeground : colors.accent} />
                      <Text style={[styles.secondaryText, { color: isFeatured || isFeaturePending ? colors.mutedForeground : colors.accent }]}>{isFeaturePending ? "Saving..." : isFeatured ? "Featured" : "Feature"}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      testID={`admin-service-review-${provider.id}`}
                      accessibilityRole="button"
                      accessibilityLabel={isReviewed ? `${provider.businessName} is reviewed` : `Mark ${provider.businessName} reviewed`}
                      style={[styles.primaryButton, { backgroundColor: isReviewed || isReviewPending ? colors.secondary : colors.primary }, (isReviewed || isReviewPending) && styles.disabledActionButton]}
                      activeOpacity={isReviewed || isReviewPending ? 1 : 0.75}
                      disabled={isReviewed || isReviewPending}
                      accessibilityState={{ disabled: isReviewed || isReviewPending, busy: isReviewPending }}
                      aria-disabled={isReviewed || isReviewPending}
                      onPress={() => { void markProvider(provider, "reviewed"); }}
                    >
                      <MessageCircle size={14} color={isReviewed || isReviewPending ? colors.mutedForeground : colors.primaryButtonText} />
                      <Text style={[styles.primaryText, { color: isReviewed || isReviewPending ? colors.mutedForeground : colors.primaryButtonText }]}>{isReviewPending ? "Saving..." : isReviewed ? "Reviewed" : "Review"}</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            );
          })}
        </View>
      </ScrollView>
      <AppBottomNav active="profile" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, paddingBottom: 120, gap: 14 },
  brandRow: { alignItems: "center", marginBottom: -2 },
  statsRow: { flexDirection: "row", gap: 10 },
  statCard: { flex: 1, borderRadius: 18, borderWidth: 1, padding: 12 },
  statValue: { fontSize: 20, fontWeight: "900" as const },
  statLabel: { fontSize: 11, marginTop: 4, lineHeight: 14 },
  filterRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  filterChip: { minHeight: 36, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8, justifyContent: "center" },
  filterChipText: { fontSize: 12, fontWeight: "900" as const },
  noticeCard: { borderRadius: 16, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10 },
  noticeText: { fontSize: 12, fontWeight: "900" as const },
  list: { gap: 12 },
  emptyState: { borderRadius: 20, borderWidth: 1, padding: 18, alignItems: "center", gap: 7 },
  emptyTitle: { fontSize: 16, fontWeight: "900" as const },
  emptyText: { fontSize: 12, lineHeight: 17, textAlign: "center" as const },
  card: { borderRadius: 22, borderWidth: 1, overflow: "hidden" },
  cover: { width: "100%", height: 138 },
  cardBody: { padding: 13, gap: 9 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  title: { flex: 1, fontSize: 16, fontWeight: "900" as const },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  metaText: { fontSize: 12, fontWeight: "700" as const },
  metaDot: { fontSize: 12 },
  bio: { fontSize: 13, lineHeight: 18 },
  pillRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  pill: { minHeight: 26, borderRadius: 13, paddingHorizontal: 9, flexDirection: "row", alignItems: "center", gap: 4 },
  pillText: { fontSize: 11, fontWeight: "900" as const },
  actionRow: { flexDirection: "row", gap: 8, marginTop: 2 },
  secondaryButton: { flex: 1, minHeight: 38, borderRadius: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 },
  primaryButton: { flex: 1, minHeight: 38, borderRadius: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 },
  disabledActionButton: { opacity: 0.72 },
  secondaryText: { fontSize: 12, fontWeight: "900" as const },
  primaryText: { fontSize: 12, fontWeight: "900" as const },
});
