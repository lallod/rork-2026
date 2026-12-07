const assert = require('node:assert/strict');
const fs = require('node:fs');
const { loadSource, evaluate, variableInitializer } = require('./lib/isolated-source-test.cjs');

const filename = 'rork-2026-main/expo/app/premium.tsx';
const { DAILY_DATING_LIMITS_BY_PLAN } = loadSource('rork-2026-main/expo/lib/social/datingLimits.ts');
const { soraniManualTranslations } = loadSource('rork-2026-main/expo/lib/i18n/soraniManual.ts');
const checks = [];
function value(name, globals = {}) {
  const { node, source } = variableInitializer(filename, name);
  return evaluate(`export const value = ${node.getText(source)};`, filename, { globals }).value;
}
function check(name, run) {
  try { run(); checks.push({ name, status: 'PASS' }); }
  catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); }
}
const features = value('FEATURES', { DAILY_DATING_LIMITS_BY_PLAN });
check('Daily Likes displays the existing numeric Free limit and unlimited Premium limit', () => {
  const row = features.find(feature => feature.label === 'Daily Likes');
  assert.equal(row.free, DAILY_DATING_LIMITS_BY_PLAN.free.likes);
  assert.equal(row.premium, DAILY_DATING_LIMITS_BY_PLAN.premium.likes);
  assert.equal(row.free, 10);
  assert.equal(row.premium, null);
});
check('Daily Super Likes displays three for both Free and Premium, not the legacy Gold allowance', () => {
  const row = features.find(feature => feature.label === 'Daily Super Likes');
  assert.ok(row);
  assert.equal(row.free, DAILY_DATING_LIMITS_BY_PLAN.free.superlikes);
  assert.equal(row.premium, DAILY_DATING_LIMITS_BY_PLAN.premium.superlikes);
  assert.equal(row.free, 3);
  assert.equal(row.premium, 3);
  assert.equal(row.gold, 5);
});
check('The Super Likes card explicitly identifies the shared Free benefit', () => {
  const perks = value('PERKS', { Heart: null, Star: null, Zap: null, Eye: null, RotateCcw: null, Shield: null,
    colors: { primary: '', accent: '', warning: '', primaryLight: '' } });
  assert.equal(perks.find(perk => perk.label === 'Super Likes').desc, 'Included with Free and Premium');
});
check('Rewinds are not presented as a Premium-only feature', () => {
  const row = features.find(feature => feature.label === 'Rewinds');
  assert.equal(row.free, true);
  assert.equal(row.premium, true);
});
check('Unavailable paid benefits remain unavailable on every tier', () => {
  const rows = features.filter(feature => feature.unavailable);
  assert.deepEqual(Array.from(rows, row => row.label).sort(), ['Advanced Filters', 'See Who Likes You'].sort());
  for (const row of rows) for (const tier of ['free', 'premium', 'gold']) assert.equal(row[tier], false);
});
check('Read receipts are shared, not a paid entitlement; unlimited swipes is not promised', () => {
  const receipts = features.find(feature => feature.label === 'Read Receipts');
  assert.equal(receipts.free, true);
  assert.equal(receipts.premium, true);
  assert.equal(features.some(feature => feature.label === 'Unlimited Swipes'), false);
});
check('Premium modal marks incoming likes unavailable and Super Likes shared', () => {
  const file = 'rork-2026-main/expo/app/modal.tsx';
  const { node, source } = variableInitializer(file, 'PERKS');
  const perks = evaluate(`export const value = ${node.getText(source)};`, file, { globals: {
    Heart: null, Star: null, Zap: null, Eye: null, Shield: null, Sparkles: null, colors: {},
  } }).value;
  assert.equal(perks.find(perk => perk.label === 'See Who Likes You').unavailable, true);
  assert.equal(perks.find(perk => perk.label === 'Super Likes').shared, true);
  assert.equal(perks.filter(perk => perk.unavailable).length, 1);
  assert.equal(source.text.includes('Get the most out of KurdLove with exclusive features'), false);
});
check('Owner-deferred first-release benefits have no entry or claim in either Premium surface', () => {
  for (const file of ['app/premium.tsx', 'app/modal.tsx']) {
    const source = fs.readFileSync('rork-2026-main/expo/' + file, 'utf8');
    assert.doesNotMatch(source, /Boosts|Incognito|Priority Discovery/);
  }
  const swipe = fs.readFileSync('rork-2026-main/expo/app/(tabs)/swipe/index.tsx', 'utf8');
  assert.doesNotMatch(swipe, /swipe-action-boost|actionBoostStyle|action === "boost"/);
});
check('Unimplemented advanced filters do not have an upgrade action', () => {
  const source = fs.readFileSync('rork-2026-main/expo/app/swipe-filters.tsx', 'utf8');
  assert.equal(source.includes('testID="swipe-filters-upgrade"'), false);
  assert.ok(source.includes('testID="swipe-filters-advanced-unavailable"'));
  assert.equal(source.includes('Education, height, religion, and more'), false);
});
check('Both Super Like limit notices are truthful without an upgrade promise', () => {
  for (const file of ['app/(tabs)/swipe/index.tsx', 'app/user-profile.tsx']) {
    const source = fs.readFileSync('rork-2026-main/expo/' + file, 'utf8');
    assert.ok(source.includes('setActionNotice("Daily Super Like limit reached");'));
    assert.equal(source.includes('Daily Super Like limit reached. Upgrade for more Super Likes.'), false);
  }
});
check('Subscription settings do not describe unavailable features as included', () => {
  const source = fs.readFileSync('rork-2026-main/expo/app/settings-detail.tsx', 'utf8');
  assert.equal(source.includes('Profile boosts, premium visibility controls, advanced filters, and priority discovery are grouped here.'), false);
  assert.ok(source.includes('See the Premium screen for current benefits and availability.'));
});
check('All new benefit copy has a Sorani translation', () => {
  for (const key of ['Daily Super Likes', 'Unlimited', 'Included with Free and Premium',
    'Features marked as unavailable are not included in any plan.', 'Compare plans and current availability.',
    'See the Premium screen for current benefits and availability.']) {
    assert.match(soraniManualTranslations[key] || '', /[\u0600-\u06ff]/u);
    assert.notEqual(soraniManualTranslations[key], key);
  }
});
console.log(JSON.stringify({ checks, passed: checks.filter(check => check.status === 'PASS').length,
  total: checks.length, backendAccess: false, nativeStoreAcceptance: false }, null, 2));
if (checks.some(check => check.status === 'FAIL')) process.exitCode = 1;
