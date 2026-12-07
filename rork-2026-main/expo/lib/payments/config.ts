import { hasNativePurchaseConfiguration, hasNativeRestoreConfiguration } from "@/lib/payments/nativePurchases";

const SUPPORTED_LIVE_PAYMENT_PROVIDERS = new Set(["revenuecat"]);

export function hasConfiguredServiceListingPaymentProvider(): boolean {
  // Membership products and receipts cannot pay for service listings.
  // Keep closed until a listing-specific checkout and verified receipt path exist.
  return false;
}

function isPaymentProviderEnabled() {
  const paymentsEnabled = process.env.EXPO_PUBLIC_PAYMENTS_ENABLED === "true";
  const provider = (process.env.EXPO_PUBLIC_PAYMENT_PROVIDER ?? process.env.EXPO_PUBLIC_MEMBERSHIP_CHECKOUT_PROVIDER ?? "").trim().toLowerCase();

  return paymentsEnabled && SUPPORTED_LIVE_PAYMENT_PROVIDERS.has(provider);
}

export function hasConfiguredPaymentProvider() {
  return isPaymentProviderEnabled() && hasNativePurchaseConfiguration();
}

export function hasConfiguredRestoreProvider() {
  return isPaymentProviderEnabled() && hasNativeRestoreConfiguration();
}
