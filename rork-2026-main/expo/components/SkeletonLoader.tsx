import React, { useEffect, useRef } from "react";
import { View, StyleSheet, Animated, Platform, useWindowDimensions } from "react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";

const USE_NATIVE_DRIVER = Platform.OS !== "web";
const GRID_GAP = 8;
const PROFILE_GRID_GAP = 2;

function SkeletonPulse({ style, color }: { style?: object; color: string }) {
  const reducedMotion = useReducedMotion();
  const opacity = useRef(new Animated.Value(0.3)).current;

  useEffect(() => {
    if (reducedMotion) { opacity.setValue(0.5); return; }
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.7, duration: 800, useNativeDriver: USE_NATIVE_DRIVER }),
        Animated.timing(opacity, { toValue: 0.3, duration: 800, useNativeDriver: USE_NATIVE_DRIVER }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, [opacity, reducedMotion]);

  return <Animated.View style={[styles.bone, { backgroundColor: color }, style, { opacity }]} />;
}

export function FeedSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={styles.container}>
      <View style={styles.storiesSkeletonRow}>
        {Array.from({ length: 5 }).map((_, i) => (
          <View key={i} style={styles.storySkeletonItem}>
            <SkeletonPulse style={styles.storyCircle} color={colors.card} />
            <SkeletonPulse style={styles.storyLabel} color={colors.card} />
          </View>
        ))}
      </View>
      <View style={[styles.composerSkeleton, { backgroundColor: colors.card }]}>
        <SkeletonPulse style={styles.composerAvatar} color={colors.secondary} />
        <SkeletonPulse style={styles.composerBar} color={colors.secondary} />
      </View>
      {Array.from({ length: 3 }).map((_, i) => (
        <View key={i} style={[styles.postSkeleton, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={styles.postHeader}>
            <SkeletonPulse style={styles.postAvatar} color={colors.secondary} />
            <View style={styles.postHeaderLines}>
              <SkeletonPulse style={styles.postName} color={colors.secondary} />
              <SkeletonPulse style={styles.postTime} color={colors.secondary} />
            </View>
          </View>
          <SkeletonPulse style={styles.postTextLine1} color={colors.secondary} />
          <SkeletonPulse style={styles.postTextLine2} color={colors.secondary} />
          {i === 0 && <SkeletonPulse style={styles.postImage} color={colors.secondary} />}
          <View style={styles.postActions}>
            <SkeletonPulse style={styles.postActionBtn} color={colors.secondary} />
            <SkeletonPulse style={styles.postActionBtn} color={colors.secondary} />
            <SkeletonPulse style={styles.postActionBtn} color={colors.secondary} />
          </View>
        </View>
      ))}
    </View>
  );
}

export function MessagesSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={styles.container}>
      <View style={styles.matchesSkeletonRow}>
        {Array.from({ length: 4 }).map((_, i) => (
          <View key={i} style={[styles.matchSkeletonItem, { backgroundColor: colors.card }]}>
            <SkeletonPulse style={styles.matchCircle} color={colors.secondary} />
            <SkeletonPulse style={styles.matchLabel} color={colors.secondary} />
          </View>
        ))}
      </View>
      {Array.from({ length: 6 }).map((_, i) => (
        <View key={i} style={styles.convSkeleton}>
          <SkeletonPulse style={styles.convAvatar} color={colors.secondary} />
          <View style={styles.convLines}>
            <View style={styles.convTopRow}>
              <SkeletonPulse style={styles.convName} color={colors.secondary} />
              <SkeletonPulse style={styles.convTime} color={colors.secondary} />
            </View>
            <SkeletonPulse style={styles.convMessage} color={colors.secondary} />
          </View>
        </View>
      ))}
    </View>
  );
}

export function DiscoverSkeleton() {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const stageWidth = Math.min(width, 430);
  const discoverCardSize = (stageWidth - 32 - GRID_GAP) / 2;
  return (
    <View style={styles.container}>
      <View style={styles.discoverChipRow}>
        {Array.from({ length: 4 }).map((_, i) => (
          <SkeletonPulse key={i} style={styles.discoverChip} color={colors.secondary} />
        ))}
      </View>
      <View style={styles.discoverGrid}>
        {Array.from({ length: 4 }).map((_, i) => (
          <SkeletonPulse key={i} style={[styles.discoverCard, { width: discoverCardSize, height: discoverCardSize * 1.3 }]} color={colors.secondary} />
        ))}
      </View>
    </View>
  );
}

export function ProfileSkeleton() {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const stageWidth = Math.min(width, 430);
  const profileGridItemSize = (stageWidth - PROFILE_GRID_GAP * 2) / 3;
  return (
    <View style={styles.container}>
      <View style={styles.profileTop}>
        <SkeletonPulse style={styles.profileAvatar} color={colors.secondary} />
        <View style={styles.profileStats}>
          <SkeletonPulse style={styles.profileStat} color={colors.secondary} />
          <SkeletonPulse style={styles.profileStat} color={colors.secondary} />
          <SkeletonPulse style={styles.profileStat} color={colors.secondary} />
        </View>
      </View>
      <SkeletonPulse style={styles.profileNameLine} color={colors.secondary} />
      <SkeletonPulse style={styles.profileBioLine} color={colors.secondary} />
      <SkeletonPulse style={styles.profileBioLine2} color={colors.secondary} />
      <View style={styles.profileActionRow}>
        <SkeletonPulse style={styles.profileActionBtn} color={colors.secondary} />
        <SkeletonPulse style={styles.profileActionBtn} color={colors.secondary} />
      </View>
      <View style={styles.profileGridRow}>
        {Array.from({ length: 6 }).map((_, i) => (
          <SkeletonPulse key={i} style={[styles.profileGridItem, { width: profileGridItemSize, height: profileGridItemSize }]} color={colors.secondary} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { paddingTop: 8 },
  bone: { borderRadius: 8 },
  storiesSkeletonRow: { flexDirection: "row", paddingHorizontal: 16, gap: 12, paddingBottom: 12 },
  storySkeletonItem: { alignItems: "center", gap: 6 },
  storyCircle: { width: 60, height: 60, borderRadius: 30 },
  storyLabel: { width: 40, height: 8, borderRadius: 4 },
  composerSkeleton: { flexDirection: "row", alignItems: "center", marginHorizontal: 16, marginBottom: 12, gap: 10, borderRadius: 8, padding: 10 },
  composerAvatar: { width: 34, height: 34, borderRadius: 17 },
  composerBar: { flex: 1, height: 16, borderRadius: 8 },
  postSkeleton: { marginHorizontal: 16, marginBottom: 12, borderRadius: 8, padding: 14, borderWidth: StyleSheet.hairlineWidth },
  postHeader: { flexDirection: "row", alignItems: "center", marginBottom: 12 },
  postAvatar: { width: 40, height: 40, borderRadius: 20 },
  postHeaderLines: { marginLeft: 10, gap: 6 },
  postName: { width: 100, height: 12, borderRadius: 6 },
  postTime: { width: 60, height: 8, borderRadius: 4 },
  postTextLine1: { height: 12, borderRadius: 6, marginBottom: 6 },
  postTextLine2: { height: 12, borderRadius: 6, width: "70%", marginBottom: 10 },
  postImage: { height: 160, borderRadius: 8, marginBottom: 10 },
  postActions: { flexDirection: "row", gap: 16 },
  postActionBtn: { width: 50, height: 24, borderRadius: 12 },
  matchesSkeletonRow: { flexDirection: "row", paddingHorizontal: 16, gap: 10, paddingBottom: 14 },
  matchSkeletonItem: { alignItems: "center", gap: 6, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 12, minWidth: 76 },
  matchCircle: { width: 48, height: 48, borderRadius: 24 },
  matchLabel: { width: 40, height: 8, borderRadius: 4 },
  convSkeleton: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 10 },
  convAvatar: { width: 50, height: 50, borderRadius: 25 },
  convLines: { flex: 1, marginLeft: 12, gap: 8 },
  convTopRow: { flexDirection: "row", justifyContent: "space-between" },
  convName: { width: 100, height: 12, borderRadius: 6 },
  convTime: { width: 36, height: 10, borderRadius: 5 },
  convMessage: { height: 10, borderRadius: 5, width: "80%" },
  discoverChipRow: { flexDirection: "row", paddingHorizontal: 16, gap: 8, paddingBottom: 14 },
  discoverChip: { width: 70, height: 32, borderRadius: 16 },
  discoverGrid: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 16, gap: GRID_GAP },
  discoverCard: { borderRadius: 8 },
  profileTop: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12 },
  profileAvatar: { width: 86, height: 86, borderRadius: 43, marginRight: 24 },
  profileStats: { flex: 1, flexDirection: "row", justifyContent: "space-around" },
  profileStat: { width: 40, height: 36, borderRadius: 8 },
  profileNameLine: { width: 120, height: 14, borderRadius: 7, marginHorizontal: 16, marginBottom: 6 },
  profileBioLine: { height: 10, borderRadius: 5, marginHorizontal: 16, marginBottom: 4 },
  profileBioLine2: { height: 10, borderRadius: 5, marginHorizontal: 16, marginBottom: 12, width: "60%" },
  profileActionRow: { flexDirection: "row", paddingHorizontal: 16, gap: 6, marginBottom: 14 },
  profileActionBtn: { flex: 1, height: 34, borderRadius: 8 },
  profileGridRow: { flexDirection: "row", flexWrap: "wrap", gap: PROFILE_GRID_GAP },
  profileGridItem: { borderRadius: 0 },
});
