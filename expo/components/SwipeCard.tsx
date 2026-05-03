import React, { useState, useCallback, useEffect } from "react";
import { View, Text, StyleSheet, TouchableOpacity, Pressable } from "react-native";
import { Image } from "expo-image";
import { BadgeCheck, Crown, Globe2 } from "lucide-react-native";
import { router } from "expo-router";
import * as Haptics from "expo-haptics";
import { useTheme } from "@/contexts/ThemeContext";
import { UserProfile } from "@/mocks/users";
import { LinearGradient } from "expo-linear-gradient";

interface SwipeCardProps {
  profile: UserProfile;
  isTop?: boolean;
  bottomOffset?: number;
  compact?: boolean;
}

export default React.memo(function SwipeCard({ profile, isTop = false, bottomOffset = 120, compact = false }: SwipeCardProps) {
  const { colors } = useTheme();
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const photos = profile.photos.length > 0 ? profile.photos : [profile.avatar];

  const handlePhotoTap = useCallback((side: "left" | "right") => {
    if (side === "right" && activePhotoIdx < photos.length - 1) setActivePhotoIdx((prev) => prev + 1);
    else if (side === "left" && activePhotoIdx > 0) setActivePhotoIdx((prev) => prev - 1);
  }, [activePhotoIdx, photos.length]);

  useEffect(() => {
    console.log("[SwipeCard] render", { profileId: profile.id, isTop, activePhotoIdx });
  }, [activePhotoIdx, isTop, profile.id]);

  const isNewMember = profile.lastActive === "Now" || profile.lastActive?.includes("m ago");

  return (
    <Pressable
      style={styles.card}
      testID={`swipe-card-${profile.id}`}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        router.push({ pathname: "/user-profile", params: { userId: profile.id, source: "swipe" } });
      }}
    >
      <Image source={{ uri: photos[activePhotoIdx] }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />

      {isTop && photos.length > 1 && (
        <View style={styles.photoNavZones}>
          <TouchableOpacity style={styles.photoNavLeft} activeOpacity={1} onPress={() => handlePhotoTap("left")} />
          <TouchableOpacity style={styles.photoNavRight} activeOpacity={1} onPress={() => handlePhotoTap("right")} />
        </View>
      )}

      <LinearGradient
        colors={["rgba(251,247,250,0)", "rgba(251,247,250,0.02)", "rgba(76,25,76,0.14)", "rgba(76,25,76,0.52)", "rgba(47,29,46,0.94)"]}
        locations={[0, 0.14, 0.34, 0.72, 1]}
        style={[styles.bottomGradient, { height: bottomOffset + 180 }]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
      />

      {photos.length > 1 && (
        <View style={styles.photoDots}>
          {photos.map((_, idx) => (
            <View key={idx} style={[styles.photoDot, idx === activePhotoIdx ? styles.photoDotActive : styles.photoDotInactive]} />
          ))}
        </View>
      )}

      <View style={[styles.infoContainer, compact && styles.infoContainerCompact, { paddingBottom: bottomOffset - 6 }]}>
        {isNewMember && (
          <View style={[styles.newBadge, { backgroundColor: colors.primary + "0E", borderColor: colors.primary + "1A" }]}>
            <Text style={[styles.newBadgeText, { color: colors.primary }]}>New Member</Text>
          </View>
        )}

        <View style={styles.nameRow}>
          <Text style={styles.name} numberOfLines={1}>
            {profile.name.split(" ")[0]}, {profile.age}
          </Text>
          {profile.verified && <BadgeCheck size={22} color={colors.primary} style={styles.badge} />}
          {isNewMember && (
            <View style={[styles.newBadge, { backgroundColor: "rgba(255,255,255,0.14)", borderColor: "rgba(255,255,255,0.2)", marginLeft: 6, marginBottom: 0 }]}>
              <Text style={styles.newBadgeText}>New Member</Text>
            </View>
          )}
          {profile.premium && <Crown size={18} color={colors.gold} style={styles.badge} />}
        </View>

        {profile.bio ? <Text style={styles.bio} numberOfLines={2}>{profile.bio}</Text> : null}

        <View style={styles.metaRow}>
          <View style={styles.metaItem}>
            <Text style={styles.metaText}>{profile.location}</Text>
          </View>
          <View style={styles.metaDot} />
          <View style={styles.metaItem}>
            <Text style={styles.dialectText}>{profile.kurdishDialect}</Text>
          </View>
        </View>

        <View style={styles.metaRow}>
          <View style={styles.metaItem}>
            <Globe2 size={12} color={colors.accent} />
            <Text style={styles.metaText}>{profile.dating.lookingFor}</Text>
          </View>
          <View style={styles.metaDot} />
          <View style={styles.metaItem}>
            <Text style={styles.metaText} numberOfLines={1}>{profile.distance}</Text>
          </View>
          {profile.languages?.length ? (
            <>
              <View style={styles.metaDot} />
              <View style={styles.metaItem}>
                <Text style={styles.metaText} numberOfLines={1}>{profile.languages.slice(0, 2).join(" • ")}</Text>
              </View>
            </>
          ) : null}
          {profile.online && (
            <>
              <View style={styles.metaDot} />
              <View style={styles.metaItem}>
                <View style={[styles.onlineDot, { backgroundColor: "#FFFFFF" }]} />
                <Text style={styles.onlineText}>Online now</Text>
              </View>
            </>
          )}
        </View>

        <View style={styles.interestRow}>
          {profile.interests.slice(0, 2).map((interest) => (
            <View key={interest} style={[styles.chip, { backgroundColor: colors.primary + "0C" }]}>
              <Text style={[styles.chipText, { color: colors.primary }]}>{interest}</Text>
            </View>
          ))}
          {profile.relationshipGoal ? (
            <View style={[styles.chip, { backgroundColor: colors.accent + "0E", borderColor: colors.accent + "18", borderWidth: 1 }]}>
              <Text style={[styles.chipText, { color: colors.accent }]}>{profile.relationshipGoal}</Text>
            </View>
          ) : null}
        </View>

      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  card: { flex: 1, backgroundColor: "#FBF7FA" },
  bottomGradient: { position: "absolute", bottom: 0, left: 0, right: 0, zIndex: 1 },
  photoNavZones: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, flexDirection: "row", zIndex: 5 },
  photoNavLeft: { flex: 1 },
  photoNavRight: { flex: 1 },
  photoDots: { position: "absolute", top: 12, left: 12, right: 12, flexDirection: "row", gap: 4, zIndex: 6 },
  photoDot: { flex: 1, height: 3, borderRadius: 2 },
  photoDotActive: { backgroundColor: "rgba(76,25,76,0.95)" },
  photoDotInactive: { backgroundColor: "rgba(76,25,76,0.28)" },
  infoContainer: { position: "absolute", bottom: 0, left: 0, right: 0, paddingHorizontal: 16, paddingTop: 10, zIndex: 6 },
  infoContainerCompact: { paddingTop: 8 },
  newBadge: { flexDirection: "row", alignItems: "center", gap: 4, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20, alignSelf: "flex-start", marginBottom: 8 },
  newBadgeText: { fontSize: 9, fontWeight: "700" as const, letterSpacing: 0.2, color: "#FFFFFF" },
  nameRow: { flexDirection: "row", alignItems: "center", marginBottom: 4, flexWrap: "wrap" },
  name: { color: "#2F1D2E", fontSize: 27, fontWeight: "800" as const, letterSpacing: -0.5, flexShrink: 1 },
  badge: { marginLeft: 6 },
  bio: { color: "#2F1D2E", fontSize: 13, lineHeight: 18, marginBottom: 3 },
  metaRow: { flexDirection: "row", alignItems: "center", marginBottom: 3, flexWrap: "wrap" },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  metaText: { color: "#6A5669", fontSize: 12, fontWeight: "500" as const },
  dialectText: { color: "#FFFFFF", fontSize: 12, fontWeight: "600" as const },
  metaDot: { width: 3, height: 3, borderRadius: 1.5, backgroundColor: "rgba(76,25,76,0.20)", marginHorizontal: 8 },
  onlineDot: { width: 8, height: 8, borderRadius: 4 },
  onlineText: { color: "#FFFFFF", fontSize: 12, fontWeight: "500" as const },
  interestRow: { flexDirection: "row", flexWrap: "wrap", gap: 5, marginBottom: 0 },
  chip: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
  chipText: { fontSize: 11, fontWeight: "600" as const },
});