import React, { useEffect, useRef } from "react";
import { View, Text, StyleSheet, TouchableOpacity, Animated, Modal, Platform, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import { Heart, MessageCircle, X } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppData } from "@/contexts/AppDataContext";
import { UserProfile } from "@/mocks/users";
import { platformShadow } from "@/lib/ui/shadows";

const USE_NATIVE_DRIVER = Platform.OS !== "web";

interface MatchOverlayProps {
  visible: boolean;
  matchedUser: UserProfile | null;
  onClose: () => void;
  onMessage: () => void;
}

export default React.memo(function MatchOverlay({ visible, matchedUser, onClose, onMessage }: MatchOverlayProps) {
  const { colors } = useTheme();
  const { currentUser } = useAppData();
  const { height } = useWindowDimensions();
  const heartScale = useRef(new Animated.Value(Platform.OS === "web" ? 1 : 0)).current;
  const avatar1Anim = useRef(new Animated.Value(Platform.OS === "web" ? 0 : -100)).current;
  const avatar2Anim = useRef(new Animated.Value(Platform.OS === "web" ? 0 : 100)).current;
  const fadeAnim = useRef(new Animated.Value(Platform.OS === "web" ? 1 : 0)).current;
  const glowAnim = useRef(new Animated.Value(0)).current;
  const glowPulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      if (Platform.OS === "web") {
        heartScale.setValue(1);
        avatar1Anim.setValue(0);
        avatar2Anim.setValue(0);
        fadeAnim.setValue(1);
        glowAnim.setValue(1);
        glowPulse.setValue(0);
        return;
      }
      heartScale.setValue(0);
      avatar1Anim.setValue(-100);
      avatar2Anim.setValue(100);
      fadeAnim.setValue(0);
      glowAnim.setValue(0);
      glowPulse.setValue(0);

      Animated.sequence([
        Animated.timing(fadeAnim, { toValue: 1, duration: 400, useNativeDriver: USE_NATIVE_DRIVER }),
        Animated.parallel([
          Animated.spring(avatar1Anim, { toValue: 0, speed: 8, bounciness: 8, useNativeDriver: USE_NATIVE_DRIVER }),
          Animated.spring(avatar2Anim, { toValue: 0, speed: 8, bounciness: 8, useNativeDriver: USE_NATIVE_DRIVER }),
        ]),
        Animated.parallel([
          Animated.spring(heartScale, { toValue: 1, speed: 6, bounciness: 10, useNativeDriver: USE_NATIVE_DRIVER }),
          Animated.timing(glowAnim, { toValue: 1, duration: 600, useNativeDriver: USE_NATIVE_DRIVER }),
        ]),
      ]).start(() => {
        Animated.loop(
          Animated.sequence([
            Animated.timing(glowPulse, { toValue: 1, duration: 2000, useNativeDriver: USE_NATIVE_DRIVER }),
            Animated.timing(glowPulse, { toValue: 0, duration: 2000, useNativeDriver: USE_NATIVE_DRIVER }),
          ])
        ).start();
      });
    }
  }, [visible, heartScale, avatar1Anim, avatar2Anim, fadeAnim, glowAnim, glowPulse]);

  if (!matchedUser) return null;

  const overlayBg = colors.isDark ? "#0F0F14" : "#2F1D2E";
  const overlayMid = colors.isDark ? "#2C1833" : "#5D2365";
  const subtitleColor = colors.isDark ? "rgba(240,237,232,0.6)" : "rgba(255,255,255,0.6)";
  const avatarRingBg = colors.isDark ? "rgba(26,26,34,0.3)" : "rgba(0,0,0,0.2)";
  const closeBtnBg = colors.isDark ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.1)";
  const keepTextColor = colors.isDark ? "rgba(240,237,232,0.5)" : "rgba(255,255,255,0.5)";
  const compactWeb = Platform.OS === "web" && height < 560;
  const veryCompactWeb = Platform.OS === "web" && height < 420;
  const avatarSize = veryCompactWeb ? 66 : compactWeb ? 84 : 110;
  const avatarRadius = avatarSize / 2;
  const heartSize = veryCompactWeb ? 38 : compactWeb ? 42 : 48;

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <Animated.View style={[styles.overlay, compactWeb && styles.overlayCompact, { opacity: fadeAnim, backgroundColor: overlayBg }]}>
        <LinearGradient colors={[overlayBg, overlayMid, overlayBg]} style={styles.gradient} />

        <TouchableOpacity testID="match-overlay-close" accessibilityRole="button" accessibilityLabel="Close match dialog" style={[styles.closeBtn, compactWeb && styles.closeBtnCompact, { backgroundColor: closeBtnBg }]} onPress={onClose} activeOpacity={0.7}>
          <X size={22} color="#FFFFFF" />
        </TouchableOpacity>

        <View style={[styles.content, compactWeb && styles.contentCompact]}>
          <View style={[styles.avatarsRow, compactWeb && styles.avatarsRowCompact]}>
            <Animated.View style={[styles.avatarContainer, { transform: [{ translateX: avatar1Anim }] }]}>
              <View style={[styles.avatarRing, compactWeb && styles.avatarRingCompact, { width: avatarSize, height: avatarSize, borderRadius: avatarRadius, borderColor: colors.accent, backgroundColor: avatarRingBg }]}>
                <Image source={{ uri: currentUser.avatar }} style={[styles.avatar, { borderRadius: avatarRadius - 3, backgroundColor: colors.secondary }]} contentFit="cover" />
              </View>
              <Text style={styles.avatarName}>{currentUser.name.split(" ")[0]}</Text>
            </Animated.View>

            <Animated.View style={[styles.heartCircle, { width: heartSize, height: heartSize, borderRadius: heartSize / 2, transform: [{ scale: heartScale }], backgroundColor: colors.accent }, platformShadow({ color: colors.accent, offsetY: 2, radius: 8, opacity: 0.3, elevation: 4 })]}>
              <Heart size={compactWeb ? 20 : 24} color="#FFFFFF" fill="#FFFFFF" />
            </Animated.View>

            <Animated.View style={[styles.avatarContainer, { transform: [{ translateX: avatar2Anim }] }]}>
              <View style={[styles.avatarRing, compactWeb && styles.avatarRingCompact, { width: avatarSize, height: avatarSize, borderRadius: avatarRadius, borderColor: colors.accent, backgroundColor: avatarRingBg }]}>
                <Image source={{ uri: matchedUser.avatar }} style={[styles.avatar, { borderRadius: avatarRadius - 3, backgroundColor: colors.secondary }]} contentFit="cover" />
              </View>
              <Text style={styles.avatarName}>{matchedUser.name.split(" ")[0]}</Text>
            </Animated.View>
          </View>

          <View style={[styles.textSection, compactWeb && styles.textSectionCompact]}>
            <Animated.View style={[styles.accentGlow, { opacity: Animated.add(glowAnim.interpolate({ inputRange: [0, 1], outputRange: [0, 0.04] }), glowPulse.interpolate({ inputRange: [0, 1], outputRange: [0, 0.03] })), backgroundColor: colors.accent }]} />
            <Text style={[styles.matchTitle, compactWeb && styles.matchTitleCompact]}>It{"'s"} a Match!</Text>
            <Text style={[styles.matchSubtitle, compactWeb && styles.matchSubtitleCompact, { color: subtitleColor }]}>You and {matchedUser.name.split(" ")[0]} liked each other</Text>

            <TouchableOpacity testID="match-overlay-message" accessibilityRole="button" accessibilityLabel="Send a message" style={[styles.messageBtn, compactWeb && styles.messageBtnCompact, { backgroundColor: colors.primary }]} onPress={onMessage} activeOpacity={0.7}>
              <MessageCircle size={18} color={colors.primaryButtonText} />
              <Text style={[styles.messageBtnText, { color: colors.primaryButtonText }]}>Send a Message</Text>
            </TouchableOpacity>

            <TouchableOpacity testID="match-overlay-keep-swiping" accessibilityRole="button" accessibilityLabel="Keep swiping" style={[styles.keepBtn, compactWeb && styles.keepBtnCompact]} onPress={onClose} activeOpacity={0.7}>
              <Text style={[styles.keepBtnText, { color: keepTextColor }]}>Keep Swiping</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Animated.View>
    </Modal>
  );
});

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "center", alignItems: "center", zIndex: 1000, elevation: 1000, overflow: "hidden" },
  overlayCompact: { justifyContent: "flex-start", paddingTop: 14, paddingBottom: 12 },
  gradient: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 0 },
  closeBtn: { position: "absolute", top: 56, right: 20, width: 40, height: 40, borderRadius: 20, justifyContent: "center", alignItems: "center", zIndex: 10 },
  closeBtnCompact: { top: 12, right: 14, width: 36, height: 36, borderRadius: 18 },
  content: { alignItems: "center", paddingHorizontal: 24, zIndex: 2 },
  contentCompact: { paddingHorizontal: 18, paddingTop: 8 },
  avatarsRow: { flexDirection: "row", alignItems: "center", gap: 0, marginBottom: 32 },
  avatarsRowCompact: { marginBottom: 12 },
  avatarContainer: { alignItems: "center" },
  avatarRing: { width: 110, height: 110, borderRadius: 55, borderWidth: 2.5, padding: 4 },
  avatarRingCompact: { borderWidth: 2, padding: 3 },
  avatar: { width: "100%", height: "100%", borderRadius: 52 },
  avatarName: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" as const, marginTop: 8 },
  heartCircle: { width: 48, height: 48, borderRadius: 24, justifyContent: "center", alignItems: "center", marginHorizontal: -14, zIndex: 5 },
  textSection: { alignItems: "center", position: "relative" },
  textSectionCompact: { width: "100%" },
  accentGlow: { position: "absolute", width: 200, height: 200, borderRadius: 100, top: -80 },
  matchTitle: { color: "#FFFFFF", fontSize: 32, fontWeight: "900" as const, letterSpacing: 0, marginBottom: 8 },
  matchTitleCompact: { fontSize: 27, marginBottom: 5 },
  matchSubtitle: { fontSize: 15, marginBottom: 32, textAlign: "center" as const },
  matchSubtitleCompact: { fontSize: 13, marginBottom: 18 },
  messageBtn: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 36, paddingVertical: 16, borderRadius: 26, minWidth: 220, justifyContent: "center", marginBottom: 14 },
  messageBtnCompact: { paddingHorizontal: 24, paddingVertical: 12, minWidth: 208, marginBottom: 6 },
  messageBtnText: { fontSize: 16, fontWeight: "700" as const },
  keepBtn: { paddingHorizontal: 24, paddingVertical: 12 },
  keepBtnCompact: { paddingVertical: 8 },
  keepBtnText: { fontSize: 14, fontWeight: "600" as const },
});
