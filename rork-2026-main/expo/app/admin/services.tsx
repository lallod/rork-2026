import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View, Image, Platform } from "react-native";
import * as Haptics from "expo-haptics";
import { useQuery } from "@tanstack/react-query";
import { BadgeCheck, Crown, Eye, Filter, MapPin, MessageCircle, Sparkles, Star } from "lucide-react-native";
import { router } from "expo-router";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import AdminLockedView from "@/components/AdminLockedView";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import { fetchLiveServiceProviders } from "@/lib/api/services";
import { queryKeys } from "@/lib/api/queryKeys";
import { fetchLocalServiceProviders } from "@/lib/services/localServices";
import { serviceCategories, serviceProviders, type ServiceProvider } from "@/mocks/services";

type ServiceFilter = "all" | "featured" | "trending" | "verified" | "paid";
type LocalServiceState = Record<string, "featured" | "reviewed">;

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

function isPaidListing(provider: ServiceProvider) {
  return Boolean(provider.listingPeriod);
}

function formatListingPeriod(period: ServiceProvider["listingPeriod"]) {
  if (period === "day") return "Daily listing";
  if (period === "week") return "Weekly listing";
  if (period === "month") return "Monthly listing";
  if (period === "year") return "Yearly listing";
  return "No paid listing";
}

export default function AdminServicesScreen() {
  const { colors } = useTheme();
  const { isAdmin, dataSourceMode, hasLoadedStoredAccess } = useAppAccess();
  const [filter, setFilter] = useState<ServiceFilter>("all");
  const [localState, setLocalState] = useState<LocalServiceState>({});
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const isLiveMode = dataSourceMode === "live";

  const liveServicesQuery = useQuery({
    queryKey: queryKeys.services.providers,
    queryFn: fetchLiveServiceProviders,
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

  const providers = useMemo(() => {
    if (isLiveMode) return liveServicesQuery.data ?? [];
    return uniqueProviders([...(localServicesQuery.data ?? []), ...serviceProviders]);
  }, [isLiveMode, liveServicesQuery.data, localServicesQuery.data]);

  const filtered = useMemo(() => providers.filter((provider) => {
    if (filter === "featured") return provider.featured || localState[provider.id] === "featured";
    if (filter === "trending") return provider.trending;
    if (filter === "verified") return provider.verified;
    if (filter === "paid") return isPaidListing(provider);
    return true;
  }), [filter, localState, providers]);

  const stats = useMemo(() => ({
    providers: providers.length,
    featured: providers.filter((provider) => provider.featured || localState[provider.id] === "featured").length,
    paid: providers.filter(isPaidListing).length,
  }), [localState, providers]);

  const triggerHaptic = () => {
    if (Platform.OS !== "web") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const markProvider = (provider: ServiceProvider, action: "featured" | "reviewed") => {
    triggerHaptic();
    setLocalState((current) => ({ ...current, [provider.id]: action }));
    setActionNotice(`${provider.businessName} marked ${action} in admin review`);
  };

  const filters: { id: ServiceFilter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "featured", label: "Featured" },
    { id: "trending", label: "Trending" },
    { id: "verified", label: "Verified" },
    { id: "paid", label: "Paid" },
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
            <Text style={[styles.statValue, { color: colors.foreground }]}>{stats.paid}</Text>
            <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Paid listings</Text>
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
            <Text style={[styles.noticeText, { color: colors.info }]}>Loading live service providers...</Text>
          </View>
        ) : null}

        {isLiveMode && liveServicesQuery.isError ? (
          <View style={[styles.noticeCard, { backgroundColor: colors.destructive + "12", borderColor: colors.destructive + "33" }]}>
            <Text style={[styles.noticeText, { color: colors.destructive }]}>Could not load live services.</Text>
          </View>
        ) : null}

        <View style={styles.list}>
          {filtered.map((provider) => {
            const reviewState = localState[provider.id];
            const listingLabel = formatListingPeriod(provider.listingPeriod);
            return (
              <View key={provider.id} testID={`admin-service-${provider.id}`} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
                <Image source={{ uri: provider.coverImage }} style={[styles.cover, { backgroundColor: colors.secondary }]} />
                <View style={styles.cardBody}>
                  <View style={styles.titleRow}>
                    <Text style={[styles.title, { color: colors.foreground }]} numberOfLines={1}>{provider.businessName}</Text>
                    {provider.verified ? <BadgeCheck size={15} color={colors.info} /> : null}
                    {provider.featured || reviewState === "featured" ? <Crown size={15} color={colors.accent} /> : null}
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
                    <View style={[styles.pill, { backgroundColor: isPaidListing(provider) ? colors.success + "16" : colors.warning + "16" }]}>
                      <Text style={[styles.pillText, { color: isPaidListing(provider) ? colors.success : colors.warning }]}>{listingLabel}</Text>
                    </View>
                    {reviewState ? (
                      <View style={[styles.pill, { backgroundColor: colors.primary + "14" }]}>
                        <Text style={[styles.pillText, { color: colors.primary }]}>{reviewState}</Text>
                      </View>
                    ) : null}
                  </View>
                  <View style={styles.actionRow}>
                    <TouchableOpacity
                      testID={`admin-service-open-${provider.id}`}
                      style={[styles.secondaryButton, { backgroundColor: colors.secondary }]}
                      activeOpacity={0.75}
                      onPress={() => router.push({ pathname: "/service-profile", params: { providerId: provider.id } } as never)}
                    >
                      <Eye size={14} color={colors.primary} />
                      <Text style={[styles.secondaryText, { color: colors.primary }]}>Open</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      testID={`admin-service-feature-${provider.id}`}
                      style={[styles.secondaryButton, { backgroundColor: colors.secondary }]}
                      activeOpacity={0.75}
                      onPress={() => markProvider(provider, "featured")}
                    >
                      <Sparkles size={14} color={colors.accent} />
                      <Text style={[styles.secondaryText, { color: colors.accent }]}>Feature</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      testID={`admin-service-review-${provider.id}`}
                      style={[styles.primaryButton, { backgroundColor: colors.primary }]}
                      activeOpacity={0.75}
                      onPress={() => markProvider(provider, "reviewed")}
                    >
                      <MessageCircle size={14} color={colors.primaryButtonText} />
                      <Text style={[styles.primaryText, { color: colors.primaryButtonText }]}>Review</Text>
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
  filterChip: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8 },
  filterChipText: { fontSize: 12, fontWeight: "900" as const },
  noticeCard: { borderRadius: 16, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10 },
  noticeText: { fontSize: 12, fontWeight: "900" as const },
  list: { gap: 12 },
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
  secondaryText: { fontSize: 12, fontWeight: "900" as const },
  primaryText: { fontSize: 12, fontWeight: "900" as const },
});
