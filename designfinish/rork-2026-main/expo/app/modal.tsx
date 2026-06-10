import React, { useEffect, useRef } from "react";
import { View, Text, StyleSheet, TouchableOpacity, Animated, Pressable, Platform, ScrollView, useWindowDimensions } from "react-native";
import { router } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { LinearGradient } from "expo-linear-gradient";
import { Crown, Heart, Star, Zap, Eye, Shield, X, Sparkles } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { goBackOrReplace } from "@/lib/routing/navigation";

const IS_WEB = Platform.OS === "web";
const USE_NATIVE_DRIVER = !IS_WEB;

export default function ModalScreen() {
  const { colors } = useTheme();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const modalWidth = Math.min(Math.max(windowWidth - 40, 240), 380);
  const modalMaxHeight = Math.max(windowHeight - 32, 220);
  const fadeAnim = useRef(new Animated.Value(IS_WEB ? 1 : 0)).current;
  const slideAnim = useRef(new Animated.Value(IS_WEB ? 0 : 60)).current;
  const crownScale = useRef(new Animated.Value(IS_WEB ? 1 : 0)).current;

  const PERKS = [
    { icon: Heart, label: "Unlimited Likes", color: colors.primary },
    { icon: Star, label: "Super Likes", color: colors.superlike },
    { icon: Zap, label: "Profile Boosts", color: colors.warning },
    { icon: Eye, label: "See Who Likes You", color: colors.info },
    { icon: Shield, label: "Incognito Mode", color: "#A78BFA" },
    { icon: Sparkles, label: "Priority Discovery", color: colors.accent },
  ];

  const perkAnims = useRef(PERKS.map(() => new Animated.Value(IS_WEB ? 1 : 0))).current;

  useEffect(() => {
    if (IS_WEB) {
      fadeAnim.setValue(1);
      slideAnim.setValue(0);
      crownScale.setValue(1);
      perkAnims.forEach((anim) => anim.setValue(1));
      return;
    }
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 300, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.spring(slideAnim, { toValue: 0, speed: 12, bounciness: 6, useNativeDriver: USE_NATIVE_DRIVER }),
    ]).start(() => {
      if (IS_WEB) {
        crownScale.setValue(1);
        perkAnims.forEach((anim) => anim.setValue(1));
        return;
      }

      Animated.spring(crownScale, { toValue: 1, speed: 6, bounciness: 14, useNativeDriver: USE_NATIVE_DRIVER }).start();
      perkAnims.forEach((anim, idx) => {
        Animated.timing(anim, { toValue: 1, duration: 250, delay: idx * 80, useNativeDriver: USE_NATIVE_DRIVER }).start();
      });
    });
  }, [crownScale, fadeAnim, perkAnims, slideAnim]);

  const handleClose = () => {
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
        <Animated.View style={[styles.modal, { width: modalWidth, maxHeight: modalMaxHeight, borderColor: colors.glassBorder, transform: [{ translateY: slideAnim }] }]}>
          <LinearGradient colors={[colors.isDark ? "rgba(42,30,61,0.98)" : "rgba(255,255,255,0.98)", colors.isDark ? "rgba(23,15,33,0.99)" : "rgba(248,232,248,0.99)"]} style={styles.modalGradient} />
          <TouchableOpacity testID="premium-modal-close" accessibilityRole="button" accessibilityLabel="Close modal" style={styles.closeBtn} onPress={handleClose} activeOpacity={0.7}><X size={18} color={colors.mutedForeground} /></TouchableOpacity>
          <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalContent} showsVerticalScrollIndicator={false}>
            <Animated.View style={[styles.crownWrap, { transform: [{ scale: crownScale }] }]}>
              <LinearGradient colors={[colors.warning + "33", colors.primary + "26"]} style={styles.crownGlow} />
              <Crown size={36} color={colors.warning} />
            </Animated.View>
            <Text style={[styles.title, { color: colors.foreground }]}>Unlock Premium</Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>Get the most out of KurdLove with exclusive features</Text>
            <View style={styles.perksGrid}>
              {PERKS.map((perk, idx) => (
                <Animated.View key={perk.label} style={[styles.perkItem, { backgroundColor: colors.glassLight, borderColor: colors.glassBorder, opacity: perkAnims[idx], transform: [{ translateY: perkAnims[idx].interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }]}>
                  <View style={[styles.perkIcon, { backgroundColor: perk.color + "18" }]}><perk.icon size={16} color={perk.color} /></View>
                  <Text style={[styles.perkLabel, { color: colors.textSecondary }]}>{perk.label}</Text>
                </Animated.View>
              ))}
            </View>
            <TouchableOpacity testID="premium-modal-open-plans" accessibilityRole="button" accessibilityLabel="See plans and pricing" style={styles.upgradeBtn} activeOpacity={0.7} onPress={() => { handleClose(); setTimeout(() => router.push("/premium"), 300); }}>
              <LinearGradient colors={[colors.primary, colors.accent]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.upgradeBtnGradient}>
                <Crown size={16} color="#FFFFFF" /><Text style={styles.upgradeBtnText}>See Plans & Pricing</Text>
              </LinearGradient>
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
  modal: { maxWidth: 380, borderRadius: 28, overflow: "hidden", borderWidth: 1 },
  modalScroll: { width: "100%" },
  modalContent: { padding: 28, alignItems: "center" },
  modalGradient: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  closeBtn: { position: "absolute", top: 14, right: 14, width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(128,128,128,0.12)", justifyContent: "center", alignItems: "center", zIndex: 10 },
  crownWrap: { width: 72, height: 72, borderRadius: 36, justifyContent: "center", alignItems: "center", marginBottom: 16, overflow: "hidden" },
  crownGlow: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderRadius: 36 },
  title: { fontSize: 24, fontWeight: "800" as const, letterSpacing: 0, marginBottom: 6 },
  subtitle: { fontSize: 14, textAlign: "center", lineHeight: 20, marginBottom: 24, paddingHorizontal: 8 },
  perksGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 10, marginBottom: 28, width: "100%" },
  perkItem: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9, borderWidth: StyleSheet.hairlineWidth, width: "47%" },
  perkIcon: { width: 30, height: 30, borderRadius: 10, justifyContent: "center", alignItems: "center" },
  perkLabel: { fontSize: 12, fontWeight: "600" as const, flex: 1 },
  upgradeBtn: { width: "100%", borderRadius: 24, overflow: "hidden", marginBottom: 10 },
  upgradeBtnGradient: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 8, paddingVertical: 15 },
  upgradeBtnText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" as const },
  laterBtn: { minHeight: 44, paddingVertical: 10, justifyContent: "center" },
  laterBtnText: { fontSize: 13, fontWeight: "500" as const },
});
