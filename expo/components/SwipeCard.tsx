import React, { useState, useCallback, useEffect } from "react";
import { View, Text, StyleSheet, TouchableOpacity, Dimensions, Platform } from "react-native";
import { Image } from "expo-image";
import { MapPin, BadgeCheck, Crown, Sparkles, Globe, Star } from "lucide-react-native";
import { router } from "expo-router";
import * as Haptics from "expo-haptics";
import { useTheme } from "@/contexts/ThemeContext";
import { UserProfile } from "@/mocks/users";
import { LinearGradient } from "expo-linear-gradient";

const { width: SCREEN_WIDTH } = Dimensions.get("window");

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
  const chipBg = "rgba(255,255,255,0.18)";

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
        colors={["rgba(0,0,0,0.55)", "transparent"]}
        style={styles.topGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
      />
      <LinearGradient
        colors={["transparent", "rgba(0,0,0,0.2)", "rgba(0,0,0,0.75)", "rgba(0,0,0,0.95)"]}
        locations={[0, 0.3, 0.65, 1]}
        style={[styles.bottomGradient, { height: bottomOffset + 260 }]}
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

      <View style={[styles.infoContainer, { paddingBottom: bottomOffset + 12 }]}>
        {isNewMember && (
          <View style={styles.newBadge}>
            <Star size={10} color="#FFD700" fill="#FFD700" />
            <Text style={styles.newBadgeText}>New Member</Text>
          </View>
        )}

        <View style={styles.nameRow}>
          <Text style={styles.name} numberOfLines={1}>
            {profile.name.split(" ")[0]}, {profile.age}
          </Text>
          {profile.verified && <BadgeCheck size={22} color="#fff" style={styles.badge} />}
          {profile.premium && <Crown size={18} color="#FFD700" style={styles.badge} />}
        </View>

        {profile.bio ? (
          <Text style={styles.bio} numberOfLines={2}>{profile.bio}</Text>
        ) : null}

        <View style={styles.metaRow}>
          <View style={styles.metaItem}>
            <MapPin size={13} color="rgba(255,255,255,0.75)" />
            <Text style={styles.metaText}>{profile.location}</Text>
          </View>
          {profile.online && (
            <>
              <View style={styles.metaDot} />
              <View style={styles.metaItem}>
                <View style={styles.onlineDot} />
                <Text style={[styles.metaText, { color: "#4ade80" }]}>Online now</Text>
              </View>
            </>
          )}
        </View>

        <View style={styles.interestRow}>
          {profile.interests.slice(0, 3).map((interest) => (
            <View key={interest} style={[styles.chip, { backgroundColor: chipBg }]}>
              <Text style={styles.chipText}>{interest}</Text>
            </View>
          ))}
          {profile.compatibility >= 85 && (
            <View style={[styles.chip, { backgroundColor: "rgba(139,92,246,0.5)", borderColor: "rgba(139,92,246,0.6)", borderWidth: 1 }]}>
              <Sparkles size={10} color="#c4b5fd" />
              <Text style={[styles.chipText, { color: "#c4b5fd" }]}>{profile.compatibility}% match</Text>
            </View>
          )}
        </View>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    flex: 1,
    backgroundColor: "#1a1a1a",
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
  photoDotActive: { backgroundColor: "rgba(255,255,255,0.95)" },
  photoDotInactive: { backgroundColor: "rgba(255,255,255,0.3)" },
  infoContainer: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 22,
    paddingTop: 20,
    zIndex: 6,
  },
  newBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(255,215,0,0.2)",
    borderWidth: 1,
    borderColor: "rgba(255,215,0,0.4)",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    alignSelf: "flex-start",
    marginBottom: 10,
  },
  newBadgeText: {
    color: "#FFD700",
    fontSize: 11,
    fontWeight: "700" as const,
    letterSpacing: 0.3,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 8,
    flexWrap: "wrap",
  },
  name: {
    color: "#fff",
    fontSize: 30,
    fontWeight: "800" as const,
    letterSpacing: -0.5,
    flexShrink: 1,
  },
  badge: { marginLeft: 6 },
  bio: {
    color: "rgba(255,255,255,0.8)",
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 10,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
    flexWrap: "wrap",
  },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  metaText: { color: "rgba(255,255,255,0.75)", fontSize: 13, fontWeight: "500" as const },
  metaDot: { width: 3, height: 3, borderRadius: 1.5, backgroundColor: "rgba(255,255,255,0.35)", marginHorizontal: 8 },
  onlineDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#4ade80" },
  interestRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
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
    color: "rgba(255,255,255,0.9)",
    fontSize: 12,
    fontWeight: "600" as const,
  },
});
