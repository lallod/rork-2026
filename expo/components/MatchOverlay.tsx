import React, { useEffect, useRef } from "react";
import { View, Text, StyleSheet, TouchableOpacity, Animated, Modal } from "react-native";
import { Image } from "expo-image";
import { Heart, MessageCircle, PartyPopper, Sparkles, X } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useTheme } from "@/contexts/ThemeContext";
import { UserProfile, currentUser } from "@/mocks/users";

interface MatchOverlayProps {
  visible: boolean;
  matchedUser: UserProfile | null;
  onClose: () => void;
  onMessage: () => void;
}

export default React.memo(function MatchOverlay({ visible, matchedUser, onClose, onMessage }: MatchOverlayProps) {
  const { colors } = useTheme();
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
        Animated.timing(fadeAnim, { toValue: 1, duration: 400, useNativeDriver: true }),
        Animated.parallel([
          Animated.spring(avatar1Anim, { toValue: 0, speed: 8, bounciness: 8, useNativeDriver: true }),
          Animated.spring(avatar2Anim, { toValue: 0, speed: 8, bounciness: 8, useNativeDriver: true }),
        ]),
        Animated.parallel([
          Animated.spring(heartScale, { toValue: 1, speed: 6, bounciness: 10, useNativeDriver: true }),
          Animated.timing(glowAnim, { toValue: 1, duration: 600, useNativeDriver: true }),
        ]),
        Animated.spring(scaleAnim, { toValue: 1, speed: 8, bounciness: 6, useNativeDriver: true }),
      ]).start(() => {
        Animated.loop(
          Animated.sequence([
            Animated.timing(glowPulse, { toValue: 1, duration: 2000, useNativeDriver: true }),
            Animated.timing(glowPulse, { toValue: 0, duration: 2000, useNativeDriver: true }),
          ])
        ).start();
      });
    }
  }, [visible, scaleAnim, heartScale, avatar1Anim, avatar2Anim, fadeAnim, glowAnim, glowPulse]);

  if (!matchedUser) return null;

  const overlayBg = colors.isDark ? "rgba(12,12,16,0.94)" : "rgba(55,27,49,0.94)";
  const subtitleColor = colors.isDark ? "rgba(248,245,242,0.82)" : "rgba(255,255,255,0.82)";
  const avatarRingBg = colors.isDark ? "rgba(26,26,34,0.3)" : "rgba(0,0,0,0.2)";
  const closeBtnBg = colors.isDark ? "rgba(255,255,255,0.1)" : "rgba(255,255,255,0.14)";
  const keepTextColor = colors.isDark ? "rgba(248,245,242,0.72)" : "rgba(255,255,255,0.72)";

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <Animated.View style={[styles.overlay, { opacity: fadeAnim }]}>
        <LinearGradient colors={[overlayBg, colors.accent + "16", overlayBg]} style={styles.gradient} />
        <View pointerEvents="none" style={styles.confettiLayer}>
          <View style={[styles.confettiItem, styles.confettiTopLeft, { backgroundColor: colors.accent + "55" }]}>
            <Sparkles size={16} color="#FFFFFF" />
          </View>
          <View style={[styles.confettiItem, styles.confettiTopRight, { backgroundColor: colors.primary + "55" }]}>
            <PartyPopper size={16} color="#FFFFFF" />
          </View>
          <View style={[styles.confettiItem, styles.confettiMidLeft, { backgroundColor: colors.warning + "55" }]}>
            <Heart size={15} color="#FFFFFF" fill="#FFFFFF" />
          </View>
          <View style={[styles.confettiItem, styles.confettiBottomRight, { backgroundColor: colors.accent + "40" }]}>
            <Sparkles size={14} color="#FFFFFF" />
          </View>
        </View>

        <TouchableOpacity style={[styles.closeBtn, { backgroundColor: closeBtnBg }]} onPress={onClose} activeOpacity={0.7}>
          <X size={22} color="#FFFFFF" />
        </TouchableOpacity>

        <View style={styles.content}>
          <View style={styles.avatarsRow}>
            <View style={[styles.sparklePill, { backgroundColor: colors.accent + "22" }]}>
              <Text style={[styles.sparklePillText, { color: colors.primaryButtonText }]}>✨ New connection</Text>
            </View>
            <Animated.View style={[styles.avatarContainer, { transform: [{ translateX: avatar1Anim }] }]}>
              <View style={[styles.avatarRing, { borderColor: colors.accent, backgroundColor: avatarRingBg }]}>
                <Image source={{ uri: currentUser.avatar }} style={[styles.avatar, { backgroundColor: colors.secondary }]} contentFit="cover" />
              </View>
              <Text style={styles.avatarName}>{currentUser.name.split(" ")[0]}</Text>
            </Animated.View>

            <Animated.View style={[styles.heartCircle, { transform: [{ scale: heartScale }], backgroundColor: colors.accent, shadowColor: colors.accent }]}>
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
            <Text style={[styles.matchSubtitle, { color: subtitleColor }]}>You and {matchedUser.name.split(" ")[0]} liked each other. Say hi and keep the moment going.</Text>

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
  confettiLayer: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  confettiItem: { position: "absolute", width: 36, height: 36, borderRadius: 18, justifyContent: "center", alignItems: "center", shadowColor: "#000", shadowOpacity: 0.15, shadowRadius: 12, elevation: 2 },
  confettiTopLeft: { top: 92, left: 28, transform: [{ rotate: "-18deg" }] },
  confettiTopRight: { top: 126, right: 30, transform: [{ rotate: "14deg" }] },
  confettiMidLeft: { top: 340, left: 18, transform: [{ rotate: "-10deg" }] },
  confettiBottomRight: { bottom: 154, right: 24, transform: [{ rotate: "18deg" }] },
  closeBtn: { position: "absolute", top: 56, right: 20, width: 40, height: 40, borderRadius: 20, justifyContent: "center", alignItems: "center", zIndex: 10 },
  content: { alignItems: "center", paddingHorizontal: 24, width: "100%" },
  avatarsRow: { alignItems: "center", marginBottom: 24, width: "100%" },
  sparklePill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, marginBottom: 18 },
  sparklePillText: { fontSize: 12, fontWeight: "700" as const, letterSpacing: 0.2 },
  avatarContainer: { alignItems: "center" },
  avatarRing: { width: 108, height: 108, borderRadius: 54, borderWidth: 2.5, padding: 4 },
  avatar: { width: "100%", height: "100%", borderRadius: 52 },
  avatarName: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" as const, marginTop: 8 },
  heartCircle: { width: 50, height: 50, borderRadius: 25, justifyContent: "center", alignItems: "center", marginVertical: 14, zIndex: 5, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.3, shadowRadius: 8, elevation: 4 },
  textSection: { alignItems: "center", position: "relative", width: "100%" },
  accentGlow: { position: "absolute", width: 240, height: 240, borderRadius: 120, top: -88 },
  matchTitle: { color: "#FFFFFF", fontSize: 34, fontWeight: "900" as const, letterSpacing: -0.8, marginBottom: 10, textAlign: "center" as const },
  matchSubtitle: { fontSize: 16, lineHeight: 23, marginBottom: 28, textAlign: "center" as const, maxWidth: 280 },
  messageBtn: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 34, paddingVertical: 16, borderRadius: 26, minWidth: 230, justifyContent: "center", marginBottom: 14 },
  messageBtnText: { fontSize: 16, fontWeight: "800" as const, letterSpacing: 0.2 },
  keepBtn: { paddingHorizontal: 24, paddingVertical: 12 },
  keepBtnText: { fontSize: 14, fontWeight: "600" as const },
});
