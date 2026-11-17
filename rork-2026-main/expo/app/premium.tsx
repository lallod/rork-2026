import React, { useState, useRef, useEffect, useMemo } from "react";
import { View, StyleSheet, ScrollView, Animated, Platform, useWindowDimensions } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";

import { Stack } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { Crown, Heart, Star, Zap, RotateCcw, Eye, Shield, Check, X, ReceiptText } from "lucide-react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/contexts/ThemeContext";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";
import { useAppData } from "@/contexts/AppDataContext";
import AppBottomNav from "@/components/AppBottomNav";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import AppBrandBadge from "@/components/AppBrandBadge";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { checkoutLiveMembership, fetchLiveMembership, fetchLiveMembershipPlans, fetchLivePaymentReceipts, restoreLiveMembership, type LiveMembershipPlan, type MembershipPlan } from "@/lib/api/membership";
import { queryKeys } from "@/lib/api/queryKeys";
import { toLiveUserId } from "@/lib/api/userIds";
import { platformShadow } from "@/lib/ui/shadows";
import { hasConfiguredPaymentProvider, hasConfiguredRestoreProvider } from "@/lib/payments/config";
import { fetchNativeMembershipProducts, isNativePurchaseCancelled, type NativeMembershipProduct } from "@/lib/payments/nativePurchases";
import { DAILY_DATING_LIMITS_BY_PLAN, hasActivePaidMembership, type DailyDatingLimitMax } from "@/lib/social/datingLimits";
import { formatAppDate, formatAppNumber } from "@/lib/i18n";

const USE_NATIVE_DRIVER = Platform.OS !== "web";

interface PlanFeature { label: string; free: boolean | DailyDatingLimitMax; premium: boolean | DailyDatingLimitMax; gold: boolean | DailyDatingLimitMax; unavailable?: boolean; }
type PaidMembershipPlan = LiveMembershipPlan & { slug: Exclude<MembershipPlan, "free"> };

const FEATURES: PlanFeature[] = [
  { label: "Daily Likes", free: DAILY_DATING_LIMITS_BY_PLAN.free.likes, premium: DAILY_DATING_LIMITS_BY_PLAN.premium.likes, gold: DAILY_DATING_LIMITS_BY_PLAN.gold.likes },
  { label: "See Who Likes You", free: false, premium: false, gold: false, unavailable: true },
  { label: "Rewinds", free: true, premium: true, gold: true },
  { label: "Daily Super Likes", free: DAILY_DATING_LIMITS_BY_PLAN.free.superlikes, premium: DAILY_DATING_LIMITS_BY_PLAN.premium.superlikes, gold: DAILY_DATING_LIMITS_BY_PLAN.gold.superlikes },
  { label: "Advanced Filters", free: true, premium: true, gold: true },
  { label: "Read Receipts", free: true, premium: true, gold: true },
];

function isPaidMembershipPlan(plan: LiveMembershipPlan): plan is PaidMembershipPlan {
  return plan.slug === "premium";
}

function formatReceiptAmount(amountCents?: number, currency?: string) {
  if (typeof amountCents !== "number" || !currency) return "Amount recorded by store";
  try {
    return formatAppNumber(amountCents / 100, { style: "currency", currency: currency.toUpperCase() });
  } catch {
    return `${(amountCents / 100).toFixed(2)} ${currency.toUpperCase()}`;
  }
}

function receiptTypeLabel(documentType: string) {
  if (documentType === "refund_record") return "Refund record";
  if (documentType === "order_confirmation") return "Order confirmation";
  if (documentType === "payout_statement") return "Payout statement";
  return "Payment record";
}

function receiptStatusLabel(status: string) {
  if (status === "issued") return "Issued";
  if (status === "void") return "Void";
  if (status === "refunded") return "Refunded";
  return "Recorded";
}

export default function PremiumScreen() {
  const reducedMotion = useReducedMotion();
  const { bottomNavHeight } = useMobileLayout();
  const { colors } = useTheme();
  const { currentUser, usingLiveData, isCurrentUserLoading, isCurrentUserError, errorMessage } = useAppData();
  const { width } = useWindowDimensions();
  const queryClient = useQueryClient();
  const liveCurrentUserId = isCurrentUserLoading ? "" : toLiveUserId(currentUser.id);
  const membershipQueryKey = useMemo(() => queryKeys.membership.current(liveCurrentUserId, "live"), [liveCurrentUserId]);
  const hasLivePaymentProvider = hasConfiguredPaymentProvider();
  const hasLiveRestoreProvider = hasConfiguredRestoreProvider();
  const currentUserIdRef = useRef(liveCurrentUserId);
  currentUserIdRef.current = liveCurrentUserId;
  const [selectedBillingPeriod, setSelectedBillingPeriod] = useState<NativeMembershipProduct["billingPeriod"]>("monthly");
  const [purchaseStatus, setPurchaseStatus] = useState<"idle" | "checkout" | "restoring" | "active" | "restored" | "cancelled" | "error">("idle");
  const glowAnim = useRef(new Animated.Value(0)).current;

  const membershipQuery = useQuery({
    queryKey: membershipQueryKey,
    queryFn: () => fetchLiveMembership(liveCurrentUserId),
    enabled: !isCurrentUserLoading && Boolean(liveCurrentUserId),
    refetchOnMount: "always",
  });
  const membershipPlansQuery = useQuery({
    queryKey: queryKeys.membership.plans,
    queryFn: fetchLiveMembershipPlans,
    refetchOnMount: "always",
  });
  const storeProductsQuery = useQuery({
    queryKey: queryKeys.membership.storeProducts(liveCurrentUserId),
    queryFn: () => fetchNativeMembershipProducts(liveCurrentUserId),
    enabled: usingLiveData && hasLivePaymentProvider && Boolean(liveCurrentUserId),
    staleTime: 5 * 60_000,
  });
  const receiptsQuery = useQuery({
    queryKey: queryKeys.membership.receipts(liveCurrentUserId),
    queryFn: () => fetchLivePaymentReceipts(liveCurrentUserId),
    enabled: usingLiveData && Boolean(liveCurrentUserId),
  });

  const checkoutMutation = useMutation({
    mutationFn: ({ product, userId }: { product: NativeMembershipProduct; userId: string }) => {
      if (!userId || currentUserIdRef.current !== userId) {
        throw new Error("Missing current user");
      }

      return checkoutLiveMembership(product, userId);
    },
    onSuccess: (membership, { userId }) => {
      if (currentUserIdRef.current !== userId || membership.userId !== userId) return;
      queryClient.setQueryData(queryKeys.membership.current(userId, "live"), membership);
      void queryClient.invalidateQueries({ queryKey: queryKeys.membership.receipts(userId) });
      setPurchaseStatus("active");
    },
    onError: (error, { userId }) => {
      if (currentUserIdRef.current !== userId) return;
      setPurchaseStatus(isNativePurchaseCancelled(error) ? "cancelled" : "error");
      void queryClient.invalidateQueries({ queryKey: queryKeys.membership.storeProducts(userId) });
    },
  });

  const restoreMutation = useMutation({
    mutationFn: (userId: string) => {
      if (!userId || currentUserIdRef.current !== userId) {
        throw new Error("Missing current user");
      }

      return restoreLiveMembership(userId);
    },
    onSuccess: (membership, userId) => {
      if (currentUserIdRef.current !== userId || membership.userId !== userId) return;
      queryClient.setQueryData(queryKeys.membership.current(userId, "live"), membership);
      void queryClient.invalidateQueries({ queryKey: queryKeys.membership.receipts(userId) });
      setPurchaseStatus("restored");
    },
    onError: (error, userId) => {
      if (currentUserIdRef.current === userId) setPurchaseStatus(isNativePurchaseCancelled(error) ? "cancelled" : "error");
    },
  });

  const activeMembership = membershipQuery.data;
  const activeLivePlan = activeMembership && activeMembership.plan !== "free" && hasActivePaidMembership(activeMembership)
    ? activeMembership.plan
    : null;
  const activePlan = activeLivePlan;
  const hasPaidMembershipRecord = activeMembership?.plan !== "free" && (activeMembership?.status === "active" || activeMembership?.status === "restored" || activeMembership?.status === "cancelled");
  const activePlanName = activePlan === "gold" ? "Gold" : "Premium";
  const selectedPlanName = "Premium";
  const activeMembershipPlans = useMemo(() => membershipPlansQuery.data ?? [], [membershipPlansQuery.data]);
  const configuredPaidPlans = useMemo(() => activeMembershipPlans.filter(isPaidMembershipPlan), [activeMembershipPlans]);
  const storeProducts = useMemo(() => new Map((storeProductsQuery.data ?? []).map((product) => [product.billingPeriod, product])), [storeProductsQuery.data]);
  const selectedProduct = storeProducts.get(selectedBillingPeriod);
  const storeCatalogReady = !storeProductsQuery.isLoading && !storeProductsQuery.isError
    && storeProducts.has("monthly") && storeProducts.has("annual");
  const hasActivePaidPlans = configuredPaidPlans.length > 0;
  const paymentSetupMissing = !hasLivePaymentProvider || !storeCatalogReady;
  const isBusy = checkoutMutation.isPending || restoreMutation.isPending;
  const actionDisabled = isBusy || paymentSetupMissing || !hasActivePaidPlans || !selectedProduct || !liveCurrentUserId;
  const restoreDisabled = isBusy || !hasLiveRestoreProvider || !liveCurrentUserId;
  const subscribeLabel = isBusy
    ? "Processing..."
    : !hasActivePaidPlans
      ? "No paid plans active"
    : paymentSetupMissing
      ? "Payments unavailable"
    : activePlan
      ? "Change Plan"
      : "Continue to Checkout";
  const restoreLabel = !hasLiveRestoreProvider
    ? "Restore unavailable"
    : "Restore Purchase";
  const subscribeAccessibilityLabel = activePlan
    ? "Change membership plan"
    : !hasActivePaidPlans
      ? "No paid membership plans are active"
    : paymentSetupMissing
      ? "Membership payments unavailable"
      : "Continue to membership checkout";
  const restoreAccessibilityLabel = !hasLiveRestoreProvider
    ? "Membership restore unavailable"
    : "Restore membership purchase";
  const legalCopy = !hasActivePaidPlans
    ? "No payment will be taken while plans are unavailable."
    : paymentSetupMissing
    ? "Premium requires a connected payment provider before it can be activated."
    : "Membership changes update your account benefits. Payment confirmation will be shown before any paid renewal is activated.";
  const purchaseStateText = purchaseStatus === "error"
    ? "Membership action failed. Check your connection and try again."
    : purchaseStatus === "checkout"
      ? "Opening membership checkout..."
      : purchaseStatus === "restoring"
        ? "Restoring membership purchase..."
    : purchaseStatus === "restored"
      ? `${activePlan ? activePlanName : selectedPlanName} purchase restored`
      : purchaseStatus === "cancelled"
        ? "Checkout cancelled. Your membership has not changed."
      : activePlan
        ? `${activePlanName} membership synced`
        : purchaseStatus === "active"
          ? `${selectedPlanName} membership active`
          : !hasActivePaidPlans ? "No paid plans active" : paymentSetupMissing ? "Payments unavailable" : "Checkout ready";

  const PERKS = [
    { icon: Heart, label: "Unlimited Likes", desc: "Never run out of likes", color: colors.primary },
    { icon: Star, label: "Super Likes", desc: "Included with Free and Premium", color: colors.gold },
    { icon: Eye, label: "See Likes", desc: "Not available yet", color: colors.mutedForeground },
    { icon: RotateCcw, label: "Rewinds", desc: "Undo accidental swipes", color: colors.accent },
  ];
  const stageWidth = Math.min(width, 430);
  const perkCardWidth = (stageWidth - 42) / 2;

  useEffect(() => {
    if (reducedMotion) { glowAnim.setValue(0); return; }
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(glowAnim, { toValue: 1, duration: 2500, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(glowAnim, { toValue: 0, duration: 2500, useNativeDriver: USE_NATIVE_DRIVER }),
    ]));
    animation.start();
    return () => animation.stop();
  }, [glowAnim, reducedMotion]);

  useEffect(() => {
    currentUserIdRef.current = liveCurrentUserId;
    setPurchaseStatus("idle");
    setSelectedBillingPeriod("monthly");
    return () => { currentUserIdRef.current = ""; };
  }, [liveCurrentUserId]);

  if (usingLiveData && (isCurrentUserLoading || isCurrentUserError)) {
    return (
      <>
        <Stack.Screen options={{ title: "Premium", headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.foreground, headerShadowVisible: false }} />
        <LiveCurrentUserState activeTab="profile" isError={isCurrentUserError} errorMessage={errorMessage} />
      </>
    );
  }

  const handleSubscribe = () => {
    if (actionDisabled || !selectedProduct) {
      return;
    }

    if (paymentSetupMissing) {
      setPurchaseStatus("error");
      return;
    }

    setPurchaseStatus("checkout");
    checkoutMutation.mutate({ product: selectedProduct, userId: liveCurrentUserId });
  };

  const handleRestore = () => {
    if (restoreDisabled) {
      return;
    }

    setPurchaseStatus("restoring");
    restoreMutation.mutate(liveCurrentUserId);
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ title: "", headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.foreground, headerShadowVisible: false }} />
      <View style={[styles.scrollFrame, { marginBottom: bottomNavHeight }]}>
        <ScrollView accessibilityLabel="Premium plans and benefits" tabIndex={Platform.OS === "web" ? 0 : undefined} showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
          <View style={styles.brandRow}>
            <AppBrandBadge />
          </View>
          <View style={styles.heroSection}>
            <Animated.View style={[styles.glowCircle, { backgroundColor: colors.gold, opacity: glowAnim.interpolate({ inputRange: [0, 1], outputRange: [0.3, 0.6] }) }]} />
            <Crown size={48} color={colors.gold} />
            <Text style={[styles.heroTitle, { color: colors.foreground }]}>
              {activePlan ? `${activePlan === "gold" ? "Gold" : "Premium"} Active` : "Upgrade to Premium"}
            </Text>
            <Text style={[styles.heroSubtitle, { color: colors.mutedForeground }]} numberOfLines={3}>
              {activePlan
                ? "Your membership is active across the app."
                : hasActivePaidPlans
                  ? "Unlock configured membership benefits when live payments are available"
                  : "Paid membership plans are not active yet"}
            </Text>
          </View>

        {hasActivePaidPlans ? <View testID="premium-benefits" style={styles.perksGrid}>
          {PERKS.map((perk) => (
            <View key={perk.label} style={[styles.perkCard, { width: perkCardWidth, backgroundColor: colors.card, borderColor: colors.cardBorder }, platformShadow({ color: colors.shadowColor, offsetY: 2, radius: 8, opacity: 0.08, elevation: 2 })]}>
              <View style={[styles.perkIconBg, { backgroundColor: perk.color + "18" }]}><perk.icon size={20} color={perk.color} /></View>
              <Text style={[styles.perkLabel, { color: colors.foreground }]}>{perk.label}</Text>
              <Text style={[styles.perkDesc, { color: colors.mutedForeground }]}>{perk.desc}</Text>
            </View>
          ))}
        </View> : null}

        <View style={styles.plansSection}>
          <Text style={[styles.plansTitle, { color: colors.foreground }]}>Choose Your Plan</Text>
          {hasActivePaidPlans ? <View style={styles.plansRow}>
            {(["monthly", "annual"] as const).map((billingPeriod) => {
              const product = storeProducts.get(billingPeriod);
              const selected = selectedBillingPeriod === billingPeriod;
              const disabled = isBusy || paymentSetupMissing || !product;
              return (
              <TouchableOpacity
                key={billingPeriod}
                testID={`premium-period-${billingPeriod}`}
                accessibilityRole="radio"
                accessibilityLabel={billingPeriod === "monthly" ? "Select monthly Premium" : "Select annual Premium"}
                accessibilityValue={product ? { text: product.priceLabel } : undefined}
                accessibilityState={{ checked: selected, disabled, busy: isBusy }}
                aria-checked={selected}
                aria-disabled={disabled}
                disabled={disabled}
                style={[styles.planCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }, selected && { backgroundColor: colors.primary + "0A", borderColor: colors.primary }, disabled && { opacity: 0.62 }]}
                onPress={() => setSelectedBillingPeriod(billingPeriod)}
                activeOpacity={0.7}
              >
                <View style={[styles.periodRadio, { borderColor: selected ? colors.primary : colors.border }]}>
                  {selected ? <Check size={15} color={colors.primary} /> : null}
                </View>
                <View style={styles.planDetails}>
                  <Text style={[styles.planName, { color: colors.foreground }]}>{billingPeriod === "monthly" ? "Monthly" : "Annual"}</Text>
                  {product && hasLivePaymentProvider
                    ? <Text translate={false} style={[styles.planPrice, { color: colors.primary }]}>{product.priceLabel}</Text>
                    : <Text style={[styles.planPeriod, { color: colors.mutedForeground }]}>Price unavailable</Text>}
                  <Text style={[styles.planPeriod, { color: colors.mutedForeground }]}>{billingPeriod === "monthly" ? "Billed every month" : "Billed every year"}</Text>
                </View>
              </TouchableOpacity>
              );
            })}
          </View> : (
            <View testID="premium-no-paid-plans" style={[styles.noPaidPlansCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <Shield size={18} color={colors.mutedForeground} />
              <Text style={[styles.noPaidPlansTitle, { color: colors.foreground }]}>No paid plans active</Text>
              <Text style={[styles.noPaidPlansBody, { color: colors.mutedForeground }]}>Paid plans are not available yet. You can keep using the free features.</Text>
            </View>
          )}
        </View>

        {hasActivePaidPlans ? <View testID="premium-feature-comparison" style={styles.comparisonSection}>
          <Text style={[styles.comparisonTitle, { color: colors.foreground }]}>Feature Comparison</Text>
          <Text style={[styles.availabilityNote, { color: colors.mutedForeground }]}>Features marked as unavailable are not included in any plan.</Text>
          <View style={[styles.comparisonCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={[styles.comparisonHeader, { backgroundColor: colors.secondary, borderBottomColor: colors.border }]}>
              <Text style={[styles.compCol, styles.compColLabel, { color: colors.foreground }]}>Feature</Text>
              <Text style={[styles.compCol, styles.compPlanHeading, { color: colors.foreground }]}>Free</Text>
              <Text style={[styles.compCol, styles.compPlanHeading, { color: colors.foreground }]}>Premium</Text>
            </View>
            {FEATURES.map((feat, idx) => (
              <View key={feat.label} testID={`premium-${feat.unavailable ? "unavailable" : "feature"}-${feat.label.toLowerCase().replace(/\s+/g, "-")}`} style={[styles.comparisonRow, idx % 2 === 0 && { backgroundColor: colors.secondary + "4D" }]}>
                <Text style={[styles.compCol, styles.compColLabel, { color: colors.foreground }]}>{feat.label}</Text>
                {feat.unavailable ? <Text style={[styles.unavailableBenefit, { color: colors.mutedForeground }]}>Not available yet</Text> : <>
                {([feat.free, feat.premium] as const).map((value, column) => (
                  <View key={column} style={styles.compCol}>
                    {typeof value === "boolean"
                      ? value ? <Check size={16} color={colors.success} /> : <X size={16} color={colors.mutedForeground} />
                      : <Text style={[styles.compPlanHeading, { color: colors.foreground }]}>{value === null ? "Unlimited" : value}</Text>}
                  </View>
                ))}
                </>}
              </View>
            ))}
          </View>
        </View> : null}

        {usingLiveData && (receiptsQuery.data?.length ?? 0) > 0 ? (
          <View style={styles.receiptsSection}>
            <View style={styles.receiptsHeadingRow}>
              <ReceiptText size={19} color={colors.primary} />
              <Text style={[styles.receiptsTitle, { color: colors.foreground }]}>Purchase history</Text>
            </View>
            {receiptsQuery.data?.slice(0, 5).map((receipt) => (
              <View key={receipt.id} style={[styles.receiptRow, { borderBottomColor: colors.border }]}>
                <View style={styles.receiptCopy}>
                  <Text style={[styles.receiptType, { color: colors.foreground }]}>{receiptTypeLabel(receipt.documentType)}</Text>
                  <Text style={[styles.receiptMeta, { color: colors.mutedForeground }]}>{receipt.receiptNumber} / {formatAppDate(receipt.issuedAt)}</Text>
                </View>
                <View style={styles.receiptAmountCopy}>
                  <Text style={[styles.receiptAmount, { color: colors.foreground }]}>{formatReceiptAmount(receipt.amountCents, receipt.currency)}</Text>
                  <Text style={[styles.receiptStatus, { color: receipt.status === "refunded" ? colors.warning : colors.success }]}>{receiptStatusLabel(receipt.status)}</Text>
                </View>
              </View>
            ))}
          </View>
        ) : null}

        {(purchaseStatus !== "idle" || activePlan) && (
          <View style={[styles.purchaseStateCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            {purchaseStatus === "error"
              ? <X size={17} color={colors.destructive} />
              : purchaseStatus === "checkout" || purchaseStatus === "restoring"
                ? <Zap size={17} color={colors.primary} />
                : <Check size={17} color={colors.success} />}
            <Text style={[styles.purchaseStateText, { color: colors.foreground }]} numberOfLines={2}>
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
          accessibilityState={{ disabled: restoreDisabled, busy: isBusy }}
          aria-disabled={restoreDisabled}
          style={[styles.restoreBtn, restoreDisabled && styles.disabledButton]}
          activeOpacity={0.7}
          onPress={handleRestore}
          disabled={restoreDisabled}
        >
          <Text style={[styles.restoreText, { color: colors.mutedForeground }]}>{restoreLabel}</Text>
        </TouchableOpacity>
        {hasPaidMembershipRecord ? (
          <View testID="premium-live-cancel-disabled" style={[styles.liveCancelNotice, { backgroundColor: colors.secondary }]}>
            <Text style={[styles.liveCancelNoticeText, { color: colors.mutedForeground }]}>Cancellation is handled through the payment provider or app-store billing flow connected to this account.</Text>
          </View>
        ) : null}
        <Text style={[styles.legalText, { color: colors.mutedForeground }]} numberOfLines={3}>{legalCopy}</Text>
          <View style={styles.bottomSpacer} />
        </ScrollView>
      </View>
      <AppBottomNav active="profile" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, scrollFrame: { flex: 1, overflow: "hidden" }, scrollContent: { paddingBottom: 130 },
  brandRow: { alignItems: "center", paddingTop: 4, paddingBottom: 4 },
  heroSection: { alignItems: "center", paddingTop: 12, paddingBottom: 24, position: "relative" },
  glowCircle: { position: "absolute", width: 80, height: 80, borderRadius: 40, top: 0 },
  heroTitle: { fontSize: 24, lineHeight: 30, fontWeight: "700" as const, marginTop: 16, letterSpacing: 0, textAlign: "center", paddingHorizontal: 16 },
  heroSubtitle: { fontSize: 14, marginTop: 6, textAlign: "center", paddingHorizontal: 40 },
  perksGrid: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 16, gap: 10, marginBottom: 24 },
  perkCard: { borderRadius: 8, padding: 14, borderWidth: StyleSheet.hairlineWidth },
  perkIconBg: { width: 40, height: 40, borderRadius: 14, justifyContent: "center", alignItems: "center", marginBottom: 10 },
  perkLabel: { fontSize: 14, fontWeight: "700" as const },
  perkDesc: { fontSize: 11, marginTop: 3, lineHeight: 15 },
  plansSection: { paddingHorizontal: 16, marginBottom: 24 },
  plansTitle: { fontSize: 18, fontWeight: "700" as const, marginBottom: 14 },
  plansRow: { gap: 10 },
  planCard: { minHeight: 88, borderRadius: 8, padding: 14, flexDirection: "row", gap: 12, alignItems: "center", borderWidth: 2 },
  periodRadio: { width: 24, height: 24, flexShrink: 0, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  planDetails: { flex: 1, minWidth: 0, gap: 2 },
  noPaidPlansCard: { borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, padding: 16, alignItems: "center", gap: 7 },
  noPaidPlansTitle: { fontSize: 15, fontWeight: "900" as const, textAlign: "center" },
  noPaidPlansBody: { fontSize: 12, lineHeight: 17, fontWeight: "700" as const, textAlign: "center" },
  planName: { fontSize: 16, fontWeight: "700" as const, marginBottom: 4 },
  planPrice: { fontSize: 20, lineHeight: 27, fontWeight: "800" as const, letterSpacing: 0 },
  planPeriod: { fontSize: 12, lineHeight: 18 },
  comparisonSection: { paddingHorizontal: 16, marginBottom: 24 },
  comparisonTitle: { fontSize: 18, fontWeight: "700" as const, marginBottom: 14 },
  availabilityNote: { fontSize: 12, lineHeight: 18, marginBottom: 12 },
  unavailableBenefit: { flex: 2, fontSize: 12, lineHeight: 18, textAlign: "center", alignSelf: "center", paddingHorizontal: 4 },
  comparisonCard: { borderRadius: 8, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth },
  comparisonHeader: { flexDirection: "row", paddingVertical: 12, paddingHorizontal: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  comparisonRow: { flexDirection: "row", paddingVertical: 10, paddingHorizontal: 12 },
  compCol: { flex: 1, alignItems: "center", justifyContent: "center" },
  compPlanHeading: { minWidth: 0, fontSize: 12, lineHeight: 18, textAlign: "center", paddingHorizontal: 2 },
  compColLabel: { flex: 2, alignItems: "flex-start", fontSize: 12, fontWeight: "600" as const },
  receiptsSection: { marginHorizontal: 16, marginBottom: 22 },
  receiptsHeadingRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 },
  receiptsTitle: { fontSize: 18, fontWeight: "700" as const },
  receiptRow: { minHeight: 64, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 10, gap: 12 },
  receiptCopy: { flex: 1 },
  receiptType: { fontSize: 13, fontWeight: "800" as const },
  receiptMeta: { fontSize: 11, lineHeight: 16, marginTop: 2 },
  receiptAmountCopy: { alignItems: "flex-end", maxWidth: "48%" },
  receiptAmount: { fontSize: 12, fontWeight: "800" as const, textAlign: "right" },
  receiptStatus: { fontSize: 10, fontWeight: "800" as const, textTransform: "capitalize", marginTop: 2 },
  subscribeButton: { marginHorizontal: 16, borderRadius: 8, overflow: "hidden", marginBottom: 12 },
  subscribeGradient: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 8, paddingVertical: 16 },
  subscribeText: { fontSize: 16, fontWeight: "700" as const },
  restoreBtn: { minHeight: 44, alignItems: "center", justifyContent: "center", paddingVertical: 12 },
  restoreText: { fontSize: 13, fontWeight: "500" as const },
  liveCancelNotice: { marginHorizontal: 16, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 12, marginTop: 2, marginBottom: 6 },
  liveCancelNoticeText: { fontSize: 12, lineHeight: 17, textAlign: "center", fontWeight: "700" as const },
  disabledButton: { opacity: 0.58 },
  purchaseStateCard: { marginHorizontal: 16, marginBottom: 12, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, padding: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  purchaseStateText: { fontSize: 13, fontWeight: "900" as const },
  legalText: { fontSize: 10, lineHeight: 15, textAlign: "center", paddingHorizontal: 24, marginTop: 8 },
  bottomSpacer: { height: 90 },
});
