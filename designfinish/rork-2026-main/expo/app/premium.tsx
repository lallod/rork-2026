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
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { checkoutLiveMembership, fetchLiveMembership, restoreLiveMembership, type MembershipPlan } from "@/lib/api/membership";
import { queryKeys } from "@/lib/api/queryKeys";
import { toLiveUserId } from "@/lib/api/userIds";
import { platformShadow } from "@/lib/ui/shadows";
import { activateLocalMembership, fetchLocalMembership, resetLocalMembership } from "@/lib/membership/localMembership";
import { hasConfiguredPaymentProvider } from "@/lib/payments/config";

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
  const { currentUser, usingLiveData, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const { width } = useWindowDimensions();
  const queryClient = useQueryClient();
  const isLiveMode = dataSourceMode === "live";
  const liveCurrentUserId = isLiveMode && isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const membershipQueryKey = useMemo(() => queryKeys.membership.current(liveCurrentUserId, dataSourceMode), [dataSourceMode, liveCurrentUserId]);
  const [selectedPlan, setSelectedPlan] = useState<Exclude<MembershipPlan, "free">>("premium");
  const [purchaseStatus, setPurchaseStatus] = useState<"idle" | "checkout" | "restoring" | "active" | "restored" | "error">("idle");
  const [isSavingLocalMembership, setIsSavingLocalMembership] = useState(false);
  const [isResettingMembership, setIsResettingMembership] = useState(false);
  const glowAnim = useRef(new Animated.Value(0)).current;

  const membershipQuery = useQuery({
    queryKey: membershipQueryKey,
    queryFn: () => isLiveMode ? fetchLiveMembership(liveCurrentUserId) : fetchLocalMembership(liveCurrentUserId),
    enabled: !isLiveMode || (!isCurrentUserLoading && Boolean(liveCurrentUserId)),
    refetchOnMount: "always",
  });

  const checkoutMutation = useMutation({
    mutationFn: (plan: Exclude<MembershipPlan, "free">) => {
      if (!liveCurrentUserId) {
        throw new Error("Missing current user");
      }

      return checkoutLiveMembership(plan, liveCurrentUserId);
    },
    onSuccess: (membership) => {
      queryClient.setQueryData(membershipQueryKey, membership);
      setSelectedPlan(membership.plan === "gold" ? "gold" : "premium");
      setPurchaseStatus("active");
    },
    onError: () => setPurchaseStatus("error"),
  });

  const restoreMutation = useMutation({
    mutationFn: () => {
      if (!liveCurrentUserId) {
        throw new Error("Missing current user");
      }

      return restoreLiveMembership(liveCurrentUserId);
    },
    onSuccess: (membership) => {
      queryClient.setQueryData(membershipQueryKey, membership);
      setSelectedPlan(membership.plan === "gold" ? "gold" : "premium");
      setPurchaseStatus("restored");
    },
    onError: () => setPurchaseStatus("error"),
  });

  const activeMembership = membershipQuery.data;
  const activeMembershipPlan = activeMembership?.plan;
  const activeMembershipStatus = activeMembership?.status;
  const activeLivePlan = activeMembership?.plan !== "free" && (activeMembership?.status === "active" || activeMembership?.status === "restored")
    ? activeMembership.plan
    : null;
  const activePlan = activeLivePlan;
  const activePlanName = activePlan === "gold" ? "Gold" : "Premium";
  const selectedPlanName = selectedPlan === "gold" ? "Gold" : "Premium";
  const hasLivePaymentProvider = isLiveMode && hasConfiguredPaymentProvider();
  const checkoutMode: "payment" | "livePreview" | "localPreview" = hasLivePaymentProvider
    ? "payment"
    : isLiveMode
      ? "livePreview"
      : "localPreview";
  const paymentSetupMissing = isLiveMode && !hasLivePaymentProvider && process.env.NODE_ENV === "production";
  const isBusy = checkoutMutation.isPending || restoreMutation.isPending || isSavingLocalMembership || isResettingMembership;
  const actionDisabled = isBusy || paymentSetupMissing;
  const subscribeLabel = isBusy
    ? checkoutMode === "payment" ? "Processing..." : "Saving..."
    : paymentSetupMissing
      ? "Payments unavailable"
    : activePlan
      ? checkoutMode === "payment" ? "Change Plan" : checkoutMode === "livePreview" ? "Update Live Preview" : "Change Preview"
      : checkoutMode === "payment" ? "Continue to Checkout" : checkoutMode === "livePreview" ? "Activate Live Preview" : "Activate Preview";
  const restoreLabel = paymentSetupMissing
    ? "Restore unavailable"
    : checkoutMode === "payment"
      ? "Restore Purchase"
      : checkoutMode === "livePreview"
        ? "Restore Live Preview"
        : "Restore Preview";
  const subscribeAccessibilityLabel = activePlan
    ? checkoutMode === "payment" ? "Change membership plan" : checkoutMode === "livePreview" ? "Update live preview membership plan" : "Change preview membership plan"
    : paymentSetupMissing
      ? "Membership payments unavailable"
      : checkoutMode === "payment" ? "Continue to membership checkout" : checkoutMode === "livePreview" ? "Activate live preview membership plan" : "Activate preview membership plan";
  const restoreAccessibilityLabel = paymentSetupMissing
    ? "Membership restore unavailable"
    : checkoutMode === "payment"
      ? "Restore membership purchase"
      : checkoutMode === "livePreview"
        ? "Restore live preview membership"
        : "Restore preview membership";
  const legalCopy = checkoutMode === "payment"
    ? "Membership changes update your account benefits. Payment confirmation will be shown before any paid renewal is activated."
    : paymentSetupMissing
      ? "Paid memberships require a connected payment provider before Premium or Gold can be activated in live mode."
      : checkoutMode === "livePreview"
        ? "Live preview saves membership benefits to the API while payment collection is disabled. Production blocks paid activation until Stripe or app-store billing is enabled."
        : "Membership benefits can be activated for this account. Payment collection is added when Stripe or app-store billing is enabled.";
  const purchaseStateText = purchaseStatus === "error"
    ? paymentSetupMissing
      ? "Payments are not configured for live memberships yet."
      : checkoutMode === "payment"
      ? "Membership action failed. Check your connection and try again."
      : "Membership could not be saved. Try again."
    : purchaseStatus === "checkout"
      ? checkoutMode === "payment"
        ? "Opening membership checkout..."
        : checkoutMode === "livePreview"
          ? "Saving live preview membership..."
          : "Saving preview membership..."
      : purchaseStatus === "restoring"
        ? checkoutMode === "payment"
          ? "Restoring membership purchase..."
          : checkoutMode === "livePreview"
            ? "Restoring live preview membership..."
            : "Restoring preview membership..."
    : purchaseStatus === "restored"
      ? checkoutMode === "payment"
        ? `${activePlan ? activePlanName : selectedPlanName} purchase restored`
        : checkoutMode === "livePreview"
          ? `${activePlan ? activePlanName : selectedPlanName} live preview restored`
          : `${activePlan ? activePlanName : selectedPlanName} membership restored`
      : activePlan
        ? checkoutMode === "payment"
          ? `${activePlanName} membership synced`
          : checkoutMode === "livePreview"
            ? `${activePlanName} live preview active`
            : `${activePlanName} membership active`
        : purchaseStatus === "active"
          ? `${selectedPlanName} membership active`
          : checkoutMode === "payment" ? "Checkout ready" : checkoutMode === "livePreview" ? "Live preview ready" : "Preview ready";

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

  useEffect(() => {
    if (!activeMembershipPlan || !activeMembershipStatus) return;
    const loadedPlan = activeMembershipPlan;
    const isActiveMembership = activeMembershipStatus === "active" || activeMembershipStatus === "restored";
    if (isActiveMembership && (loadedPlan === "premium" || loadedPlan === "gold")) {
      setSelectedPlan(loadedPlan);
      return;
    }
    setSelectedPlan("premium");
  }, [activeMembershipPlan, activeMembershipStatus]);

  if (usingLiveData && (isCurrentUserLoading || isCurrentUserError)) {
    return (
      <>
        <Stack.Screen options={{ title: "Premium", headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.foreground, headerShadowVisible: false }} />
        <LiveCurrentUserState activeTab="profile" isError={isCurrentUserError} errorMessage={errorMessage} />
      </>
    );
  }

  const handleSubscribe = () => {
    if (actionDisabled) {
      return;
    }

    if (paymentSetupMissing) {
      setPurchaseStatus("error");
      return;
    }

    setPurchaseStatus("checkout");
    if (isLiveMode) {
      checkoutMutation.mutate(selectedPlan);
      return;
    }

    setIsSavingLocalMembership(true);
    void activateLocalMembership(selectedPlan, liveCurrentUserId, "active").then((membership) => {
      queryClient.setQueryData(membershipQueryKey, membership);
      setPurchaseStatus("active");
    }).catch(() => setPurchaseStatus("error"))
      .finally(() => setIsSavingLocalMembership(false));
  };

  const handleRestore = () => {
    if (actionDisabled) {
      return;
    }

    if (paymentSetupMissing) {
      setPurchaseStatus("error");
      return;
    }

    setPurchaseStatus("restoring");
    if (isLiveMode) {
      restoreMutation.mutate();
      return;
    }

    setIsSavingLocalMembership(true);
    void activateLocalMembership(activePlan ?? selectedPlan, liveCurrentUserId, "restored").then((membership) => {
      queryClient.setQueryData(membershipQueryKey, membership);
      setSelectedPlan(membership.plan === "gold" ? "gold" : "premium");
      setPurchaseStatus("restored");
    }).catch(() => setPurchaseStatus("error"))
      .finally(() => setIsSavingLocalMembership(false));
  };

  const handleResetMembership = () => {
    if (isLiveMode || isBusy) {
      return;
    }

    setIsResettingMembership(true);
    void resetLocalMembership(liveCurrentUserId).then((membership) => {
      queryClient.setQueryData(membershipQueryKey, membership);
      setSelectedPlan("premium");
      setPurchaseStatus("idle");
    }).catch(() => setPurchaseStatus("error"))
      .finally(() => setIsResettingMembership(false));
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ title: "", headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.foreground, headerShadowVisible: false }} />
      <View style={styles.scrollFrame}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
          <View style={styles.brandRow}>
            <AppBrandBadge />
          </View>
          <View style={styles.heroSection}>
            <Animated.View style={[styles.glowCircle, { backgroundColor: colors.gold, opacity: glowAnim.interpolate({ inputRange: [0, 1], outputRange: [0.3, 0.6] }) }]} />
            <Crown size={48} color={colors.gold} />
            <Text style={[styles.heroTitle, { color: colors.foreground }]}>
              {activePlan ? `${activePlan === "gold" ? "Gold" : "Premium"} ${checkoutMode === "payment" ? "Active" : checkoutMode === "livePreview" ? "Live Preview Active" : "Preview Active"}` : "Upgrade to Premium"}
            </Text>
            <Text style={[styles.heroSubtitle, { color: colors.mutedForeground }]}>
              {activePlan
                ? checkoutMode === "payment"
                  ? "Your membership is active across the app."
                  : checkoutMode === "livePreview"
                    ? "Live preview benefits are active on this API account while payments are disabled."
                    : "Preview benefits are active on this account while payments are disabled."
                : "Unlock all features and find your match faster"}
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
              <TouchableOpacity
                key={plan.id}
                testID={`premium-plan-${plan.id}`}
                accessibilityRole="radio"
                accessibilityLabel={`Select ${plan.name} plan`}
                accessibilityState={{ checked: selectedPlan === plan.id, disabled: isBusy, busy: isBusy }}
                aria-checked={selectedPlan === plan.id}
                aria-disabled={isBusy}
                disabled={isBusy}
                style={[styles.planCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }, selectedPlan === plan.id && { backgroundColor: plan.color + "0A", borderColor: plan.color }, isBusy && { opacity: 0.62 }]}
                onPress={() => setSelectedPlan(plan.id)}
                activeOpacity={0.7}
              >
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
            {purchaseStatus === "error"
              ? <X size={17} color={colors.destructive} />
              : purchaseStatus === "checkout" || purchaseStatus === "restoring"
                ? <Zap size={17} color={colors.primary} />
                : <Check size={17} color={colors.success} />}
            <Text style={[styles.purchaseStateText, { color: colors.foreground }]}>
              {purchaseStateText}
            </Text>
          </View>
        )}
        <TouchableOpacity
          testID="premium-subscribe"
          accessibilityRole="button"
          accessibilityLabel={subscribeAccessibilityLabel}
          accessibilityState={{ disabled: actionDisabled, busy: isBusy }}
          aria-disabled={actionDisabled}
          style={[styles.subscribeButton, actionDisabled && styles.disabledButton, platformShadow({ color: colors.primary, offsetY: 4, radius: 10, opacity: 0.25, elevation: 4 })]}
          activeOpacity={0.7}
          onPress={handleSubscribe}
          disabled={actionDisabled}
        >
          <LinearGradient colors={[colors.primary, colors.primary + "CC"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.subscribeGradient}>
            <Crown size={18} color={colors.primaryButtonText} /><Text style={[styles.subscribeText, { color: colors.primaryButtonText }]}>{subscribeLabel}</Text>
          </LinearGradient>
        </TouchableOpacity>
        <TouchableOpacity
          testID="premium-restore"
          accessibilityRole="button"
          accessibilityLabel={restoreAccessibilityLabel}
          accessibilityState={{ disabled: actionDisabled, busy: isBusy }}
          aria-disabled={actionDisabled}
          style={[styles.restoreBtn, actionDisabled && styles.disabledButton]}
          activeOpacity={0.7}
          onPress={handleRestore}
          disabled={actionDisabled}
        >
          <Text style={[styles.restoreText, { color: colors.mutedForeground }]}>{restoreLabel}</Text>
        </TouchableOpacity>
        {!isLiveMode && activePlan ? (
          <TouchableOpacity
            testID="premium-reset-membership"
            accessibilityRole="button"
            accessibilityLabel="Reset membership plan"
            accessibilityState={{ disabled: isBusy, busy: isResettingMembership }}
            aria-disabled={isBusy}
            style={[styles.previewResetBtn, isBusy && styles.disabledButton]}
            activeOpacity={0.7}
            onPress={handleResetMembership}
            disabled={isBusy}
          >
            <Text style={[styles.previewResetText, { color: colors.destructive }]}>{isResettingMembership ? "Resetting..." : "Reset Plan"}</Text>
          </TouchableOpacity>
        ) : null}
        <Text style={[styles.legalText, { color: colors.mutedForeground }]}>{legalCopy}</Text>
          <View style={styles.bottomSpacer} />
        </ScrollView>
      </View>
      <AppBottomNav active="profile" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, scrollFrame: { flex: 1, marginBottom: 70, overflow: "hidden" }, scrollContent: { paddingBottom: 130 },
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
  restoreBtn: { minHeight: 44, alignItems: "center", justifyContent: "center", paddingVertical: 12 },
  restoreText: { fontSize: 13, fontWeight: "500" as const },
  previewResetBtn: { minHeight: 44, alignItems: "center", justifyContent: "center", paddingVertical: 10, marginTop: -4 },
  previewResetText: { fontSize: 13, fontWeight: "700" as const },
  disabledButton: { opacity: 0.58 },
  purchaseStateCard: { marginHorizontal: 16, marginBottom: 12, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, padding: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  purchaseStateText: { fontSize: 13, fontWeight: "900" as const },
  legalText: { fontSize: 10, lineHeight: 15, textAlign: "center", paddingHorizontal: 24, marginTop: 8 },
  bottomSpacer: { height: 90 },
});
