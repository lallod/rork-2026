import React, { useState, useRef, useCallback } from "react";
import {
  View, Text, StyleSheet, TouchableOpacity, Animated, PanResponder, Dimensions, Platform, StatusBar,
} from "react-native";
import AuthGate from "@/components/AuthGate";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { X, Heart, Star, RotateCcw, SlidersHorizontal } from "lucide-react-native";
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
      <TouchableOpacity onPress={handle} activeOpacity={0.7} style={[large ? styles.btnLarge : styles.btnSmall, style]}>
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
  const { profiles: mockProfiles, removeProfileById } = useAppData();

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
        : { x: 0, y: -SCREEN_HEIGHT * 0.8 };
    Animated.timing(position, {
      toValue,
      duration: 250,
      useNativeDriver: true,
    }).start(() => {
      if (direction !== "left") {
        const current = mockProfiles[currentIndex];
        if (current) {
          setMatchedProfile(current);
          setShowMatch(true);
        }
      }
      setCurrentIndex((prev) => prev + 1);
      position.setValue({ x: 0, y: 0 });
    });
  }, [currentIndex, mockProfiles, position]);

  const panResponder = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: () => true,
    onPanResponderMove: (_, gesture) => {
      position.setValue({ x: gesture.dx, y: gesture.dy });
    },
    onPanResponderRelease: (_, gesture) => {
      if (gesture.dx > SWIPE_THRESHOLD) swipeCard("right");
      else if (gesture.dx < -SWIPE_THRESHOLD) swipeCard("left");
      else if (gesture.dy < -SWIPE_THRESHOLD) swipeCard("up");
      else {
        Animated.spring(position, { toValue: { x: 0, y: 0 }, useNativeDriver: true }).start();
      }
    },
  })).current;

  const currentProfile = mockProfiles[currentIndex];
  const nextProfile = mockProfiles[currentIndex + 1];
  const hasProfiles = currentIndex < mockProfiles.length;

  const handleReportProfile = useCallback((profileId: string) => {
    removeProfileById(profileId);
    if (currentProfile?.id === profileId) {
      setCurrentIndex((prev) => prev + 1);
      position.setValue({ x: 0, y: 0 });
    }
  }, [currentProfile?.id, position, removeProfileById]);

  const handleBlockProfile = useCallback((profileId: string) => {
    removeProfileById(profileId);
    if (currentProfile?.id === profileId) {
      setCurrentIndex((prev) => prev + 1);
      position.setValue({ x: 0, y: 0 });
    }
  }, [currentProfile?.id, position, removeProfileById]);

  const actionBarBottom = bottomInset - 2;
  const cardInfoBottomOffset = actionBarBottom + ACTION_BAR_H + 2;

  return (
    <AuthGate message="Sign in to start swiping">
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
                <SwipeCard profile={currentProfile} isTop bottomOffset={cardInfoBottomOffset} onReport={handleReportProfile} onBlock={handleBlockProfile} />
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
            <View style={[styles.emptyIconWrap, { backgroundColor: colors.accent + "22" }]}>
              <Heart size={36} color={colors.accent} />
            </View>
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No more profiles</Text>
            <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>Try expanding your search radius or adjusting filters</Text>
            <TouchableOpacity
              style={[styles.adjustButton, { backgroundColor: colors.primary }]}
              activeOpacity={0.7}
              onPress={() => router.push("/swipe-filters")}
            >
              <SlidersHorizontal size={16} color={colors.primaryButtonText} />
              <Text style={[styles.adjustButtonText, { color: colors.primaryButtonText }]}>Adjust Filters</Text>
            </TouchableOpacity>
          </View>
        )}

        {hasProfiles && (
          <View style={[styles.actionBar, { bottom: actionBarBottom }]}>
            <ActionBtn onPress={() => swipeCard("left")} style={[styles.btnBase, { borderColor: "#F6B3C2", backgroundColor: "#FFF1F4" }]}>
              <X size={28} color="#E98AA0" />
            </ActionBtn>
            <ActionBtn onPress={() => swipeCard("right")} style={[styles.btnBase, { borderColor: "#F7B7D8", backgroundColor: "#FFF2F8" }]} large>
              <Heart size={28} color="#E58AB7" fill="#E58AB7" />
            </ActionBtn>
          </View>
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
    </AuthGate>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#FBF7FA" },
  actionBar: {
    position: "absolute",
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
  },
  btnBase: {
    borderWidth: 1,
    borderRadius: 999,
    width: 68,
    height: 68,
    justifyContent: "center",
    alignItems: "center",
  },
  btnSmall: { width: 68, height: 68 },
  btnLarge: { width: 76, height: 76 },
  stamp: { position: "absolute", top: 40, padding: 10, borderWidth: 2, borderRadius: 12 },
  stampLike: { left: 20, borderColor: "#5BBF84" },
  stampNope: { right: 20, borderColor: "#F25F5C" },
  stampLikeText: { color: "#5BBF84", fontWeight: "800" as const },
  stampNopeText: { color: "#F25F5C", fontWeight: "800" as const },
  emptyState: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 12 },
  emptyIconWrap: { width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center" },
  emptyTitle: { fontSize: 22, fontWeight: "800" as const },
  emptySubtitle: { fontSize: 15, textAlign: "center" },
  adjustButton: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 12 },
  adjustButtonText: { fontSize: 14, fontWeight: "700" as const },
});
