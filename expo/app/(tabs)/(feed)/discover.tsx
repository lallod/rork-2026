import React, { useMemo, useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity, FlatList, Platform } from "react-native";
import { router } from "expo-router";
import { BlurView } from "expo-blur";
import { Compass, Newspaper } from "lucide-react-native";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/contexts/ThemeContext";
import { mockEvents } from "@/mocks/events";
import { mockPosts } from "@/mocks/posts";
import { useAppData } from "@/contexts/AppDataContext";

const CATEGORIES = ["Events", "Marketplace", "Trending", "Premium"] as const;
type Category = (typeof CATEGORIES)[number];

const MARKETPLACE = [
  { id: "m1", title: "Handmade Kurdish rug", price: "$120", image: "https://images.unsplash.com/photo-1541123356219-284ebe98ae3b?w=800&h=600&fit=crop", sellerId: "2" },
  { id: "m2", title: "Ceramic tea set", price: "$38", image: "https://images.unsplash.com/photo-1517705008128-361805f42e86?w=800&h=600&fit=crop", sellerId: "5" },
  { id: "m3", title: "Vintage camera bag", price: "$55", image: "https://images.unsplash.com/photo-1512436991641-6745cdb1723f?w=800&h=600&fit=crop", sellerId: "4" },
];

const TRENDING = [...mockPosts].slice(0, 4);

function Header({ topInset, colors, active }: { topInset: number; colors: ReturnType<typeof useTheme>["colors"]; active: "Feed" | "Discover" }) {
  return (
    <View style={[styles.header, Platform.OS === "web" ? { backgroundColor: colors.glass, paddingTop: topInset } : { paddingTop: topInset }]}>
      <TouchableOpacity activeOpacity={0.8} onPress={() => router.push("/(tabs)/(feed)")}>
        <View style={[styles.logoPill, { backgroundColor: colors.primary + "14" }]}>
          <Compass size={14} color={colors.primary} />
          <Text style={[styles.logoText, { color: colors.primary }]}>KurdLove</Text>
        </View>
      </TouchableOpacity>
      <View style={[styles.tabsPill, { backgroundColor: colors.secondary }]}>
        <TouchableOpacity activeOpacity={0.8} onPress={() => router.push("/(tabs)/(feed)")} style={[styles.tabBtn, active === "Feed" && { backgroundColor: colors.primary }]}>
          <Newspaper size={13} color={active === "Feed" ? colors.primaryButtonText : colors.mutedForeground} />
          <Text style={[styles.tabText, { color: active === "Feed" ? colors.primaryButtonText : colors.mutedForeground }]}>Feed</Text>
        </TouchableOpacity>
        <TouchableOpacity activeOpacity={0.8} onPress={() => router.push("/(tabs)/(feed)/discover")} style={[styles.tabBtn, active === "Discover" && { backgroundColor: colors.primary }]}>
          <Compass size={13} color={active === "Discover" ? colors.primaryButtonText : colors.mutedForeground} />
          <Text style={[styles.tabText, { color: active === "Discover" ? colors.primaryButtonText : colors.mutedForeground }]}>Discover</Text>
        </TouchableOpacity>
      </View>
      <View style={{ width: 42 }} />
    </View>
  );
}

export default function DiscoverScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { currentUser } = useAppData();
  const [selected, setSelected] = useState<Category>("Events");

  const data = useMemo(() => {
    if (selected === "Marketplace") return MARKETPLACE;
    if (selected === "Trending") return TRENDING;
    if (selected === "Premium") return [{ id: "p1", title: "Premium access", price: "Unlock more", image: currentUser.avatar, sellerId: currentUser.id }];
    return mockEvents;
  }, [selected, currentUser.avatar, currentUser.id]);

  const renderItem = ({ item }: { item: any }) => {
    if (selected === "Trending") {
      return (
        <TouchableOpacity activeOpacity={0.8} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} onPress={() => router.push({ pathname: "/user-profile", params: { userId: item.userId, source: "feed" } })}>
          <Image source={{ uri: item.media ?? item.userAvatar }} style={styles.image} contentFit="cover" />
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>{item.userName}</Text>
          <Text style={[styles.cardMeta, { color: colors.mutedForeground }]} numberOfLines={1}>{item.content}</Text>
        </TouchableOpacity>
      );
    }
    if (selected === "Marketplace" || selected === "Premium") {
      const onPress = selected === "Marketplace"
        ? () => router.push({ pathname: "/user-profile", params: { userId: item.sellerId, source: "feed" } })
        : undefined;
      return (
        <TouchableOpacity activeOpacity={0.8} onPress={onPress} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Image source={{ uri: item.image }} style={styles.image} contentFit="cover" />
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>{item.title}</Text>
          <Text style={[styles.cardMeta, { color: colors.mutedForeground }]}>{item.price}</Text>
        </TouchableOpacity>
      );
    }
    return (
      <TouchableOpacity activeOpacity={0.8} onPress={() => router.push("/events")} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
        <Image source={{ uri: item.cover }} style={styles.image} contentFit="cover" />
        <Text style={[styles.cardTitle, { color: colors.foreground }]}>{item.title}</Text>
        <Text style={[styles.cardMeta, { color: colors.mutedForeground }]}>{item.date} · {item.location}</Text>
      </TouchableOpacity>
    );
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      {Platform.OS === "web" ? <Header topInset={insets.top} colors={colors} active="Discover" /> : <BlurView tint={colors.blurTint} intensity={60} style={styles.headerWrap}><Header topInset={insets.top} colors={colors} active="Discover" /></BlurView>}
      <View style={styles.section}>
        <Text style={[styles.title, { color: colors.foreground }]}>Explore</Text>
        <View style={styles.pills}>
          {CATEGORIES.map((cat) => (
            <TouchableOpacity
              key={cat}
              activeOpacity={0.8}
              onPress={() => setSelected(cat)}
              style={[styles.pill, { backgroundColor: colors.card, borderColor: colors.cardBorder }, selected === cat && { backgroundColor: colors.primary, borderColor: colors.primary }]}
            >
              <Text style={[styles.pillText, { color: selected === cat ? colors.primaryButtonText : colors.mutedForeground }]}>{cat}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
      <FlatList data={data} keyExtractor={(item: any) => item.id} renderItem={renderItem} showsVerticalScrollIndicator={false} contentContainerStyle={styles.list} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  headerWrap: { width: "100%" },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 10 },
  logoPill: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 7 },
  logoText: { fontSize: 12, fontWeight: "700" as const },
  tabsPill: { flexDirection: "row", borderRadius: 24, padding: 3 },
  tabBtn: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 21 },
  tabText: { fontSize: 12, fontWeight: "600" as const },
  section: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8 },
  title: { fontSize: 16, fontWeight: "700" as const, marginBottom: 10 },
  pills: { flexDirection: "row", gap: 8 },
  pill: { borderRadius: 18, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 9 },
  pillText: { fontSize: 12, fontWeight: "700" as const },
  list: { paddingHorizontal: 16, paddingBottom: 24, gap: 12 },
  card: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  image: { width: "100%", height: 180 },
  cardTitle: { fontSize: 14, fontWeight: "700" as const, paddingHorizontal: 12, paddingTop: 10 },
  cardMeta: { fontSize: 12, paddingHorizontal: 12, paddingTop: 4, paddingBottom: 12 },
});