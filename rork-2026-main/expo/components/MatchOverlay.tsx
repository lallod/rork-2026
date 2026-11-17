import React, { useEffect, useRef } from "react";
import { View, ScrollView, StyleSheet, Animated, Modal, Platform, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";
import { Heart, MessageCircle, X } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAppData } from "@/contexts/AppDataContext";
import type { UserProfile } from "@/types/domain";
import { platformShadow } from "@/lib/ui/shadows";
import Avatar from "@/components/Avatar";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";

const USE_NATIVE_DRIVER = Platform.OS !== "web";

interface MatchOverlayProps {
  visible: boolean;
  matchedUser: UserProfile | null;
  onClose: () => void;
  onMessage: () => void;
}

export default React.memo(function MatchOverlay({ visible, matchedUser, onClose, onMessage }: MatchOverlayProps) {
  const reducedMotion = useReducedMotion();
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { currentUser } = useAppData();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const heartScale = useRef(new Animated.Value(Platform.OS === "web" ? 1 : 0)).current;
  const avatar1Anim = useRef(new Animated.Value(Platform.OS === "web" ? 0 : -100)).current;
  const avatar2Anim = useRef(new Animated.Value(Platform.OS === "web" ? 0 : 100)).current;
  const fadeAnim = useRef(new Animated.Value(Platform.OS === "web" ? 1 : 0)).current;

  useEffect(() => {
    if (visible) {
      if (Platform.OS === "web" || reducedMotion) {
        heartScale.setValue(1);
        avatar1Anim.setValue(0);
        avatar2Anim.setValue(0);
        fadeAnim.setValue(1);
        return;
      }
      heartScale.setValue(0);
      avatar1Anim.setValue(-100);
      avatar2Anim.setValue(100);
      fadeAnim.setValue(0);

      const animation = Animated.sequence([
        Animated.timing(fadeAnim, { toValue: 1, duration: 400, useNativeDriver: USE_NATIVE_DRIVER }),
        Animated.parallel([
          Animated.spring(avatar1Anim, { toValue: 0, speed: 8, bounciness: 8, useNativeDriver: USE_NATIVE_DRIVER }),
          Animated.spring(avatar2Anim, { toValue: 0, speed: 8, bounciness: 8, useNativeDriver: USE_NATIVE_DRIVER }),
        ]),
        Animated.spring(heartScale, { toValue: 1, speed: 6, bounciness: 10, useNativeDriver: USE_NATIVE_DRIVER }),
      ]);
      animation.start();
      return () => animation.stop();
    }
  }, [visible, heartScale, avatar1Anim, avatar2Anim, fadeAnim, reducedMotion]);

  if (!matchedUser) return null;

  const overlayBg = colors.isDark ? "#101713" : "#173525";
  const overlayMid = colors.isDark ? "#263B2C" : "#205C40";
  const subtitleColor = colors.isDark ? "rgba(240,237,232,0.6)" : "rgba(255,255,255,0.6)";
  const avatarRingBg = colors.isDark ? "rgba(26,26,34,0.3)" : "rgba(0,0,0,0.2)";
  const closeBtnBg = colors.isDark ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.1)";
  const keepTextColor = colors.isDark ? "rgba(240,237,232,0.5)" : "rgba(255,255,255,0.5)";
  const compactWeb = height - insets.top - insets.bottom < 560;
  const veryCompactWeb = height - insets.top - insets.bottom < 420;
  const avatarSize = veryCompactWeb ? 66 : compactWeb ? 84 : 110;
  const avatarRadius = avatarSize / 2;
  const heartSize = veryCompactWeb ? 38 : compactWeb ? 42 : 48;

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <Animated.View style={[styles.overlay, compactWeb && styles.overlayCompact, { opacity: fadeAnim, backgroundColor: overlayBg }, Platform.OS !== "web" && { paddingTop: insets.top + 60, paddingBottom: insets.bottom + 12 }]}>
        <LinearGradient colors={[overlayBg, overlayMid, overlayBg]} style={styles.gradient} />

        <TouchableOpacity testID="match-overlay-close" accessibilityRole="button" accessibilityLabel="Close match dialog" style={[styles.closeBtn, compactWeb && styles.closeBtnCompact, { backgroundColor: closeBtnBg }, Platform.OS !== "web" && { top: insets.top + 8 }]} onPress={onClose} activeOpacity={0.7}>
          <X size={22} color="#FFFFFF" />
        </TouchableOpacity>

        <ScrollView style={{ width: "100%" }} contentContainerStyle={[styles.content, { flexGrow: 1, justifyContent: "center" }, compactWeb && styles.contentCompact]}>
          <View style={[styles.avatarsRow, compactWeb && styles.avatarsRowCompact]}>
            <Animated.View style={[styles.avatarContainer, { transform: [{ translateX: avatar1Anim }] }]}>
              <View style={[styles.avatarRing, compactWeb && styles.avatarRingCompact, { width: avatarSize, height: avatarSize, borderRadius: avatarRadius, borderColor: colors.accent, backgroundColor: avatarRingBg }]}>
                <Avatar uri={currentUser.avatar} name={currentUser.name} style={[styles.avatar, { borderRadius: avatarRadius - 3, backgroundColor: colors.secondary }]} />
              </View>
              <Text style={styles.avatarName}>{currentUser.name.split(" ")[0]}</Text>
            </Animated.View>

            <Animated.View style={[styles.heartCircle, { width: heartSize, height: heartSize, borderRadius: heartSize / 2, transform: [{ scale: heartScale }], backgroundColor: colors.accent }, platformShadow({ color: colors.accent, offsetY: 2, radius: 8, opacity: 0.3, elevation: 4 })]}>
              <Heart size={compactWeb ? 20 : 24} color="#FFFFFF" fill="#FFFFFF" />
            </Animated.View>

            <Animated.View style={[styles.avatarContainer, { transform: [{ translateX: avatar2Anim }] }]}>
              <View style={[styles.avatarRing, compactWeb && styles.avatarRingCompact, { width: avatarSize, height: avatarSize, borderRadius: avatarRadius, borderColor: colors.accent, backgroundColor: avatarRingBg }]}>
                <Avatar uri={matchedUser.avatar} name={matchedUser.name} style={[styles.avatar, { borderRadius: avatarRadius - 3, backgroundColor: colors.secondary }]} />
              </View>
              <Text style={styles.avatarName}>{matchedUser.name.split(" ")[0]}</Text>
            </Animated.View>
          </View>

          <View style={[styles.textSection, compactWeb && styles.textSectionCompact]}>
            <Text style={[styles.matchTitle, compactWeb && styles.matchTitleCompact]}>{"It's a Match!"}</Text>
            <Text style={[styles.matchSubtitle, compactWeb && styles.matchSubtitleCompact, { color: subtitleColor }]}>
              {t("You and {{name}} liked each other", { name: matchedUser.name.split(" ")[0] })}
            </Text>

            <TouchableOpacity testID="match-overlay-message" accessibilityRole="button" accessibilityLabel="Send a message" style={[styles.messageBtn, compactWeb && styles.messageBtnCompact, { backgroundColor: colors.primary }]} onPress={onMessage} activeOpacity={0.7}>
              <MessageCircle size={18} color={colors.primaryButtonText} />
              <Text style={[styles.messageBtnText, { color: colors.primaryButtonText }]}>Send a Message</Text>
            </TouchableOpacity>

            <TouchableOpacity testID="match-overlay-keep-swiping" accessibilityRole="button" accessibilityLabel="Keep swiping" style={[styles.keepBtn, compactWeb && styles.keepBtnCompact]} onPress={onClose} activeOpacity={0.7}>
              <Text style={[styles.keepBtnText, { color: keepTextColor }]}>Keep Swiping</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </Animated.View>
    </Modal>
  );
});

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "center", alignItems: "center", zIndex: 1000, elevation: 1000, overflow: "hidden" },
  overlayCompact: { justifyContent: "flex-start", paddingTop: 14, paddingBottom: 12 },
  gradient: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 0 },
  closeBtn: { position: "absolute", top: 56, right: 20, width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center", zIndex: 10 },
  closeBtnCompact: { top: 12, right: 14, width: 44, height: 44, borderRadius: 22 },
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
  matchTitle: { color: "#FFFFFF", fontSize: 32, fontWeight: "900" as const, letterSpacing: 0, marginBottom: 8 },
  matchTitleCompact: { fontSize: 27, marginBottom: 5 },
  matchSubtitle: { fontSize: 15, marginBottom: 32, textAlign: "center" as const },
  matchSubtitleCompact: { fontSize: 13, marginBottom: 18 },
  messageBtn: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 36, paddingVertical: 16, borderRadius: 8, minWidth: 220, justifyContent: "center", marginBottom: 14 },
  messageBtnCompact: { paddingHorizontal: 24, paddingVertical: 12, minWidth: 208, marginBottom: 6 },
  messageBtnText: { fontSize: 16, fontWeight: "700" as const },
  keepBtn: { paddingHorizontal: 24, paddingVertical: 12 },
  keepBtnCompact: { paddingVertical: 8 },
  keepBtnText: { fontSize: 14, fontWeight: "600" as const },
});
