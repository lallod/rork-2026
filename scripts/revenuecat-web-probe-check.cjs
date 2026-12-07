const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

(async () => {
  const fixture = path.join(__dirname, 'fixtures/revenuecat-test-store-web');
  const g = await import(pathToFileURL(path.join(fixture, 'guards.mjs')));
  const checks = [];
  const test = (name, run) => { run(); checks.push({ name, status: 'PASS' }); };
  const identity = 'H07_WEB_20261019_' + 'a'.repeat(24);
  test('Only loopback origin accepted', () => assert.throws(() => g.validateConfiguration('example.com', 'test_12345678', identity), /LOOPBACK_REQUIRED/));
  test('Only synthetic probe identity accepted', () => assert.throws(() => g.validateConfiguration('127.0.0.1', 'test_12345678', 'member'), /SYNTHETIC_ID_REQUIRED/));
  for (const key of ['goog_key12345678', 'appl_key12345678', 'rcb_key12345678', 'sk_secret12345678', '']) {
    test('Reject non-test key ' + key.split('_')[0], () => assert.throws(() => g.validateConfiguration('127.0.0.1', key, identity), /TEST_KEY_REQUIRED/));
  }
  test('Accept test key without storing it', () => assert.equal(g.validateConfiguration('127.0.0.1', ' test_12345678 ', identity), 'test_12345678'));
  const catalog = () => ({ all: { default: { identifier: 'default', availablePackages: [
    { identifier: '$rc_monthly', product: { identifier: 'monthly', productType: 'subscription', normalPeriodDuration: 'P1M', price: { amountMicros: 9990000, formattedPrice: '$9.99', currency: 'USD' } } },
    { identifier: '$rc_annual', product: { identifier: 'yearly', productType: 'subscription', normalPeriodDuration: 'P1Y', price: { amountMicros: 79990000, formattedPrice: '$79.99', currency: 'USD' } } },
  ] } } });
  test('Exact catalog accepted', () => assert.equal(g.validateCatalog(catalog()).length, 2));
  test('Extra product rejected', () => { const c = catalog(); c.all.default.availablePackages.push(c.all.default.availablePackages[0]); assert.throws(() => g.validateCatalog(c)); });
  test('Wrong product rejected', () => { const c = catalog(); c.all.default.availablePackages[0].product.identifier = 'gold'; assert.throws(() => g.validateCatalog(c)); });
  test('Wrong period rejected', () => { const c = catalog(); c.all.default.availablePackages[0].product.normalPeriodDuration = 'P1Y'; assert.throws(() => g.validateCatalog(c)); });
  test('Invalid price rejected', () => { const c = catalog(); c.all.default.availablePackages[0].product.price.amountMicros = NaN; assert.throws(() => g.validateCatalog(c)); });
  test('Empty customer accepted', () => assert.equal(g.summarizeCustomer({ entitlements: { active: {} } }).premium, false));
  const entitlement = { identifier: 'premium', store: 'test_store', isSandbox: true, isActive: true, expirationDate: new Date('2026-10-20'), productIdentifier: 'monthly' };
  test('Sandbox-only entitlement accepted', () => assert.equal(g.summarizeCustomer({ entitlements: { active: { premium: entitlement } } }).premium, true));
  for (const change of [{ store: 'play_store' }, { isSandbox: false }, { identifier: 'gold' }]) {
    test('Unexpected entitlement rejected ' + Object.keys(change)[0], () => assert.throws(() => g.summarizeCustomer({ entitlements: { active: { premium: { ...entitlement, ...change } } } }), /UNEXPECTED_ENTITLEMENT_STOP/));
  }
  test('Provider error text never rendered', () => assert.equal(g.safeError(new Error('test_private value')), 'SDK_ERROR'));
  test('Cancellation and simulated error distinguished', () => { assert.equal(g.safeError({ errorCode: 1 }), 'CANCELLED'); assert.equal(g.safeError({ errorCode: 42 }), 'SIMULATED_FAILURE'); });
  const client = fs.readFileSync(path.join(fixture, 'client.mjs'), 'utf8');
  test('No persistent secrets or member data', () => { assert.doesNotMatch(client, /localStorage|sessionStorage|customerEmail\s*:|supabase|\.log\(/); assert.match(client, /byId\('key'\)\.value = ''/); });
  test('Monthly-only, capped and explicit actions', () => { assert.match(client, /\+\+actions > MAX_ACTIONS/); assert.match(client, /MONTHLY_ONLY/); assert.match(client, /ALREADY_ACTIVE/); assert.match(client, /purchases\.isSandbox\(\)/); });
  const observed = () => ({ originalAppUserId: identity, entitlements: { active: { premium: entitlement }, all: { premium: entitlement } } });
  test('Observe exact synthetic identity', () => assert.equal(g.summarizeObservedCustomer(observed(), identity).premium, true));
  test('Reject identity mismatch', () => assert.throws(() => g.summarizeObservedCustomer(observed(), 'H07_WEB_20261019_' + 'b'.repeat(24)), /IDENTITY_MISMATCH/));
  test('Reject ordinary member identity', () => { const c = observed(); c.originalAppUserId = 'member'; assert.throws(() => g.summarizeObservedCustomer(c, 'member'), /IDENTITY_MISMATCH/); });
  test('Empty control has no prior entitlement', () => assert.equal(g.summarizeObservedCustomer({ originalAppUserId: identity, entitlements: { active: {}, all: {} } }, identity).pastPremium, null));
  test('Expired subscription retains inactive sandbox history', () => { const c = observed(); c.entitlements.active = {}; c.entitlements.all.premium = { ...entitlement, isActive: false, willRenew: false }; const r = g.summarizeObservedCustomer(c, identity); assert.equal(r.premium, false); assert.equal(r.pastPremium.active, false); assert.equal(r.pastPremium.store, 'test_store'); });
  for (const change of [{ store: 'app_store' }, { isSandbox: false }, { productIdentifier: 'yearly' }, { expirationDate: new Date('invalid') }]) {
    test('Reject unexpected history ' + Object.keys(change)[0], () => { const c = observed(); c.entitlements.all.premium = { ...entitlement, ...change }; assert.throws(() => g.summarizeObservedCustomer(c, identity), /UNEXPECTED_ENTITLEMENT_STOP/); });
  }
  test('Reject active-history disagreement', () => { const c = observed(); c.entitlements.all.premium = { ...entitlement, isActive: false }; assert.throws(() => g.summarizeObservedCustomer(c, identity)); });
  test('Reject missing active history', () => { const c = observed(); c.entitlements.all = {}; assert.throws(() => g.summarizeObservedCustomer(c, identity), /INVALID_CUSTOMER/); });
  const observer = fs.readFileSync(path.join(fixture, 'observer.mjs'), 'utf8');
  test('Observation cannot purchase, transfer or alias', () => { assert.doesNotMatch(observer, /\.purchase\(|\.identify\(|restorePurchases|setAttributes|localStorage|sessionStorage|fetch\(/); assert.match(observer, /purchases\.changeUser\(identity\)/); assert.match(observer, /purchases\.getAppUserId\(\) !== expected/); });
  test('Observation stops on error, caps actions and clears key', () => { assert.match(observer, /\+\+actions > MAX_ACTIONS/); assert.match(observer, /stopped = true;\s+record\(action, safeError/); assert.match(observer, /byId\('key'\)\.value = ''/); });
  console.log(JSON.stringify({ task: 'H07', checks, passed: checks.length, total: checks.length, providerCalled: false }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
