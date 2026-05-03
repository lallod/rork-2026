import React, { useEffect, useRef } from "react";
import { View, Text, StyleSheet, TouchableOpacity, Animated, Modal } from "react-native";
import { Image } from "expo-image";
import { Heart, MessageCircle, Sparkles, X, Sparkles as SoftSparkles, HeartHandshake, Flower2, SunMedium } from "lucide-react-native";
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
  const avatar1Anim = useRef(new Animated.Value(-120)).current;
  const avatar2Anim = useRef(new Animated.Value(120)).current;
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const glowAnim = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const confettiAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) return;
    scaleAnim.setValue(0);
    heartScale.setValue(0);
    avatar1Anim.setValue(-120);
    avatar2Anim.setValue(120);
    fadeAnim.setValue(0);
    glowAnim.setValue(0);
    pulseAnim.setValue(0);
    confettiAnim.setValue(0);

    Animated.sequence([
      Animated.timing(fadeAnim, { toValue: 1, duration: 220, useNativeDriver: true }),
      Animated.parallel([
        Animated.spring(avatar1Anim, { toValue: 0, speed: 9, bounciness: 10, useNativeDriver: true }),
        Animated.spring(avatar2Anim, { toValue: 0, speed: 9, bounciness: 10, useNativeDriver: true }),
      ]),
      Animated.parallel([
        Animated.spring(heartScale, { toValue: 1, speed: 8, bounciness: 12, useNativeDriver: true }),
        Animated.timing(glowAnim, { toValue: 1, duration: 500, useNativeDriver: true }),
      ]),
      Animated.spring(scaleAnim, { toValue: 1, speed: 8, bounciness: 8, useNativeDriver: true }),
    ]).start(() => {
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1, duration: 900, useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 0, duration: 900, useNativeDriver: true }),
        ])
      ).start();
      Animated.loop(
        Animated.timing(confettiAnim, { toValue: 1, duration: 1600, useNativeDriver: true })
      ).start();
    });
  }, [visible, scaleAnim, heartScale, avatar1Anim, avatar2Anim, fadeAnim, glowAnim, pulseAnim, confettiAnim]);

  if (!visible || !matchedUser) return null;

  const overlayBg = colors.isDark ? colors.overlay : colors.glass;
  const panelBg = colors.isDark ? colors.cardAlt : colors.card;
  const subtitleColor = colors.textSecondary;
  const keepTextColor = colors.mutedForeground;
  const confettiColors = [colors.primary + "55", colors.accent + "55", colors.gold + "44", colors.success + "44"];

  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose}>
      <Animated.View style={[styles.overlay, { opacity: fadeAnim }]}> 
        <LinearGradient colors={[overlayBg, colors.glassMedium, overlayBg]} style={StyleSheet.absoluteFill} />

        <Animated.View style={[styles.confettiLayer, { opacity: fadeAnim }]}> 
          {Array.from({ length: 14 }).map((_, i) => (
            <Animated.View
              key={i}
              style={[
                styles.confetti,
                {
                  backgroundColor: confettiColors[i % confettiColors.length],
                  left: `${7 + (i * 6) % 86}%`,
                  top: `${8 + (i % 5) * 14}%`,
                  transform: [
                    { rotate: confettiAnim.interpolate({ inputRange: [0, 1], outputRange: ["0deg", `${120 + i * 18}deg`] }) },
                    { translateY: confettiAnim.interpolate({ inputRange: [0, 1], outputRange: [0, i % 2 === 0 ? -22 : 22] }) },
                    { scale: confettiAnim.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1.15] }) },
                  ],
                  opacity: 0.8,
                },
              ]}
            />
          ))}
        </Animated.View>

        <Animated.View style={[styles.panel, { backgroundColor: panelBg, borderColor: colors.cardBorder, shadowColor: colors.shadowColor, transform: [{ scale: scaleAnim }] }]}> 
          <TouchableOpacity style={styles.closeBtn} onPress={onClose} activeOpacity={0.7}>
            <X size={20} color={colors.foreground} />
          </TouchableOpacity>

          <Animated.View style={[styles.heroWrap, { transform: [{ scale: heartScale }, { rotate: pulseAnim.interpolate({ inputRange: [0, 1], outputRange: ["-4deg", "4deg"] }) }], opacity: glowAnim }]}> 
            <View style={[styles.heroGlow, { backgroundColor: colors.accent + "22" }]} />
            <LinearGradient colors={[colors.primary, colors.accent, colors.gold]} style={styles.heroIcon}>
              <Heart size={34} color="#FFFFFF" fill="#FFFFFF" />
            </LinearGradient>
          </Animated.View>

          <Animated.View style={[styles.titleWrap, { opacity: scaleAnim }]}> 
            <Text style={[styles.matchTitle, { color: colors.foreground }]}>It{"'"}s a Match!</Text>
            <View style={[styles.pirozeBadge, { backgroundColor: colors.secondary, borderColor: colors.cardBorder, shadowColor: colors.shadowColor }]}>
              <Sparkles size={12} color={colors.primary} />
              <Text style={[styles.pirozeText, { color: colors.primary }]}>Piroze!</Text>
            </View>
            <Text style={[styles.matchSubtitle, { color: subtitleColor }]}>You and {matchedUser.name.split(" ")[0]} liked each other.</Text>
          </Animated.View>

          <View style={styles.iconRow}>
            <View style={[styles.iconChip, { backgroundColor: colors.glassLight }]}><SoftSparkles size={11} color={colors.accent} /></View>
            <View style={[styles.iconChip, { backgroundColor: colors.secondary }]}><Heart size={11} color={colors.primary} fill={colors.primary} /></View>
            <View style={[styles.iconChip, { backgroundColor: colors.glassLight }]}><Flower2 size={11} color={colors.premiumPurple} /></View>
            <View style={[styles.iconChip, { backgroundColor: colors.secondary }]}><HeartHandshake size={11} color={colors.gold} /></View>
            <View style={[styles.iconChip, { backgroundColor: colors.glassLight }]}><SunMedium size={11} color={colors.primary} /></View>
            <View style={[styles.iconChip, { backgroundColor: colors.secondary }]}><SoftSparkles size={11} color={colors.accent} /></View>
          </View>

          <View style={styles.avatarRow}>
            <Animated.View style={[styles.avatarContainer, { transform: [{ translateX: avatar1Anim }] }]}>
              <View style={[styles.avatarRing, { borderColor: colors.glassBorder, backgroundColor: colors.cardAlt }]}>
                <Image source={{ uri: currentUser.avatar }} style={styles.avatar} contentFit="cover" />
                <View style={[styles.avatarMark, { backgroundColor: colors.primary }]}><Heart size={10} color="#fff" fill="#fff" /></View>
              </View>
            </Animated.View>

            <Animated.View style={[styles.centerBadge, { backgroundColor: colors.primary, transform: [{ scale: heartScale }], shadowColor: colors.shadowColor }]}> 
              <Heart size={22} color="#fff" fill="#fff" />
            </Animated.View>

            <Animated.View style={[styles.avatarContainer, { transform: [{ translateX: avatar2Anim }] }]}>
              <View style={[styles.avatarRing, { borderColor: colors.glassBorder, backgroundColor: colors.cardAlt }]}>
                <Image source={{ uri: matchedUser.avatar }} style={styles.avatar} contentFit="cover" />
                <View style={[styles.avatarMark, { backgroundColor: colors.accent }]}><Sparkles size={10} color="#fff" /></View>
              </View>
            </Animated.View>
          </View>

          <View style={styles.nameRow}>
            <Text style={[styles.name, { color: colors.foreground }]}>{currentUser.name.split(" ")[0]}</Text>
            <Text style={[styles.name, { color: colors.foreground }]}>{matchedUser.name.split(" ")[0]}</Text>
          </View>

          <View style={styles.likeHoldPanel}>
            <View style={[styles.likeHoldIcon, { backgroundColor: colors.glassLight }]}><SoftSparkles size={11} color={colors.accent} /></View>
            <View style={[styles.likeHoldIcon, { backgroundColor: colors.secondary }]}><Heart size={11} color={colors.primary} fill={colors.primary} /></View>
            <View style={[styles.likeHoldIcon, { backgroundColor: colors.glassLight }]}><Flower2 size={11} color={colors.premiumPurple} /></View>
            <View style={[styles.likeHoldIcon, { backgroundColor: colors.secondary }]}><HeartHandshake size={11} color={colors.gold} /></View>
            <View style={[styles.likeHoldIcon, { backgroundColor: colors.glassLight }]}><SunMedium size={11} color={colors.primary} /></View>
            <View style={[styles.likeHoldIcon, { backgroundColor: colors.secondary }]}><SoftSparkles size={11} color={colors.accent} /></View>
          </View>

          <TouchableOpacity style={[styles.messageBtn, { backgroundColor: colors.primary, shadowColor: colors.shadowColor }]} onPress={onMessage} activeOpacity={0.7}>
            <MessageCircle size={18} color={colors.primaryButtonText} />
            <Text style={[styles.messageBtnText, { color: colors.primaryButtonText }]}>Send a Message</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.keepBtn} onPress={onClose} activeOpacity={0.7}>
            <Text style={[styles.keepBtnText, { color: keepTextColor }]}>Keep Swiping</Text>
          </TouchableOpacity>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
});

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "center", alignItems: "center" },
  panel: { width: "88%", maxWidth: 360, borderRadius: 34, borderWidth: 1, paddingVertical: 18, paddingHorizontal: 18, alignItems: "center", shadowOpacity: 0.18, shadowRadius: 20, elevation: 6 },
  closeBtn: { position: "absolute", top: 12, right: 12, width: 34, height: 34, borderRadius: 17, justifyContent: "center", alignItems: "center", zIndex: 10 },
  confettiLayer: { ...StyleSheet.absoluteFillObject },
  confetti: { position: "absolute", width: 8, height: 14, borderRadius: 4 },
  heroWrap: { alignItems: "center", marginTop: 18, marginBottom: 10, position: "relative" },
  heroGlow: { position: "absolute", width: 132, height: 132, borderRadius: 66 },
  heroIcon: { width: 90, height: 90, borderRadius: 45, justifyContent: "center", alignItems: "center", shadowOpacity: 0.22, shadowRadius: 18, elevation: 5 },
  titleWrap: { alignItems: "center", marginBottom: 8 },
  matchTitle: { fontSize: 30, fontWeight: "900" as const, letterSpacing: -0.9, textAlign: "center" as const },
  pirozeBadge: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8, marginBottom: 8, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 18, borderWidth: 1, shadowOpacity: 0.12, shadowRadius: 10, elevation: 2 },
  pirozeText: { fontSize: 13, fontWeight: "900" as const, letterSpacing: 0.4 },
  matchSubtitle: { fontSize: 14, lineHeight: 20, textAlign: "center" as const, maxWidth: 280 },
  iconRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 8, marginBottom: 10 },
  iconChip: { width: 28, height: 28, borderRadius: 14, justifyContent: "center", alignItems: "center" },
  likeHoldPanel: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 2, marginBottom: 10, flexWrap: "wrap" },
  likeHoldIcon: { width: 28, height: 28, borderRadius: 14, justifyContent: "center", alignItems: "center" },
  avatarRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 12, marginTop: 6, marginBottom: 10 },
  avatarContainer: { alignItems: "center" },
  avatarRing: { width: 122, height: 122, borderRadius: 61, borderWidth: 2, padding: 4, shadowOpacity: 0.08, shadowRadius: 12, elevation: 2 },
  avatar: { width: "100%", height: "100%", borderRadius: 57 },
  avatarMark: { position: "absolute", right: 3, bottom: 3, width: 24, height: 24, borderRadius: 12, justifyContent: "center", alignItems: "center", borderWidth: 2, borderColor: "#fff" },
  centerBadge: { width: 76, height: 46, borderRadius: 23, justifyContent: "center", alignItems: "center", shadowOpacity: 0.22, shadowRadius: 8, elevation: 3 },
  nameRow: { flexDirection: "row", justifyContent: "space-between", width: 216, marginBottom: 12 },
  name: { fontSize: 13, fontWeight: "700" as const },
  messageBtn: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 30, paddingVertical: 15, borderRadius: 24, minWidth: 220, justifyContent: "center", marginBottom: 8 },
  messageBtnText: { fontSize: 15, fontWeight: "800" as const, letterSpacing: 0.2 },
  keepBtn: { paddingHorizontal: 24, paddingVertical: 12 },
  keepBtnText: { fontSize: 14, fontWeight: "600" as const },
});