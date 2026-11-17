import React, { useEffect, useRef } from "react";
import { View, StyleSheet, Animated, Platform, ScrollView, useWindowDimensions } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity, LocalizedPressable as Pressable , LocalizedText as Text } from "@/components/LocalizedText";

import { router } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { Crown, Heart, Star, Eye, X } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";
import { goBackOrReplace } from "@/lib/routing/navigation";

const IS_WEB = Platform.OS === "web";
const USE_NATIVE_DRIVER = !IS_WEB;

export default function ModalScreen() {
  const reducedMotion = useReducedMotion();
  const { colors } = useTheme();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const modalWidth = Math.min(Math.max(windowWidth - 40, 240), 380);
  const modalMaxHeight = Math.max(windowHeight - 32, 220);
  const fadeAnim = useRef(new Animated.Value(IS_WEB ? 1 : 0)).current;
  const slideAnim = useRef(new Animated.Value(IS_WEB ? 0 : 60)).current;
  const crownScale = useRef(new Animated.Value(IS_WEB ? 1 : 0)).current;

  const PERKS = [
    { icon: Heart, label: "Unlimited Likes", color: colors.primary },
    { icon: Star, label: "Super Likes", color: colors.superlike, shared: true },
    { icon: Eye, label: "See Who Likes You", color: colors.mutedForeground, unavailable: true },
  ];

  const perkAnims = useRef(PERKS.map(() => new Animated.Value(IS_WEB ? 1 : 0))).current;

  useEffect(() => {
    if (IS_WEB || reducedMotion) {
      fadeAnim.setValue(1);
      slideAnim.setValue(0);
      crownScale.setValue(1);
      perkAnims.forEach((anim) => anim.setValue(1));
      return;
    }
    const animation = Animated.sequence([
      Animated.parallel([
        Animated.timing(fadeAnim, { toValue: 1, duration: 300, useNativeDriver: USE_NATIVE_DRIVER }),
        Animated.spring(slideAnim, { toValue: 0, speed: 12, bounciness: 6, useNativeDriver: USE_NATIVE_DRIVER }),
      ]),
      Animated.parallel([
        Animated.spring(crownScale, { toValue: 1, speed: 6, bounciness: 14, useNativeDriver: USE_NATIVE_DRIVER }),
        ...perkAnims.map((anim, idx) => Animated.timing(anim, { toValue: 1, duration: 250, delay: idx * 80, useNativeDriver: USE_NATIVE_DRIVER })),
      ]),
    ]);
    animation.start();
    return () => animation.stop();
  }, [crownScale, fadeAnim, perkAnims, slideAnim, reducedMotion]);

  const handleClose = () => {
    if (reducedMotion) { goBackOrReplace("/"); return; }
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 0, duration: 200, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(slideAnim, { toValue: 60, duration: 200, useNativeDriver: USE_NATIVE_DRIVER }),
    ]).start(() => goBackOrReplace("/"));
  };

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <Animated.View style={[styles.overlay, { opacity: fadeAnim }]}>
        <Pressable
          accessibilityLabel="Close modal"
          accessibilityRole="button"
          style={styles.overlayBg}
          onPress={handleClose}
        />
        <Animated.View testID="premium-modal-content" style={[styles.modal, { width: modalWidth, maxHeight: modalMaxHeight, borderColor: colors.glassBorder, transform: [{ translateY: slideAnim }] }]}>
          <View style={[styles.modalSurface, { backgroundColor: colors.card }]} />
          <View style={[styles.modalToolbar, { backgroundColor: colors.card }]}>
            <TouchableOpacity testID="premium-modal-close" accessibilityRole="button" accessibilityLabel="Close modal" style={styles.closeBtn} onPress={handleClose} activeOpacity={0.7}><X size={18} color={colors.mutedForeground} /></TouchableOpacity>
          </View>
          <ScrollView testID="premium-modal-scroll" style={styles.modalScroll} contentContainerStyle={styles.modalContent} showsVerticalScrollIndicator={false}>
            <Animated.View style={[styles.crownWrap, { transform: [{ scale: crownScale }] }]}>
              <View style={[styles.crownSurface, { backgroundColor: colors.warning + "18" }]} />
              <Crown size={36} color={colors.warning} />
            </Animated.View>
            <Text style={[styles.title, { color: colors.foreground }]}>Unlock Premium</Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>Compare plans and current availability.</Text>
            <View style={styles.perksGrid}>
              {PERKS.map((perk, idx) => (
                <Animated.View key={perk.label} style={[styles.perkItem, { backgroundColor: colors.glassLight, borderColor: colors.glassBorder, opacity: perkAnims[idx], transform: [{ translateY: perkAnims[idx].interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }]}>
                  <View style={[styles.perkIcon, { backgroundColor: perk.color + "18" }]}><perk.icon size={16} color={perk.color} /></View>
                  <View style={styles.perkCopy}>
                    <Text style={[styles.perkLabel, { color: colors.textSecondary }]}>{perk.label}</Text>
                    {perk.unavailable ? <Text style={[styles.perkAvailability, { color: colors.mutedForeground }]}>Not available yet</Text> : null}
                    {perk.shared ? <Text style={[styles.perkAvailability, { color: colors.mutedForeground }]}>Included with Free and Premium</Text> : null}
                  </View>
                </Animated.View>
              ))}
            </View>
            <TouchableOpacity testID="premium-modal-open-plans" accessibilityRole="button" accessibilityLabel="See plans and pricing" style={[styles.upgradeBtn, { backgroundColor: colors.primary }]} activeOpacity={0.7} onPress={() => { handleClose(); setTimeout(() => router.push("/premium"), 300); }}>
              <Crown size={16} color="#FFFFFF" /><Text style={styles.upgradeBtnText}>See Plans & Pricing</Text>
            </TouchableOpacity>
            <TouchableOpacity testID="premium-modal-later" accessibilityRole="button" accessibilityLabel="Maybe later" style={styles.laterBtn} onPress={handleClose} activeOpacity={0.7}><Text style={[styles.laterBtnText, { color: colors.mutedForeground }]}>Maybe Later</Text></TouchableOpacity>
          </ScrollView>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "transparent" },
  overlay: { flex: 1, justifyContent: "center", alignItems: "center" },
  overlayBg: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.6)" },
  modal: { maxWidth: 380, borderRadius: 12, overflow: "hidden", borderWidth: 1 },
  modalScroll: { width: "100%", minHeight: 0 },
  modalToolbar: { width: "100%", height: 56, flexShrink: 0, alignItems: "flex-end", justifyContent: "center", paddingHorizontal: 8 },
  modalContent: { padding: 20, alignItems: "center" },
  modalSurface: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  closeBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(128,128,128,0.12)", justifyContent: "center", alignItems: "center" },
  crownWrap: { width: 72, height: 72, borderRadius: 36, justifyContent: "center", alignItems: "center", marginBottom: 16, overflow: "hidden" },
  crownSurface: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderRadius: 36 },
  title: { fontSize: 24, fontWeight: "800" as const, letterSpacing: 0, marginBottom: 6, textAlign: "center" },
  subtitle: { fontSize: 14, textAlign: "center", lineHeight: 20, marginBottom: 24, paddingHorizontal: 8 },
  perksGrid: { gap: 6, marginBottom: 20, width: "100%" },
  perkItem: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 9, borderWidth: StyleSheet.hairlineWidth, width: "100%", minHeight: 48 },
  perkIcon: { width: 30, height: 30, flexShrink: 0, borderRadius: 8, justifyContent: "center", alignItems: "center" },
  perkCopy: { flex: 1, minWidth: 0 },
  perkAvailability: { fontSize: 12, lineHeight: 17, marginTop: 3 },
  perkLabel: { fontSize: 13, lineHeight: 18, fontWeight: "600" as const },
  upgradeBtn: { width: "100%", minHeight: 48, borderRadius: 8, marginBottom: 10, flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 8, paddingVertical: 12 },
  upgradeBtnText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" as const },
  laterBtn: { minHeight: 44, paddingVertical: 10, justifyContent: "center" },
  laterBtnText: { fontSize: 13, fontWeight: "500" as const },
});
