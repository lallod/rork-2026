import React, { useState, useRef, useCallback } from "react";
import {
  View, Text, StyleSheet, TouchableOpacity, Animated, PanResponder, Dimensions, Platform, StatusBar,
} from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { X, Heart, Star, RotateCcw, Zap, SlidersHorizontal, MessageCircle } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { UserProfile } from "@/mocks/users";
import { useAppData } from "@/contexts/AppDataContext";
import SwipeCard from "@/components/SwipeCard";
import MatchOverlay from "@/components/MatchOverlay";

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get("window");
const SWIPE_THRESHOLD = SCREEN_WIDTH * 0.25;
const TAB_BAR_HEIGHT = Platform.OS === "web" ? 84 : 0;
const ACTION_BAR_H = 88;

function ActionBtn({ onPress, style, children, large = false }: {
  onPress: () => void; style?: object; children: React.ReactNode; large?: boolean;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const handle = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Animated.sequence([
      Animated.timing(scale, { toValue: 0.85, duration: 70, useNativeDriver: true }),
      Animated.spring(scale, { toValue: 1, speed: 20, bounciness: 12, useNativeDriver: true }),
    ]).start();
    onPress();
  }, [onPress, scale]);
  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <TouchableOpacity
        style={[large ? styles.btnLarge : styles.btnSmall, style]}
        onPress={handle}
        activeOpacity={0.8}
      >
        {children}
      </TouchableOpacity>
    </Animated.View>
  );
}

export default function SwipeScreen() {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [activeTab, setActiveTab] = useState<"foryou" | "doubledate">("foryou");
  const [showMatch, setShowMatch] = useState(false);
  const [matchedProfile, setMatchedProfile] = useState<UserProfile | null>(null);
  const position = useRef(new Animated.ValueXY()).current;
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { profiles: mockProfiles } = useAppData();

  const topInset = Platform.OS === "web" ? (insets.top || 0) : insets.top;
  const bottomInset = Platform.OS === "web" ? TAB_BAR_HEIGHT : (insets.bottom + 49);

  const rotate = position.x.interpolate({
    inputRange: [-SCREEN_WIDTH, 0, SCREEN_WIDTH],
    outputRange: ["-10deg", "0deg", "10deg"],
    extrapolate: "clamp",
  });
  const likeOpacity = position.x.interpolate({ inputRange: [0, SCREEN_WIDTH * 0.15], outputRange: [0, 1], extrapolate: "clamp" });
  const nopeOpacity = position.x.interpolate({ inputRange: [-SCREEN_WIDTH * 0.15, 0], outputRange: [1, 0], extrapolate: "clamp" });
  const nextScale = position.x.interpolate({ inputRange: [-SCREEN_WIDTH, 0, SCREEN_WIDTH], outputRange: [1, 0.94, 1], extrapolate: "clamp" });
  const nextOpacity = position.x.interpolate({ inputRange: [-SCREEN_WIDTH, 0, SCREEN_WIDTH], outputRange: [1, 0.6, 1], extrapolate: "clamp" });

  const swipeCard = useCallback((direction: "left" | "right" | "up") => {
    const toValue = direction === "left"
      ? { x: -SCREEN_WIDTH * 1.5, y: 0 }
      : direction === "right"
        ? { x: SCREEN_WIDTH * 1.5, y: 0 }
        : { x: 0, y: -SCREEN_HEIGHT };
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

  const actionBarBottom = bottomInset + 12;
  const cardInfoBottomOffset = actionBarBottom + ACTION_BAR_H + 8;

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />

      {hasProfiles ? (
        <>
          {nextProfile && (
            <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ scale: nextScale }], opacity: nextOpacity }]}>
              <SwipeCard profile={nextProfile} bottomOffset={cardInfoBottomOffset} />
            </Animated.View>
          )}
          {currentProfile && (
            <Animated.View
              style={[StyleSheet.absoluteFill, { transform: [{ translateX: position.x }, { translateY: position.y }, { rotate }] }]}
              {...panResponder.panHandlers}
            >
              <SwipeCard profile={currentProfile} isTop bottomOffset={cardInfoBottomOffset} />
              <Animated.View style={[styles.stamp, styles.stampLike, { opacity: likeOpacity }]}>
                <Text style={styles.stampLikeText}>LIKE</Text>
              </Animated.View>
              <Animated.View style={[styles.stamp, styles.stampNope, { opacity: nopeOpacity }]}>
                <Text style={styles.stampNopeText}>NOPE</Text>
              </Animated.View>
            </Animated.View>
          )}
        </>
      ) : (
        <View style={[styles.emptyState, { backgroundColor: colors.background }]}>
          <View style={[styles.emptyIconWrap, { backgroundColor: colors.accent + "14" }]}>
            <Heart size={36} color={colors.accent} />
          </View>
          <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No more profiles</Text>
          <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>
            Try expanding your search radius or adjusting filters
          </Text>
          <TouchableOpacity
            style={[styles.adjustButton, { backgroundColor: colors.primary }]}
            activeOpacity={0.7}
            onPress={() => router.push("/swipe-filters")}
          >
            <SlidersHorizontal size={16} color="#fff" />
            <Text style={styles.adjustButtonText}>Adjust Filters</Text>
          </TouchableOpacity>
        </View>
      )}

      {hasProfiles && (
        <>
          <View style={[styles.topOverlay, { paddingTop: topInset + 10 }]}>
            <TouchableOpacity
              style={styles.glassBtn}
              activeOpacity={0.8}
              onPress={() => router.push("/swipe-filters")}
            >
              <SlidersHorizontal size={18} color="#fff" />
            </TouchableOpacity>

            <View style={styles.tabPill}>
              <TouchableOpacity
                style={[styles.tabItem, activeTab === "foryou" && styles.tabItemActive]}
                onPress={() => setActiveTab("foryou")}
                activeOpacity={0.8}
              >
                <Text style={[styles.tabText, activeTab === "foryou" && styles.tabTextActive]}>For You</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.tabItem, activeTab === "doubledate" && styles.tabItemActive]}
                onPress={() => setActiveTab("doubledate")}
                activeOpacity={0.8}
              >
                <Text style={[styles.tabText, activeTab === "doubledate" && styles.tabTextActive]}>Double Date</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.glassBtn}
              activeOpacity={0.8}
              onPress={() => router.push("/premium")}
            >
              <Zap size={18} color="#FFD700" />
            </TouchableOpacity>
          </View>

          <View style={[styles.actionBar, { bottom: actionBarBottom }]}>
            <ActionBtn onPress={() => handleAction("rewind")} style={styles.btnRewind}>
              <RotateCcw size={22} color="#F59E0B" />
            </ActionBtn>
            <ActionBtn onPress={() => handleAction("nope")} style={styles.btnNope} large>
              <X size={28} color="#EF4444" />
            </ActionBtn>
            <ActionBtn onPress={() => handleAction("superlike")} style={styles.btnSuper} large>
              <Star size={26} color="#FFD700" fill="#FFD700" />
            </ActionBtn>
            <ActionBtn onPress={() => handleAction("like")} style={styles.btnLike} large>
              <Heart size={28} color="#fff" fill="#fff" />
            </ActionBtn>
            <ActionBtn onPress={() => {}} style={styles.btnMessage}>
              <MessageCircle size={22} color="#8B5CF6" />
            </ActionBtn>
          </View>
        </>
      )}

      <MatchOverlay
        visible={showMatch}
        matchedUser={matchedProfile}
        onClose={() => setShowMatch(false)}
        onMessage={() => {
          setShowMatch(false);
          if (matchedProfile) router.push({ pathname: "/messages/chat", params: { userId: matchedProfile.id, userName: matchedProfile.name } });
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#000" },

  topOverlay: {
    position: "absolute",
    top: 0, left: 0, right: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingBottom: 12,
    zIndex: 20,
  },
  glassBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "rgba(255,255,255,0.18)",
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.25)",
  },
  tabPill: {
    flexDirection: "row",
    backgroundColor: "rgba(0,0,0,0.4)",
    borderRadius: 24,
    padding: 3,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.2)",
  },
  tabItem: {
    paddingHorizontal: 18,
    paddingVertical: 7,
    borderRadius: 20,
  },
  tabItemActive: {
    backgroundColor: "rgba(255,255,255,0.22)",
  },
  tabText: {
    color: "rgba(255,255,255,0.55)",
    fontSize: 13,
    fontWeight: "600" as const,
  },
  tabTextActive: {
    color: "#fff",
    fontWeight: "700" as const,
  },

  actionBar: {
    position: "absolute",
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 14,
    zIndex: 20,
    height: ACTION_BAR_H,
  },
  btnSmall: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: "rgba(255,255,255,0.12)",
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.2)",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  btnLarge: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "rgba(255,255,255,0.12)",
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.2)",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  btnRewind: { borderColor: "rgba(245,158,11,0.4)", backgroundColor: "rgba(245,158,11,0.1)" },
  btnNope: { borderColor: "rgba(239,68,68,0.5)", backgroundColor: "rgba(239,68,68,0.12)" },
  btnSuper: { borderColor: "rgba(255,215,0,0.5)", backgroundColor: "rgba(255,215,0,0.12)" },
  btnLike: { borderColor: "rgba(139,92,246,0.6)", backgroundColor: "rgba(139,92,246,0.8)", shadowColor: "#8B5CF6", shadowOpacity: 0.5 },
  btnMessage: { borderColor: "rgba(139,92,246,0.4)", backgroundColor: "rgba(139,92,246,0.1)" },

  stamp: {
    position: "absolute",
    top: "20%",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderWidth: 3,
    borderRadius: 12,
  },
  stampLike: { left: 30, transform: [{ rotate: "-18deg" }], borderColor: "#22c55e" },
  stampLikeText: { fontSize: 32, fontWeight: "900" as const, color: "#22c55e", letterSpacing: 3 },
  stampNope: { right: 30, transform: [{ rotate: "18deg" }], borderColor: "#ef4444" },
  stampNopeText: { fontSize: 32, fontWeight: "900" as const, color: "#ef4444", letterSpacing: 3 },

  emptyState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
  },
  emptyIconWrap: { width: 80, height: 80, borderRadius: 40, justifyContent: "center", alignItems: "center" },
  emptyTitle: { fontSize: 22, fontWeight: "800" as const, marginTop: 20, letterSpacing: -0.3 },
  emptySubtitle: { fontSize: 14, textAlign: "center" as const, marginTop: 8, lineHeight: 20 },
  adjustButton: {
    marginTop: 24, paddingHorizontal: 28, paddingVertical: 14,
    borderRadius: 24, flexDirection: "row", alignItems: "center", gap: 8,
  },
  adjustButtonText: { fontSize: 15, fontWeight: "700" as const, color: "#fff" },
});
