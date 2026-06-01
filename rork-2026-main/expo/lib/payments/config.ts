// Add provider ids here when a real checkout/IAP flow is implemented.
const SUPPORTED_LIVE_PAYMENT_PROVIDERS = new Set<string>();

export function hasConfiguredPaymentProvider() {
  const paymentsEnabled = process.env.EXPO_PUBLIC_PAYMENTS_ENABLED === "true";
  const provider = (process.env.EXPO_PUBLIC_PAYMENT_PROVIDER ?? process.env.EXPO_PUBLIC_MEMBERSHIP_CHECKOUT_PROVIDER ?? "").trim().toLowerCase();

  return paymentsEnabled && SUPPORTED_LIVE_PAYMENT_PROVIDERS.has(provider);
}
