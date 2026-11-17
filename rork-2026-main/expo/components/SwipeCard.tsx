import React, { useState, useCallback } from "react";
import { View, StyleSheet, Platform, useWindowDimensions } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";

import { MapPin, BadgeCheck, Crown, Sparkles, Briefcase, ChevronUp, Lock } from "lucide-react-native";
import { router } from "expo-router";
import * as Haptics from "@/lib/ui/haptics";
import { useTheme } from "@/contexts/ThemeContext";
import type { UserProfile } from "@/types/domain";
import { LinearGradient } from "expo-linear-gradient";
import Avatar from "@/components/Avatar";
import { MemberTranslationField } from "@/components/translation/MemberTranslationField";

const WEB_MIN_STAGE_HEIGHT = 640;
const WEB_MAX_CARD_WIDTH = 560;
const NATIVE_MAX_CARD_HEIGHT = 680;

interface SwipeCardProps {
  profile: UserProfile;
  isTop?: boolean;
  preferredHeight?: number;
  translation?: Pick<React.ComponentProps<typeof MemberTranslationField>, "memberId" | "eligible" | "isAccessible">;
}

export default React.memo(function SwipeCard({ profile, isTop = false, preferredHeight, translation }: SwipeCardProps) {
  const { colors } = useTheme();
  const { width, height, fontScale } = useWindowDimensions();
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const profilePhotos = profile.photos.filter((photo) => photo.trim().length > 0);
  const photos = profilePhotos.length > 0 ? profilePhotos : profile.avatar.trim() ? [profile.avatar] : [];
  const isWeb = Platform.OS === "web";
  const stageWidth = isWeb ? Math.min(width - 18, WEB_MAX_CARD_WIDTH) : Math.min(width, 430);
  const cardWidth = isWeb ? stageWidth - 12 : stageWidth - 8;
  const isShortWeb = Platform.OS === "web" && height < WEB_MIN_STAGE_HEIGHT;
  const minWebCardHeight = isShortWeb ? 360 : 500;
  const webReservedChrome = isShortWeb ? 188 : 200;
  const availableWebCardHeight = Math.max(minWebCardHeight, height - webReservedChrome);
  const nativeCardHeight = preferredHeight != null
    ? Math.max(0, Math.min(preferredHeight, NATIVE_MAX_CARD_HEIGHT))
    : Math.min(height * 0.78, 700);
  const cardHeight = isWeb
    ? preferredHeight ?? Math.min(Math.max(availableWebCardHeight, height * 0.78), isShortWeb ? 560 : 760)
    : nativeCardHeight;
  const compactDetails = cardHeight < 440 || fontScale > 1.3;
  const canGoPreviousPhoto = activePhotoIdx > 0;
  const canGoNextPhoto = activePhotoIdx < photos.length - 1;

  const handlePhotoTap = useCallback((side: "left" | "right") => {
    if (side === "right" && activePhotoIdx < photos.length - 1) {
      setActivePhotoIdx((prev) => prev + 1);
    } else if (side === "left" && activePhotoIdx > 0) {
      setActivePhotoIdx((prev) => prev - 1);
    }
  }, [activePhotoIdx, photos.length]);

  const gradientColors = ["transparent", "rgba(16,23,19,0.34)", "rgba(16,23,19,0.94)"] as const;
  const badgeBgOnline = "rgba(16,23,19,0.78)";
  const badgeBgCompat = "rgba(16,23,19,0.78)";
  const chipBg = "rgba(16,23,19,0.72)";
  const webAccessibilityProps = Platform.OS === "web" && !isTop ? { "aria-hidden": true } : {};

  return (
    <View
      {...webAccessibilityProps}
      style={[styles.card, { backgroundColor: colors.card, width: cardWidth, height: cardHeight }, !isTop && styles.cardBehind]}
      testID={`swipe-card-${profile.id}`}
      accessibilityElementsHidden={!isTop}
      importantForAccessibility={isTop ? "auto" : "no-hide-descendants"}
    >
      <Avatar uri={photos[activePhotoIdx]} name={profile.name} style={[styles.photo, { backgroundColor: colors.secondary }]} transition={Platform.OS === "web" ? 0 : 200} blurRadius={profile.photoAccessLevel === "blur" ? 24 : 0} />
      {profile.photoAccessLevel === "blur" ? (
        <View pointerEvents="none" style={styles.privatePhotoBadge}>
          <Lock size={15} color="#FFFFFF" />
          <Text style={styles.privatePhotoText}>Private photos</Text>
        </View>
      ) : null}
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
          {profile.isSynthetic ? (
            <View testID="swipe-card-synthetic-badge" style={styles.syntheticPill}>
              <Sparkles size={12} color="#FFFFFF" />
              <Text style={styles.syntheticText}>AI test profile</Text>
            </View>
          ) : null}
          {profile.online && (
            <View style={[styles.onlinePill, { backgroundColor: badgeBgOnline }]}>
              <View style={[styles.onlineDotSmall, { backgroundColor: colors.onlineGreen }]} />
              <Text style={styles.onlineText}>Online</Text>
            </View>
          )}
          {profile.compatibility > 0 && (
            <View style={[styles.compatBadge, { backgroundColor: badgeBgCompat }]}>
              <Sparkles size={12} color={colors.gold} />
              <Text style={[styles.compatText, { color: colors.gold }]}>{profile.compatibility}%</Text>
            </View>
          )}
        </View>
        <View>
          <View style={styles.nameRow}>
            <Text translate={false} style={styles.name} numberOfLines={1}>{profile.name}{profile.age > 0 ? `, ${profile.age}` : ""}</Text>
            {profile.verified && <BadgeCheck size={18} color="#FFFFFF" style={styles.badge} />}
            {profile.premium && <Crown size={16} color={colors.gold} style={styles.badge} />}
          </View>
          <View style={styles.detailsRow}>
            <View style={styles.detailItem}>
              <MapPin size={13} color={colors.gold} />
              <Text translate={false} style={styles.detailText}>{profile.location}</Text>
            </View>
            {profile.occupation ? (
              <>
                <View style={styles.detailDot} />
                <View style={styles.detailItem}>
                  <Briefcase size={13} color={colors.gold} />
                  <Text style={styles.detailText}>{profile.occupation}</Text>
                </View>
              </>
            ) : null}
          </View>
          {!compactDetails && <MemberTranslationField kind="profile" id={profile.id} field="bio" original={profile.bio}
            memberId={translation?.memberId ?? ""} eligible={Boolean(translation?.eligible && isTop && !profile.isSynthetic)}
            isAccessible={() => isTop && Boolean(translation?.isAccessible())} actionColor="#FFFFFF" compact>
            {(text) => <Text translate={false} style={styles.bio} numberOfLines={2}>{text}</Text>}
          </MemberTranslationField>}
          {profile.isSynthetic ? (
            <View style={styles.syntheticDisclosure}>
              <Text style={styles.syntheticDisclosureText} numberOfLines={2}>
                {profile.syntheticDisclosure ?? "AI-generated beta test profile. This is not a real person."}
              </Text>
            </View>
          ) : null}
          {!compactDetails && <View style={styles.interestRow}>
            {profile.interests.slice(0, 4).map((interest) => (
              <View key={interest} style={[styles.interestChip, { backgroundColor: chipBg }]}>
                <Text style={styles.interestText}>{interest}</Text>
              </View>
            ))}
            {profile.interests.length > 4 && (
              <View style={styles.moreChip}>
                <Text style={styles.moreChipText}>+{profile.interests.length - 4}</Text>
              </View>
            )}
          </View>}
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
  card: { borderRadius: 8, overflow: "hidden", position: "absolute", alignSelf: "center" },
  cardBehind: { transform: [{ scale: 0.95 }], opacity: 0.7 },
  photo: { width: "100%", height: "100%" },
  privatePhotoBadge: { position: "absolute", top: 42, alignSelf: "center", zIndex: 7, height: 34, paddingHorizontal: 12, borderRadius: 999, backgroundColor: "rgba(16,23,19,0.78)", flexDirection: "row", alignItems: "center", gap: 7 },
  privatePhotoText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
  photoNavZones: { position: "absolute", top: 0, left: 0, right: 0, height: "55%", flexDirection: "row", zIndex: 5 },
  photoNavLeft: { flex: 1 },
  photoNavRight: { flex: 1 },
  photoDots: { position: "absolute", top: 10, left: 12, right: 12, flexDirection: "row", gap: 4, zIndex: 6 },
  photoDot: { flex: 1, height: 3, borderRadius: 1.5, backgroundColor: "rgba(255,255,255,0.3)" },
  photoDotActive: { backgroundColor: "rgba(255,255,255,0.9)" },
  gradient: { position: "absolute", bottom: 0, left: 0, right: 0, height: "55%" },
  infoContainer: { position: "absolute", bottom: 0, left: 0, right: 0, padding: 18 },
  topBadges: { flexDirection: "row", justifyContent: "flex-end", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 10 },
  syntheticPill: { flexDirection: "row", alignItems: "center", borderRadius: 999, paddingHorizontal: 9, paddingVertical: 5, gap: 5, backgroundColor: "rgba(16,23,19,0.84)", borderWidth: 1, borderColor: "rgba(255,255,255,0.62)" },
  syntheticText: { color: "#FFFFFF", fontSize: 11, fontWeight: "800" as const },
  onlinePill: { flexDirection: "row", alignItems: "center", borderRadius: 20, paddingHorizontal: 10, paddingVertical: 4, gap: 5 },
  onlineDotSmall: { width: 6, height: 6, borderRadius: 3 },
  onlineText: { color: "#FFFFFF", fontSize: 11, fontWeight: "700" as const },
  compatBadge: { flexDirection: "row", alignItems: "center", borderRadius: 20, paddingHorizontal: 10, paddingVertical: 4, gap: 4 },
  compatText: { fontSize: 12, fontWeight: "700" as const },
  nameRow: { flexDirection: "row", alignItems: "center", marginBottom: 6 },
  name: { color: "#FFFFFF", fontSize: 26, fontWeight: "800" as const, letterSpacing: 0, flexShrink: 1 },
  badge: { marginLeft: 6 },
  detailsRow: { flexDirection: "row", alignItems: "center", marginBottom: 8, flexWrap: "wrap" },
  detailItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  detailText: { color: "rgba(255,255,255,0.8)", fontSize: 13 },
  detailDot: { width: 3, height: 3, borderRadius: 1.5, backgroundColor: "rgba(255,255,255,0.4)", marginHorizontal: 8 },
  bio: { color: "rgba(255,255,255,0.75)", fontSize: 14, lineHeight: 20, marginBottom: 12 },
  syntheticDisclosure: { backgroundColor: "rgba(16,23,19,0.78)", borderLeftWidth: 3, borderLeftColor: "#F2C84B", borderRadius: 4, paddingHorizontal: 9, paddingVertical: 7, marginBottom: 10 },
  syntheticDisclosureText: { color: "rgba(255,255,255,0.94)", fontSize: 11, lineHeight: 15, fontWeight: "600" as const },
  interestRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  interestChip: { borderRadius: 20, paddingHorizontal: 12, paddingVertical: 5 },
  interestText: { color: "#FFFFFF", fontSize: 12, fontWeight: "600" as const },
  moreChip: { backgroundColor: "rgba(255,255,255,0.12)", borderRadius: 20, paddingHorizontal: 10, paddingVertical: 5 },
  moreChipText: { color: "rgba(255,255,255,0.6)", fontSize: 12, fontWeight: "600" as const },
  viewProfileBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5,
    marginTop: 10, minHeight: 44, borderRadius: 8, paddingVertical: 8, paddingHorizontal: 16,
    alignSelf: "center",
  },
  viewProfileText: { color: "rgba(255,255,255,0.9)", fontSize: 12, fontWeight: "600" as const },
});
