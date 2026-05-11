import React, { useEffect, useRef } from "react";
import { View, Text, StyleSheet, TouchableOpacity, Animated, Modal, Platform } from "react-native";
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
  const scaleAnim = useRef(new Animated.Value(0)).current;
  const heartScale = useRef(new Animated.Value(0)).current;
  const avatar1Anim = useRef(new Animated.Value(-100)).current;
  const avatar2Anim = useRef(new Animated.Value(100)).current;
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const glowAnim = useRef(new Animated.Value(0)).current;
  const glowPulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      scaleAnim.setValue(0);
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
        Animated.spring(scaleAnim, { toValue: 1, speed: 8, bounciness: 6, useNativeDriver: USE_NATIVE_DRIVER }),
      ]).start(() => {
        Animated.loop(
          Animated.sequence([
            Animated.timing(glowPulse, { toValue: 1, duration: 2000, useNativeDriver: USE_NATIVE_DRIVER }),
            Animated.timing(glowPulse, { toValue: 0, duration: 2000, useNativeDriver: USE_NATIVE_DRIVER }),
          ])
        ).start();
      });
    }
  }, [visible, scaleAnim, heartScale, avatar1Anim, avatar2Anim, fadeAnim, glowAnim, glowPulse]);

  if (!matchedUser) return null;

  const overlayBg = colors.isDark ? "rgba(15,15,20,0.92)" : "rgba(47,29,46,0.92)";
  const subtitleColor = colors.isDark ? "rgba(240,237,232,0.6)" : "rgba(255,255,255,0.6)";
  const avatarRingBg = colors.isDark ? "rgba(26,26,34,0.3)" : "rgba(0,0,0,0.2)";
  const closeBtnBg = colors.isDark ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.1)";
  const keepTextColor = colors.isDark ? "rgba(240,237,232,0.5)" : "rgba(255,255,255,0.5)";

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <Animated.View style={[styles.overlay, { opacity: fadeAnim }]}>
        <LinearGradient colors={[overlayBg, colors.accent + "10", overlayBg]} style={styles.gradient} />

        <TouchableOpacity style={[styles.closeBtn, { backgroundColor: closeBtnBg }]} onPress={onClose} activeOpacity={0.7}>
          <X size={22} color="#FFFFFF" />
        </TouchableOpacity>

        <View style={styles.content}>
          <View style={styles.avatarsRow}>
            <Animated.View style={[styles.avatarContainer, { transform: [{ translateX: avatar1Anim }] }]}>
              <View style={[styles.avatarRing, { borderColor: colors.accent, backgroundColor: avatarRingBg }]}>
                <Image source={{ uri: currentUser.avatar }} style={[styles.avatar, { backgroundColor: colors.secondary }]} contentFit="cover" />
              </View>
              <Text style={styles.avatarName}>{currentUser.name.split(" ")[0]}</Text>
            </Animated.View>

            <Animated.View style={[styles.heartCircle, { transform: [{ scale: heartScale }], backgroundColor: colors.accent }, platformShadow({ color: colors.accent, offsetY: 2, radius: 8, opacity: 0.3, elevation: 4 })]}>
              <Heart size={24} color="#FFFFFF" fill="#FFFFFF" />
            </Animated.View>

            <Animated.View style={[styles.avatarContainer, { transform: [{ translateX: avatar2Anim }] }]}>
              <View style={[styles.avatarRing, { borderColor: colors.accent, backgroundColor: avatarRingBg }]}>
                <Image source={{ uri: matchedUser.avatar }} style={[styles.avatar, { backgroundColor: colors.secondary }]} contentFit="cover" />
              </View>
              <Text style={styles.avatarName}>{matchedUser.name.split(" ")[0]}</Text>
            </Animated.View>
          </View>

          <Animated.View style={[styles.textSection, { transform: [{ scale: scaleAnim }], opacity: scaleAnim }]}>
            <Animated.View style={[styles.accentGlow, { opacity: Animated.add(glowAnim.interpolate({ inputRange: [0, 1], outputRange: [0, 0.04] }), glowPulse.interpolate({ inputRange: [0, 1], outputRange: [0, 0.03] })), backgroundColor: colors.accent }]} />
            <Text style={styles.matchTitle}>It{"'s"} a Match!</Text>
            <Text style={[styles.matchSubtitle, { color: subtitleColor }]}>You and {matchedUser.name.split(" ")[0]} liked each other</Text>

            <TouchableOpacity style={[styles.messageBtn, { backgroundColor: colors.primary }]} onPress={onMessage} activeOpacity={0.7}>
              <MessageCircle size={18} color={colors.primaryButtonText} />
              <Text style={[styles.messageBtnText, { color: colors.primaryButtonText }]}>Send a Message</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.keepBtn} onPress={onClose} activeOpacity={0.7}>
              <Text style={[styles.keepBtnText, { color: keepTextColor }]}>Keep Swiping</Text>
            </TouchableOpacity>
          </Animated.View>
        </View>
      </Animated.View>
    </Modal>
  );
});

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "center", alignItems: "center" },
  gradient: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  closeBtn: { position: "absolute", top: 56, right: 20, width: 40, height: 40, borderRadius: 20, justifyContent: "center", alignItems: "center", zIndex: 10 },
  content: { alignItems: "center", paddingHorizontal: 24 },
  avatarsRow: { flexDirection: "row", alignItems: "center", gap: 0, marginBottom: 32 },
  avatarContainer: { alignItems: "center" },
  avatarRing: { width: 110, height: 110, borderRadius: 55, borderWidth: 2.5, padding: 4 },
  avatar: { width: "100%", height: "100%", borderRadius: 52 },
  avatarName: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" as const, marginTop: 8 },
  heartCircle: { width: 48, height: 48, borderRadius: 24, justifyContent: "center", alignItems: "center", marginHorizontal: -14, zIndex: 5 },
  textSection: { alignItems: "center", position: "relative" },
  accentGlow: { position: "absolute", width: 200, height: 200, borderRadius: 100, top: -80 },
  matchTitle: { color: "#FFFFFF", fontSize: 32, fontWeight: "900" as const, letterSpacing: -0.5, marginBottom: 8 },
  matchSubtitle: { fontSize: 15, marginBottom: 32, textAlign: "center" as const },
  messageBtn: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 36, paddingVertical: 16, borderRadius: 26, minWidth: 220, justifyContent: "center", marginBottom: 14 },
  messageBtnText: { fontSize: 16, fontWeight: "700" as const },
  keepBtn: { paddingHorizontal: 24, paddingVertical: 12 },
  keepBtnText: { fontSize: 14, fontWeight: "600" as const },
});
