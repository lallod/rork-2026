import React, { useState, useRef, useEffect, useMemo } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Animated, Platform, useWindowDimensions } from "react-native";
import { Stack } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { Crown, Heart, Star, Zap, RotateCcw, Eye, Shield, Check, X } from "lucide-react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import AppBottomNav from "@/components/AppBottomNav";
import AppBrandBadge from "@/components/AppBrandBadge";
import { checkoutLiveMembership, fetchLiveMembership, restoreLiveMembership, type MembershipPlan } from "@/lib/api/membership";
import { queryKeys } from "@/lib/api/queryKeys";
import { toLiveUserId } from "@/lib/api/userIds";
import { platformShadow } from "@/lib/ui/shadows";
import { activateLocalMembership, fetchLocalMembership } from "@/lib/membership/localMembership";

const USE_NATIVE_DRIVER = Platform.OS !== "web";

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
  { label: "Priority Discovery", free: false, premium: false, gold: true },
];

export default function PremiumScreen() {
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { currentUser } = useAppData();
  const { width } = useWindowDimensions();
  const queryClient = useQueryClient();
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = toLiveUserId(currentUser.id);
  const membershipQueryKey = useMemo(() => queryKeys.membership.current(liveCurrentUserId, dataSourceMode), [dataSourceMode, liveCurrentUserId]);
  const [selectedPlan, setSelectedPlan] = useState<Exclude<MembershipPlan, "free">>("premium");
  const [purchaseStatus, setPurchaseStatus] = useState<"idle" | "checkout" | "active" | "restored" | "error">("idle");
  const glowAnim = useRef(new Animated.Value(0)).current;

  const membershipQuery = useQuery({
    queryKey: membershipQueryKey,
    queryFn: () => isLiveMode ? fetchLiveMembership(liveCurrentUserId) : fetchLocalMembership(liveCurrentUserId),
    refetchOnMount: "always",
  });

  const checkoutMutation = useMutation({
    mutationFn: (plan: Exclude<MembershipPlan, "free">) => checkoutLiveMembership(plan, liveCurrentUserId),
    onSuccess: (membership) => {
      queryClient.setQueryData(membershipQueryKey, membership);
      setSelectedPlan(membership.plan === "gold" ? "gold" : "premium");
      setPurchaseStatus("active");
    },
    onError: () => setPurchaseStatus("error"),
  });

  const restoreMutation = useMutation({
    mutationFn: () => restoreLiveMembership(liveCurrentUserId),
    onSuccess: (membership) => {
      queryClient.setQueryData(membershipQueryKey, membership);
      setSelectedPlan(membership.plan === "gold" ? "gold" : "premium");
      setPurchaseStatus("restored");
    },
    onError: () => setPurchaseStatus("error"),
  });

  const activeMembership = membershipQuery.data;
  const activeLivePlan = activeMembership?.plan !== "free" && (activeMembership?.status === "active" || activeMembership?.status === "restored")
    ? activeMembership.plan
    : null;
  const activePlan = activeLivePlan;
  const activePlanName = activePlan === "gold" ? "Gold" : "Premium";
  const selectedPlanName = selectedPlan === "gold" ? "Gold" : "Premium";
  const isBusy = checkoutMutation.isPending || restoreMutation.isPending;
  const subscribeLabel = isBusy
    ? "Working..."
    : activePlan
      ? isLiveMode ? "Change Plan" : "Change Preview Plan"
      : isLiveMode ? "Activate Plan" : "Activate Preview Plan";
  const restoreLabel = isLiveMode ? "Restore Purchase" : "Restore Preview Purchase";
  const legalCopy = isLiveMode
    ? "Membership changes sync to the live API in this build. Connect App Store, Google Play or Stripe billing before production subscriptions can charge customers."
    : "Preview billing is local/API-only in this build. Connect App Store, Google Play or Stripe billing before production subscriptions can charge customers.";
  const purchaseStateText = purchaseStatus === "error"
    ? "Membership action failed. Check API connection."
    : purchaseStatus === "restored"
      ? `${activePlan ? activePlanName : selectedPlanName} purchase restored`
      : activePlan
        ? isLiveMode
          ? `${activePlanName} membership synced`
          : `${activePlanName} preview membership active`
        : purchaseStatus === "active"
          ? `${selectedPlanName} membership active`
          : "Checkout ready";

  const PLANS: { id: Exclude<MembershipPlan, "free">; name: string; price: string; period: string; color: string; popular: boolean }[] = [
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
  const stageWidth = Math.min(width, 430);
  const perkCardWidth = (stageWidth - 42) / 2;

  useEffect(() => {
    Animated.loop(Animated.sequence([
      Animated.timing(glowAnim, { toValue: 1, duration: 2500, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(glowAnim, { toValue: 0, duration: 2500, useNativeDriver: USE_NATIVE_DRIVER }),
    ])).start();
  }, [glowAnim]);

  const handleSubscribe = () => {
    setPurchaseStatus("checkout");
    if (isLiveMode) {
      checkoutMutation.mutate(selectedPlan);
      return;
    }

    void activateLocalMembership(selectedPlan, liveCurrentUserId, "active").then((membership) => {
      queryClient.setQueryData(membershipQueryKey, membership);
      setPurchaseStatus("active");
    }).catch(() => setPurchaseStatus("error"));
  };

  const handleRestore = () => {
    if (isLiveMode) {
      restoreMutation.mutate();
      return;
    }

    void activateLocalMembership(activePlan ?? "premium", liveCurrentUserId, "restored").then((membership) => {
      queryClient.setQueryData(membershipQueryKey, membership);
      setSelectedPlan(membership.plan === "gold" ? "gold" : "premium");
      setPurchaseStatus("restored");
    }).catch(() => setPurchaseStatus("error"));
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ title: "", headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.foreground, headerShadowVisible: false }} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        <View style={styles.brandRow}>
          <AppBrandBadge />
        </View>
        <View style={styles.heroSection}>
          <Animated.View style={[styles.glowCircle, { backgroundColor: colors.gold, opacity: glowAnim.interpolate({ inputRange: [0, 1], outputRange: [0.3, 0.6] }) }]} />
          <Crown size={48} color={colors.gold} />
          <Text style={[styles.heroTitle, { color: colors.foreground }]}>{activePlan ? `${activePlan === "gold" ? "Gold" : "Premium"} Active` : "Upgrade to Premium"}</Text>
          <Text style={[styles.heroSubtitle, { color: colors.mutedForeground }]}>
            {activePlan ? "Your membership is active across the app." : "Unlock all features and find your match faster"}
          </Text>
        </View>

        <View style={styles.perksGrid}>
          {PERKS.map((perk) => (
            <View key={perk.label} style={[styles.perkCard, { width: perkCardWidth, backgroundColor: colors.card, borderColor: colors.cardBorder }, platformShadow({ color: colors.shadowColor, offsetY: 2, radius: 8, opacity: 0.08, elevation: 2 })]}>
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
              <TouchableOpacity key={plan.id} testID={`premium-plan-${plan.id}`} accessibilityLabel={`Select ${plan.name} plan`} style={[styles.planCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }, selectedPlan === plan.id && { backgroundColor: plan.color + "0A", borderColor: plan.color }]} onPress={() => setSelectedPlan(plan.id)} activeOpacity={0.7}>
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

        {(purchaseStatus !== "idle" || activePlan) && (
          <View style={[styles.purchaseStateCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            {purchaseStatus === "error" ? <X size={17} color={colors.destructive} /> : <Check size={17} color={colors.success} />}
            <Text style={[styles.purchaseStateText, { color: colors.foreground }]}>
              {purchaseStateText}
            </Text>
          </View>
        )}
        <TouchableOpacity
          testID="premium-subscribe"
          accessibilityLabel={activePlan ? "Change membership plan" : "Subscribe to selected membership plan"}
          accessibilityState={{ disabled: isBusy, busy: isBusy }}
          style={[styles.subscribeButton, isBusy && styles.disabledButton, platformShadow({ color: colors.primary, offsetY: 4, radius: 10, opacity: 0.25, elevation: 4 })]}
          activeOpacity={0.7}
          onPress={handleSubscribe}
          disabled={isBusy}
        >
          <LinearGradient colors={[colors.primary, colors.primary + "CC"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.subscribeGradient}>
            <Crown size={18} color={colors.primaryButtonText} /><Text style={[styles.subscribeText, { color: colors.primaryButtonText }]}>{subscribeLabel}</Text>
          </LinearGradient>
        </TouchableOpacity>
        <TouchableOpacity
          testID="premium-restore"
          accessibilityLabel="Restore membership purchase"
          accessibilityState={{ disabled: isBusy, busy: isBusy }}
          style={[styles.restoreBtn, isBusy && styles.disabledButton]}
          activeOpacity={0.7}
          onPress={handleRestore}
          disabled={isBusy}
        >
          <Text style={[styles.restoreText, { color: colors.mutedForeground }]}>{restoreLabel}</Text>
        </TouchableOpacity>
        <Text style={[styles.legalText, { color: colors.mutedForeground }]}>{legalCopy}</Text>
        <View style={styles.bottomSpacer} />
      </ScrollView>
      <AppBottomNav active="profile" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, scrollContent: { paddingBottom: 130 },
  brandRow: { alignItems: "center", paddingTop: 4, paddingBottom: 4 },
  heroSection: { alignItems: "center", paddingTop: 12, paddingBottom: 24, position: "relative" },
  glowCircle: { position: "absolute", width: 120, height: 120, borderRadius: 60, top: 0 },
  heroTitle: { fontSize: 26, fontWeight: "800" as const, marginTop: 16, letterSpacing: 0 },
  heroSubtitle: { fontSize: 14, marginTop: 6, textAlign: "center", paddingHorizontal: 40 },
  perksGrid: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 16, gap: 10, marginBottom: 24 },
  perkCard: { borderRadius: 18, padding: 14, borderWidth: StyleSheet.hairlineWidth },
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
  planPrice: { fontSize: 28, fontWeight: "800" as const, letterSpacing: 0 },
  planPeriod: { fontSize: 12 },
  comparisonSection: { paddingHorizontal: 16, marginBottom: 24 },
  comparisonTitle: { fontSize: 18, fontWeight: "700" as const, marginBottom: 14 },
  comparisonCard: { borderRadius: 18, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth },
  comparisonHeader: { flexDirection: "row", paddingVertical: 12, paddingHorizontal: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  comparisonRow: { flexDirection: "row", paddingVertical: 10, paddingHorizontal: 12 },
  compCol: { flex: 1, alignItems: "center", justifyContent: "center" },
  compColLabel: { flex: 2, alignItems: "flex-start", fontSize: 12, fontWeight: "600" as const },
  subscribeButton: { marginHorizontal: 16, borderRadius: 26, overflow: "hidden", marginBottom: 12 },
  subscribeGradient: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 8, paddingVertical: 16 },
  subscribeText: { fontSize: 16, fontWeight: "700" as const },
  restoreBtn: { alignItems: "center", paddingVertical: 12 },
  restoreText: { fontSize: 13, fontWeight: "500" as const },
  disabledButton: { opacity: 0.58 },
  purchaseStateCard: { marginHorizontal: 16, marginBottom: 12, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, padding: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  purchaseStateText: { fontSize: 13, fontWeight: "900" as const },
  legalText: { fontSize: 10, lineHeight: 15, textAlign: "center", paddingHorizontal: 24, marginTop: 8 },
  bottomSpacer: { height: 90 },
});
