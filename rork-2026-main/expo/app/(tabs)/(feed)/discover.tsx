import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, FlatList, Platform, type GestureResponderEvent } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { BlurView } from "expo-blur";
import { Search, X, Newspaper, Sparkles, MapPin, Star, PlusCircle, Clock, MessageCircle, Send, ChevronRight } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { serviceCategories, serviceProviders, ServiceCategoryId, ServiceProvider } from "@/mocks/services";
import AppBrandBadge from "@/components/AppBrandBadge";
import AppBottomNav from "@/components/AppBottomNav";
import { fetchLiveServiceProviders } from "@/lib/api/services";
import { queryKeys } from "@/lib/api/queryKeys";
import { openChat } from "@/lib/routing/chat";
import { getFirstShareTarget } from "@/lib/routing/shareTarget";
import { isSameLiveUserId, toLiveUserId } from "@/lib/api/userIds";
import { firstParam } from "@/lib/routing/params";
import { LONG_LIST_PERFORMANCE_PROPS } from "@/lib/ui/listPerformance";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { fetchLocalServiceProviders } from "@/lib/services/localServices";
import { fetchLocalServiceAdminState } from "@/lib/services/localServiceAdminState";
import { applyLocalServiceAdminStateToProviders } from "@/lib/services/publicServiceAdminState";
import { filterPublicServiceProviders } from "@/lib/services/publicServiceVisibility";
import { fetchLiveUserPreferences, type LiveUserPreference } from "@/lib/api/settings";
import { fetchLocalUserPreferences } from "@/lib/settings/localPreferences";

const CATEGORY_IMAGES: Record<ServiceCategoryId, string> = {
  all: "https://images.unsplash.com/photo-1515377905703-c4788e51af15?w=300&h=220&fit=crop",
  date_ideas: "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=300&h=220&fit=crop",
  beauty_selfcare: "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=300&h=220&fit=crop",
  photographers: "https://images.unsplash.com/photo-1519741497674-611481863552?w=300&h=220&fit=crop",
  wedding: "https://images.unsplash.com/photo-1511285560929-80b456fea0bc?w=300&h=220&fit=crop",
  events: "https://images.unsplash.com/photo-1511795409834-ef04bbd61622?w=300&h=220&fit=crop",
  online: "https://images.unsplash.com/photo-1552664730-d307ca884978?w=300&h=220&fit=crop",
  coaching: "https://images.unsplash.com/photo-1543269865-cbf427effbad?w=300&h=220&fit=crop",
  hair: "https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=300&h=220&fit=crop",
  brows: "https://images.unsplash.com/photo-1598440947619-2c35fc9aa908?w=300&h=220&fit=crop",
  lashes: "https://images.unsplash.com/photo-1487412947147-5cebf100ffc2?w=300&h=220&fit=crop",
  nails: "https://images.unsplash.com/photo-1604654894610-df63bc536371?w=300&h=220&fit=crop",
  barber: "https://images.unsplash.com/photo-1503951914875-452162b0f3f1?w=300&h=220&fit=crop",
  feet: "https://images.unsplash.com/photo-1519014816548-bf5fe059798b?w=300&h=220&fit=crop",
  face: "https://images.unsplash.com/photo-1515377905703-c4788e51af15?w=300&h=220&fit=crop",
  wellness: "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=300&h=220&fit=crop",
  makeup: "https://images.unsplash.com/photo-1487412947147-5cebf100ffc2?w=300&h=220&fit=crop",
  hair_removal: "https://images.unsplash.com/photo-1522337660859-02fbefca4702?w=300&h=220&fit=crop",
  massage: "https://images.unsplash.com/photo-1544161515-4ab6ce6db874?w=300&h=220&fit=crop",
  aesthetic: "https://images.unsplash.com/photo-1598300188904-6287d52746ad?w=300&h=220&fit=crop",
};

function chunkCategories(categories: typeof serviceCategories) {
  const columns: (typeof serviceCategories)[] = [];
  for (let i = 0; i < categories.length; i += 2) {
    columns.push(categories.slice(i, i + 2));
  }
  return columns;
}

function useFirstShareMatch() {
  const { currentUser, profiles } = useAppData();
  const { dataSourceMode } = useAppAccess();
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = toLiveUserId(currentUser.id);
  const preferencesQuery = useQuery<LiveUserPreference>({
    queryKey: queryKeys.settings.preferences(liveCurrentUserId, dataSourceMode),
    queryFn: () => isLiveMode ? fetchLiveUserPreferences(liveCurrentUserId) : fetchLocalUserPreferences(liveCurrentUserId),
    staleTime: 10_000,
  });
  const excludedShareProfileIds = useMemo(
    () => [...(preferencesQuery.data?.hiddenProfileIds ?? []), ...(preferencesQuery.data?.blockedProfileIds ?? [])],
    [preferencesQuery.data?.blockedProfileIds, preferencesQuery.data?.hiddenProfileIds]
  );
  return useMemo(
    () => getFirstShareTarget(currentUser, profiles, excludedShareProfileIds),
    [currentUser, excludedShareProfileIds, profiles]
  );
}

type FirstShareMatch = ReturnType<typeof useFirstShareMatch>;

function formatRatingValue(rating: number) {
  return rating.toFixed(1).replace(/\.0$/, "");
}

function formatServiceRating(rating: number, reviews: number) {
  return reviews > 0 ? `${formatRatingValue(rating)} (${reviews})` : "New";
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

function HeaderContent() {
  const { colors } = useTheme();
  return (
    <>
      <View style={styles.headerLeft}>
        <AppBrandBadge />
      </View>
      <View style={styles.headerCenter}>
        <View style={[styles.feedTabsWrap, { backgroundColor: colors.secondary }]}>
          <TouchableOpacity testID="services-feed-tab" accessibilityRole="button" accessibilityLabel="Open feed" style={styles.feedTab} activeOpacity={0.7} onPress={() => router.push("/")}>
            <Newspaper size={13} color={colors.mutedForeground} />
            <Text style={[styles.feedTabText, { color: colors.mutedForeground }]}>Feed</Text>
          </TouchableOpacity>
          <TouchableOpacity testID="services-services-tab" accessibilityRole="button" accessibilityLabel="Open services" style={[styles.feedTabActive, { backgroundColor: colors.primary }]} activeOpacity={0.7} onPress={() => router.replace("/services")}>
            <Sparkles size={13} color={colors.primaryButtonText} />
            <Text style={[styles.feedTabTextActive, { color: colors.primaryButtonText }]}>Services</Text>
          </TouchableOpacity>
        </View>
      </View>
      <View style={styles.headerSpacer} />
    </>
  );
}

function ProviderCard({ item, compact = false, onTagPress, shareTarget }: { item: ServiceProvider; compact?: boolean; onTagPress?: (tag: string) => void; shareTarget?: FirstShareMatch }) {
  const { colors } = useTheme();
  const { currentUser, isCurrentUserLoading } = useAppData();
  const { dataSourceMode } = useAppAccess();
  const providerMessageUserId = item.ownerId ?? item.id;
  const liveCurrentUserId = dataSourceMode === "live" && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const isOwnProvider = Boolean(item.ownerId && liveCurrentUserId && isSameLiveUserId(item.ownerId, liveCurrentUserId));
  const canContactProvider = Boolean(providerMessageUserId) && !isOwnProvider;
  const openProviderMessage = (event?: GestureResponderEvent) => {
    event?.stopPropagation();
    if (!canContactProvider) return;
    openChat({ userId: providerMessageUserId, userName: item.businessName, providerId: item.id });
  };
  const shareProvider = (event?: GestureResponderEvent) => {
    event?.stopPropagation();
    if (!shareTarget) return;
    openChat({
      userId: shareTarget.id,
      userName: shareTarget.name,
      sharedServiceId: item.id,
      sharedServiceName: item.businessName,
      sharedServiceImage: item.coverImage,
      draftMessage: `Want to try ${item.businessName} together?`,
    });
  };

  const openProviderProfile = () => {
    router.push({ pathname: "/service-profile", params: { providerId: item.id } });
  };

  return (
    <View
      testID={`service-provider-card-${item.id}`}
      style={[compact ? styles.compactProviderCard : styles.providerCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}
    >
      <TouchableOpacity
        testID={`service-provider-open-${item.id}`}
        accessibilityRole="button"
        accessibilityLabel={`Open service profile for ${item.businessName}`}
        activeOpacity={0.84}
        onPress={openProviderProfile}
      >
        <Image source={{ uri: item.coverImage }} style={[compact ? styles.compactCover : styles.providerCover, { backgroundColor: colors.secondary }]} contentFit="cover" transition={Platform.OS === "web" ? 0 : 200} />
        {item.featured && (
          <View style={[styles.featuredBadge, { backgroundColor: colors.primary }]}>
            <Sparkles size={10} color={colors.primaryButtonText} />
            <Text style={[styles.featuredText, { color: colors.primaryButtonText }]}>Featured</Text>
          </View>
        )}
        <View style={[styles.providerBody, styles.providerOpenBody]}>
          <View style={styles.providerTopRow}>
            <Image source={{ uri: item.profileImage }} style={[styles.providerLogo, { backgroundColor: colors.secondary, borderColor: colors.card }]} contentFit="cover" />
            <View style={styles.providerTitleWrap}>
              <Text style={[styles.providerName, { color: colors.foreground }]} numberOfLines={1}>{item.businessName}</Text>
              <Text style={[styles.providerCategory, { color: colors.mutedForeground }]} numberOfLines={1}>{item.subcategories.slice(0, 2).join(" / ")}</Text>
            </View>
            {item.verified && <Sparkles size={15} color={colors.info} />}
          </View>
          <View style={styles.metaRow}>
            <MapPin size={12} color={colors.accent} />
            <Text style={[styles.metaText, { color: colors.textSecondary }]}>{item.location}</Text>
            <View style={[styles.metaDot, { backgroundColor: colors.border }]} />
            <Star size={12} color={item.reviews > 0 ? colors.warning : colors.mutedForeground} fill={item.reviews > 0 ? colors.warning : "transparent"} />
            <Text style={[styles.metaText, { color: colors.textSecondary }]}>{formatServiceRating(item.rating, item.reviews)}</Text>
          </View>
        </View>
      </TouchableOpacity>
      <View style={[styles.providerBody, styles.providerInteractiveBody]}>
        <View style={styles.tagRow}>
          {item.tags.slice(0, compact ? 2 : 3).map((tag) => (
            onTagPress ? (
              <TouchableOpacity
                key={tag}
                testID={`service-provider-tag-${item.id}-${normalizeTestIdValue(tag)}`}
                accessibilityRole="button"
                accessibilityLabel={`Filter ${item.businessName} services by ${tag}`}
                style={[styles.tagChip, { backgroundColor: colors.accent + "12" }]}
                activeOpacity={0.75}
                onPress={(event) => {
                  event.stopPropagation();
                  onTagPress(tag);
                }}
              >
                <Text style={[styles.tagText, { color: colors.accent }]}>{tag}</Text>
              </TouchableOpacity>
            ) : (
              <View
                key={tag}
                testID={`service-provider-tag-${item.id}-${normalizeTestIdValue(tag)}`}
                accessibilityLabel={`${item.businessName} service tag ${tag}`}
                style={[styles.tagChip, { backgroundColor: colors.accent + "12" }]}
              >
                <Text style={[styles.tagText, { color: colors.accent }]}>{tag}</Text>
              </View>
            )
          ))}
        </View>
        {!compact && (
          <View style={styles.providerFooter}>
            <View style={styles.priceBlock}>
              <Text style={[styles.priceText, { color: colors.foreground }]}>{item.priceIndication}</Text>
              <Text style={[styles.listingText, { color: colors.mutedForeground }]}>{formatListingPeriod(item.listingPeriod)}</Text>
              <Text style={[styles.listingText, { color: item.listingStatus === "pending_payment" ? colors.warning : colors.mutedForeground }]}>{formatListingStatus(item.listingStatus)}</Text>
            </View>
            <View style={styles.footerActions}>
              <TouchableOpacity testID={`service-provider-share-${item.id}`} accessibilityRole="button" accessibilityLabel={`Share ${item.businessName} with match`} accessibilityState={{ disabled: !shareTarget }} aria-disabled={!shareTarget} style={[styles.shareBtn, { backgroundColor: colors.secondary }, !shareTarget && styles.disabledAction]} activeOpacity={0.75} disabled={!shareTarget} onPress={shareProvider}>
                <Send size={14} color={colors.primary} />
              </TouchableOpacity>
              <TouchableOpacity testID={`service-provider-message-${item.id}`} accessibilityRole="button" accessibilityLabel={isOwnProvider ? "This is your service listing" : `Message ${item.businessName}`} accessibilityState={{ disabled: !canContactProvider }} aria-disabled={!canContactProvider} style={[styles.messageBtn, { backgroundColor: canContactProvider ? colors.primary : colors.border }, !canContactProvider && styles.disabledAction]} activeOpacity={0.75} disabled={!canContactProvider} onPress={openProviderMessage}>
                <MessageCircle size={14} color={colors.primaryButtonText} />
                <Text style={[styles.messageText, { color: colors.primaryButtonText }]}>{isOwnProvider ? "Yours" : "Message"}</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>
    </View>
  );
}

function normalizeFilterValue(value: string) {
  return value.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function normalizeTestIdValue(value: string) {
  return value.trim().toLowerCase().replace(/^#+/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "tag";
}

const FILTER_EQUIVALENTS: Partial<Record<string, string[]>> = {
  aesthetic: ["aesthetic_beauty"],
  aesthetic_beauty: ["aesthetic"],
  face: ["facial", "facial_cleanse", "skin_care", "skin_glow", "cleanse", "glow_treatment"],
  facial: ["face", "facial_cleanse"],
  cleanse: ["facial_cleanse"],
  dinner_spots: ["romantic_cafes", "activity_dates", "weekend_ideas"],
  glow_treatment: ["skin_glow"],
  photographer: ["photographers", "photography"],
  photographers: ["photographer", "photography"],
  photography: ["photographer", "photographers"],
};

const AGGREGATE_CATEGORY_IDS = new Set<ServiceCategoryId>(["beauty_selfcare", "wedding", "events", "online"]);
const SERVICES_PAGE_SIZE = 20;

function isAggregateCategory(categoryId: ServiceCategoryId) {
  return AGGREGATE_CATEGORY_IDS.has(categoryId);
}

function expandFilterValue(value: string) {
  const normalizedValue = normalizeFilterValue(value);
  return [normalizedValue, ...(FILTER_EQUIVALENTS[normalizedValue] ?? [])];
}

function hasCompatibleFilterValue(values: string[], target: string) {
  const targetValues = new Set(expandFilterValue(target));
  return values.some((value) => {
    const valueKeys = expandFilterValue(value);
    return valueKeys.some((key) => targetValues.has(key));
  });
}

function normalizeHashtagQuery(value: string) {
  return normalizeSearchText(value).replace(/^#+/, "");
}

function normalizeSearchText(value: unknown) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

type ServiceSearchToken = {
  isHashtag: boolean;
  raw: string;
  value: string;
};

function getServiceSearchTokens(query: string): ServiceSearchToken[] {
  return query
    .trim()
    .split(/\s+/)
    .map((rawToken) => {
      const raw = rawToken.trim();
      const value = normalizeHashtagQuery(raw);
      return { isHashtag: raw.startsWith("#"), raw, value };
    })
    .filter((token) => Boolean(token.value));
}

function searchValueIncludes(value: unknown, query: string) {
  return normalizeSearchText(value).replace(/^#+/, "").includes(query);
}

function hasExactProviderTag(provider: ServiceProvider, query: string) {
  const normalizedQuery = normalizeHashtagQuery(query);
  return (provider.tags ?? []).some((tag) => normalizeHashtagQuery(tag) === normalizedQuery);
}

function providerMatchesSearchToken(provider: ServiceProvider, token: ServiceSearchToken) {
  if (token.isHashtag) {
    return hasExactProviderTag(provider, token.value);
  }

  const providerSubcategoryValues = provider.subcategories ?? [];
  return searchValueIncludes(provider.businessName, token.value)
    || normalizeSearchText(provider.category).replace(/_/g, " ").includes(token.value)
    || searchValueIncludes(provider.location, token.value)
    || searchValueIncludes(provider.bio, token.value)
    || providerSubcategoryValues.some((sub) => searchValueIncludes(sub, token.value))
    || (provider.servicesOffered ?? []).some((service) => searchValueIncludes(service.name, token.value))
    || (provider.tags ?? []).some((tag) => searchValueIncludes(tag, token.value));
}

function getCategoryParam(value?: string): ServiceCategoryId {
  const normalizedValue = normalizeFilterValue(value ?? "all");
  return serviceCategories.some((category) => category.id === normalizedValue)
    ? normalizedValue as ServiceCategoryId
    : "all";
}

function buildDiscoverQuery(params: { query?: string; category: ServiceCategoryId; subcategory?: string | null }) {
  const queryParams = new URLSearchParams();
  if (params.query) queryParams.set("query", params.query);
  if (params.category !== "all") queryParams.set("category", params.category);
  if (params.subcategory) queryParams.set("subcategory", params.subcategory);
  return queryParams.toString();
}

function syncWebDiscoverUrl(params: { query?: string; category: ServiceCategoryId; subcategory?: string | null }) {
  if (Platform.OS !== "web" || typeof window === "undefined" || typeof window.history?.replaceState !== "function") {
    return;
  }

  const query = buildDiscoverQuery(params);
  const basePath = window.location.pathname === "/discover" ? "/discover" : "/services";
  const href = query ? `${basePath}?${query}` : basePath;
  if ((window.location.pathname === "/discover" || window.location.pathname === "/services") && `${window.location.pathname}${window.location.search}` !== href) {
    window.history.replaceState(window.history.state, "", href);
  }
}

function CategoryButton({ category, selected, onPress }: { category: typeof serviceCategories[number]; selected: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const Icon = category.icon;
  return (
    <TouchableOpacity testID={`service-category-${category.id}`} accessibilityRole="radio" accessibilityLabel={`Filter services by ${category.label}`} accessibilityState={{ checked: selected }} aria-checked={selected} style={[styles.visualCategoryCard, selected && { borderColor: colors.primary }]} activeOpacity={0.78} onPress={onPress}>
      <Image source={{ uri: CATEGORY_IMAGES[category.id] }} style={styles.visualCategoryImage} contentFit="cover" transition={Platform.OS === "web" ? 0 : 180} />
      <View style={[styles.visualCategoryOverlay, selected && { backgroundColor: "rgba(93,35,101,0.34)" }]} />
      <View style={[styles.visualCategoryIcon, { backgroundColor: selected ? colors.primary : colors.card }]}>
        <Icon size={14} color={selected ? colors.primaryButtonText : colors.primary} />
      </View>
      <Text style={styles.visualCategoryText} numberOfLines={2}>{category.label}</Text>
    </TouchableOpacity>
  );
}

export default function DiscoverScreen({ showBottomNav = false }: { showBottomNav?: boolean }) {
  const params = useLocalSearchParams<{ query?: string | string[]; category?: string | string[]; subcategory?: string | string[] }>();
  const initialQuery = firstParam(params.query) ?? "";
  const initialCategory = getCategoryParam(firstParam(params.category));
  const initialSubcategory = firstParam(params.subcategory) ?? null;
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [activeCategory, setActiveCategory] = useState<ServiceCategoryId>(initialCategory);
  const [activeSubcategory, setActiveSubcategory] = useState<string | null>(initialSubcategory);
  const listRef = useRef<FlatList<ServiceProvider>>(null);
  const hasMountedListRef = useRef(false);
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { currentUser, profiles, isCurrentUserLoading } = useAppData();
  const { dataSourceMode } = useAppAccess();
  const usingLiveProviders = dataSourceMode === "live";
  const liveCurrentUserId = usingLiveProviders && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const shareTarget = useFirstShareMatch();
  const [providers, setProviders] = useState<ServiceProvider[]>([]);
  const [isLoadingMoreProviders, setIsLoadingMoreProviders] = useState(false);
  const [hasMoreLiveProviders, setHasMoreLiveProviders] = useState(true);
  const liveProviderParams = useMemo(() => {
    const trimmedQuery = searchQuery.trim();
    const searchTokens = getServiceSearchTokens(trimmedQuery);
    const hashtagToken = searchTokens.find((token) => token.isHashtag);
    const textQuery = searchTokens
      .filter((token) => !token.isHashtag)
      .map((token) => token.value)
      .join(" ");
    return {
      category: activeCategory === "all" ? undefined : activeCategory,
      subcategory: activeSubcategory ?? undefined,
      query: textQuery || undefined,
      tag: hashtagToken?.value,
      limit: SERVICES_PAGE_SIZE,
      offset: 0,
    };
  }, [activeCategory, activeSubcategory, searchQuery]);
  const liveProviderFiltersKey = JSON.stringify(liveProviderParams);
  const localDraftProvidersQuery = useQuery<ServiceProvider[]>({
    queryKey: queryKeys.services.localDrafts,
    queryFn: fetchLocalServiceProviders,
    enabled: !usingLiveProviders,
    initialData: [],
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const liveProvidersQuery = useQuery({
    queryKey: queryKeys.services.providersFiltered(liveProviderFiltersKey),
    queryFn: () => fetchLiveServiceProviders(liveProviderParams),
    enabled: usingLiveProviders && !isCurrentUserLoading && Boolean(liveCurrentUserId),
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

  useEffect(() => {
    setSearchQuery(initialQuery);
    setActiveCategory(initialCategory);
    setActiveSubcategory(initialSubcategory);
  }, [initialCategory, initialQuery, initialSubcategory]);

  useEffect(() => {
    if (!hasMountedListRef.current) {
      hasMountedListRef.current = true;
      return;
    }

    const timer = setTimeout(() => {
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
    }, 50);

    return () => clearTimeout(timer);
  }, [activeCategory, activeSubcategory, searchQuery]);

  useEffect(() => {
    syncWebDiscoverUrl({ query: searchQuery.trim(), category: activeCategory, subcategory: activeSubcategory });
    const timer = Platform.OS === "web" && typeof window !== "undefined"
      ? window.setTimeout(() => syncWebDiscoverUrl({ query: searchQuery.trim(), category: activeCategory, subcategory: activeSubcategory }), 120)
      : undefined;
    return () => {
      if (timer && typeof window !== "undefined") {
        window.clearTimeout(timer);
      }
    };
  }, [activeCategory, activeSubcategory, searchQuery]);

  const applyTagFilter = useCallback((tag: string) => {
    const normalizedTag = tag.trim().replace(/^#+/, "");
    setSearchQuery(normalizedTag ? `#${normalizedTag}` : "");
    setActiveCategory("all");
    setActiveSubcategory(null);
  }, []);

  useEffect(() => {
    const localProviders = applyLocalServiceAdminStateToProviders(
      [...(localDraftProvidersQuery.data ?? []), ...serviceProviders],
      localServiceAdminStateQuery.data,
    );
    if (usingLiveProviders) {
      const firstPage = liveProvidersQuery.data ?? [];
      setProviders(firstPage);
      setHasMoreLiveProviders(firstPage.length >= SERVICES_PAGE_SIZE);
      return;
    }

    setHasMoreLiveProviders(false);
    setProviders(filterPublicServiceProviders(localProviders, profiles, currentUser.id));
  }, [currentUser.id, liveProvidersQuery.data, localDraftProvidersQuery.data, localServiceAdminStateQuery.data, profiles, usingLiveProviders]);

  const loadMoreLiveProviders = useCallback(() => {
    if (!usingLiveProviders || isLoadingMoreProviders || !hasMoreLiveProviders || liveProvidersQuery.isFetching || liveProvidersQuery.isError || !liveCurrentUserId) {
      return;
    }

    setIsLoadingMoreProviders(true);
    fetchLiveServiceProviders({ ...liveProviderParams, offset: providers.length })
      .then((nextProviders) => {
        setProviders((currentProviders) => {
          const existingIds = new Set(currentProviders.map((provider) => provider.id));
          const uniqueProviders = nextProviders.filter((provider) => !existingIds.has(provider.id));
          return [...currentProviders, ...uniqueProviders];
        });
        setHasMoreLiveProviders(nextProviders.length >= SERVICES_PAGE_SIZE);
      })
      .catch(() => undefined)
      .finally(() => setIsLoadingMoreProviders(false));
  }, [hasMoreLiveProviders, isLoadingMoreProviders, liveCurrentUserId, liveProviderParams, liveProvidersQuery.isError, liveProvidersQuery.isFetching, providers.length, usingLiveProviders]);

  const selectedCategory = useMemo(() => serviceCategories.find((category) => category.id === activeCategory) ?? serviceCategories[0], [activeCategory]);
  const hasActiveFilters = activeCategory !== "all" || Boolean(activeSubcategory);

  const personalizedCategories = useMemo(() => {
    const genderAudience = currentUser.gender === "male" ? "men" : currentUser.gender === "female" ? "women" : "all";
    const interestText = currentUser.interests.join(" ").toLowerCase();
    return serviceCategories
      .filter((category) => category.id !== "all")
      .sort((a, b) => {
        const aGender = a.audience === genderAudience ? 2 : a.audience === "all" ? 1 : 0;
        const bGender = b.audience === genderAudience ? 2 : b.audience === "all" ? 1 : 0;
        const aInterest = interestText.includes(a.label.toLowerCase().split(" ")[0]) ? 1 : 0;
        const bInterest = interestText.includes(b.label.toLowerCase().split(" ")[0]) ? 1 : 0;
        return bGender + bInterest - (aGender + aInterest);
      });
  }, [currentUser.gender, currentUser.interests]);

  const orderedProviders = useMemo(() => {
    const genderAudience = currentUser.gender === "male" ? "men" : currentUser.gender === "female" ? "women" : "all";
    const interestText = currentUser.interests.join(" ").toLowerCase();
    return [...providers].sort((a, b) => {
      const aScore = (a.audience === genderAudience ? 3 : a.audience === "all" ? 1 : 0) + ((a.tags ?? []).some((tag) => interestText.includes(normalizeSearchText(tag).replace(/^#+/, ""))) ? 2 : 0) + (a.featured ? 1 : 0);
      const bScore = (b.audience === genderAudience ? 3 : b.audience === "all" ? 1 : 0) + ((b.tags ?? []).some((tag) => interestText.includes(normalizeSearchText(tag).replace(/^#+/, ""))) ? 2 : 0) + (b.featured ? 1 : 0);
      return bScore - aScore;
    });
  }, [currentUser.gender, currentUser.interests, providers]);

  const filteredProviders = useMemo(() => {
    const trimmedQuery = searchQuery.trim();
    const searchTokens = getServiceSearchTokens(trimmedQuery);
    const normalizedSubcategory = activeSubcategory ? normalizeFilterValue(activeSubcategory) : null;
    const categoryFilterValues = selectedCategory.subcategories;
    const allowProviderCategoryAliasMatch = isAggregateCategory(activeCategory);
    return orderedProviders.filter((provider) => {
      const providerCategoryValues = [provider.category].filter(Boolean);
      const providerSubcategoryValues = provider.subcategories ?? [];
      const providerFilterValues = [...providerCategoryValues, ...providerSubcategoryValues];
      const matchesDirectCategory = provider.category === activeCategory || hasCompatibleFilterValue(providerCategoryValues, activeCategory);
      const matchesAggregateCategory = allowProviderCategoryAliasMatch
        && categoryFilterValues.some((categoryValue) => hasCompatibleFilterValue(providerFilterValues, categoryValue));
      const matchesCategory = activeCategory === "all"
        || matchesDirectCategory
        || matchesAggregateCategory;
      const matchesSubcategory = !normalizedSubcategory || hasCompatibleFilterValue(providerFilterValues, activeSubcategory ?? "");
      const matchesQuery = searchTokens.length === 0 || searchTokens.every((token) => providerMatchesSearchToken(provider, token));
      return matchesCategory && matchesSubcategory && matchesQuery;
    });
  }, [activeCategory, activeSubcategory, orderedProviders, searchQuery, selectedCategory]);

  const hasSearch = Boolean(searchQuery.trim());
  const visibleProviders = hasActiveFilters || hasSearch ? filteredProviders : orderedProviders;
  const resultTitle = hasActiveFilters ? `${selectedCategory.label} providers` : hasSearch ? "Matching providers" : "Recommended services";
  const categoryColumns = useMemo(() => chunkCategories([serviceCategories[0], ...personalizedCategories]), [personalizedCategories]);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      {Platform.OS === "web" ? (
        <View style={[styles.customHeader, { paddingTop: insets.top + 4, backgroundColor: colors.glass }]}>
          <HeaderContent />
        </View>
      ) : (
        <BlurView tint={colors.blurTint} intensity={60} style={[styles.customHeader, { paddingTop: insets.top + 4 }]}>
          <HeaderContent />
        </BlurView>
      )}

      <FlatList
        {...LONG_LIST_PERFORMANCE_PROPS}
        ref={listRef}
        data={visibleProviders}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <ProviderCard item={item} onTagPress={applyTagFilter} shareTarget={shareTarget} />}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        onEndReached={loadMoreLiveProviders}
        onEndReachedThreshold={0.45}
        ListHeaderComponent={
          <View>
            <View style={styles.searchContainer}>
              <View style={[styles.searchBar, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
                <Search size={17} color={colors.mutedForeground} />
              <TextInput testID="service-search-input" accessibilityLabel="Search services" style={[styles.searchInput, { color: colors.foreground }, WEB_TEXT_INPUT_RESET]} placeholder="Search services, location or #tag..." placeholderTextColor={colors.mutedForeground} value={searchQuery} onChangeText={setSearchQuery} maxLength={120} />
                {searchQuery.length > 0 && <TouchableOpacity testID="service-search-clear" accessibilityRole="button" accessibilityLabel="Clear service search" style={styles.searchClearButton} onPress={() => setSearchQuery("")} activeOpacity={0.6}><X size={17} color={colors.mutedForeground} /></TouchableOpacity>}
              </View>
            </View>

            <View style={[styles.marketHero, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <View style={styles.marketHeroCopy}>
                <Text style={[styles.marketEyebrow, { color: colors.primary }]}>Service marketplace</Text>
                <Text style={[styles.marketTitle, { color: colors.foreground }]}>Find trusted services, then contact providers in chat.</Text>
                <Text style={[styles.marketBody, { color: colors.mutedForeground }]}>Browse service profiles, compare ratings, and message providers directly.</Text>
              </View>
              <View style={styles.marketStats}>
                <View style={[styles.marketStat, { backgroundColor: colors.secondary }]}>
                  <Text style={[styles.marketStatValue, { color: colors.foreground }]}>{providers.length}</Text>
                  <Text style={[styles.marketStatLabel, { color: colors.mutedForeground }]}>Providers</Text>
                </View>
                <View style={[styles.marketStat, { backgroundColor: colors.secondary }]}>
                  <Text style={[styles.marketStatValue, { color: colors.foreground }]}>{providers.reduce((sum, item) => sum + item.servicesOffered.length, 0)}</Text>
                  <Text style={[styles.marketStatLabel, { color: colors.mutedForeground }]}>Services</Text>
                </View>
              </View>
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.visualCategoryScroll}>
              {categoryColumns.map((column) => (
                <View key={column.map((category) => category.id).join("-")} style={styles.visualCategoryColumn}>
                  {column.map((category) => (
                    <CategoryButton
                      key={category.id}
                      category={category}
                      selected={activeCategory === category.id}
                      onPress={() => {
                        setActiveCategory(category.id);
                        setActiveSubcategory(null);
                      }}
                    />
                  ))}
                </View>
              ))}
            </ScrollView>

            {selectedCategory.subcategories.length > 0 && (
              <View style={styles.subcategoryBlock}>
                <Text style={[styles.subcategoryLabel, { color: colors.mutedForeground }]}>{selectedCategory.label} filters</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.subcategoryScroll}>
                  <TouchableOpacity testID={`service-subcategory-${selectedCategory.id}-all`} accessibilityRole="radio" accessibilityLabel={`Show all ${selectedCategory.label} services`} accessibilityState={{ checked: !activeSubcategory }} aria-checked={!activeSubcategory} style={[styles.subcategoryPill, { backgroundColor: colors.secondary }, !activeSubcategory && { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => setActiveSubcategory(null)}>
                    <Text style={[styles.subcategoryText, { color: activeSubcategory ? colors.textSecondary : colors.primaryButtonText }]}>All {selectedCategory.label}</Text>
                  </TouchableOpacity>
                  {selectedCategory.subcategories.map((sub) => {
                    const selected = activeSubcategory === sub;
                    return (
                      <TouchableOpacity key={sub} testID={`service-subcategory-${selectedCategory.id}-${normalizeFilterValue(sub)}`} accessibilityRole="radio" accessibilityLabel={`Filter ${selectedCategory.label} by ${sub}`} accessibilityState={{ checked: selected }} aria-checked={selected} style={[styles.subcategoryPill, { backgroundColor: colors.secondary }, selected && { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => setActiveSubcategory(sub)}>
                        <Text style={[styles.subcategoryText, { color: selected ? colors.primaryButtonText : colors.textSecondary }]}>{sub}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            <View style={styles.createProfileButtonWrap}>
              <TouchableOpacity testID="service-create-profile-button" accessibilityRole="button" accessibilityLabel="Create a service profile" style={[styles.createProfileButton, { backgroundColor: colors.primary }]} activeOpacity={0.78} onPress={() => router.push("/create-service-profile")}>
                <PlusCircle size={18} color={colors.primaryButtonText} />
                <Text style={[styles.createProfileButtonText, { color: colors.primaryButtonText }]}>Create a Service Profile</Text>
                <ChevronRight size={17} color={colors.primaryButtonText} />
              </TouchableOpacity>
              <TouchableOpacity testID="service-map-button" accessibilityRole="button" accessibilityLabel="Open service map" style={[styles.mapButton, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.78} onPress={() => router.push("/service-map")}>
                <MapPin size={17} color={colors.primary} />
                <Text style={[styles.mapButtonText, { color: colors.primary }]}>Service map</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.sectionHeaderRow}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{resultTitle}</Text>
              <View style={[styles.countPill, { backgroundColor: colors.secondary }]}><Clock size={12} color={colors.primary} /><Text style={[styles.countText, { color: colors.primary }]}>{visibleProviders.length}</Text></View>
            </View>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Search size={38} color={colors.border} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{liveProvidersQuery.isLoading ? "Loading services..." : liveProvidersQuery.isError ? "Could not load services" : "No services found"}</Text>
            <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>{liveProvidersQuery.isLoading ? "Checking the latest service providers." : liveProvidersQuery.isError ? "Connection unavailable. Try again in a moment." : "Try another category, location or hashtag."}</Text>
          </View>
        }
        ListFooterComponent={usingLiveProviders && visibleProviders.length > 0 ? (
          <View style={styles.listFooter}>
            <Text style={[styles.listFooterText, { color: colors.mutedForeground }]}>
              {isLoadingMoreProviders ? "Loading more services..." : hasMoreLiveProviders ? "Scroll for more services" : "All matching services loaded"}
            </Text>
          </View>
        ) : null}
      />
      {showBottomNav && <AppBottomNav active="feed" />}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  customHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 8, zIndex: 10 },
  headerLeft: { flexDirection: "row", alignItems: "center" },
  headerCenter: { flex: 1, alignItems: "center", marginHorizontal: 12 },
  feedTabsWrap: { flexDirection: "row", borderRadius: 24, padding: 3 },
  feedTab: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 40, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 22 },
  feedTabActive: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 40, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 22 },
  feedTabText: { fontSize: 12, fontWeight: "600" as const },
  feedTabTextActive: { fontSize: 12, fontWeight: "700" as const },
  headerSpacer: { width: 44 },
  listContent: { paddingBottom: 156 },
  listFooter: { alignItems: "center", paddingHorizontal: 16, paddingTop: 4, paddingBottom: 24 },
  listFooterText: { fontSize: 12, fontWeight: "700" as const },
  searchContainer: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 7 },
  searchBar: { flexDirection: "row", alignItems: "center", borderRadius: 22, paddingHorizontal: 14, paddingVertical: 10, gap: 8, borderWidth: StyleSheet.hairlineWidth },
  searchInput: { flex: 1, fontSize: 14, minHeight: 40 },
  searchClearButton: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  marketHero: { marginHorizontal: 16, marginBottom: 8, borderRadius: 20, borderWidth: 1, padding: 12, gap: 8 },
  marketHeroCopy: { gap: 3 },
  marketEyebrow: { fontSize: 11, fontWeight: "900" as const, letterSpacing: 0.8, textTransform: "uppercase" as const },
  marketTitle: { fontSize: 17, lineHeight: 21, fontWeight: "900" as const },
  marketBody: { fontSize: 12, lineHeight: 16 },
  marketStats: { flexDirection: "row", gap: 8 },
  marketStat: { flex: 1, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 7 },
  marketStatValue: { fontSize: 17, fontWeight: "900" as const },
  marketStatLabel: { fontSize: 10, fontWeight: "700" as const, marginTop: 1 },
  visualCategoryScroll: { paddingHorizontal: 16, gap: 8, paddingBottom: 8 },
  visualCategoryColumn: { gap: 6 },
  visualCategoryCard: { width: 96, height: 62, borderRadius: 16, overflow: "hidden", borderWidth: 2, borderColor: "transparent", position: "relative" },
  visualCategoryImage: { width: "100%", height: "100%" },
  visualCategoryOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(28,16,30,0.32)" },
  visualCategoryIcon: { position: "absolute", top: 6, left: 6, width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  visualCategoryText: { position: "absolute", left: 8, right: 7, bottom: 6, color: "#FFFFFF", fontSize: 11, lineHeight: 13, fontWeight: "900" as const },
  createProfileButtonWrap: { paddingHorizontal: 16, paddingBottom: 10, gap: 6 },
  createProfileButton: { minHeight: 44, borderRadius: 22, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  createProfileButtonText: { fontSize: 14, fontWeight: "900" as const },
  mapButton: { minHeight: 44, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  mapButtonText: { fontSize: 13, fontWeight: "900" as const },
  sectionHeaderRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, marginBottom: 10 },
  sectionTitle: { fontSize: 17, fontWeight: "800" as const },
  sectionCount: { fontSize: 13, fontWeight: "800" as const },
  subcategoryBlock: { paddingBottom: 10 },
  subcategoryLabel: { fontSize: 11, fontWeight: "800" as const, paddingHorizontal: 16, marginBottom: 6 },
  subcategoryScroll: { paddingHorizontal: 16, gap: 7 },
  subcategoryPill: { minHeight: 40, borderRadius: 999, paddingHorizontal: 13, paddingVertical: 8, justifyContent: "center" },
  subcategoryText: { fontSize: 12, fontWeight: "700" as const },
  providerCard: { marginHorizontal: 16, marginBottom: 14, borderRadius: 20, borderWidth: 1, overflow: "hidden" },
  compactProviderCard: { width: 246, borderRadius: 20, borderWidth: 1, overflow: "hidden" },
  providerCover: { width: "100%", height: 150 },
  compactCover: { width: "100%", height: 112 },
  featuredBadge: { position: "absolute", top: 12, left: 12, flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  featuredText: { fontSize: 11, fontWeight: "800" as const },
  providerBody: { padding: 13 },
  providerOpenBody: { paddingBottom: 0 },
  providerInteractiveBody: { paddingTop: 0 },
  providerTopRow: { flexDirection: "row", alignItems: "center", gap: 9 },
  providerLogo: { width: 42, height: 42, borderRadius: 14, borderWidth: 2 },
  providerTitleWrap: { flex: 1 },
  providerName: { fontSize: 15, fontWeight: "900" as const },
  providerCategory: { fontSize: 12, marginTop: 2 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 9 },
  metaText: { fontSize: 12, fontWeight: "600" as const },
  metaDot: { width: 4, height: 4, borderRadius: 2, marginHorizontal: 2 },
  tagRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 },
  tagChip: { minHeight: 40, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 7, justifyContent: "center" },
  tagText: { fontSize: 11, fontWeight: "700" as const },
  providerFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 12, gap: 10 },
  priceBlock: { flex: 1, minWidth: 0 },
  priceText: { fontSize: 15, fontWeight: "900" as const },
  listingText: { fontSize: 11, fontWeight: "800" as const, marginTop: 2 },
  footerActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  shareBtn: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  disabledAction: { opacity: 0.5 },
  messageBtn: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 22, paddingHorizontal: 14, paddingVertical: 10 },
  messageText: { fontSize: 12, fontWeight: "800" as const },
  countPill: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  countText: { fontSize: 12, fontWeight: "800" as const },
  emptyState: { alignItems: "center", paddingTop: 48, paddingHorizontal: 32 },
  emptyTitle: { fontSize: 18, fontWeight: "800" as const, marginTop: 14 },
  emptySubtitle: { fontSize: 14, textAlign: "center" as const, marginTop: 6 },
});
