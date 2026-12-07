export const MAX_ACTIONS = 12;

export function validateConfiguration(host, key, identity) {
  if (host !== '127.0.0.1') throw new Error('LOOPBACK_REQUIRED');
  if (!/^H07_WEB_20261019_[a-f0-9]{24}$/.test(identity)) throw new Error('SYNTHETIC_ID_REQUIRED');
  if (!/^test_[A-Za-z0-9]{8,128}$/.test(key.trim())) throw new Error('TEST_KEY_REQUIRED');
  return key.trim();
}

export function validateCatalog(offerings) {
  const current = offerings?.all?.default;
  if (current?.identifier !== 'default' || current.availablePackages?.length !== 2) {
    throw new Error('EXACT_CATALOG_REQUIRED');
  }
  return [
    { id: 'monthly', packageId: '$rc_monthly', periods: ['P1M'] },
    { id: 'yearly', packageId: '$rc_annual', periods: ['P1Y', 'P12M'] },
  ].map(expected => {
    const matches = current.availablePackages.filter(p => p.identifier === expected.packageId && p.product?.identifier === expected.id);
    if (matches.length !== 1) throw new Error('EXACT_PRODUCT_REQUIRED');
    const p = matches[0].product;
    if (p.productType !== 'subscription' || !expected.periods.includes(p.normalPeriodDuration)
      || !Number.isSafeInteger(p.price?.amountMicros) || p.price.amountMicros < 0
      || !/^[A-Z]{3}$/.test(p.price.currency) || !p.price.formattedPrice?.trim()) {
      throw new Error('INVALID_PRODUCT');
    }
    return matches[0];
  });
}

export function summarizeCustomer(info) {
  const active = info?.entitlements?.active;
  if (!active || typeof active !== 'object') throw new Error('INVALID_CUSTOMER');
  if (Object.values(active).some(e => e.identifier !== 'premium' || e.store !== 'test_store' || e.isSandbox !== true)) {
    throw new Error('UNEXPECTED_ENTITLEMENT_STOP');
  }
  const premium = active.premium;
  return { premium: premium?.isActive === true, sandbox: premium?.isSandbox ?? null,
    store: premium?.store ?? null, product: premium?.productIdentifier ?? null,
    expires: premium?.expirationDate?.toISOString() ?? null };
}

export function summarizeObservedCustomer(info, identity) {
  if (!/^H07_WEB_20261019_[a-f0-9]{24}$/.test(identity) || info?.originalAppUserId !== identity) {
    throw new Error('IDENTITY_MISMATCH');
  }
  const active = summarizeCustomer(info);
  const history = info.entitlements.all?.premium;
  if (history && (history.identifier !== 'premium' || history.store !== 'test_store'
    || history.isSandbox !== true || history.productIdentifier !== 'monthly'
    || !(history.expirationDate instanceof Date) || !Number.isFinite(history.expirationDate.getTime())
    || history.isActive !== active.premium)) {
    throw new Error('UNEXPECTED_ENTITLEMENT_STOP');
  }
  if (active.premium && !history) throw new Error('INVALID_CUSTOMER');
  return { identity, ...active, pastPremium: history ? {
    active: history.isActive, sandbox: history.isSandbox, store: history.store,
    product: history.productIdentifier, expires: history.expirationDate.toISOString(),
    willRenew: history.willRenew,
  } : null };
}

export function safeError(error) {
  if (error?.errorCode === 1) return 'CANCELLED';
  if (error?.errorCode === 42) return 'SIMULATED_FAILURE';
  const allowed = ['LOOPBACK_REQUIRED', 'SYNTHETIC_ID_REQUIRED', 'TEST_KEY_REQUIRED', 'EXACT_CATALOG_REQUIRED',
    'EXACT_PRODUCT_REQUIRED', 'INVALID_PRODUCT', 'INVALID_CUSTOMER', 'UNEXPECTED_ENTITLEMENT_STOP',
    'ACTION_LIMIT', 'SANDBOX_REQUIRED', 'MONTHLY_ONLY', 'ALREADY_ACTIVE', 'RESTART_REQUIRED', 'IDENTITY_MISMATCH'];
  return allowed.includes(error?.message) ? error.message : 'SDK_ERROR';
}
