import type { CustomerInfo, PurchasesOfferings, PurchasesPackage } from 'react-native-purchases';

export const PROBE_PACKAGE = 'com.kurdlove.h07test';
export const MAX_ACTIONS = 12;

export function validateProbeConfiguration(applicationId: string | null, key: string) {
  if (applicationId !== PROBE_PACKAGE) throw new Error('PROBE_PACKAGE_REQUIRED');
  const trimmed = key.trim();
  if (!/^test_[A-Za-z0-9]{8,128}$/.test(trimmed)) throw new Error('TEST_STORE_KEY_REQUIRED');
  return trimmed;
}

export function validateCatalog(offerings: PurchasesOfferings): PurchasesPackage[] {
  const offering = offerings.all.default;
  if (offering?.identifier !== 'default' || offering.availablePackages.length !== 2) {
    throw new Error('EXACT_TEST_CATALOG_REQUIRED');
  }
  return [
    { id: 'monthly', packageId: '$rc_monthly', period: 'P1M' },
    { id: 'yearly', packageId: '$rc_annual', period: 'P1Y' },
  ].map(expected => {
    const matches = offering.availablePackages.filter(item => item.identifier === expected.packageId
      && item.product.identifier === expected.id);
    if (matches.length !== 1) throw new Error('EXACT_TEST_PRODUCT_REQUIRED');
    const selected = matches[0];
    const product = selected.product;
    if (product.productCategory !== 'SUBSCRIPTION'
      || !(product.subscriptionPeriod === expected.period
        || (expected.id === 'yearly' && product.subscriptionPeriod === 'P12M'))
      || !Number.isFinite(product.price) || product.price < 0
      || !product.priceString?.trim() || !/^[A-Z]{3}$/.test(product.currencyCode)) {
      throw new Error('INVALID_TEST_PRODUCT');
    }
    return selected;
  });
}

export function summarizeCustomer(info: CustomerInfo) {
  const active = Object.values(info.entitlements.active);
  if (active.some(item => !item.isSandbox || item.identifier !== 'premium')) {
    throw new Error('UNEXPECTED_ENTITLEMENT_STOP');
  }
  return {
    premium: info.entitlements.active.premium?.isActive === true,
    sandbox: info.entitlements.active.premium?.isSandbox ?? null,
    expirationDate: info.entitlements.active.premium?.expirationDate ?? null,
  };
}

export function summarizeError(error: unknown) {
  const candidate = error as { userCancelled?: boolean; code?: string } | null;
  if (candidate?.userCancelled === true) return 'CANCELLED';
  // Native/provider messages can contain identifiers or credentials. Keep only known local codes.
  const message = error instanceof Error ? error.message : '';
  const local = [
    'PROBE_PACKAGE_REQUIRED', 'TEST_STORE_KEY_REQUIRED', 'EXACT_TEST_CATALOG_REQUIRED',
    'EXACT_TEST_PRODUCT_REQUIRED', 'INVALID_TEST_PRODUCT', 'UNEXPECTED_ENTITLEMENT_STOP',
    'IDENTITY_CHANGED_STOP', 'ACTION_LIMIT_REACHED', 'RESTART_REQUIRED',
  ];
  return local.includes(message) ? message : 'SDK_ERROR';
}
