const assert = require('node:assert/strict');
const { loadSource, evaluate, variableInitializer } = require('./lib/isolated-source-test.cjs');

const checks = [];
const turn = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function selection(billingPeriod = 'monthly') {
  return { plan: 'premium', billingPeriod, productId: `premium-${billingPeriod}`, packageId: `$rc_${billingPeriod}`,
    offeringId: 'default', priceLabel: billingPeriod === 'monthly' ? '$9.99' : '$99.99',
    priceAmount: billingPeriod === 'monthly' ? 9.99 : 99.99, currencyCode: 'USD' };
}

function packageFixture(billingPeriod) {
  const quote = selection(billingPeriod);
  return { identifier: quote.packageId, product: { identifier: quote.productId, priceString: quote.priceLabel,
    price: quote.priceAmount, currencyCode: quote.currencyCode, productCategory: 'SUBSCRIPTION',
    subscriptionPeriod: billingPeriod === 'monthly' ? 'P1M' : 'P1Y' } };
}

function fixture(options = {}) {
  let user = 'member-a';
  let sdkUser = options.sdkUser || null;
  const calls = [];
  let offeringReads = 0;
  const customerInfo = { entitlements: { active: { premium: { isActive: true }, gold: { isActive: true } } } };
  const supabase = {
    auth: {
      async getUser() {
        const id = user;
        await options.onAuthRead?.();
        return { data: { user: id ? { id } : null }, error: null };
      },
      async getSession() { return { data: { session: user ? { user: { id: user } } : null }, error: null }; },
    },
    from(table) {
      let id;
      const query = {
        select() { return query; },
        eq(column, value) { if (column === 'user_id') id = value; return query; },
        order() { return query; }, limit() { return query; }, maybeSingle() { return query; },
        then(resolve, reject) {
          return (async () => {
            calls.push(['read', table, id]);
            await options.onRead?.(table);
            return { error: null, data: table === 'memberships'
              ? { user_id: id, tier: 'premium', status: 'active', current_period_end: null, updated_at: null, ...options.membership }
              : [{ id: 'receipt-a', provider: 'app_store', status: 'issued' }] };
          })().then(resolve, reject);
        },
      };
      return query;
    },
  };
  const accountImports = { '@/lib/supabase/client': { supabase, isSupabaseAuthEnabled: () => true } };
  const accountPath = 'rork-2026-main/expo/lib/payments/account.ts';
  const account = loadSource(accountPath, { imports: accountImports });
  const sdk = {
    async isConfigured() { await options.onConfigured?.(); return sdkUser !== null; },
    setLogLevel() {},
    configure({ appUserID }) { sdkUser = appUserID; calls.push(['configure', sdkUser]); },
    async getAppUserID() { await options.onSdkIdentity?.(); return sdkUser; },
    async isAnonymous() { return sdkUser === 'anonymous'; },
    async logIn(id) { sdkUser = options.brokenLogin ? sdkUser : id; calls.push(['login', id]); },
    async logOut() { calls.push(['logout', sdkUser]); sdkUser = 'anonymous'; },
    async getOfferings() {
      calls.push(['offerings', sdkUser]);
      offeringReads += 1;
      await options.onOfferings?.(offeringReads);
      return options.offerings ?? { current: { identifier: 'default', availablePackages: ['monthly', 'annual'].map(packageFixture) }, all: {} };
    },
    async purchasePackage(selectedPackage) {
      calls.push(['purchase', sdkUser, selectedPackage.product.identifier]);
      await options.onPurchase?.();
      calls.push(['purchase-finished', sdkUser]);
      return { customerInfo };
    },
    async restorePurchases() {
      calls.push(['restore', sdkUser]);
      await options.onRestore?.();
      return customerInfo;
    },
  };
  const env = {
    EXPO_PUBLIC_PAYMENTS_ENABLED: 'true', EXPO_PUBLIC_PAYMENT_PROVIDER: 'revenuecat',
    EXPO_PUBLIC_REVENUECAT_IOS_API_KEY: 'public-test-key',
    EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY: 'public-android-test-key',
    EXPO_PUBLIC_REVENUECAT_IOS_PREMIUM_MONTHLY_PRODUCT_ID: 'premium-monthly',
    EXPO_PUBLIC_REVENUECAT_IOS_PREMIUM_ANNUAL_PRODUCT_ID: 'premium-annual',
    EXPO_PUBLIC_REVENUECAT_ANDROID_PREMIUM_MONTHLY_PRODUCT_ID: 'premium-monthly',
    EXPO_PUBLIC_REVENUECAT_ANDROID_PREMIUM_ANNUAL_PRODUCT_ID: 'premium-annual',
    ...options.env,
  };
  const native = loadSource('rork-2026-main/expo/lib/payments/nativePurchases.ts', {
    imports: {
      ...accountImports,
      '@/lib/payments/account': account,
      'react-native': { Platform: { OS: options.platform || 'ios' } },
      'react-native-purchases': { __esModule: true, default: sdk, LOG_LEVEL: { WARN: 1, DEBUG: 2 } },
    },
    globals: { __DEV__: false, process: { env } },
  });
  const config = loadSource('rork-2026-main/expo/lib/payments/config.ts', {
    imports: { '@/lib/payments/nativePurchases': native }, globals: { process: { env } },
  });
  const api = loadSource('rork-2026-main/expo/lib/api/membership.ts', {
    imports: {
      ...accountImports,
      '@/lib/payments/account': account,
      '@/lib/api/client': { apiClient: {} },
      '@/lib/payments/nativePurchases': native,
      '@/lib/payments/config': config,
      '@/lib/social/datingLimits': { hasActivePaidMembership: membership => membership.status === 'active' },
    },
    globals: { setTimeout(callback) { callback(); } },
  });
  return { api, native, calls, setUser(id) { user = id; } };
}

async function check(name, run) {
  try { await run(); checks.push({ name, status: 'PASS' }); }
  catch (error) { checks.push({ name, status: 'FINDING', detail: error.message }); }
}

function premiumValue(name, globals = {}) {
  const filename = 'rork-2026-main/expo/app/premium.tsx';
  const { node, source } = variableInitializer(filename, name);
  return evaluate(`export const value = ${node.getText(source)};`, filename, { globals }).value;
}

async function main() {
  for (const method of ['fetchLiveMembership', 'fetchLivePaymentReceipts']) {
    await check(`${method} rejects a stale account before querying`, async () => {
      const f = fixture();
      f.setUser('member-b');
      await assert.rejects(f.api[method]('member-a'));
      assert.equal(f.calls.length, 0);
    });
    await check(`${method} discards a response after an account switch`, async () => {
      const started = deferred(); const resume = deferred();
      const f = fixture({ async onRead() { started.resolve(); await resume.promise; } });
      const result = f.api[method]('member-a');
      const rejected = assert.rejects(result);
      await started.promise;
      f.setUser('member-b'); resume.resolve();
      await rejected;
    });
  }
  await check('An auth lookup resolving for the previous session cannot open checkout', async () => {
    const started = deferred(); const resume = deferred();
    const f = fixture({ async onAuthRead() { started.resolve(); await resume.promise; } });
    const result = f.api.checkoutLiveMembership(selection(), 'member-a');
    const rejected = assert.rejects(result);
    await Promise.race([started.promise, turn()]);
    f.setUser('member-b'); resume.resolve();
    await rejected;
    assert.equal(f.calls.some(call => call[0] === 'purchase'), false);
  });
  await check('Account switches during offerings prevent opening a purchase sheet', async () => {
    const started = deferred(); const resume = deferred();
    const f = fixture({ async onOfferings() { started.resolve(); await resume.promise; } });
    const rejected = assert.rejects(f.native.purchaseNativeMembership(selection(), 'member-a'));
    await started.promise;
    f.setUser('member-b'); resume.resolve();
    await rejected;
    assert.equal(f.calls.some(call => call[0] === 'purchase'), false);
  });
  await check('Purchases and account reconfiguration never overlap', async () => {
    const started = deferred(); const resume = deferred();
    const f = fixture({ async onPurchase() { started.resolve(); await resume.promise; } });
    const purchase = f.native.purchaseNativeMembership(selection(), 'member-a');
    const result = purchase.then(() => 'accepted', () => 'discarded');
    await started.promise;
    f.setUser('member-b');
    const products = f.native.fetchNativeMembershipProducts('member-b');
    await turn();
    const switchedEarly = f.calls.some(call => call[0] === 'login');
    resume.resolve();
    assert.equal(await result, 'discarded');
    await products;
    assert.equal(switchedEarly, false);
    assert.deepEqual(f.calls.find(call => call[0] === 'purchase-finished'), ['purchase-finished', 'member-a']);
    assert.equal(f.calls.at(-1)[1], 'member-b');
  });
  await check('Disconnect invalidates pending and queued purchases before native checkout', async () => {
    const started = deferred(); const resume = deferred();
    const f = fixture({ async onOfferings(count) { if (count === 1) { started.resolve(); await resume.promise; } } });
    const first = f.native.purchaseNativeMembership(selection(), 'member-a');
    const firstResult = first.then(() => 'accepted', () => 'discarded');
    await started.promise;
    const secondResult = f.native.restoreNativeMembership('member-a').then(() => 'accepted', () => 'discarded');
    const disconnect = f.native.disconnectNativePurchases();
    resume.resolve();
    assert.equal(await firstResult, 'discarded');
    assert.equal(await secondResult, 'discarded');
    await disconnect;
    assert.equal(f.calls.some(call => ['purchase', 'restore'].includes(call[0])), false);
  });
  await check('Disconnect waits for an open native purchase before changing SDK identity', async () => {
    const started = deferred(); const resume = deferred();
    const f = fixture({ async onPurchase() { started.resolve(); await resume.promise; } });
    const result = f.native.purchaseNativeMembership(selection(), 'member-a').then(() => 'accepted', () => 'discarded');
    await started.promise;
    const disconnect = f.native.disconnectNativePurchases();
    await turn();
    const disconnectedEarly = f.calls.some(call => call[0] === 'logout');
    resume.resolve();
    assert.equal(await result, 'discarded');
    await disconnect;
    assert.equal(disconnectedEarly, false);
    assert.deepEqual(f.calls.find(call => call[0] === 'purchase-finished'), ['purchase-finished', 'member-a']);
  });
  await check('Concurrent catalog loads configure the native SDK only once', async () => {
    const f = fixture();
    await Promise.all([f.native.fetchNativeMembershipProducts('member-a'), f.native.fetchNativeMembershipProducts('member-a')]);
    assert.equal(f.calls.filter(call => call[0] === 'configure').length, 1);
  });
  await check('A failed offering request does not poison later native operations', async () => {
    const f = fixture({ async onOfferings(count) { if (count === 1) throw new Error('offline'); } });
    await assert.rejects(f.native.fetchNativeMembershipProducts('member-a'), /offline/);
    const products = await f.native.fetchNativeMembershipProducts('member-a');
    assert.equal(products.length, 2);
    assert.equal((await f.native.restoreNativeMembership('member-a')).plan, 'gold');
  });
  await check('An unexpected SDK identity after login cannot purchase or restore', async () => {
    const f = fixture({ sdkUser: 'member-b', brokenLogin: true });
    await assert.rejects(f.native.purchaseNativeMembership(selection(), 'member-a'));
    await assert.rejects(f.native.restoreNativeMembership('member-a'));
    assert.equal(f.calls.some(call => ['purchase', 'restore'].includes(call[0])), false);
  });
  await check('A completed store action cannot activate the next signed-in account', async () => {
    const started = deferred(); const resume = deferred();
    const f = fixture({ async onPurchase() { started.resolve(); await resume.promise; } });
    const rejected = assert.rejects(f.api.checkoutLiveMembership(selection(), 'member-a'));
    await started.promise;
    f.setUser('member-b'); resume.resolve();
    await rejected;
    assert.equal(f.calls.some(call => call[0] === 'read' && call[2] === 'member-b'), false);
  });
  await check('Successful checkout still waits for the server membership', async () => {
    const f = fixture();
    const membership = await f.api.checkoutLiveMembership(selection(), 'member-a');
    assert.equal(membership.userId, 'member-a');
    assert.equal(membership.plan, 'premium');
    assert.equal(f.calls.filter(call => call[0] === 'purchase').length, 1);
    assert.equal(f.calls.filter(call => call[0] === 'read').length, 1);
  });
  await check('New actions are rejected while disconnect is waiting for a store sheet', async () => {
    const started = deferred(); const resume = deferred();
    const f = fixture({ async onPurchase() { started.resolve(); await resume.promise; } });
    const first = f.native.purchaseNativeMembership(selection(), 'member-a').catch(() => undefined);
    await started.promise;
    const disconnect = f.native.disconnectNativePurchases();
    const restore = f.native.restoreNativeMembership('member-a').then(() => 'accepted', () => 'discarded');
    resume.resolve();
    await first; await disconnect;
    assert.equal(await restore, 'discarded');
    assert.equal(f.calls.some(call => call[0] === 'restore'), false);
  });
  await check('Restore uses existing entitlements without sale products or offerings', async () => {
    const f = fixture({
      env: { EXPO_PUBLIC_REVENUECAT_IOS_PREMIUM_MONTHLY_PRODUCT_ID: '', EXPO_PUBLIC_REVENUECAT_IOS_PREMIUM_ANNUAL_PRODUCT_ID: '' },
      onOfferings() { throw new Error('Offerings must not be requested during restore'); },
    });
    assert.equal(f.native.hasNativePurchaseConfiguration(), false);
    assert.equal((await f.native.restoreNativeMembership('member-a')).plan, 'gold');
  });
  for (const name of ['checkoutMutation', 'restoreMutation']) {
    await check(`${name} ignores results and errors belonging to another screen account`, async () => {
      const writes = []; const statuses = [];
      const accountRef = { current: 'member-b' };
      const globals = {
        useMutation: options => options,
        liveCurrentUserId: 'member-b', currentUserIdRef: accountRef,
        membershipQueryKey: ['membership', 'member-b'],
        queryKeys: { membership: { current: id => ['membership', id], receipts: id => ['receipts', id], storeProducts: id => ['storeProducts', id] } },
        queryClient: { setQueryData: (...args) => writes.push(args), invalidateQueries() {} },
        setSelectedPlan() {}, setPurchaseStatus: value => statuses.push(value),
        isNativePurchaseCancelled: () => false,
      };
      const handlers = premiumValue(name, globals);
      const variables = name === 'checkoutMutation' ? { plan: 'premium', userId: 'member-a' } : 'member-a';
      handlers.onSuccess({ userId: 'member-a', plan: 'premium' }, variables);
      handlers.onError(new Error('late failure'), variables);
      assert.equal(writes.length, 0);
      assert.equal(statuses.length, 0);
      accountRef.current = 'member-a';
      handlers.onSuccess({ userId: 'member-a', plan: 'premium' }, variables);
      assert.equal(writes.length, 1);
      assert.equal(writes[0][0][1], 'member-a');
    });
  }
  await check('Restore control stays usable when the sale catalog is unavailable', () => {
    const state = { isBusy: false, paymentSetupMissing: true, hasActivePaidPlans: false, hasLiveRestoreProvider: true, liveCurrentUserId: 'member-a' };
    assert.equal(premiumValue('restoreDisabled', state), false);
    assert.equal(premiumValue('restoreDisabled', { ...state, hasLiveRestoreProvider: false }), true);
    assert.equal(premiumValue('restoreDisabled', { ...state, isBusy: true }), true);
    assert.equal(premiumValue('restoreDisabled', { ...state, liveCurrentUserId: '' }), true);
  });
  await check('Cancelling checkout does not claim that the subscription was cancelled', () => {
    assert.equal(premiumValue('purchaseStateText', { purchaseStatus: 'cancelled' }), 'Checkout cancelled. Your membership has not changed.');
  });
  await check('Both payment controls remain disabled by feature and provider gates', () => {
    const config = env => loadSource('rork-2026-main/expo/lib/payments/config.ts', {
      imports: { '@/lib/payments/nativePurchases': { hasNativePurchaseConfiguration: () => true, hasNativeRestoreConfiguration: () => true } },
      globals: { process: { env } },
    });
    for (const env of [{}, { EXPO_PUBLIC_PAYMENTS_ENABLED: 'false', EXPO_PUBLIC_PAYMENT_PROVIDER: 'revenuecat' }, { EXPO_PUBLIC_PAYMENTS_ENABLED: 'true', EXPO_PUBLIC_PAYMENT_PROVIDER: 'other' }]) {
      assert.equal(config(env).hasConfiguredPaymentProvider(), false);
      assert.equal(config(env).hasConfiguredRestoreProvider(), false);
    }
    const enabled = config({ EXPO_PUBLIC_PAYMENTS_ENABLED: 'true', EXPO_PUBLIC_PAYMENT_PROVIDER: 'revenuecat' });
    assert.equal(enabled.hasConfiguredPaymentProvider(), true);
    assert.equal(enabled.hasConfiguredRestoreProvider(), true);
  });
  for (const configured of [false, true]) {
    await check(`An account switch cannot ${configured ? 'log into' : 'configure'} a stale RevenueCat account`, async () => {
      const started = deferred(); const resume = deferred();
      const pause = async () => { started.resolve(); await resume.promise; };
      const f = fixture(configured ? { sdkUser: 'member-old', onSdkIdentity: pause } : { onConfigured: pause });
      const rejected = assert.rejects(f.native.fetchNativeMembershipProducts('member-a'));
      await started.promise;
      f.setUser('member-b'); resume.resolve();
      await rejected;
      assert.equal(f.calls.some(call => ['configure', 'login'].includes(call[0])), false);
    });
  }
  await check('Checkout waiting on authentication is invalidated by disconnect', async () => {
    const started = deferred(); const resume = deferred();
    const f = fixture({ async onAuthRead() { started.resolve(); await resume.promise; } });
    const result = f.api.checkoutLiveMembership(selection(), 'member-a').then(() => 'accepted', () => 'discarded');
    await started.promise;
    const disconnect = f.native.disconnectNativePurchases();
    await turn();
    resume.resolve();
    assert.equal(await result, 'discarded');
    await disconnect;
    assert.equal(f.calls.some(call => call[0] === 'purchase'), false);
  });
  await check('Deletion cleanup never disconnects a different native purchase identity', async () => {
    const f = fixture({ sdkUser: 'member-b' });
    await f.native.disconnectNativePurchases('member-a', () => true);
    assert.equal(f.calls.some(call => call[0] === 'logout'), false);
  });
  await check('Deletion cleanup rechecks account scope after waiting for the purchase queue', async () => {
    let current = true;
    const started = deferred(); const resume = deferred();
    const f = fixture({ sdkUser: 'member-a', async onConfigured() { started.resolve(); await resume.promise; } });
    const pending = f.native.disconnectNativePurchases('member-a', () => current);
    await started.promise;
    current = false;
    resume.resolve();
    await pending;
    assert.equal(f.calls.some(call => call[0] === 'logout'), false);
  });
  for (const platform of ['ios', 'android']) {
    await check(`${platform}: both Premium periods use store prices and buy the exact selected package`, async () => {
      const f = fixture({ platform });
      assert.equal(f.native.hasNativePurchaseConfiguration(), true);
      const products = await f.native.fetchNativeMembershipProducts('member-a');
      assert.deepEqual(JSON.parse(JSON.stringify(products)), [selection(), selection('annual')]);
      for (const product of products) await f.api.checkoutLiveMembership(product, 'member-a');
      assert.deepEqual(f.calls.filter(call => call[0] === 'purchase').map(call => call[2]), ['premium-monthly', 'premium-annual']);
    });
  }
  await check('Platform product IDs never fall back to another platform or legacy tier IDs', async () => {
    const f = fixture({ platform: 'android', env: {
      EXPO_PUBLIC_REVENUECAT_ANDROID_PREMIUM_MONTHLY_PRODUCT_ID: '',
      EXPO_PUBLIC_REVENUECAT_PREMIUM_PRODUCT_ID: 'premium-monthly',
      EXPO_PUBLIC_REVENUECAT_GOLD_PRODUCT_ID: 'premium-annual',
    } });
    assert.equal(f.native.hasNativePurchaseConfiguration(), false);
    assert.equal((await f.native.fetchNativeMembershipProducts('member-a')).length, 0);
    await assert.rejects(f.native.purchaseNativeMembership(selection(), 'member-a'));
    assert.equal(f.calls.some(call => call[0] === 'purchase'), false);
  });
  await check('Android exact base-plan identifiers stay attached to their billing periods', async () => {
    const packages = ['monthly', 'annual'].map(period => {
      const value = packageFixture(period); value.product.identifier = `premium:${period}`; return value;
    });
    const f = fixture({ platform: 'android', env: {
      EXPO_PUBLIC_REVENUECAT_ANDROID_PREMIUM_MONTHLY_PRODUCT_ID: 'premium:monthly',
      EXPO_PUBLIC_REVENUECAT_ANDROID_PREMIUM_ANNUAL_PRODUCT_ID: 'premium:annual',
    }, offerings: { current: { identifier: 'default', availablePackages: packages }, all: {} } });
    const products = await f.native.fetchNativeMembershipProducts('member-a');
    await f.native.purchaseNativeMembership(products[1], 'member-a');
    assert.equal(f.calls.find(call => call[0] === 'purchase')[2], 'premium:annual');
  });
  for (const env of [
    { EXPO_PUBLIC_REVENUECAT_IOS_PREMIUM_ANNUAL_PRODUCT_ID: '' },
    { EXPO_PUBLIC_REVENUECAT_IOS_PREMIUM_ANNUAL_PRODUCT_ID: 'premium-monthly' },
    { EXPO_PUBLIC_REVENUECAT_IOS_API_KEY: '' },
  ]) await check(`Incomplete or overlapping sale configuration fails closed: ${Object.keys(env)[0]}=${Object.values(env)[0]}`, async () => {
    const f = fixture({ env });
    assert.equal(f.native.hasNativePurchaseConfiguration(), false);
    await assert.rejects(f.api.checkoutLiveMembership(selection(), 'member-a'));
    assert.equal(f.calls.some(call => call[0] === 'purchase'), false);
  });
  await check('Gold sale configuration and offering entries cannot enable Gold checkout', async () => {
    const packages = ['monthly', 'annual'].map(packageFixture);
    packages.push({ ...packageFixture('annual'), identifier: 'gold-package', product: { ...packageFixture('annual').product, identifier: 'gold' } });
    const f = fixture({ env: { EXPO_PUBLIC_REVENUECAT_GOLD_PRODUCT_ID: 'gold' },
      offerings: { current: { identifier: 'default', availablePackages: packages }, all: {} } });
    const products = await f.native.fetchNativeMembershipProducts('member-a');
    assert.equal(products.length, 2);
    assert.ok(products.every(product => product.plan === 'premium'));
    await assert.rejects(f.native.purchaseNativeMembership({ ...selection(), plan: 'gold', productId: 'gold' }, 'member-a'));
    assert.equal((await f.native.restoreNativeMembership('member-a')).plan, 'gold');
    assert.equal(f.calls.some(call => call[0] === 'purchase'), false);
  });
  const invalidCatalogs = [
    ['missing annual', packages => packages.pop()],
    ['duplicate product', packages => packages.push(packageFixture('monthly'))],
    ['duplicate package ID', packages => { packages[1].identifier = packages[0].identifier; }],
    ['wrong monthly period', packages => { packages[0].product.subscriptionPeriod = 'P1Y'; }],
    ['wrong annual period', packages => { packages[1].product.subscriptionPeriod = 'P6M'; }],
    ['missing period', packages => { packages[0].product.subscriptionPeriod = null; }],
    ['non-subscription', packages => { packages[0].product.productCategory = 'NON_SUBSCRIPTION'; }],
    ['missing localized price', packages => { packages[0].product.priceString = ' '; }],
    ['negative price', packages => { packages[0].product.price = -1; }],
    ['nonfinite price', packages => { packages[0].product.price = NaN; }],
    ['invalid currency', packages => { packages[0].product.currencyCode = ''; }],
  ];
  for (const [name, change] of invalidCatalogs) await check(`Invalid store catalog cannot display or purchase: ${name}`, async () => {
    const packages = ['monthly', 'annual'].map(packageFixture); change(packages);
    const f = fixture({ offerings: { current: { identifier: 'default', availablePackages: packages }, all: {} } });
    assert.equal((await f.native.fetchNativeMembershipProducts('member-a')).length, 0);
    await assert.rejects(f.native.purchaseNativeMembership(selection(), 'member-a'));
    assert.equal(f.calls.some(call => call[0] === 'purchase'), false);
  });
  await check('ISO twelve-month annual periods and localized currency labels are preserved', async () => {
    const packages = ['monthly', 'annual'].map(packageFixture);
    packages[1].product.subscriptionPeriod = 'P12M';
    packages[1].product.priceString = '999,00 kr'; packages[1].product.price = 999; packages[1].product.currencyCode = 'NOK';
    const f = fixture({ offerings: { current: { identifier: 'default', availablePackages: packages }, all: {} } });
    const quote = (await f.native.fetchNativeMembershipProducts('member-a'))[1];
    assert.equal(quote.billingPeriod, 'annual'); assert.equal(quote.priceLabel, '999,00 kr');
    await f.native.purchaseNativeMembership(quote, 'member-a');
    assert.equal(f.calls.some(call => call[0] === 'purchase'), true);
  });
  await check('Named offering does not silently fall back to the current offering', async () => {
    const f = fixture({ env: { EXPO_PUBLIC_REVENUECAT_OFFERING_ID: 'missing' } });
    assert.equal((await f.native.fetchNativeMembershipProducts('member-a')).length, 0);
    await assert.rejects(f.native.purchaseNativeMembership(selection(), 'member-a'));
  });
  await check('Named offering is preserved through checkout even with another current offering', async () => {
    const f = fixture({ env: { EXPO_PUBLIC_REVENUECAT_OFFERING_ID: 'approved' }, offerings: {
      current: { identifier: 'unrelated', availablePackages: [] },
      all: { approved: { identifier: 'approved', availablePackages: ['monthly', 'annual'].map(packageFixture) } },
    } });
    const quote = (await f.native.fetchNativeMembershipProducts('member-a'))[0];
    assert.equal(quote.offeringId, 'approved'); await f.native.purchaseNativeMembership(quote, 'member-a');
    assert.equal(f.calls.some(call => call[0] === 'purchase'), true);
  });
  for (const [field, value] of Object.entries({ plan: 'gold', billingPeriod: 'annual', productId: 'other', packageId: 'other', offeringId: 'other', priceLabel: '$1.00', priceAmount: 1, currencyCode: 'EUR' })) {
    await check(`A stale or altered selected ${field} cannot open a different checkout`, async () => {
      const f = fixture();
      await assert.rejects(f.native.purchaseNativeMembership({ ...selection(), [field]: value }, 'member-a'), /Store options changed/);
      assert.equal(f.calls.some(call => call[0] === 'purchase'), false);
    });
  }
  await check('Store price changes between display and checkout require a refreshed selection', async () => {
    const offerings = { current: { identifier: 'default', availablePackages: ['monthly', 'annual'].map(packageFixture) }, all: {} };
    const f = fixture({ offerings });
    const quote = (await f.native.fetchNativeMembershipProducts('member-a'))[0];
    offerings.current.availablePackages[0].product.price = 19.99;
    offerings.current.availablePackages[0].product.priceString = '$19.99';
    await assert.rejects(f.native.purchaseNativeMembership(quote, 'member-a'), /Store options changed/);
    assert.equal(f.calls.some(call => call[0] === 'purchase'), false);
  });
  for (const env of [{ EXPO_PUBLIC_PAYMENTS_ENABLED: 'false' }, { EXPO_PUBLIC_PAYMENT_PROVIDER: 'other' }]) {
    await check(`Direct API checkout cannot bypass ${Object.keys(env)[0]}`, async () => {
      const f = fixture({ env }); await assert.rejects(f.api.checkoutLiveMembership(selection(), 'member-a'));
      assert.equal(f.calls.length, 0);
    });
  }
  await check('Web cannot open native checkout or infer a paid tier from a selected period', async () => {
    const f = fixture({ platform: 'web' });
    assert.equal(f.native.hasNativePurchaseConfiguration(), false);
    await assert.rejects(f.api.checkoutLiveMembership(selection(), 'member-a'));
    assert.equal(f.calls.length, 0);
  });
  await check('A store entitlement alone never replaces pending server verification', async () => {
    const f = fixture({ membership: { tier: 'free', status: 'inactive' } });
    await assert.rejects(f.api.checkoutLiveMembership(selection('annual'), 'member-a'), /server verification is still pending/);
    assert.equal(f.calls.filter(call => call[0] === 'read').length, 13);
  });
  await check('Store cancellation remains cancellation, with no membership read or activation', async () => {
    const error = { userCancelled: true };
    const f = fixture({ onPurchase() { throw error; } });
    await assert.rejects(f.api.checkoutLiveMembership(selection('annual'), 'member-a'), value => f.native.isNativePurchaseCancelled(value));
    assert.equal(f.calls.some(call => call[0] === 'read'), false);
  });
  await check('No chosen product, loading, error or missing period can enable the purchase control', () => {
    const base = { isBusy: false, paymentSetupMissing: false, hasActivePaidPlans: true, selectedProduct: selection(), liveCurrentUserId: 'member-a' };
    assert.equal(premiumValue('actionDisabled', base), false);
    for (const overrides of [{ isBusy: true }, { paymentSetupMissing: true }, { hasActivePaidPlans: false }, { selectedProduct: undefined }, { liveCurrentUserId: '' }]) {
      assert.equal(premiumValue('actionDisabled', { ...base, ...overrides }), true);
    }
    const storeProducts = new Map([['monthly', selection()], ['annual', selection('annual')]]);
    const query = { isLoading: false, isError: false };
    assert.equal(premiumValue('storeCatalogReady', { storeProducts, storeProductsQuery: query }), true);
    for (const state of [{ isLoading: true }, { isError: true }]) {
      assert.equal(premiumValue('storeCatalogReady', { storeProducts, storeProductsQuery: { ...query, ...state } }), false);
    }
    assert.equal(premiumValue('storeCatalogReady', { storeProducts: new Map([['monthly', selection()]]), storeProductsQuery: query }), false);
  });
  await check('Historical Gold restore still waits for the matching server entitlement', async () => {
    const f = fixture({ membership: { tier: 'gold' } });
    assert.equal((await f.api.restoreLiveMembership('member-a')).plan, 'gold');
    assert.equal(f.calls.filter(call => call[0] === 'read').length, 1);
    assert.equal(f.calls.some(call => call[0] === 'purchase'), false);
  });
  await check('All new billing labels and accessibility names have bundled Sorani translations', () => {
    const { api } = require('./admin-language-profile-display-check.cjs').translator();
    for (const source of ['Monthly', 'Annual', 'Billed every month', 'Billed every year',
      'Select monthly Premium', 'Select annual Premium',
      'Premium requires a connected payment provider before it can be activated.',
      'Store options changed. Reload Premium before continuing.']) {
      assert.equal(api.translate(source, undefined, 'en'), source);
      assert.notEqual(api.translate(source, undefined, 'ckb'), source);
      assert.match(api.translate(source, undefined, 'ckb'), /[\u0600-\u06ff]/);
    }
  });
  console.log(JSON.stringify({ status: checks.every(check => check.status === 'PASS') ? 'PASS' : 'FINDINGS', checks }, null, 2));
  if (checks.some(check => check.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
