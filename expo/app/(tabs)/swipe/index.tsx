import React, { useState, useRef, useCallback } from "react";
import {
  View, Text, StyleSheet, TouchableOpacity, Animated, PanResponder, Dimensions, Platform,
} from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurView } from "expo-blur";
import * as Haptics from "expo-haptics";
import { X, Heart, Star, RotateCcw, Zap, SlidersHorizontal, Crown } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { UserProfile } from "@/mocks/users";
import { useAppData } from "@/contexts/AppDataContext";
import SwipeCard from "@/components/SwipeCard";
import MatchOverlay from "@/components/MatchOverlay";

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const SWIPE_THRESHOLD = SCREEN_WIDTH * 0.25;

const DAILY_LIMITS = { likes: { used: 7, max: 10 }, superlikes: { used: 1, max: 3 }, boosts: { used: 0, max: 1 } };

const HEADER_HEIGHT = 52;
const ACTION_BAR_HEIGHT = 80;
const TAB_BAR_HEIGHT = Platform.OS === "web" ? 84 : 0;

function AnimatedActionButton({ onPress, style, children, large = false }: { onPress: () => void; style: object; children: React.ReactNode; large?: boolean }) {
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const handlePress = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Animated.sequence([
      Animated.timing(scaleAnim, { toValue: 0.88, duration: 80, useNativeDriver: true }),
      Animated.spring(scaleAnim, { toValue: 1, speed: 18, bounciness: 10, useNativeDriver: true }),
    ]).start();
    onPress();
  }, [onPress, scaleAnim]);

  return (
    <Animated.View style={{ transform: [{ scale: scaleAnim }] }}>
      <TouchableOpacity style={[large ? styles.actionLarge : styles.actionSmall, style]} onPress={handlePress} activeOpacity={0.7}>
        {children}
      </TouchableOpacity>
    </Animated.View>
  );
}

export default function SwipeScreen() {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [showMatch, setShowMatch] = useState(false);
  const [matchedProfile, setMatchedProfile] = useState<UserProfile | null>(null);
  const position = useRef(new Animated.ValueXY()).current;
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { profiles: mockProfiles } = useAppData();

  const topInset = Platform.OS === "web" ? 67 : insets.top;
  const bottomInset = Platform.OS === "web" ? TAB_BAR_HEIGHT : insets.bottom;

  const rotate = position.x.interpolate({ inputRange: [-SCREEN_WIDTH, 0, SCREEN_WIDTH], outputRange: ["-10deg", "0deg", "10deg"], extrapolate: "clamp" });
  const likeOpacity = position.x.interpolate({ inputRange: [0, SCREEN_WIDTH * 0.15], outputRange: [0, 1], extrapolate: "clamp" });
  const nopeOpacity = position.x.interpolate({ inputRange: [-SCREEN_WIDTH * 0.15, 0], outputRange: [1, 0], extrapolate: "clamp" });
  const nextCardScale = position.x.interpolate({ inputRange: [-SCREEN_WIDTH, 0, SCREEN_WIDTH], outputRange: [1, 0.95, 1], extrapolate: "clamp" });
  const nextCardOpacity = position.x.interpolate({ inputRange: [-SCREEN_WIDTH, 0, SCREEN_WIDTH], outputRange: [1, 0.7, 1], extrapolate: "clamp" });

  const swipeCard = useCallback((direction: "left" | "right" | "up") => {
    const toValue = direction === "left" ? { x: -SCREEN_WIDTH * 1.5, y: 0 } : direction === "right" ? { x: SCREEN_WIDTH * 1.5, y: 0 } : { x: 0, y: -SCREEN_WIDTH * 1.5 };
    const currentProfile = mockProfiles[currentIndex];
    Animated.spring(position, { toValue, useNativeDriver: true, speed: 20, bounciness: 0 }).start(() => {
      setCurrentIndex((prev) => prev + 1);
      position.setValue({ x: 0, y: 0 });
      if (direction === "right" && currentProfile && Math.random() > 0.5) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setMatchedProfile(currentProfile);
        setShowMatch(true);
      }
    });
  }, [position, currentIndex, mockProfiles]);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderMove: (_, gs) => { position.setValue({ x: gs.dx, y: gs.dy }); },
      onPanResponderRelease: (_, gs) => {
        if (gs.dx > SWIPE_THRESHOLD) swipeCard("right");
        else if (gs.dx < -SWIPE_THRESHOLD) swipeCard("left");
        else if (gs.dy < -SWIPE_THRESHOLD) swipeCard("up");
        else Animated.spring(position, { toValue: { x: 0, y: 0 }, useNativeDriver: true, speed: 20, bounciness: 8 }).start();
      },
    })
  ).current;

  const handleAction = useCallback((action: "nope" | "like" | "superlike" | "rewind" | "boost") => {
    if (action === "nope") swipeCard("left");
    else if (action === "like") swipeCard("right");
    else if (action === "superlike") swipeCard("up");
  }, [swipeCard]);

  const currentProfile = mockProfiles[currentIndex];
  const nextProfile = mockProfiles[currentIndex + 1];
  const hasProfiles = currentIndex < mockProfiles.length;

  const headerContent = (
    <>
      <View style={styles.headerLeft}>
        <View style={[styles.brandDot, { backgroundColor: colors.accent + "1F" }]}>
          <Heart size={16} color={colors.accent} fill={colors.accent} />
        </View>
      </View>
      <View style={styles.limitsRow}>
        <View style={styles.limitItem}><Heart size={13} color={colors.accent} /><Text style={[styles.limitText, { color: colors.mutedForeground }]}>{DAILY_LIMITS.likes.used}/{DAILY_LIMITS.likes.max}</Text></View>
        <View style={styles.limitItem}><Star size={13} color={colors.gold} /><Text style={[styles.limitText, { color: colors.mutedForeground }]}>{DAILY_LIMITS.superlikes.used}/{DAILY_LIMITS.superlikes.max}</Text></View>
      </View>
      <View style={styles.headerRight}>
        <TouchableOpacity style={[styles.premiumPill, { backgroundColor: colors.accent + "18" }]} activeOpacity={0.7} onPress={() => router.push("/premium")}>
          <Crown size={12} color={colors.accent} /><Text style={[styles.premiumText, { color: colors.accent }]}>Premium</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.filterButton, { backgroundColor: colors.secondary }]} activeOpacity={0.7} onPress={() => router.push("/swipe-filters")}>
          <SlidersHorizontal size={17} color={colors.primary} />
        </TouchableOpacity>
      </View>
    </>
  );

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      {Platform.OS === "web" ? (
        <View style={[styles.customHeader, { paddingTop: topInset, backgroundColor: colors.glass }]}>{headerContent}</View>
      ) : (
        <BlurView tint={colors.blurTint} intensity={60} style={[styles.customHeader, { paddingTop: insets.top + 4 }]}>{headerContent}</BlurView>
      )}

      <View style={styles.cardContainer}>
        {!hasProfiles ? (
          <View style={styles.emptyState}>
            <View style={[styles.emptyIconWrap, { backgroundColor: colors.accent + "14" }]}><Heart size={36} color={colors.accent} /></View>
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No more profiles</Text>
            <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>Try expanding your search radius or adjusting filters</Text>
            <TouchableOpacity style={[styles.adjustButton, { backgroundColor: colors.primary }]} activeOpacity={0.7} onPress={() => router.push("/swipe-filters")}>
              <SlidersHorizontal size={16} color={colors.primaryButtonText} /><Text style={[styles.adjustButtonText, { color: colors.primaryButtonText }]}>Adjust Filters</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            {nextProfile && <Animated.View style={[styles.cardWrapper, { transform: [{ scale: nextCardScale }], opacity: nextCardOpacity }]}><SwipeCard profile={nextProfile} /></Animated.View>}
            {currentProfile && (
              <Animated.View style={[styles.cardWrapper, { transform: [{ translateX: position.x }, { translateY: position.y }, { rotate }] }]} {...panResponder.panHandlers}>
                <SwipeCard profile={currentProfile} isTop />
                <Animated.View style={[styles.stamp, styles.stampLike, { opacity: likeOpacity, borderColor: colors.accent }]}><Text style={[styles.stampLikeText, { color: colors.accent }]}>LIKE</Text></Animated.View>
                <Animated.View style={[styles.stamp, styles.stampNope, { opacity: nopeOpacity, borderColor: colors.nope }]}><Text style={[styles.stampNopeText, { color: colors.nope }]}>NOPE</Text></Animated.View>
              </Animated.View>
            )}
          </>
        )}
      </View>

      <MatchOverlay visible={showMatch} matchedUser={matchedProfile} onClose={() => setShowMatch(false)} onMessage={() => { setShowMatch(false); if (matchedProfile) router.push({ pathname: "/messages/chat", params: { userId: matchedProfile.id, userName: matchedProfile.name } }); }} />

      {hasProfiles && (
        <View style={[styles.actionBar, { paddingBottom: bottomInset + 12 }]} testID="swipe-action-bar">
          <AnimatedActionButton onPress={() => handleAction("rewind")} style={[styles.actionRewindStyle, { backgroundColor: colors.card, shadowColor: colors.shadowColor }]}><RotateCcw size={20} color={colors.warning} /></AnimatedActionButton>
          <AnimatedActionButton onPress={() => handleAction("nope")} style={[styles.actionNopeStyle, { backgroundColor: colors.card, shadowColor: colors.shadowColor }]} large><X size={26} color={colors.nope} /></AnimatedActionButton>
          <AnimatedActionButton onPress={() => handleAction("superlike")} style={[styles.actionSuperlikeStyle, { backgroundColor: colors.card, shadowColor: colors.shadowColor }]} large><Star size={24} color={colors.gold} /></AnimatedActionButton>
          <AnimatedActionButton onPress={() => handleAction("like")} style={[styles.actionLikeStyle, { backgroundColor: colors.primary, shadowColor: colors.primary }]} large><Heart size={26} color="#FFFFFF" fill="#FFFFFF" /></AnimatedActionButton>
          <AnimatedActionButton onPress={() => handleAction("boost")} style={[styles.actionBoostStyle, { backgroundColor: colors.card, shadowColor: colors.shadowColor }]}><Zap size={20} color={colors.accent} /></AnimatedActionButton>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  customHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 10,
    height: Platform.OS === "web" ? 67 + HEADER_HEIGHT : undefined,
    zIndex: 10,
  },
  headerLeft: { flexDirection: "row", alignItems: "center", gap: 6 },
  brandDot: { width: 34, height: 34, borderRadius: 17, justifyContent: "center", alignItems: "center" },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  limitsRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  limitItem: { flexDirection: "row", alignItems: "center", gap: 3 },
  limitText: { fontSize: 11, fontWeight: "600" as const },
  premiumPill: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 20, paddingHorizontal: 10, paddingVertical: 5 },
  premiumText: { fontSize: 11, fontWeight: "700" as const },
  filterButton: { width: 34, height: 34, borderRadius: 17, justifyContent: "center", alignItems: "center" },
  cardContainer: { flex: 1, alignItems: "center", paddingHorizontal: 10, paddingTop: 6, paddingBottom: 4 },
  cardWrapper: { position: "absolute", top: 0, left: 10, right: 10, bottom: 0, alignItems: "center" },
  stamp: { position: "absolute", top: 50, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 3, borderRadius: 12, transform: [{ rotate: "-18deg" }] },
  stampLike: { left: 30 },
  stampLikeText: { fontSize: 30, fontWeight: "900" as const, letterSpacing: 2 },
  stampNope: { right: 30, transform: [{ rotate: "18deg" }] },
  stampNopeText: { fontSize: 30, fontWeight: "900" as const, letterSpacing: 2 },
  actionBar: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    paddingTop: 10,
    paddingHorizontal: 8,
    gap: 14,
    height: ACTION_BAR_HEIGHT + (Platform.OS === "web" ? TAB_BAR_HEIGHT : 0),
  },
  actionSmall: { width: 46, height: 46, borderRadius: 23, justifyContent: "center", alignItems: "center", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.1, shadowRadius: 8, elevation: 2 },
  actionLarge: { width: 60, height: 60, borderRadius: 30, justifyContent: "center", alignItems: "center", shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.15, shadowRadius: 10, elevation: 3 },
  actionRewindStyle: {},
  actionNopeStyle: {},
  actionSuperlikeStyle: {},
  actionLikeStyle: {},
  actionBoostStyle: {},
  emptyState: { alignItems: "center", justifyContent: "center", flex: 1, paddingHorizontal: 32 },
  emptyIconWrap: { width: 80, height: 80, borderRadius: 40, justifyContent: "center", alignItems: "center" },
  emptyTitle: { fontSize: 22, fontWeight: "800" as const, marginTop: 20, letterSpacing: -0.3 },
  emptySubtitle: { fontSize: 14, textAlign: "center", marginTop: 8, lineHeight: 20 },
  adjustButton: { marginTop: 24, paddingHorizontal: 28, paddingVertical: 14, borderRadius: 24, flexDirection: "row", alignItems: "center", gap: 8 },
  adjustButtonText: { fontSize: 15, fontWeight: "700" as const },
});
