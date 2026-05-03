import React, { useState, useCallback } from "react";
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  Share, Platform, Alert,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import {
  ArrowLeft, Bookmark, Share2, Star, MapPin, Package,
  CheckCircle, Truck, Store, Clock, MessageCircle, Phone, Flag, ThumbsUp, ThumbsDown,
} from "lucide-react-native";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/contexts/ThemeContext";
import { mockListings } from "@/mocks/marketplace";

const CONDITION_LABELS: Record<string, string> = {
  ny: "Ny",
  som_ny: "Som ny",
  god: "God stand",
  brukt: "Brukt",
};

export default function ListingDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [saved, setSaved] = useState(false);
  const [activeImage, setActiveImage] = useState(0);
  const [feedback, setFeedback] = useState<"like" | "dislike" | null>(null);

  const listing = mockListings.find((l) => l.id === id);
  if (!listing) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background, justifyContent: "center", alignItems: "center" }]}>
        <Text style={{ color: colors.foreground }}>Annonse ikke funnet</Text>
        <TouchableOpacity onPress={() => router.back()} style={{ marginTop: 16 }}>
          <Text style={{ color: colors.accent }}>Gå tilbake</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const handleContact = useCallback(() => {
    router.push({
      pathname: "/messages/chat",
      params: { userId: listing.sellerId, userName: listing.sellerName },
    });
  }, [listing]);

  const handleShare = useCallback(async () => {
    await Share.share({ message: `Se denne annonsen på KurdLove: ${listing.title} – ${listing.price}` });
  }, [listing]);

  const handleReport = useCallback(() => {
    Alert.alert("Rapporter annonse", "Hva vil du rapportere?", [
      { text: "Falsk annonse", onPress: () => Alert.alert("Takk", "Vi har mottatt rapporten din.") },
      { text: "Upassende innhold", onPress: () => Alert.alert("Takk", "Vi har mottatt rapporten din.") },
      { text: "Svindel", onPress: () => Alert.alert("Takk", "Vi har mottatt rapporten din.") },
      { text: "Avbryt", style: "cancel" },
    ]);
  }, []);

  const paddingTop = Platform.OS === "ios" ? insets.top : insets.top + 8;

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 320 }}
      >
        {/* Image gallery */}
        <View style={styles.gallery}>
          <Image
            source={{ uri: listing.images[activeImage] }}
            style={styles.mainImage}
            contentFit="cover"
            transition={200}
          />
          {/* Nav buttons */}
          <View style={[styles.topBar, { paddingTop: paddingTop + 4 }]}>
            <TouchableOpacity style={[styles.circleBtn, { backgroundColor: colors.card + "D0" }]} onPress={() => router.back()} activeOpacity={0.8}>
              <ArrowLeft size={20} color={colors.foreground} />
            </TouchableOpacity>
            <View style={styles.topBarRight}>
              <TouchableOpacity style={[styles.circleBtn, { backgroundColor: colors.card + "D0" }]} onPress={handleShare} activeOpacity={0.8}>
                <Share2 size={18} color={colors.foreground} />
              </TouchableOpacity>
              <TouchableOpacity style={[styles.circleBtn, { backgroundColor: colors.card + "D0" }]} onPress={() => setSaved((s) => !s)} activeOpacity={0.8}>
                <Bookmark size={18} color={saved ? colors.accent : colors.foreground} fill={saved ? colors.accent : "none"} />
              </TouchableOpacity>
            </View>
          </View>
          {/* Thumbnails */}
          {listing.images.length > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.thumbScroll} contentContainerStyle={styles.thumbRow}>
              {listing.images.map((img, i) => (
                <TouchableOpacity key={i} onPress={() => setActiveImage(i)} activeOpacity={0.8}>
                  <Image
                    source={{ uri: img }}
                    style={[styles.thumb, { borderColor: i === activeImage ? colors.accent : "transparent", borderWidth: 2 }]}
                    contentFit="cover"
                    transition={150}
                  />
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}
          {/* Type badge */}
          <View style={[styles.typeBadge, { backgroundColor: listing.type === "service" ? colors.accent : colors.primary }]}>
            <Text style={styles.typeBadgeText}>{listing.type === "service" ? "Tjeneste" : "Produkt"}</Text>
          </View>
        </View>

        {/* Body */}
        <View style={styles.body}>
          {/* Title & price */}
          <Text style={[styles.title, { color: colors.foreground }]}>{listing.title}</Text>
          {listing.titleKu && (
            <Text style={[styles.titleKu, { color: colors.mutedForeground }]}>{listing.titleKu}</Text>
          )}
          <View style={styles.priceRow}>
            <Text style={[styles.price, { color: colors.primary }]}>{listing.price}</Text>
            {listing.priceNote && (
              <Text style={[styles.priceNote, { color: colors.mutedForeground }]}>{listing.priceNote}</Text>
            )}
          </View>

          {/* Meta chips */}
          <View style={styles.metaRow}>
            <View style={[styles.chip, { backgroundColor: colors.secondary }]}>
              <MapPin size={12} color={colors.mutedForeground} />
              <Text style={[styles.chipText, { color: colors.mutedForeground }]}>{listing.city}, {listing.country}</Text>
            </View>
            <View style={[styles.chip, { backgroundColor: colors.secondary }]}>
              <Clock size={12} color={colors.mutedForeground} />
              <Text style={[styles.chipText, { color: colors.mutedForeground }]}>{listing.postedAt} siden</Text>
            </View>
            {listing.condition && (
              <View style={[styles.chip, { backgroundColor: colors.secondary }]}>
                <Package size={12} color={colors.mutedForeground} />
                <Text style={[styles.chipText, { color: colors.mutedForeground }]}>{CONDITION_LABELS[listing.condition]}</Text>
              </View>
            )}
          </View>

          {/* Delivery / pickup */}
          <View style={styles.logisticsRow}>
            {listing.delivery && (
              <View style={[styles.logChip, { backgroundColor: colors.success + "18" }]}>
                <Truck size={13} color={colors.success} />
                <Text style={[styles.logText, { color: colors.success }]}>Levering</Text>
              </View>
            )}
            {listing.pickup && (
              <View style={[styles.logChip, { backgroundColor: colors.info + "18" }]}>
                <Store size={13} color={colors.info} />
                <Text style={[styles.logText, { color: colors.info }]}>Henting</Text>
              </View>
            )}
          </View>

          {/* Description */}
          <View style={[styles.section, { borderTopColor: colors.border }]}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Beskrivelse</Text>
            <Text style={[styles.description, { color: colors.textSecondary }]}>{listing.description}</Text>
          </View>

          {/* Tags */}
          {listing.tags.length > 0 && (
            <View style={styles.tagsRow}>
              {listing.tags.map((tag) => (
                <View key={tag} style={[styles.tag, { backgroundColor: colors.accent + "18" }]}>
                  <Text style={[styles.tagText, { color: colors.accent }]}>#{tag}</Text>
                </View>
              ))}
            </View>
          )}

          {/* Seller card */}
          <View style={[styles.sellerCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Selger</Text>
            <TouchableOpacity
              style={styles.sellerRow}
              onPress={() => router.push({ pathname: "/user-profile", params: { userId: listing.sellerId, source: "marketplace" } })}
              activeOpacity={0.8}
            >
              <Image source={{ uri: listing.sellerAvatar }} style={styles.sellerAvatar} contentFit="cover" />
              <View style={styles.sellerInfo}>
                <View style={styles.sellerNameRow}>
                  <Text style={[styles.sellerName, { color: colors.foreground }]}>{listing.sellerName}</Text>
                  {listing.sellerVerified && <CheckCircle size={15} color={colors.info} fill={colors.info} />}
                </View>
                <View style={styles.ratingRow}>
                  <Star size={13} color={colors.gold} fill={colors.gold} />
                  <Text style={[styles.ratingVal, { color: colors.foreground }]}>{listing.sellerRating}</Text>
                  <Text style={[styles.ratingCount, { color: colors.mutedForeground }]}>({listing.sellerReviews} anmeldelser)</Text>
                </View>
              </View>
              <Text style={[styles.viewProfile, { color: colors.accent }]}>Se profil</Text>
            </TouchableOpacity>
          </View>

          {/* Stats */}
          <View style={[styles.statsRow, { borderTopColor: colors.border }]}>
            <Text style={[styles.statText, { color: colors.mutedForeground }]}>👁 {listing.views} visninger</Text>
            <Text style={[styles.statText, { color: colors.mutedForeground }]}>🔖 {listing.savedCount} lagret</Text>
          </View>

          {/* Report */}
          <TouchableOpacity style={styles.reportRow} onPress={handleReport} activeOpacity={0.7}>
            <Flag size={14} color={colors.mutedForeground} />
            <Text style={[styles.reportText, { color: colors.mutedForeground }]}>Rapporter annonse</Text>
          </TouchableOpacity>

          <View style={styles.feedbackSection}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Tilbakemelding</Text>
            <View style={styles.feedbackRow}>
              <TouchableOpacity
                style={[styles.feedbackBtn, { backgroundColor: feedback === "like" ? colors.success + "20" : colors.secondary, borderColor: feedback === "like" ? colors.success : colors.border }]}
                onPress={() => setFeedback((v) => (v === "like" ? null : "like"))}
                activeOpacity={0.8}
              >
                <ThumbsUp size={15} color={feedback === "like" ? colors.success : colors.foreground} />
                <Text style={[styles.feedbackText, { color: feedback === "like" ? colors.success : colors.foreground }]}>Lik</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.feedbackBtn, { backgroundColor: feedback === "dislike" ? colors.destructive + "20" : colors.secondary, borderColor: feedback === "dislike" ? colors.destructive : colors.border }]}
                onPress={() => setFeedback((v) => (v === "dislike" ? null : "dislike"))}
                activeOpacity={0.8}
              >
                <ThumbsDown size={15} color={feedback === "dislike" ? colors.destructive : colors.foreground} />
                <Text style={[styles.feedbackText, { color: feedback === "dislike" ? colors.destructive : colors.foreground }]}>Dislike</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </ScrollView>

      <View style={[styles.bottomBar, { backgroundColor: colors.background, borderTopColor: "#000000", paddingBottom: 64 }]}>
        <View style={styles.bottomPrice}>
          <Text style={[styles.bottomPriceLabel, { color: colors.mutedForeground }]}>Pris</Text>
          <Text style={[styles.bottomPriceVal, { color: colors.primary }]}>{listing.price}</Text>
        </View>
        <TouchableOpacity
          style={[styles.contactBtn, { backgroundColor: colors.primary }]}
          onPress={handleContact}
          activeOpacity={0.88}
        >
          <MessageCircle size={18} color="#fff" />
          <Text style={styles.contactBtnText}>Send melding</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  gallery: { position: "relative" },
  mainImage: { width: "100%", height: 340 },
  topBar: { position: "absolute", top: 0, left: 0, right: 0, flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 14 },
  topBarRight: { flexDirection: "row", gap: 8 },
  circleBtn: { width: 38, height: 38, borderRadius: 19, justifyContent: "center", alignItems: "center" },
  thumbScroll: { position: "absolute", bottom: 10, left: 0, right: 0 },
  thumbRow: { paddingHorizontal: 14, gap: 8 },
  thumb: { width: 52, height: 52, borderRadius: 10, overflow: "hidden" },
  typeBadge: { position: "absolute", bottom: 72, left: 14, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 },
  typeBadgeText: { color: "#fff", fontSize: 11, fontWeight: "700" as const },
  body: { padding: 16 },
  title: { fontSize: 20, fontWeight: "800" as const, lineHeight: 26, marginBottom: 4 },
  titleKu: { fontSize: 14, fontStyle: "italic" as const, marginBottom: 10 },
  priceRow: { flexDirection: "row", alignItems: "baseline", gap: 6, marginBottom: 14 },
  price: { fontSize: 24, fontWeight: "900" as const },
  priceNote: { fontSize: 13 },
  metaRow: { flexDirection: "row", flexWrap: "wrap" as const, gap: 8, marginBottom: 10 },
  chip: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12 },
  chipText: { fontSize: 12 },
  logisticsRow: { flexDirection: "row", gap: 8, marginBottom: 16 },
  logChip: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12 },
  logText: { fontSize: 12, fontWeight: "600" as const },
  section: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 16, marginBottom: 14 },
  sectionTitle: { fontSize: 15, fontWeight: "700" as const, marginBottom: 8 },
  description: { fontSize: 14, lineHeight: 22 },
  tagsRow: { flexDirection: "row", flexWrap: "wrap" as const, gap: 8, marginBottom: 16 },
  tag: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },
  tagText: { fontSize: 12, fontWeight: "600" as const },
  sellerCard: { borderRadius: 16, padding: 14, borderWidth: StyleSheet.hairlineWidth, marginBottom: 16 },
  sellerRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  sellerAvatar: { width: 48, height: 48, borderRadius: 24 },
  sellerInfo: { flex: 1 },
  sellerNameRow: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 3 },
  sellerName: { fontSize: 15, fontWeight: "700" as const },
  ratingRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  ratingVal: { fontSize: 13, fontWeight: "700" as const },
  ratingCount: { fontSize: 12 },
  viewProfile: { fontSize: 13, fontWeight: "600" as const },
  statsRow: { flexDirection: "row", gap: 20, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12, marginBottom: 12 },
  statText: { fontSize: 13 },
  reportRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 4 },
  reportText: { fontSize: 13 },
  feedbackSection: { marginTop: 12 },
  feedbackRow: { flexDirection: "row", gap: 10, marginTop: 8 },
  feedbackBtn: { flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth },
  feedbackText: { fontSize: 13, fontWeight: "700" as const },
  bottomBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  bottomPrice: { gap: 2 },
  bottomPriceLabel: { fontSize: 11 },
  bottomPriceVal: { fontSize: 18, fontWeight: "800" as const },
  contactBtn: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 24, paddingVertical: 13, borderRadius: 22 },
  contactBtnText: { color: "#fff", fontSize: 15, fontWeight: "700" as const },
});
