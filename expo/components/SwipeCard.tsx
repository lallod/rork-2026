import React, { useState, useCallback, useEffect } from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { Image } from "expo-image";
import { MapPin, BadgeCheck, Crown, Sparkles, Star, ChevronUp } from "lucide-react-native";
import { router } from "expo-router";
import * as Haptics from "expo-haptics";
import { useTheme } from "@/contexts/ThemeContext";
import { UserProfile } from "@/mocks/users";
import { LinearGradient } from "expo-linear-gradient";
import { BlurView } from "expo-blur";

interface SwipeCardProps {
  profile: UserProfile;
  isTop?: boolean;
  bottomOffset?: number;
}

export default React.memo(function SwipeCard({ profile, isTop = false, bottomOffset = 120 }: SwipeCardProps) {
  const { colors } = useTheme();
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const photos = profile.photos.length > 0 ? profile.photos : [profile.avatar];

  const handlePhotoTap = useCallback((side: "left" | "right") => {
    if (side === "right" && activePhotoIdx < photos.length - 1) {
      setActivePhotoIdx((prev) => prev + 1);
    } else if (side === "left" && activePhotoIdx > 0) {
      setActivePhotoIdx((prev) => prev - 1);
    }
  }, [activePhotoIdx, photos.length]);

  useEffect(() => {
    console.log("[SwipeCard] render", { profileId: profile.id, isTop, activePhotoIdx });
  }, [activePhotoIdx, isTop, profile.id]);

  const isNewMember = profile.lastActive === "Now" || profile.lastActive?.includes("m ago");

  const gradientBottom: readonly [string, string, string, string, string] = [
    "rgba(251,247,250,0)",
    "rgba(251,247,250,0.08)",
    "rgba(251,247,250,0.24)",
    "rgba(47,29,46,0.66)",
    "rgba(47,29,46,0.92)",
  ];

  return (
    <View style={styles.card} testID={`swipe-card-${profile.id}`}>
      <Image
        source={{ uri: photos[activePhotoIdx] }}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        transition={200}
      />

      {isTop && photos.length > 1 && (
        <View style={styles.photoNavZones}>
          <TouchableOpacity style={styles.photoNavLeft} activeOpacity={1} onPress={() => handlePhotoTap("left")} />
          <TouchableOpacity style={styles.photoNavRight} activeOpacity={1} onPress={() => handlePhotoTap("right")} />
        </View>
      )}

      <LinearGradient
        colors={["rgba(251,247,250,0.06)", "rgba(251,247,250,0.02)", "transparent"]}
        locations={[0, 0.45, 1]}
        style={styles.topGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
      />
      <BlurView intensity={22} tint={colors.isDark ? "dark" : "light"} style={[styles.bottomBlur, { height: bottomOffset + 210 }]} />
      <LinearGradient
        colors={gradientBottom}
        locations={[0, 0.22, 0.5, 0.78, 1]}
        style={[styles.bottomGradient, { height: bottomOffset + 255 }]}
      />

      {photos.length > 1 && (
        <View style={styles.photoDots}>
          {photos.map((_, idx) => (
            <View
              key={idx}
              style={[
                styles.photoDot,
                idx === activePhotoIdx ? styles.photoDotActive : styles.photoDotInactive,
              ]}
            />
          ))}
        </View>
      )}

      <View style={[styles.infoContainer, { paddingBottom: bottomOffset + 14 }]}>
        {isNewMember && (
          <View style={[styles.newBadge, { backgroundColor: colors.gold + "33", borderColor: colors.gold + "66" }]}>
            <Star size={10} color={colors.gold} fill={colors.gold} />
            <Text style={[styles.newBadgeText, { color: colors.gold }]}>New Member</Text>
          </View>
        )}

        <View style={styles.nameRow}>
          <Text style={styles.name} numberOfLines={1}>
            {profile.name.split(" ")[0]}, {profile.age}
          </Text>
          {profile.verified && <BadgeCheck size={22} color={colors.primary} style={styles.badge} />}
          {profile.premium && <Crown size={18} color={colors.gold} style={styles.badge} />}
        </View>

        {profile.bio ? (
          <Text style={styles.bio} numberOfLines={2}>{profile.bio}</Text>
        ) : null}

        <View style={styles.metaRow}>
          <View style={styles.metaItem}>
            <MapPin size={13} color={colors.accent} />
            <Text style={styles.metaText}>{profile.location}</Text>
          </View>
          {profile.online && (
            <>
              <View style={styles.metaDot} />
              <View style={styles.metaItem}>
                <View style={[styles.onlineDot, { backgroundColor: colors.success }]} />
                <Text style={[styles.metaText, { color: colors.success }]}>Online now</Text>
              </View>
            </>
          )}
        </View>

        <View style={styles.interestRow}>
          {profile.interests.slice(0, 3).map((interest) => (
            <View key={interest} style={[styles.chip, { backgroundColor: colors.accent + "28" }]}>
              <Text style={[styles.chipText, { color: colors.accent }]}>{interest}</Text>
            </View>
          ))}
          {profile.compatibility >= 85 && (
            <View style={[styles.chip, { backgroundColor: colors.primary + "55", borderColor: colors.primary + "88", borderWidth: 1 }]}>
              <Sparkles size={10} color={colors.primaryButtonText} />
              <Text style={[styles.chipText, { color: colors.primaryButtonText }]}>{profile.compatibility}% match</Text>
            </View>
          )}
        </View>

        {isTop && (
          <TouchableOpacity
            style={[styles.viewProfileBtn, { backgroundColor: colors.cardAlt, borderColor: colors.cardBorder }]}
            activeOpacity={0.75}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              router.push({ pathname: "/user-profile", params: { userId: profile.id, source: "swipe" } });
            }}
          >
            <ChevronUp size={14} color={colors.primary} />
            <Text style={styles.viewProfileText}>View Full Profile</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    flex: 1,
    backgroundColor: "#FBF7FA",
  },
  topGradient: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 160,
    zIndex: 1,
  },
  bottomGradient: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 1,
  },
  bottomBlur: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 0,
  },
  photoNavZones: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    zIndex: 5,
  },
  photoNavLeft: { flex: 1 },
  photoNavRight: { flex: 1 },
  photoDots: {
    position: "absolute",
    top: 14,
    left: 14,
    right: 14,
    flexDirection: "row",
    gap: 4,
    zIndex: 6,
  },
  photoDot: { flex: 1, height: 3, borderRadius: 2 },
  photoDotActive: { backgroundColor: "rgba(76,25,76,0.95)" },
  photoDotInactive: { backgroundColor: "rgba(76,25,76,0.28)" },
  infoContainer: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 20,
    paddingTop: 16,
    zIndex: 6,
  },
  newBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    alignSelf: "flex-start",
    marginBottom: 8,
  },
  newBadgeText: {
    fontSize: 11,
    fontWeight: "700" as const,
    letterSpacing: 0.3,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 5,
    flexWrap: "wrap",
  },
  name: {
    color: "#2F1D2E",
    fontSize: 30,
    fontWeight: "800" as const,
    letterSpacing: -0.5,
    flexShrink: 1,
  },
  badge: { marginLeft: 6 },
  bio: {
    color: "#2F1D2E",
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 8,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 8,
    flexWrap: "wrap",
  },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  metaText: { color: "#6A5669", fontSize: 13, fontWeight: "500" as const },
  metaDot: { width: 3, height: 3, borderRadius: 1.5, backgroundColor: "rgba(76,25,76,0.20)", marginHorizontal: 8 },
  onlineDot: { width: 8, height: 8, borderRadius: 4 },
  interestRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 12,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chipText: {
    fontSize: 12,
    fontWeight: "600" as const,
  },
  viewProfileBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 22,
    paddingVertical: 9,
    paddingHorizontal: 20,
    borderWidth: 1,
    alignSelf: "center",
  },
  viewProfileText: {
    color: "#2F1D2E",
    fontSize: 13,
    fontWeight: "600" as const,
  },
});
