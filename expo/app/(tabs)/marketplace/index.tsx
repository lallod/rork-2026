import React, { useState, useCallback, useMemo } from "react";
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity,
  ScrollView, Platform, TextInput, RefreshControl,
} from "react-native";
import { router } from "expo-router";
import { Search, Plus, SlidersHorizontal, MapPin, Star, Heart, Bookmark } from "lucide-react-native";
import { BlurView } from "expo-blur";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/contexts/ThemeContext";
import { mockListings, CATEGORIES, MarketplaceListing, ListingCategory } from "@/mocks/marketplace";

const TYPE_TABS = [
  { key: "all", label: "Alle" },
  { key: "product", label: "Produkter" },
  { key: "service", label: "Tjenester" },
];

function FeaturedCard({ item, onSave, saved }: { item: MarketplaceListing; onSave: () => void; saved: boolean }) {
  const { colors } = useTheme();
  return (
    <TouchableOpacity
      style={[styles.featuredCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}
      activeOpacity={0.88}
      onPress={() => router.push({ pathname: "/(tabs)/marketplace/[id]", params: { id: item.id } })}
    >
      <View style={styles.featuredImageWrap}>
        <Image source={{ uri: item.images[0] }} style={styles.featuredImage} contentFit="cover" transition={250} />
        <View style={[styles.typePill, { backgroundColor: item.type === "service" ? colors.accent + "EE" : colors.primary + "EE" }]}>
          <Text style={styles.typePillText}>{item.type === "service" ? "Tjeneste" : "Produkt"}</Text>
        </View>
        <TouchableOpacity style={[styles.saveBtn, { backgroundColor: colors.card }]} onPress={onSave} activeOpacity={0.8}>
          <Bookmark size={16} color={saved ? colors.accent : colors.mutedForeground} fill={saved ? colors.accent : "none"} />
        </TouchableOpacity>
      </View>
      <View style={styles.featuredBody}>
        <Text style={[styles.featuredTitle, { color: colors.foreground }]} numberOfLines={1}>{item.title}</Text>
        {item.titleKu && (
          <Text style={[styles.featuredTitleKu, { color: colors.mutedForeground }]} numberOfLines={1}>{item.titleKu}</Text>
        )}
        <View style={styles.featuredMeta}>
          <Text style={[styles.featuredPrice, { color: colors.primary }]}>{item.price}</Text>
          <View style={styles.featuredLocation}>
            <MapPin size={11} color={colors.mutedForeground} />
            <Text style={[styles.featuredLocationText, { color: colors.mutedForeground }]}>{item.city}</Text>
          </View>
        </View>
        <View style={styles.sellerRow}>
          <Image source={{ uri: item.sellerAvatar }} style={styles.sellerAvatar} contentFit="cover" />
          <Text style={[styles.sellerName, { color: colors.mutedForeground }]}>{item.sellerName}</Text>
          <View style={styles.ratingRow}>
            <Star size={11} color={colors.gold} fill={colors.gold} />
            <Text style={[styles.ratingText, { color: colors.mutedForeground }]}>{item.sellerRating}</Text>
          </View>
        </View>
      </View>
    </TouchableOpacity>
  );
}

function ListingCard({ item, onSave, saved }: { item: MarketplaceListing; onSave: () => void; saved: boolean }) {
  const { colors } = useTheme();
  return (
    <TouchableOpacity
      style={[styles.listingCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}
      activeOpacity={0.88}
      onPress={() => router.push({ pathname: "/(tabs)/marketplace/[id]", params: { id: item.id } })}
    >
      <View style={styles.listingImageWrap}>
        <Image source={{ uri: item.images[0] }} style={styles.listingImage} contentFit="cover" transition={250} />
        <TouchableOpacity style={[styles.listingSaveBtn, { backgroundColor: colors.card + "E0" }]} onPress={onSave} activeOpacity={0.8}>
          <Bookmark size={13} color={saved ? colors.accent : colors.mutedForeground} fill={saved ? colors.accent : "none"} />
        </TouchableOpacity>
      </View>
      <View style={styles.listingBody}>
        <Text style={[styles.listingTitle, { color: colors.foreground }]} numberOfLines={2}>{item.title}</Text>
        <Text style={[styles.listingPrice, { color: colors.primary }]}>{item.price}</Text>
        <View style={styles.listingMeta}>
          <MapPin size={10} color={colors.mutedForeground} />
          <Text style={[styles.listingCity, { color: colors.mutedForeground }]}>{item.city}</Text>
          <Text style={[styles.listingDot, { color: colors.border }]}>·</Text>
          <Text style={[styles.listingTime, { color: colors.mutedForeground }]}>{item.postedAt}</Text>
        </View>
      </View>
    </TouchableOpacity>
  );
}

export default function MarketplaceScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [activeType, setActiveType] = useState<"all" | "product" | "service">("all");
  const [activeCategory, setActiveCategory] = useState<ListingCategory | "all">("all");
  const [searchText, setSearchText] = useState("");
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [refreshing, setRefreshing] = useState(false);

  const toggleSave = useCallback((id: string) => {
    setSavedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }, []);

  const filtered = useMemo(() => {
    return mockListings.filter((l) => {
      if (activeType !== "all" && l.type !== activeType) return false;
      if (activeCategory !== "all" && l.category !== activeCategory) return false;
      if (searchText && !l.title.toLowerCase().includes(searchText.toLowerCase())) return false;
      return true;
    });
  }, [activeType, activeCategory, searchText]);

  const featured = useMemo(() => filtered.filter((l) => l.isFeatured), [filtered]);
  const regular = useMemo(() => filtered.filter((l) => !l.isFeatured), [filtered]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    setTimeout(() => setRefreshing(false), 1000);
  }, []);

  const renderItem = useCallback(({ item }: { item: MarketplaceListing }) => (
    <ListingCard item={item} onSave={() => toggleSave(item.id)} saved={savedIds.has(item.id)} />
  ), [savedIds, toggleSave]);

  const Header = useCallback(() => (
    <View>
      {/* Featured */}
      {featured.length > 0 && (
        <View style={styles.featuredSection}>
          <View style={styles.sectionTitleRow}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>⭐ Fremhevet</Text>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.featuredScroll}>
            {featured.map((item) => (
              <FeaturedCard key={item.id} item={item} onSave={() => toggleSave(item.id)} saved={savedIds.has(item.id)} />
            ))}
          </ScrollView>
        </View>
      )}

      {/* Category chips */}
      <View style={styles.sectionTitleRow}>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Kategorier</Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catScroll}>
        <TouchableOpacity
          style={[styles.catChip, activeCategory === "all" && { backgroundColor: colors.primary }]}
          onPress={() => setActiveCategory("all")}
        >
          <Text style={[styles.catChipText, { color: activeCategory === "all" ? "#fff" : colors.foreground }]}>
            Alle
          </Text>
        </TouchableOpacity>
        {CATEGORIES.map((cat) => (
          <TouchableOpacity
            key={cat.key}
            style={[styles.catChip, { backgroundColor: colors.secondary }, activeCategory === cat.key && { backgroundColor: colors.primary }]}
            onPress={() => setActiveCategory(cat.key)}
          >
            <Text style={styles.catEmoji}>{cat.emoji}</Text>
            <Text style={[styles.catChipText, { color: activeCategory === cat.key ? "#fff" : colors.foreground }]}>
              {cat.label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Grid header */}
      <View style={styles.sectionTitleRow}>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
          {filtered.length} annonser
        </Text>
      </View>
    </View>
  ), [colors, featured, savedIds, toggleSave, activeCategory, filtered.length]);

  const paddingTop = Platform.OS === "ios" ? insets.top : insets.top + 8;

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      {/* Header */}
      {Platform.OS === "web" ? (
        <View style={[styles.header, { paddingTop: paddingTop - 32, backgroundColor: colors.glass }]}>
          <View style={styles.headerTop}>
            <View style={styles.headerLeft}>
              <Text style={[styles.logoText, { color: colors.primary }]}>Kurd</Text>
              <Text style={[styles.logoAccent, { color: colors.accent }]}>Market</Text>
            </View>
            <TouchableOpacity
              style={[styles.postBtn, { backgroundColor: colors.primary }]}
              onPress={() => router.push("/(tabs)/marketplace/post")}
              activeOpacity={0.85}
            >
              <Plus size={16} color="#fff" strokeWidth={2.5} />
              <Text style={styles.postBtnText}>Legg ut</Text>
            </TouchableOpacity>
          </View>
          <View style={[styles.searchRow, { backgroundColor: colors.secondary }]}>
            <Search size={16} color={colors.mutedForeground} />
            <TextInput
              style={[styles.searchInput, { color: colors.foreground }]}
              placeholder="Søk etter produkter, tjenester..."
              placeholderTextColor={colors.mutedForeground}
              value={searchText}
              onChangeText={setSearchText}
            />
          </View>
          <View style={styles.typeTabs}>
            {TYPE_TABS.map((tab) => (
              <TouchableOpacity
                key={tab.key}
                style={[styles.typeTab, activeType === tab.key && { backgroundColor: colors.primary }]}
                onPress={() => setActiveType(tab.key as "all" | "product" | "service")}
                activeOpacity={0.8}
              >
                <Text style={[styles.typeTabText, { color: activeType === tab.key ? "#fff" : colors.mutedForeground }]}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      ) : (
        <BlurView tint={colors.blurTint} intensity={70} style={[styles.header, { paddingTop: paddingTop - 32 }]}>
          <View style={styles.headerTop}>
            <View style={styles.headerLeft}>
              <Text style={[styles.logoText, { color: colors.primary }]}>Kurd</Text>
              <Text style={[styles.logoAccent, { color: colors.accent }]}>Market</Text>
            </View>
            <TouchableOpacity
              style={[styles.postBtn, { backgroundColor: colors.primary }]}
              onPress={() => router.push("/(tabs)/marketplace/post")}
              activeOpacity={0.85}
            >
              <Plus size={16} color="#fff" strokeWidth={2.5} />
              <Text style={styles.postBtnText}>Legg ut</Text>
            </TouchableOpacity>
          </View>
          <View style={[styles.searchRow, { backgroundColor: colors.secondary }]}>
            <Search size={16} color={colors.mutedForeground} />
            <TextInput
              style={[styles.searchInput, { color: colors.foreground }]}
              placeholder="Søk etter produkter, tjenester..."
              placeholderTextColor={colors.mutedForeground}
              value={searchText}
              onChangeText={setSearchText}
            />
          </View>
          <View style={styles.typeTabs}>
            {TYPE_TABS.map((tab) => (
              <TouchableOpacity
                key={tab.key}
                style={[styles.typeTab, activeType === tab.key && { backgroundColor: colors.primary }]}
                onPress={() => setActiveType(tab.key as "all" | "product" | "service")}
                activeOpacity={0.8}
              >
                <Text style={[styles.typeTabText, { color: activeType === tab.key ? "#fff" : colors.mutedForeground }]}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </BlurView>
      )}

      <FlatList
        data={regular}
        renderItem={renderItem}
        keyExtractor={(item) => item.id}
        numColumns={2}
        columnWrapperStyle={styles.row}
        ListHeaderComponent={Header}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.list, { paddingBottom: 100 }]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.accent}
            colors={[colors.accent]}
            progressBackgroundColor={colors.card}
          />
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>Ingen annonser funnet</Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 10, zIndex: 10 },
  headerTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  headerLeft: { flexDirection: "row", alignItems: "baseline", gap: 1 },
  logoText: { fontSize: 24, fontWeight: "800" as const, letterSpacing: -0.9 },
  logoAccent: { fontSize: 24, fontWeight: "800" as const, letterSpacing: -0.9 },
  postBtn: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20 },
  postBtnText: { color: "#fff", fontSize: 13, fontWeight: "700" as const },
  searchRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 14, marginBottom: 10 },
  searchInput: { flex: 1, fontSize: 14 },
  typeTabs: { flexDirection: "row", gap: 6 },
  typeTab: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16 },
  typeTabText: { fontSize: 13, fontWeight: "600" as const },
  list: { paddingHorizontal: 12, paddingTop: 6 },
  row: { justifyContent: "space-between", marginBottom: 12 },
  sectionTitleRow: { paddingHorizontal: 0, paddingTop: 14, paddingBottom: 8 },
  sectionTitle: { fontSize: 15, fontWeight: "700" as const },
  featuredSection: {},
  featuredScroll: { gap: 12, paddingBottom: 4 },
  featuredCard: { width: 240, borderRadius: 18, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth },
  featuredImageWrap: { position: "relative" },
  featuredImage: { width: "100%", height: 150 },
  typePill: { position: "absolute", top: 8, left: 8, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  typePillText: { color: "#fff", fontSize: 10, fontWeight: "700" as const },
  saveBtn: { position: "absolute", top: 8, right: 8, width: 30, height: 30, borderRadius: 15, justifyContent: "center", alignItems: "center" },
  featuredBody: { padding: 12 },
  featuredTitle: { fontSize: 14, fontWeight: "700" as const, marginBottom: 2 },
  featuredTitleKu: { fontSize: 11, marginBottom: 6, fontStyle: "italic" as const },
  featuredMeta: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  featuredPrice: { fontSize: 15, fontWeight: "800" as const },
  featuredLocation: { flexDirection: "row", alignItems: "center", gap: 3 },
  featuredLocationText: { fontSize: 11 },
  sellerRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  sellerAvatar: { width: 20, height: 20, borderRadius: 10 },
  sellerName: { fontSize: 11, flex: 1 },
  ratingRow: { flexDirection: "row", alignItems: "center", gap: 3 },
  ratingText: { fontSize: 11 },
  catScroll: { gap: 8, paddingBottom: 4 },
  catChip: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, backgroundColor: "#F0E8F0" },
  catEmoji: { fontSize: 13 },
  catChipText: { fontSize: 12, fontWeight: "600" as const },
  listingCard: { width: "48.5%", borderRadius: 16, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth },
  listingImageWrap: { position: "relative" },
  listingImage: { width: "100%", height: 130 },
  listingSaveBtn: { position: "absolute", top: 6, right: 6, width: 26, height: 26, borderRadius: 13, justifyContent: "center", alignItems: "center" },
  listingBody: { padding: 10 },
  listingTitle: { fontSize: 12, fontWeight: "600" as const, marginBottom: 4, lineHeight: 17 },
  listingPrice: { fontSize: 13, fontWeight: "800" as const, marginBottom: 4 },
  listingMeta: { flexDirection: "row", alignItems: "center", gap: 3 },
  listingCity: { fontSize: 10 },
  listingDot: { fontSize: 10 },
  listingTime: { fontSize: 10 },
  empty: { paddingTop: 40, alignItems: "center" },
  emptyText: { fontSize: 15 },
});
