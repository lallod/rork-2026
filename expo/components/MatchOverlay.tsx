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

  const overlayBg = colors.isDark ? "rgba(8,8,12,0.9)" : "rgba(255,248,252,0.9)";
  const panelBg = colors.isDark ? "rgba(24,24,32,0.94)" : "rgba(255,255,255,0.9)";
  const subtitleColor = colors.isDark ? "rgba(248,245,242,0.76)" : "rgba(48,24,46,0.76)";
  const keepTextColor = colors.isDark ? "rgba(248,245,242,0.68)" : "rgba(47,29,46,0.62)";

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <Animated.View style={[styles.overlay, { opacity: fadeAnim }]}>
        <LinearGradient colors={[overlayBg, colors.accent + "14", overlayBg]} style={styles.gradient} />

        <View style={[styles.panel, { backgroundColor: panelBg, borderColor: colors.cardBorder, shadowColor: colors.shadowColor }]}>
          <TouchableOpacity style={styles.closeBtn} onPress={onClose} activeOpacity={0.7}>
            <X size={20} color={colors.foreground} />
          </TouchableOpacity>

          <Animated.View style={[styles.heroWrap, { transform: [{ scale: scaleAnim }], opacity: scaleAnim }]}>
            <View style={[styles.heroGlow, { backgroundColor: colors.accent + "20" }]} />
            <LinearGradient colors={[colors.primary, colors.accent, colors.primary]} style={styles.heroIcon}>
              <View style={styles.heroConfettiTop}>
                <Sparkles size={12} color="#FFFFFF" />
                <Sparkles size={12} color="#FFFFFF" />
              </View>
              <PartyPopper size={28} color="#FFFFFF" />
              <View style={styles.heroConfettiBottom}>
                <Sparkles size={12} color="#FFFFFF" />
                <Sparkles size={12} color="#FFFFFF" />
              </View>
            </LinearGradient>
          </Animated.View>

          <Animated.View style={[styles.textSection, { transform: [{ scale: scaleAnim }], opacity: scaleAnim }]}>
            <Text style={[styles.matchTitle, { color: colors.foreground }]}>It{"'s"} a Match!</Text>
            <Text style={[styles.matchSubtitle, { color: subtitleColor }]}>You and {matchedUser.name.split(" ")[0]} liked each other. Start the conversation now.</Text>
          </Animated.View>

          <View style={styles.iconRow}>
            <View style={[styles.smallIconChip, { backgroundColor: colors.primary + "10" }]}>
              <Sparkles size={12} color={colors.primary} />
            </View>
            <View style={[styles.smallIconChip, { backgroundColor: colors.accent + "10" }]}>
              <PartyPopper size={12} color={colors.accent} />
            </View>
            <View style={[styles.smallIconChip, { backgroundColor: colors.secondary }]}>
              <Heart size={12} color={colors.primary} />
            </View>
            <View style={[styles.smallIconChip, { backgroundColor: colors.primary + "10" }]}>
              <Sparkles size={12} color={colors.accent} />
            </View>
          </View>

          <View style={styles.avatarsRow}>
            <Animated.View style={[styles.avatarContainer, { transform: [{ translateX: avatar1Anim }] }]}>
              <View style={[styles.avatarRing, { borderColor: colors.accent, backgroundColor: colors.isDark ? "rgba(255,255,255,0.05)" : "rgba(255,255,255,0.9)" }]}>
                <Image source={{ uri: currentUser.avatar }} style={styles.avatar} contentFit="cover" />
              </View>
            </Animated.View>

            <Animated.View style={[styles.heartCircle, { transform: [{ scale: heartScale }], backgroundColor: colors.accent, shadowColor: colors.accent }]}>
              <Text style={styles.pirozeText}>Piroze!</Text>
            </Animated.View>

            <Animated.View style={[styles.avatarContainer, { transform: [{ translateX: avatar2Anim }] }]}>
              <View style={[styles.avatarRing, { borderColor: colors.primary, backgroundColor: colors.isDark ? "rgba(255,255,255,0.05)" : "rgba(255,255,255,0.9)" }]}>
                <Image source={{ uri: matchedUser.avatar }} style={styles.avatar} contentFit="cover" />
              </View>
            </Animated.View>
          </View>

          <View style={styles.nameRow}>
            <Text style={[styles.avatarName, { color: colors.foreground }]}>{currentUser.name.split(" ")[0]}</Text>
            <Text style={[styles.avatarName, { color: colors.foreground }]}>{matchedUser.name.split(" ")[0]}</Text>
          </View>

          <TouchableOpacity style={[styles.messageBtn, { backgroundColor: colors.primary }]} onPress={onMessage} activeOpacity={0.7}>
            <MessageCircle size={18} color={colors.primaryButtonText} />
            <Text style={[styles.messageBtnText, { color: colors.primaryButtonText }]}>Send a Message</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.keepBtn} onPress={onClose} activeOpacity={0.7}>
            <Text style={[styles.keepBtnText, { color: keepTextColor }]}>Keep Swiping</Text>
          </TouchableOpacity>
        </View>
      </Animated.View>
    </Modal>
  );
});

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "center", alignItems: "center" },
  gradient: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  panel: { width: "88%", maxWidth: 340, borderRadius: 34, borderWidth: 1, paddingVertical: 20, paddingHorizontal: 18, alignItems: "center", shadowOpacity: 0.18, shadowRadius: 20, elevation: 6 },
  closeBtn: { position: "absolute", top: 12, right: 12, width: 34, height: 34, borderRadius: 17, justifyContent: "center", alignItems: "center", zIndex: 10 },
  heroWrap: { alignItems: "center", marginTop: 14, marginBottom: 12, position: "relative" },
  heroGlow: { position: "absolute", width: 118, height: 118, borderRadius: 59, opacity: 1 },
  heroIcon: { width: 84, height: 84, borderRadius: 42, justifyContent: "center", alignItems: "center", shadowColor: "#000", shadowOpacity: 0.18, shadowRadius: 18, elevation: 5 },
  heroConfettiTop: { position: "absolute", top: 10, flexDirection: "row", gap: 4 },
  heroConfettiBottom: { position: "absolute", bottom: 10, flexDirection: "row", gap: 4 },
  iconRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginBottom: 4 },
  smallIconChip: { width: 28, height: 28, borderRadius: 14, justifyContent: "center", alignItems: "center" },
  avatarsRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 14, marginTop: 8, marginBottom: 8, width: "100%" },
  avatarContainer: { alignItems: "center" },
  avatarRing: { width: 116, height: 116, borderRadius: 58, borderWidth: 2, padding: 4, shadowColor: "#000", shadowOpacity: 0.08, shadowRadius: 12, elevation: 2 },
  avatar: { width: "100%", height: "100%", borderRadius: 54 },
  nameRow: { flexDirection: "row", justifyContent: "space-between", width: 204, marginBottom: 12 },
  avatarName: { fontSize: 13, fontWeight: "700" as const },
  heartCircle: { width: 72, height: 42, borderRadius: 21, justifyContent: "center", alignItems: "center", zIndex: 5, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.2, shadowRadius: 6, elevation: 3, paddingHorizontal: 12 },
  pirozeText: { color: "#FFFFFF", fontSize: 13, fontWeight: "900" as const, letterSpacing: 0.4 },
  textSection: { alignItems: "center", position: "relative", width: "100%" },
  matchTitle: { fontSize: 29, fontWeight: "900" as const, letterSpacing: -0.8, marginBottom: 8, textAlign: "center" as const },
  matchSubtitle: { fontSize: 15, lineHeight: 22, marginBottom: 14, textAlign: "center" as const, maxWidth: 260 },
  messageBtn: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 30, paddingVertical: 15, borderRadius: 24, minWidth: 220, justifyContent: "center", marginBottom: 8 },
  messageBtnText: { fontSize: 15, fontWeight: "800" as const, letterSpacing: 0.2 },
  keepBtn: { paddingHorizontal: 24, paddingVertical: 12 },
  keepBtnText: { fontSize: 14, fontWeight: "600" as const },
});
