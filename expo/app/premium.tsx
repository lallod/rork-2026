import React, { useState, useRef, useEffect } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Animated, Dimensions, Platform } from "react-native";
import { Stack, router } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { Crown, Heart, Star, Zap, RotateCcw, Eye, Shield, Check, X, ChevronLeft } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const { width: SCREEN_WIDTH } = Dimensions.get("window");

interface PlanFeature { label: string; free: boolean; premium: boolean; gold: boolean; }

const FEATURES: PlanFeature[] = [
  { label: "Daily Likes", free: false, premium: true, gold: true },
  { label: "Unlimited Swipes", free: false, premium: true, gold: true },
  { label: "See Who Likes You", free: false, premium: true, gold: true },
  { label: "Rewinds", free: false, premium: true, gold: true },
  { label: "5 Super Likes/Day", free: false, premium: false, gold: true },
  { label: "Priority Boosts", free: false, premium: false, gold: true },
  { label: "Advanced Filters", free: false, premium: true, gold: true },
  { label: "Read Receipts", free: false, premium: true, gold: true },
  { label: "Incognito Mode", free: false, premium: false, gold: true },
  { label: "AI Matchmaker", free: false, premium: false, gold: true },
];

export default function PremiumScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [selectedPlan, setSelectedPlan] = useState("premium");
  const glowAnim = useRef(new Animated.Value(0)).current;
  const topInset = Platform.OS === "web" ? 67 : insets.top;

  const PLANS = [
    { id: "premium", name: "Premium", price: "$14.99", period: "/month", color: colors.primary, popular: true },
    { id: "gold", name: "Gold", price: "$29.99", period: "/month", color: colors.gold, popular: false },
  ];

  const PERKS = [
    { icon: Heart, label: "Unlimited Likes", desc: "Never run out of likes", color: colors.primary },
    { icon: Star, label: "Super Likes", desc: "Stand out from the crowd", color: colors.gold },
    { icon: Zap, label: "Boosts", desc: "Get seen by more people", color: colors.warning },
    { icon: Eye, label: "See Likes", desc: "See who liked you", color: colors.info },
    { icon: RotateCcw, label: "Rewinds", desc: "Undo accidental swipes", color: colors.accent },
    { icon: Shield, label: "Incognito", desc: "Browse without being seen", color: colors.premiumPurple },
  ];

  useEffect(() => {
    Animated.loop(Animated.sequence([
      Animated.timing(glowAnim, { toValue: 1, duration: 2500, useNativeDriver: true }),
      Animated.timing(glowAnim, { toValue: 0, duration: 2500, useNativeDriver: true }),
    ])).start();
  }, [glowAnim]);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.navHeader, { paddingTop: topInset, backgroundColor: colors.background, borderBottomColor: colors.border }]}>
        <TouchableOpacity style={styles.navBackBtn} onPress={() => router.back()} activeOpacity={0.7}>
          <ChevronLeft size={24} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.navTitle, { color: colors.foreground }]}>Premium</Text>
        <View style={styles.navBackBtn} />
      </View>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        <View style={styles.heroSection}>
          <Animated.View style={[styles.glowCircle, { backgroundColor: colors.gold, opacity: glowAnim.interpolate({ inputRange: [0, 1], outputRange: [0.3, 0.6] }) }]} />
          <Crown size={48} color={colors.gold} />
          <Text style={[styles.heroTitle, { color: colors.foreground }]}>Upgrade to Premium</Text>
          <Text style={[styles.heroSubtitle, { color: colors.mutedForeground }]}>Unlock all features and find your match faster</Text>
        </View>

        <View style={styles.perksGrid}>
          {PERKS.map((perk) => (
            <View key={perk.label} style={[styles.perkCard, { backgroundColor: colors.card, borderColor: colors.cardBorder, shadowColor: colors.shadowColor }]}>
              <View style={[styles.perkIconBg, { backgroundColor: perk.color + "18" }]}><perk.icon size={20} color={perk.color} /></View>
              <Text style={[styles.perkLabel, { color: colors.foreground }]}>{perk.label}</Text>
              <Text style={[styles.perkDesc, { color: colors.mutedForeground }]}>{perk.desc}</Text>
            </View>
          ))}
        </View>

        <View style={styles.plansSection}>
          <Text style={[styles.plansTitle, { color: colors.foreground }]}>Choose Your Plan</Text>
          <View style={styles.plansRow}>
            {PLANS.map((plan) => (
              <TouchableOpacity key={plan.id} style={[styles.planCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }, selectedPlan === plan.id && { backgroundColor: plan.color + "0A", borderColor: plan.color }]} onPress={() => setSelectedPlan(plan.id)} activeOpacity={0.7}>
                {plan.popular && <View style={[styles.popularBadge, { backgroundColor: plan.color }]}><Text style={styles.popularText}>Popular</Text></View>}
                <Text style={[styles.planName, { color: colors.foreground }]}>{plan.name}</Text>
                <Text style={[styles.planPrice, { color: plan.color }]}>{plan.price}</Text>
                <Text style={[styles.planPeriod, { color: colors.mutedForeground }]}>{plan.period}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={styles.comparisonSection}>
          <Text style={[styles.comparisonTitle, { color: colors.foreground }]}>Feature Comparison</Text>
          <View style={[styles.comparisonCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={[styles.comparisonHeader, { backgroundColor: colors.secondary, borderBottomColor: colors.border }]}>
              <Text style={[styles.compCol, styles.compColLabel, { color: colors.foreground }]}>Feature</Text>
              <Text style={[styles.compCol, { color: colors.foreground }]}>Free</Text>
              <Text style={[styles.compCol, { color: colors.foreground }]}>Premium</Text>
              <Text style={[styles.compCol, { color: colors.foreground }]}>Gold</Text>
            </View>
            {FEATURES.map((feat, idx) => (
              <View key={feat.label} style={[styles.comparisonRow, idx % 2 === 0 && { backgroundColor: colors.secondary + "4D" }]}>
                <Text style={[styles.compCol, styles.compColLabel, { color: colors.foreground }]} numberOfLines={1}>{feat.label}</Text>
                <View style={styles.compCol}>{feat.free ? <Check size={16} color={colors.success} /> : <X size={16} color={colors.mutedForeground} />}</View>
                <View style={styles.compCol}>{feat.premium ? <Check size={16} color={colors.success} /> : <X size={16} color={colors.mutedForeground} />}</View>
                <View style={styles.compCol}>{feat.gold ? <Check size={16} color={colors.success} /> : <X size={16} color={colors.mutedForeground} />}</View>
              </View>
            ))}
          </View>
        </View>

        <TouchableOpacity style={[styles.subscribeButton, { shadowColor: colors.primary }]} activeOpacity={0.7}>
          <LinearGradient colors={[colors.primary, colors.primary + "CC"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.subscribeGradient}>
            <Crown size={18} color={colors.primaryButtonText} /><Text style={[styles.subscribeText, { color: colors.primaryButtonText }]}>Subscribe Now</Text>
          </LinearGradient>
        </TouchableOpacity>
        <TouchableOpacity style={styles.restoreBtn} activeOpacity={0.7}><Text style={[styles.restoreText, { color: colors.mutedForeground }]}>Restore Purchase</Text></TouchableOpacity>
        <Text style={[styles.legalText, { color: colors.mutedForeground }]}>Payment will be charged to your account. Subscription automatically renews unless cancelled at least 24 hours before the end of the current period.</Text>
        <View style={styles.bottomSpacer} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, scrollContent: { paddingBottom: 40 },
  navHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  navBackBtn: { width: 44, height: 44, justifyContent: "center", alignItems: "center" },
  navTitle: { fontSize: 17, fontWeight: "700" as const },
  heroSection: { alignItems: "center", paddingTop: 12, paddingBottom: 24, position: "relative" },
  glowCircle: { position: "absolute", width: 120, height: 120, borderRadius: 60, top: 0 },
  heroTitle: { fontSize: 26, fontWeight: "800" as const, marginTop: 16, letterSpacing: -0.5 },
  heroSubtitle: { fontSize: 14, marginTop: 6, textAlign: "center", paddingHorizontal: 40 },
  perksGrid: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 16, gap: 10, marginBottom: 24 },
  perkCard: { width: (SCREEN_WIDTH - 42) / 2, borderRadius: 18, padding: 14, borderWidth: StyleSheet.hairlineWidth, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.08, shadowRadius: 8, elevation: 2 },
  perkIconBg: { width: 40, height: 40, borderRadius: 14, justifyContent: "center", alignItems: "center", marginBottom: 10 },
  perkLabel: { fontSize: 14, fontWeight: "700" as const },
  perkDesc: { fontSize: 11, marginTop: 3, lineHeight: 15 },
  plansSection: { paddingHorizontal: 16, marginBottom: 24 },
  plansTitle: { fontSize: 18, fontWeight: "700" as const, marginBottom: 14 },
  plansRow: { flexDirection: "row", gap: 12 },
  planCard: { flex: 1, borderRadius: 22, padding: 20, alignItems: "center", borderWidth: 2, position: "relative", overflow: "hidden" },
  popularBadge: { position: "absolute", top: 0, right: 0, paddingHorizontal: 10, paddingVertical: 4, borderBottomLeftRadius: 12 },
  popularText: { color: "#FFFFFF", fontSize: 10, fontWeight: "700" as const },
  planName: { fontSize: 16, fontWeight: "700" as const, marginBottom: 4 },
  planPrice: { fontSize: 28, fontWeight: "800" as const, letterSpacing: -0.5 },
  planPeriod: { fontSize: 12 },
  comparisonSection: { paddingHorizontal: 16, marginBottom: 24 },
  comparisonTitle: { fontSize: 18, fontWeight: "700" as const, marginBottom: 14 },
  comparisonCard: { borderRadius: 18, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth },
  comparisonHeader: { flexDirection: "row", paddingVertical: 12, paddingHorizontal: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  comparisonRow: { flexDirection: "row", paddingVertical: 10, paddingHorizontal: 12 },
  compCol: { flex: 1, alignItems: "center", justifyContent: "center" },
  compColLabel: { flex: 2, alignItems: "flex-start", fontSize: 12, fontWeight: "600" as const },
  subscribeButton: { marginHorizontal: 16, borderRadius: 26, overflow: "hidden", marginBottom: 12, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 10, elevation: 4 },
  subscribeGradient: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 8, paddingVertical: 16 },
  subscribeText: { fontSize: 16, fontWeight: "700" as const },
  restoreBtn: { alignItems: "center", paddingVertical: 12 },
  restoreText: { fontSize: 13, fontWeight: "500" as const },
  legalText: { fontSize: 10, lineHeight: 15, textAlign: "center", paddingHorizontal: 24, marginTop: 8 },
  bottomSpacer: { height: 20 },
});
