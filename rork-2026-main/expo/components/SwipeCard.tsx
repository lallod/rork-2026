import React, { useState, useCallback } from "react";
import { View, Text, StyleSheet, Platform, TouchableOpacity, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import { MapPin, BadgeCheck, Crown, Sparkles, Briefcase, ChevronUp } from "lucide-react-native";
import { router } from "expo-router";
import * as Haptics from "@/lib/ui/haptics";
import { useTheme } from "@/contexts/ThemeContext";
import { UserProfile } from "@/mocks/users";
import { LinearGradient } from "expo-linear-gradient";

const WEB_MIN_STAGE_HEIGHT = 640;
const WEB_MAX_CARD_WIDTH = 560;

interface SwipeCardProps {
  profile: UserProfile;
  isTop?: boolean;
  preferredHeight?: number;
}

export default React.memo(function SwipeCard({ profile, isTop = false, preferredHeight }: SwipeCardProps) {
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const photos = profile.photos.length > 0 ? profile.photos : [profile.avatar];
  const stageWidth = Platform.OS === "web" ? Math.min(width - 18, WEB_MAX_CARD_WIDTH) : Math.min(width, 430);
  const cardWidth = stageWidth - 12;
  const isShortWeb = Platform.OS === "web" && height < WEB_MIN_STAGE_HEIGHT;
  const minWebCardHeight = isShortWeb ? 360 : 500;
  const webReservedChrome = isShortWeb ? 188 : 200;
  const availableWebCardHeight = Math.max(minWebCardHeight, height - webReservedChrome);
  const cardHeight = Platform.OS === "web"
    ? preferredHeight ?? Math.min(Math.max(availableWebCardHeight, height * 0.78), isShortWeb ? 560 : 760)
    : Math.min(height * 0.74, 620);
  const canGoPreviousPhoto = activePhotoIdx > 0;
  const canGoNextPhoto = activePhotoIdx < photos.length - 1;

  const handlePhotoTap = useCallback((side: "left" | "right") => {
    if (side === "right" && activePhotoIdx < photos.length - 1) {
      setActivePhotoIdx((prev) => prev + 1);
    } else if (side === "left" && activePhotoIdx > 0) {
      setActivePhotoIdx((prev) => prev - 1);
    }
  }, [activePhotoIdx, photos.length]);

  const gradientColors = colors.isDark
    ? ["transparent", "rgba(15,15,20,0.35)", "rgba(15,15,20,0.92)"] as const
    : ["transparent", "rgba(76,25,76,0.25)", "rgba(47,29,46,0.90)"] as const;

  const badgeBgOnline = colors.isDark ? "rgba(74,158,110,0.22)" : "rgba(39,174,96,0.18)";
  const badgeBgCompat = colors.isDark ? "rgba(232,168,124,0.22)" : "rgba(214,133,198,0.2)";
  const chipBg = colors.isDark ? "rgba(232,168,124,0.22)" : "rgba(214,133,198,0.2)";
  const webAccessibilityProps = Platform.OS === "web" && !isTop ? { "aria-hidden": true } : {};

  return (
    <View
      {...webAccessibilityProps}
      style={[styles.card, { backgroundColor: colors.card, width: cardWidth, height: cardHeight }, !isTop && styles.cardBehind]}
      testID={`swipe-card-${profile.id}`}
      accessibilityElementsHidden={!isTop}
      importantForAccessibility={isTop ? "auto" : "no-hide-descendants"}
    >
      <Image source={{ uri: photos[activePhotoIdx] }} style={[styles.photo, { backgroundColor: colors.secondary }]} contentFit="cover" transition={Platform.OS === "web" ? 0 : 200} />
      {isTop && photos.length > 1 && (
        <View style={styles.photoNavZones}>
          <TouchableOpacity testID={`swipe-card-${profile.id}-previous-photo`} accessibilityRole="button" accessibilityLabel={`Previous photo for ${profile.name}`} accessibilityState={{ disabled: !canGoPreviousPhoto }} aria-disabled={!canGoPreviousPhoto} style={styles.photoNavLeft} activeOpacity={1} disabled={!canGoPreviousPhoto} onPress={() => handlePhotoTap("left")} />
          <TouchableOpacity testID={`swipe-card-${profile.id}-next-photo`} accessibilityRole="button" accessibilityLabel={`Next photo for ${profile.name}`} accessibilityState={{ disabled: !canGoNextPhoto }} aria-disabled={!canGoNextPhoto} style={styles.photoNavRight} activeOpacity={1} disabled={!canGoNextPhoto} onPress={() => handlePhotoTap("right")} />
        </View>
      )}
      {photos.length > 1 && (
        <View style={styles.photoDots}>
          {photos.map((_, idx) => (
            <View key={idx} style={[styles.photoDot, idx === activePhotoIdx && styles.photoDotActive]} />
          ))}
        </View>
      )}
      <LinearGradient colors={gradientColors} locations={[0.35, 0.6, 1]} style={styles.gradient} />
      <View style={styles.infoContainer}>
        <View style={styles.topBadges}>
          {profile.online && (
            <View style={[styles.onlinePill, { backgroundColor: badgeBgOnline }]}>
              <View style={[styles.onlineDotSmall, { backgroundColor: colors.onlineGreen }]} />
              <Text style={[styles.onlineText, { color: colors.onlineGreen }]}>Online</Text>
            </View>
          )}
          <View style={[styles.compatBadge, { backgroundColor: badgeBgCompat }]}>
            <Sparkles size={12} color={colors.accent} />
            <Text style={[styles.compatText, { color: colors.accent }]}>{profile.compatibility}%</Text>
          </View>
        </View>
        <View>
          <View style={styles.nameRow}>
            <Text style={styles.name}>{profile.name}, {profile.age}</Text>
            {profile.verified && <BadgeCheck size={18} color="#FFFFFF" style={styles.badge} />}
            {profile.premium && <Crown size={16} color={colors.gold} style={styles.badge} />}
          </View>
          <View style={styles.detailsRow}>
            <View style={styles.detailItem}>
              <MapPin size={13} color={colors.accent} />
              <Text style={styles.detailText}>{profile.location}</Text>
            </View>
            <View style={styles.detailDot} />
            <View style={styles.detailItem}>
              <Briefcase size={13} color={colors.accent} />
              <Text style={styles.detailText}>{profile.occupation}</Text>
            </View>
          </View>
          <Text style={styles.bio} numberOfLines={2}>{profile.bio}</Text>
          <View style={styles.interestRow}>
            {profile.interests.slice(0, 4).map((interest) => (
              <View key={interest} style={[styles.interestChip, { backgroundColor: chipBg }]}>
                <Text style={[styles.interestText, { color: colors.accent }]}>{interest}</Text>
              </View>
            ))}
            {profile.interests.length > 4 && (
              <View style={styles.moreChip}>
                <Text style={styles.moreChipText}>+{profile.interests.length - 4}</Text>
              </View>
            )}
          </View>
          {isTop ? (
            <TouchableOpacity
              testID="swipe-card-view-profile"
              accessibilityRole="button"
              accessibilityLabel={`View full dating profile for ${profile.name}`}
              style={[styles.viewProfileBtn, { backgroundColor: "rgba(255,255,255,0.15)" }]}
              activeOpacity={0.7}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                router.push({ pathname: "/user-profile", params: { userId: profile.id, source: "swipe" } });
              }}
            >
              <ChevronUp size={14} color="rgba(255,255,255,0.9)" />
              <Text style={styles.viewProfileText}>View Full Profile</Text>
            </TouchableOpacity>
          ) : (
            <View style={[styles.viewProfileBtn, { backgroundColor: "rgba(255,255,255,0.15)" }]}>
              <ChevronUp size={14} color="rgba(255,255,255,0.9)" />
              <Text style={styles.viewProfileText}>View Full Profile</Text>
            </View>
          )}
        </View>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  card: { borderRadius: 22, overflow: "hidden", position: "absolute", alignSelf: "center" },
  cardBehind: { transform: [{ scale: 0.95 }], opacity: 0.7 },
  photo: { width: "100%", height: "100%" },
  photoNavZones: { position: "absolute", top: 0, left: 0, right: 0, height: "55%", flexDirection: "row", zIndex: 5 },
  photoNavLeft: { flex: 1 },
  photoNavRight: { flex: 1 },
  photoDots: { position: "absolute", top: 10, left: 12, right: 12, flexDirection: "row", gap: 4, zIndex: 6 },
  photoDot: { flex: 1, height: 3, borderRadius: 1.5, backgroundColor: "rgba(255,255,255,0.3)" },
  photoDotActive: { backgroundColor: "rgba(255,255,255,0.9)" },
  gradient: { position: "absolute", bottom: 0, left: 0, right: 0, height: "55%" },
  infoContainer: { position: "absolute", bottom: 0, left: 0, right: 0, padding: 18 },
  topBadges: { flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: 8, marginBottom: 10 },
  onlinePill: { flexDirection: "row", alignItems: "center", borderRadius: 20, paddingHorizontal: 10, paddingVertical: 4, gap: 5 },
  onlineDotSmall: { width: 6, height: 6, borderRadius: 3 },
  onlineText: { fontSize: 11, fontWeight: "600" as const },
  compatBadge: { flexDirection: "row", alignItems: "center", borderRadius: 20, paddingHorizontal: 10, paddingVertical: 4, gap: 4 },
  compatText: { fontSize: 12, fontWeight: "700" as const },
  nameRow: { flexDirection: "row", alignItems: "center", marginBottom: 6 },
  name: { color: "#FFFFFF", fontSize: 26, fontWeight: "800" as const, letterSpacing: 0 },
  badge: { marginLeft: 6 },
  detailsRow: { flexDirection: "row", alignItems: "center", marginBottom: 8, flexWrap: "wrap" },
  detailItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  detailText: { color: "rgba(255,255,255,0.8)", fontSize: 13 },
  detailDot: { width: 3, height: 3, borderRadius: 1.5, backgroundColor: "rgba(255,255,255,0.4)", marginHorizontal: 8 },
  bio: { color: "rgba(255,255,255,0.75)", fontSize: 14, lineHeight: 20, marginBottom: 12 },
  interestRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  interestChip: { borderRadius: 20, paddingHorizontal: 12, paddingVertical: 5 },
  interestText: { fontSize: 12, fontWeight: "500" as const },
  moreChip: { backgroundColor: "rgba(255,255,255,0.12)", borderRadius: 20, paddingHorizontal: 10, paddingVertical: 5 },
  moreChipText: { color: "rgba(255,255,255,0.6)", fontSize: 12, fontWeight: "600" as const },
  viewProfileBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5,
    marginTop: 10, minHeight: 40, borderRadius: 20, paddingVertical: 8, paddingHorizontal: 16,
    alignSelf: "center",
  },
  viewProfileText: { color: "rgba(255,255,255,0.9)", fontSize: 12, fontWeight: "600" as const },
});
