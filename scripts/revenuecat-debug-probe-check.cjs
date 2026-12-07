const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(__dirname, 'fixtures/revenuecat-test-store/probe.ts'), 'utf8');
const exportsObject = {};
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
  { exports: exportsObject, Error });
const api = exportsObject;
let passed = 0;
function test(name, run) { run(); passed += 1; console.log(`PASS ${name}`); }
const key = 'test_syntheticKeyOnly123';
test('isolated package and Test Store key', () => assert.equal(api.validateProbeConfiguration(api.PROBE_PACKAGE, key), key));
test('real app package rejected', () => assert.throws(() => api.validateProbeConfiguration('com.kurdlove.app', key)));
test('real store and private keys rejected', () => { for (const value of ['appl_syntheticKey', 'goog_syntheticKey', 'sk_syntheticKey', '', 'test_bad key', 'test_short']) assert.throws(() => api.validateProbeConfiguration(api.PROBE_PACKAGE, value)); });
const product = (id, packageId, period) => ({ identifier: packageId, product: { identifier: id, productCategory: 'SUBSCRIPTION', subscriptionPeriod: period, price: 9.99, priceString: '$9.99', currencyCode: 'USD' } });
const make = () => ({ all: { default: { identifier: 'default', availablePackages: [product('monthly', '$rc_monthly', 'P1M'), product('yearly', '$rc_annual', 'P1Y')] } } });
test('exact monthly and annual catalog', () => assert.equal(api.validateCatalog(make()).length, 2));
test('missing or extra products rejected', () => { for (const delta of [-1, 1]) { const value = make(); if (delta < 0) value.all.default.availablePackages.pop(); else value.all.default.availablePackages.push(product('gold', '$rc_lifetime', null)); assert.throws(() => api.validateCatalog(value)); } });
test('wrong identity period category or metadata rejected', () => { for (const field of ['identifier', 'subscriptionPeriod', 'productCategory', 'price', 'priceString', 'currencyCode']) { const value = make(); value.all.default.availablePackages[0].product[field] = field === 'price' ? NaN : ''; assert.throws(() => api.validateCatalog(value)); } });
test('inactive customer accepted without entitlement', () => assert.equal(api.summarizeCustomer({ entitlements: { active: {} } }).premium, false));
test('sandbox premium accepted', () => assert.equal(api.summarizeCustomer({ entitlements: { active: { premium: { identifier: 'premium', isActive: true, isSandbox: true } } } }).premium, true));
test('live or unexpected entitlement stops', () => { for (const item of [{ identifier: 'premium', isSandbox: false }, { identifier: 'gold', isSandbox: true }]) assert.throws(() => api.summarizeCustomer({ entitlements: { active: { premium: item } } })); });
test('provider messages never enter diagnostic output', () => assert.equal(api.summarizeError(new Error('credential=secret subscriber=private')), 'SDK_ERROR'));
test('cancel is distinct from failure', () => assert.equal(api.summarizeError({ userCancelled: true }), 'CANCELLED'));
const entry = fs.readFileSync(path.join(__dirname, 'fixtures/revenuecat-test-store/index.tsx'), 'utf8');
test('probe has no backend account or environment access', () => {
  assert.doesNotMatch(entry + source, /supabase|process\.env|fetch\(|forceAllowTestStore|AsyncStorage|SecureStore/);
  assert.match(entry, /h07-sdk-20261019-/);
  assert.match(entry, /actionCount\.current >= MAX_ACTIONS/);
  assert.match(entry, /locked\.current = true/);
  assert.match(entry, /setKey\(''\)/);
});
console.log(JSON.stringify({ taskId: 'H07', passed, runtimeSdkAcceptance: false, networkCalls: 0 }));
