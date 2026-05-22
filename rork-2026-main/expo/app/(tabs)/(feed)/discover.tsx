import React, { useCallback, useEffect, useMemo, useState } from "react";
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
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { fetchLocalServiceProviders } from "@/lib/services/localServices";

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
  return useMemo(
    () => getFirstShareTarget(currentUser, profiles),
    [currentUser, profiles]
  );
}

function formatRatingValue(rating: number) {
  return rating.toFixed(1).replace(/\.0$/, "");
}

function formatServiceRating(rating: number, reviews: number) {
  return reviews > 0 ? `${formatRatingValue(rating)} (${reviews})` : "New";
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
          <TouchableOpacity style={styles.feedTab} activeOpacity={0.7} onPress={() => router.push("/")}>
            <Newspaper size={13} color={colors.mutedForeground} />
            <Text style={[styles.feedTabText, { color: colors.mutedForeground }]}>Feed</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.feedTabActive, { backgroundColor: colors.primary }]} activeOpacity={0.7} onPress={() => router.replace("/discover")}>
            <Sparkles size={13} color={colors.primaryButtonText} />
            <Text style={[styles.feedTabTextActive, { color: colors.primaryButtonText }]}>Services</Text>
          </TouchableOpacity>
        </View>
      </View>
      <View style={styles.headerSpacer} />
    </>
  );
}

function ProviderCard({ item, compact = false, onTagPress }: { item: ServiceProvider; compact?: boolean; onTagPress?: (tag: string) => void }) {
  const { colors } = useTheme();
  const { currentUser } = useAppData();
  const shareTarget = useFirstShareMatch();
  const providerMessageUserId = item.ownerId ?? item.id;
  const isOwnProvider = Boolean(item.ownerId && isSameLiveUserId(item.ownerId, toLiveUserId(currentUser.id)));
  const canContactProvider = Boolean(providerMessageUserId) && !isOwnProvider;
  const openProviderMessage = (event?: GestureResponderEvent) => {
    event?.stopPropagation();
    if (!canContactProvider) return;
    openChat({ userId: providerMessageUserId, userName: item.businessName });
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

  return (
    <TouchableOpacity
      testID={`service-provider-card-${item.id}`}
      style={[compact ? styles.compactProviderCard : styles.providerCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}
      activeOpacity={0.84}
      onPress={() => router.push({ pathname: "/service-profile", params: { providerId: item.id } })}
    >
      <Image source={{ uri: item.coverImage }} style={[compact ? styles.compactCover : styles.providerCover, { backgroundColor: colors.secondary }]} contentFit="cover" transition={200} />
      {item.featured && (
        <View style={[styles.featuredBadge, { backgroundColor: colors.primary }]}>
          <Sparkles size={10} color={colors.primaryButtonText} />
          <Text style={[styles.featuredText, { color: colors.primaryButtonText }]}>Featured</Text>
        </View>
      )}
      <View style={styles.providerBody}>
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
        <View style={styles.tagRow}>
          {item.tags.slice(0, compact ? 2 : 3).map((tag) => (
            <TouchableOpacity
              key={tag}
              testID={`service-provider-tag-${item.id}-${tag.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
              accessibilityLabel={`Filter services by ${tag}`}
              style={[styles.tagChip, { backgroundColor: colors.accent + "12" }]}
              activeOpacity={0.75}
              onPress={(event) => {
                event.stopPropagation();
                onTagPress?.(tag);
              }}
            >
              <Text style={[styles.tagText, { color: colors.accent }]}>{tag}</Text>
            </TouchableOpacity>
          ))}
        </View>
        {!compact && (
          <View style={styles.providerFooter}>
            <Text style={[styles.priceText, { color: colors.foreground }]}>{item.priceIndication}</Text>
            <View style={styles.footerActions}>
              <TouchableOpacity testID={`service-provider-share-${item.id}`} style={[styles.shareBtn, { backgroundColor: colors.secondary }, !shareTarget && styles.disabledAction]} activeOpacity={0.75} disabled={!shareTarget} onPress={shareProvider}>
                <Send size={14} color={colors.primary} />
              </TouchableOpacity>
              <TouchableOpacity testID={`service-provider-message-${item.id}`} accessibilityLabel={isOwnProvider ? "This is your service listing" : `Message ${item.businessName}`} style={[styles.messageBtn, { backgroundColor: canContactProvider ? colors.primary : colors.border }, !canContactProvider && styles.disabledAction]} activeOpacity={0.75} disabled={!canContactProvider} onPress={openProviderMessage}>
                <MessageCircle size={14} color={colors.primaryButtonText} />
                <Text style={[styles.messageText, { color: colors.primaryButtonText }]}>{isOwnProvider ? "Yours" : "Message"}</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>
    </TouchableOpacity>
  );
}

function normalizeFilterValue(value: string) {
  return value.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

const FILTER_EQUIVALENTS: Partial<Record<string, string[]>> = {
  face: ["facial", "facial_cleanse", "skin_care", "skin_glow", "cleanse", "glow_treatment"],
  facial: ["face", "facial_cleanse"],
  cleanse: ["facial_cleanse"],
  glow_treatment: ["skin_glow"],
};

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

const AGGREGATE_CATEGORY_IDS = new Set<ServiceCategoryId>(["beauty_selfcare", "wedding", "events", "online"]);

function isAggregateCategory(categoryId: ServiceCategoryId) {
  return AGGREGATE_CATEGORY_IDS.has(categoryId);
}

function CategoryButton({ category, selected, onPress }: { category: typeof serviceCategories[number]; selected: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const Icon = category.icon;
  return (
    <TouchableOpacity testID={`service-category-${category.id}`} accessibilityLabel={`Filter services by ${category.label}`} style={[styles.visualCategoryCard, selected && { borderColor: colors.primary }]} activeOpacity={0.78} onPress={onPress}>
      <Image source={{ uri: CATEGORY_IMAGES[category.id] }} style={styles.visualCategoryImage} contentFit="cover" transition={180} />
      <View style={[styles.visualCategoryOverlay, selected && { backgroundColor: "rgba(93,35,101,0.34)" }]} />
      <View style={[styles.visualCategoryIcon, { backgroundColor: selected ? colors.primary : colors.card }]}>
        <Icon size={14} color={selected ? colors.primaryButtonText : colors.primary} />
      </View>
      <Text style={styles.visualCategoryText} numberOfLines={2}>{category.label}</Text>
    </TouchableOpacity>
  );
}

export default function DiscoverScreen({ showBottomNav = false }: { showBottomNav?: boolean }) {
  const params = useLocalSearchParams<{ query?: string | string[] }>();
  const initialQuery = firstParam(params.query) ?? "";
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [activeCategory, setActiveCategory] = useState<ServiceCategoryId>("all");
  const [activeSubcategory, setActiveSubcategory] = useState<string | null>(null);
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { currentUser } = useAppData();
  const shareTarget = useFirstShareMatch();
  const { dataSourceMode } = useAppAccess();
  const usingLiveProviders = dataSourceMode === "live";
  const [providers, setProviders] = useState<ServiceProvider[]>(serviceProviders);
  const localDraftProvidersQuery = useQuery<ServiceProvider[]>({
    queryKey: queryKeys.services.localDrafts,
    queryFn: fetchLocalServiceProviders,
    initialData: [],
    refetchOnMount: "always",
    staleTime: Infinity,
  });
  const liveProvidersQuery = useQuery({
    queryKey: queryKeys.services.providers,
    queryFn: fetchLiveServiceProviders,
    enabled: usingLiveProviders,
    staleTime: 30_000,
    retry: 1,
  });

  useEffect(() => {
    setSearchQuery(initialQuery);
  }, [initialQuery]);

  const applyTagFilter = useCallback((tag: string) => {
    setSearchQuery(tag.startsWith("#") ? tag : `#${tag}`);
    setActiveCategory("all");
    setActiveSubcategory(null);
  }, []);

  useEffect(() => {
    setProviders(usingLiveProviders ? (liveProvidersQuery.data ?? []) : [...(localDraftProvidersQuery.data ?? []), ...serviceProviders]);
  }, [liveProvidersQuery.data, localDraftProvidersQuery.data, usingLiveProviders]);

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
      const aScore = (a.audience === genderAudience ? 3 : a.audience === "all" ? 1 : 0) + (a.tags.some((tag) => interestText.includes(tag.replace("#", "").toLowerCase())) ? 2 : 0) + (a.featured ? 1 : 0);
      const bScore = (b.audience === genderAudience ? 3 : b.audience === "all" ? 1 : 0) + (b.tags.some((tag) => interestText.includes(tag.replace("#", "").toLowerCase())) ? 2 : 0) + (b.featured ? 1 : 0);
      return bScore - aScore;
    });
  }, [currentUser.gender, currentUser.interests, providers]);

  const filteredProviders = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase().replace(/^#/, "");
    const normalizedSubcategory = activeSubcategory ? normalizeFilterValue(activeSubcategory) : null;
    const categoryFilterValues = [selectedCategory.id, ...selectedCategory.subcategories];
    const allowSubcategoryCategoryMatch = isAggregateCategory(activeCategory);
    return orderedProviders.filter((provider) => {
      const providerFilterValues = [provider.category, ...provider.subcategories];
      const matchesCategory = activeCategory === "all"
        || provider.category === activeCategory
        || (allowSubcategoryCategoryMatch && categoryFilterValues.some((categoryValue) => hasCompatibleFilterValue(providerFilterValues, categoryValue)));
      const matchesSubcategory = !normalizedSubcategory || hasCompatibleFilterValue(providerFilterValues, activeSubcategory ?? "");
      const matchesQuery = !normalizedQuery
        || provider.businessName.toLowerCase().includes(normalizedQuery)
        || provider.category.toLowerCase().replace(/_/g, " ").includes(normalizedQuery)
        || provider.location.toLowerCase().includes(normalizedQuery)
        || provider.bio.toLowerCase().includes(normalizedQuery)
        || provider.subcategories.some((sub) => sub.toLowerCase().includes(normalizedQuery))
        || provider.servicesOffered.some((service) => service.name.toLowerCase().includes(normalizedQuery))
        || provider.tags.some((tag) => tag.toLowerCase().replace(/^#/, "").includes(normalizedQuery));
      return matchesCategory && matchesSubcategory && matchesQuery;
    });
  }, [activeCategory, activeSubcategory, orderedProviders, searchQuery, selectedCategory]);

  const hasSearch = Boolean(searchQuery.trim());
  const visibleProviders = hasActiveFilters || hasSearch ? filteredProviders : orderedProviders;
  const shareSuggestion = visibleProviders[0];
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
        data={visibleProviders}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <ProviderCard item={item} onTagPress={applyTagFilter} />}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          <View>
            <View style={styles.searchContainer}>
              <View style={[styles.searchBar, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
                <Search size={17} color={colors.mutedForeground} />
                <TextInput style={[styles.searchInput, { color: colors.foreground }, WEB_TEXT_INPUT_RESET]} placeholder="Search services, location or #tag..." placeholderTextColor={colors.mutedForeground} value={searchQuery} onChangeText={setSearchQuery} />
                {searchQuery.length > 0 && <TouchableOpacity accessibilityLabel="Clear service search" onPress={() => setSearchQuery("")} activeOpacity={0.6}><X size={17} color={colors.mutedForeground} /></TouchableOpacity>}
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
                  <TouchableOpacity testID={`service-subcategory-${selectedCategory.id}-all`} accessibilityLabel={`Show all ${selectedCategory.label} services`} style={[styles.subcategoryPill, { backgroundColor: colors.secondary }, !activeSubcategory && { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => setActiveSubcategory(null)}>
                    <Text style={[styles.subcategoryText, { color: activeSubcategory ? colors.textSecondary : colors.primaryButtonText }]}>All {selectedCategory.label}</Text>
                  </TouchableOpacity>
                  {selectedCategory.subcategories.map((sub) => {
                    const selected = activeSubcategory === sub;
                    return (
                      <TouchableOpacity key={sub} testID={`service-subcategory-${selectedCategory.id}-${normalizeFilterValue(sub)}`} accessibilityLabel={`Filter ${selectedCategory.label} by ${sub}`} style={[styles.subcategoryPill, { backgroundColor: colors.secondary }, selected && { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => setActiveSubcategory(sub)}>
                        <Text style={[styles.subcategoryText, { color: selected ? colors.primaryButtonText : colors.textSecondary }]}>{sub}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            <View style={styles.createProfileButtonWrap}>
              <TouchableOpacity testID="service-create-profile-button" style={[styles.createProfileButton, { backgroundColor: colors.primary }]} activeOpacity={0.78} onPress={() => router.push("/create-service-profile")}>
                <PlusCircle size={18} color={colors.primaryButtonText} />
                <Text style={[styles.createProfileButtonText, { color: colors.primaryButtonText }]}>Create a Service Profile</Text>
                <ChevronRight size={17} color={colors.primaryButtonText} />
              </TouchableOpacity>
              <TouchableOpacity testID="service-map-button" style={[styles.mapButton, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.78} onPress={() => router.push("/service-map")}>
                <MapPin size={17} color={colors.primary} />
                <Text style={[styles.mapButtonText, { color: colors.primary }]}>Service map</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.sharePanel}>
              <TouchableOpacity
                testID="service-share-with-match"
                style={[styles.sharePanelInner, { backgroundColor: colors.primary }]}
                activeOpacity={0.78}
                disabled={!shareSuggestion || !shareTarget}
                accessibilityLabel="Share a service with a match"
                onPress={() => {
                  if (!shareSuggestion || !shareTarget) return;
                  openChat({
                    userId: shareTarget.id,
                    userName: shareTarget.name,
                    sharedServiceId: shareSuggestion.id,
                    sharedServiceName: shareSuggestion.businessName,
                    sharedServiceImage: shareSuggestion.coverImage,
                    draftMessage: `Want to try ${shareSuggestion.businessName} together?`,
                  });
                }}
              >
                <View style={styles.shareCopy}>
                  <Text style={[styles.shareTitle, { color: colors.primaryButtonText }]}>Share with a match</Text>
                  <Text style={[styles.shareSubtitle, { color: colors.primaryButtonText }]}>
                    {shareTarget ? (shareSuggestion ? `Send ${shareSuggestion.businessName} in chat.` : "Choose a provider to share in chat.") : "Available after you have another match."}
                  </Text>
                </View>
                <Send size={22} color={colors.primaryButtonText} />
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
            <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>{liveProvidersQuery.isError ? "Check that the API is running, then try again." : "Try another category, location or hashtag."}</Text>
          </View>
        }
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
  feedTab: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 21 },
  feedTabActive: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 21 },
  feedTabText: { fontSize: 12, fontWeight: "600" as const },
  feedTabTextActive: { fontSize: 12, fontWeight: "700" as const },
  headerSpacer: { width: 36 },
  listContent: { paddingBottom: 120 },
  searchContainer: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 10 },
  searchBar: { flexDirection: "row", alignItems: "center", borderRadius: 22, paddingHorizontal: 14, paddingVertical: 10, gap: 8, borderWidth: StyleSheet.hairlineWidth },
  searchInput: { flex: 1, fontSize: 14 },
  marketHero: { marginHorizontal: 16, marginBottom: 14, borderRadius: 24, borderWidth: 1, padding: 16, gap: 14 },
  marketHeroCopy: { gap: 5 },
  marketEyebrow: { fontSize: 11, fontWeight: "900" as const, letterSpacing: 0.8, textTransform: "uppercase" as const },
  marketTitle: { fontSize: 20, lineHeight: 25, fontWeight: "900" as const },
  marketBody: { fontSize: 13, lineHeight: 18 },
  marketStats: { flexDirection: "row", gap: 8 },
  marketStat: { flex: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 11 },
  marketStatValue: { fontSize: 20, fontWeight: "900" as const },
  marketStatLabel: { fontSize: 11, fontWeight: "700" as const, marginTop: 2 },
  visualCategoryScroll: { paddingHorizontal: 16, gap: 9, paddingBottom: 12 },
  visualCategoryColumn: { gap: 8 },
  visualCategoryCard: { width: 104, height: 74, borderRadius: 18, overflow: "hidden", borderWidth: 2, borderColor: "transparent", position: "relative" },
  visualCategoryImage: { width: "100%", height: "100%" },
  visualCategoryOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(28,16,30,0.32)" },
  visualCategoryIcon: { position: "absolute", top: 8, left: 8, width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  visualCategoryText: { position: "absolute", left: 9, right: 8, bottom: 8, color: "#FFFFFF", fontSize: 12, lineHeight: 14, fontWeight: "900" as const },
  createProfileButtonWrap: { paddingHorizontal: 16, paddingBottom: 16, gap: 8 },
  createProfileButton: { minHeight: 46, borderRadius: 23, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  createProfileButtonText: { fontSize: 14, fontWeight: "900" as const },
  mapButton: { minHeight: 42, borderRadius: 21, borderWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  mapButtonText: { fontSize: 13, fontWeight: "900" as const },
  sectionHeaderRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, marginTop: 4, marginBottom: 10 },
  sectionTitle: { fontSize: 17, fontWeight: "800" as const },
  sectionCount: { fontSize: 13, fontWeight: "800" as const },
  subcategoryBlock: { paddingBottom: 12 },
  subcategoryLabel: { fontSize: 11, fontWeight: "800" as const, paddingHorizontal: 16, marginBottom: 7 },
  subcategoryScroll: { paddingHorizontal: 16, gap: 7 },
  subcategoryPill: { borderRadius: 999, paddingHorizontal: 11, paddingVertical: 7 },
  subcategoryText: { fontSize: 12, fontWeight: "700" as const },
  sharePanel: { paddingHorizontal: 16, paddingBottom: 16 },
  sharePanelInner: { flexDirection: "row", alignItems: "center", borderRadius: 22, padding: 15, gap: 12 },
  shareCopy: { flex: 1 },
  shareTitle: { fontSize: 16, fontWeight: "900" as const },
  shareSubtitle: { fontSize: 12, lineHeight: 17, marginTop: 3, opacity: 0.86 },
  providerCard: { marginHorizontal: 16, marginBottom: 14, borderRadius: 20, borderWidth: 1, overflow: "hidden" },
  compactProviderCard: { width: 246, borderRadius: 20, borderWidth: 1, overflow: "hidden" },
  providerCover: { width: "100%", height: 150 },
  compactCover: { width: "100%", height: 112 },
  featuredBadge: { position: "absolute", top: 12, left: 12, flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  featuredText: { fontSize: 11, fontWeight: "800" as const },
  providerBody: { padding: 13 },
  providerTopRow: { flexDirection: "row", alignItems: "center", gap: 9 },
  providerLogo: { width: 42, height: 42, borderRadius: 14, borderWidth: 2 },
  providerTitleWrap: { flex: 1 },
  providerName: { fontSize: 15, fontWeight: "900" as const },
  providerCategory: { fontSize: 12, marginTop: 2 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 9 },
  metaText: { fontSize: 12, fontWeight: "600" as const },
  metaDot: { width: 4, height: 4, borderRadius: 2, marginHorizontal: 2 },
  tagRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 },
  tagChip: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 5 },
  tagText: { fontSize: 11, fontWeight: "700" as const },
  providerFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 12 },
  priceText: { fontSize: 15, fontWeight: "900" as const },
  footerActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  shareBtn: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  disabledAction: { opacity: 0.5 },
  messageBtn: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 18, paddingHorizontal: 13, paddingVertical: 9 },
  messageText: { fontSize: 12, fontWeight: "800" as const },
  countPill: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  countText: { fontSize: 12, fontWeight: "800" as const },
  emptyState: { alignItems: "center", paddingTop: 48, paddingHorizontal: 32 },
  emptyTitle: { fontSize: 18, fontWeight: "800" as const, marginTop: 14 },
  emptySubtitle: { fontSize: 14, textAlign: "center" as const, marginTop: 6 },
});
