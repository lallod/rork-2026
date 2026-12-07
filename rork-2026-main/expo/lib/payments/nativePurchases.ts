import { Platform } from "react-native";
import type { CustomerInfo } from "react-native-purchases";
import type { MembershipPlan } from "@/lib/api/membership";
import { requireMembershipAccount } from "@/lib/payments/account";

export type NativeMembershipResult = {
  plan: Exclude<MembershipPlan, "free">;
  status: "active" | "restored";
  renewsAt?: string;
};

export type NativeMembershipProduct = {
  plan: "premium";
  billingPeriod: "monthly" | "annual";
  productId: string;
  packageId: string;
  offeringId: string;
  priceLabel: string;
  priceAmount: number;
  currencyCode: string;
};

export function isNativePurchaseCancelled(error: unknown) {
  return Boolean(error && typeof error === "object" && "userCancelled" in error && error.userCancelled === true);
}

function getRevenueCatApiKey() {
  if (Platform.OS === "ios") return process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY?.trim() ?? "";
  if (Platform.OS === "android") return process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY?.trim() ?? "";
  return "";
}

function premiumProductIds() {
  if (Platform.OS === "ios") return {
    monthly: process.env.EXPO_PUBLIC_REVENUECAT_IOS_PREMIUM_MONTHLY_PRODUCT_ID?.trim() ?? "",
    annual: process.env.EXPO_PUBLIC_REVENUECAT_IOS_PREMIUM_ANNUAL_PRODUCT_ID?.trim() ?? "",
  };
  if (Platform.OS === "android") return {
    monthly: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_PREMIUM_MONTHLY_PRODUCT_ID?.trim() ?? "",
    annual: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_PREMIUM_ANNUAL_PRODUCT_ID?.trim() ?? "",
  };
  return { monthly: "", annual: "" };
}

function entitlementIdForPlan(plan: Exclude<MembershipPlan, "free">) {
  return plan === "gold"
    ? process.env.EXPO_PUBLIC_REVENUECAT_GOLD_ENTITLEMENT_ID?.trim() || "gold"
    : process.env.EXPO_PUBLIC_REVENUECAT_PREMIUM_ENTITLEMENT_ID?.trim() || "premium";
}

export function hasNativePurchaseConfiguration() {
  const ids = premiumProductIds();
  return hasNativeRestoreConfiguration()
    && Boolean(ids.monthly && ids.annual)
    && ids.monthly !== ids.annual;
}

export function hasNativeRestoreConfiguration() {
  return (Platform.OS === "ios" || Platform.OS === "android") && Boolean(getRevenueCatApiKey());
}

type PurchasesSdk = typeof import("react-native-purchases").default;
let purchaseQueue: Promise<void> = Promise.resolve();
let purchaseGeneration = 0;
let pendingDisconnects = 0;

function enqueuePurchaseOperation<T>(operation: () => Promise<T>): Promise<T> {
  const result = purchaseQueue.then(operation);
  purchaseQueue = result.then(() => undefined, () => undefined);
  return result;
}

function withPurchaseAccount<T>(userId: string, operation: (sdk: PurchasesSdk, assertCurrent: () => Promise<void>) => Promise<T>): Promise<T> {
  if (pendingDisconnects > 0) return Promise.reject(new Error("You must be signed in to load membership"));
  const generation = purchaseGeneration;
  return enqueuePurchaseOperation(async () => {
    const assertCurrent = async () => {
      if (generation !== purchaseGeneration) throw new Error("You must be signed in to load membership");
      await requireMembershipAccount(userId);
      if (generation !== purchaseGeneration) throw new Error("You must be signed in to load membership");
    };
    await assertCurrent();
    const Purchases = await getPurchases(userId, assertCurrent);
    await assertCurrent();
    if (await Purchases.getAppUserID() !== userId) throw new Error("You must be signed in to load membership");
    await assertCurrent();
    const result = await operation(Purchases, assertCurrent);
    await assertCurrent();
    return result;
  });
}

async function getPurchases(userId: string, assertCurrent: () => Promise<void>) {
  if (!hasNativeRestoreConfiguration()) {
    throw new Error("Apple/Google purchases are not configured for this build.");
  }

  const { default: Purchases, LOG_LEVEL } = await import("react-native-purchases");
  const isConfigured = await Purchases.isConfigured();
  if (!isConfigured) {
    await assertCurrent();
    Purchases.setLogLevel(__DEV__ ? LOG_LEVEL.DEBUG : LOG_LEVEL.WARN);
    Purchases.configure({ apiKey: getRevenueCatApiKey(), appUserID: userId });
  } else if (await Purchases.getAppUserID() !== userId) {
    await assertCurrent();
    await Purchases.logIn(userId);
  }
  return Purchases;
}

function membershipFromCustomerInfo(
  customerInfo: CustomerInfo,
  requestedPlan: Exclude<MembershipPlan, "free">,
  status: NativeMembershipResult["status"],
): NativeMembershipResult {
  const requestedEntitlement = customerInfo.entitlements.active[entitlementIdForPlan(requestedPlan)];
  if (!requestedEntitlement?.isActive) {
    throw new Error("The store completed without an active KurdLove entitlement. Use Restore Purchase or contact support.");
  }

  return {
    plan: requestedPlan,
    status,
    renewsAt: requestedEntitlement.expirationDate ?? undefined,
  };
}

async function premiumPackages(Purchases: PurchasesSdk) {
  if (!hasNativePurchaseConfiguration()) return [];
  const offerings = await Purchases.getOfferings();
  const offeringId = process.env.EXPO_PUBLIC_REVENUECAT_OFFERING_ID?.trim();
  const offering = offeringId ? offerings.all[offeringId] : offerings.current;
  if (!offering?.identifier || (offeringId && offering.identifier !== offeringId)) return [];
  const ids = premiumProductIds();
  const products = (["monthly", "annual"] as const).flatMap((billingPeriod) => {
    const matches = offering.availablePackages.filter((candidate) => candidate.product.identifier === ids[billingPeriod]);
    if (matches.length !== 1) return [];
    const selectedPackage = matches[0];
    const product = selectedPackage.product;
    const correctPeriod = billingPeriod === "monthly"
      ? product.subscriptionPeriod === "P1M"
      : product.subscriptionPeriod === "P1Y" || product.subscriptionPeriod === "P12M";
    if (!correctPeriod || product.productCategory !== "SUBSCRIPTION" || !selectedPackage.identifier
      || !Number.isFinite(product.price) || product.price < 0 || !product.priceString?.trim()
      || !/^[A-Z]{3}$/.test(product.currencyCode)) return [];
    return [{
      selectedPackage,
      quote: {
        plan: "premium", billingPeriod, productId: product.identifier,
        packageId: selectedPackage.identifier, offeringId: offering.identifier,
        priceLabel: selectedPackage.product.priceString, priceAmount: product.price, currencyCode: product.currencyCode,
      } satisfies NativeMembershipProduct,
    }];
  });
  // Both periods must be unambiguous before the approved sale catalog opens.
  return products.length === 2 && products[0].quote.packageId !== products[1].quote.packageId ? products : [];
}

export async function fetchNativeMembershipProducts(userId: string): Promise<NativeMembershipProduct[]> {
  return withPurchaseAccount(userId, async (Purchases) => (await premiumPackages(Purchases)).map(({ quote }) => quote));
}

export async function purchaseNativeMembership(
  selection: NativeMembershipProduct,
  userId: string,
): Promise<NativeMembershipResult> {
  return withPurchaseAccount(userId, async (Purchases, assertCurrent) => {
    const products = await premiumPackages(Purchases);
    // A refreshed offering must still match exactly what the member selected.
    const match = products.find(({ quote }) => selection && quote.plan === selection.plan
      && quote.billingPeriod === selection.billingPeriod && quote.productId === selection.productId
      && quote.packageId === selection.packageId && quote.offeringId === selection.offeringId
      && quote.priceAmount === selection.priceAmount && quote.currencyCode === selection.currencyCode
      && quote.priceLabel === selection.priceLabel);
    if (!match) throw new Error("Store options changed. Reload Premium before continuing.");
    await assertCurrent();
    const { customerInfo } = await Purchases.purchasePackage(match.selectedPackage);
    return membershipFromCustomerInfo(customerInfo, "premium", "active");
  });
}

export async function restoreNativeMembership(userId: string): Promise<NativeMembershipResult> {
  return withPurchaseAccount(userId, async (Purchases) => {
    const customerInfo = await Purchases.restorePurchases();
    const goldEntitlement = customerInfo.entitlements.active[entitlementIdForPlan("gold")];
    const restoredPlan: Exclude<MembershipPlan, "free"> = goldEntitlement?.isActive ? "gold" : "premium";
    return membershipFromCustomerInfo(customerInfo, restoredPlan, "restored");
  });
}

export async function disconnectNativePurchases(expectedUserId?: string, isCurrent: () => boolean = () => true) {
  if (Platform.OS !== "ios" && Platform.OS !== "android") return;
  if (!isCurrent()) return;
  // Invalidate work immediately, but never change SDK identity under an open store sheet.
  purchaseGeneration += 1;
  pendingDisconnects += 1;
  try {
    await enqueuePurchaseOperation(async () => {
      const { default: Purchases } = await import("react-native-purchases");
      if (!isCurrent()) return;
      if (await Purchases.isConfigured() && !await Purchases.isAnonymous()) {
        if (expectedUserId && await Purchases.getAppUserID() !== expectedUserId) return;
        if (!isCurrent()) return;
        await Purchases.logOut();
      }
    });
  } finally {
    pendingDisconnects -= 1;
  }
}
