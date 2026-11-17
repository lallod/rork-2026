const assert = require('node:assert/strict');
const fs = require('node:fs');
const { evaluate, loadSource, ts } = require('./lib/isolated-source-test.cjs');
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function fixture(platform = 'ios') {
  let handler, resolve, reject, removed = 0;
  const pending = new Promise((res, rej) => { resolve = res; reject = rej; });
  const media = { matches: true, addEventListener(type, listener) { assert.equal(type, 'change'); handler = listener; }, removeEventListener(type, listener) { assert.equal(handler, listener); removed++; } };
  const api = loadSource('rork-2026-main/expo/lib/ui/reducedMotion.ts', {
    imports: { 'react-native': { Platform: { OS: platform }, AccessibilityInfo: {
      addEventListener(type, listener) { assert.equal(type, 'reduceMotionChanged'); handler = listener; return { remove() { removed++; } }; },
      isReduceMotionEnabled: () => pending,
    } } },
    globals: platform === 'web' ? { window: { matchMedia: query => { assert.equal(query, '(prefers-reduced-motion: reduce)'); return media; } } } : {},
  });
  const values = [];
  const stop = api.subscribeReducedMotion(value => values.push(value));
  return { api, values, stop, media, resolve, reject, emit: value => handler(value), removed: () => removed,
    settle: () => new Promise(resolve => setImmediate(resolve)) };
}
const motionEffects = [
  ['components/StoryCircle.tsx', 'pulseAnim', { hasUnseenStory: true }, { pulseAnim: 1 }],
  ['components/SkeletonLoader.tsx', 'opacity', {}, { opacity: 0.5 }],
  ['components/MatchOverlay.tsx', 'fadeAnim', { visible: true }, { heartScale: 1, avatar1Anim: 0, avatar2Anim: 0, fadeAnim: 1 }],
  ['components/NotificationItem.tsx', 'fadeAnim', {}, { fadeAnim: 1, slideAnim: 0 }],
  ['components/ConversationItem.tsx', 'fadeAnim', {}, { fadeAnim: 1, slideAnim: 0 }],
  ['components/PostCard.tsx', 'entranceAnim', {}, { entranceAnim: 1, entranceSlide: 0 }],
  ['app/welcome.tsx', 'introAnim', {}, { introAnim: 1, detailsAnim: 1 }],
  ['app/premium.tsx', 'glowAnim', {}, { glowAnim: 0 }],
  ['app/onboarding-profile.tsx', 'stepTransition', {}, { stepTransition: 1 }],
  ['app/(tabs)/messages/chat.tsx', 'dot1', {}, { dot1: 0, dot2: 0, dot3: 0 }],
  ['app/(tabs)/profile/index.tsx', 'headerFade', {}, { headerFade: 1, contentSlide: 0 }],
  ['app/user-profile.tsx', 'fadeIn', {}, { fadeIn: 1, slideUp: 0 }],
  ['app/user-profile.tsx', 'actionBarSlide', { isFromSwipe: true }, { actionBarSlide: 0 }],
  ['app/user-profile.tsx', 'actionBarSlide', { isFromSwipe: false }, { actionBarSlide: 100 }],
  ['app/modal.tsx', 'crownScale', { IS_WEB: false, perkAnims: [{ setValue: value => assert.equal(value, 1) }] }, { crownScale: 1, fadeAnim: 1, slideAnim: 0 }],
];
async function main() {
  for (const platform of ['ios', 'android']) {
    await test(`${platform} starts conservatively and resolves preference`, async () => {
      const f = fixture(platform); assert.equal(f.api.initialReducedMotion(), true); f.resolve(false); await f.settle(); assert.deepEqual(f.values, [false]); f.stop(); assert.equal(f.removed(), 1);
    });
    await test(`${platform} later event wins over stale initial read`, async () => {
      const f = fixture(platform); f.emit(true); f.resolve(false); await f.settle(); assert.deepEqual(f.values, [true]); f.stop();
    });
    await test(`${platform} cleanup rejects late events and initial read`, async () => {
      const f = fixture(platform); f.stop(); f.emit(false); f.resolve(false); await f.settle(); assert.deepEqual(f.values, []);
    });
    await test(`${platform} failed preference read retains conservative state`, async () => {
      const f = fixture(platform); f.reject(Error('Unavailable')); await f.settle(); assert.deepEqual(f.values, []); f.stop();
    });
  }
  await test('Web preference follows media query and unsubscribes', async () => {
    const f = fixture('web'); assert.equal(f.api.initialReducedMotion(), true); assert.deepEqual(f.values, [true]);
    f.media.matches = false; f.emit(); assert.deepEqual(f.values, [true, false]); assert.equal(f.api.initialReducedMotion(), false);
    f.stop(); f.media.matches = true; f.emit(); assert.deepEqual(f.values, [true, false]); assert.equal(f.removed(), 1);
  });
  for (const [relative, animationValue, extra, expected] of motionEffects) await test(`Reduced motion keeps ${relative} ${animationValue} visible and static`, () => {
    const file = `rork-2026-main/expo/${relative}`;
    const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const matches = [];
    function visit(node) {
      if (ts.isCallExpression(node) && node.expression.getText(source) === 'useEffect' && node.arguments[0]?.getText(source).includes('Animated.')
        && new RegExp(`\\b${animationValue}\\b`).test(node.arguments[0].getText(source))) matches.push(node.arguments[0]);
      ts.forEachChild(node, visit);
    }
    visit(source); assert.equal(matches.length, 1);
    const changed = {};
    const globals = { reducedMotion: true, Platform: { OS: 'ios' }, ...extra,
      Animated: new Proxy({}, { get() { throw Error('Decorative animation started with reduced motion enabled'); } }),
    };
    for (const key of Object.keys(expected)) globals[key] = { setValue: value => { changed[key] = value; } };
    evaluate('module.exports = ' + matches[0].getText(source), file, { globals })();
    assert.deepEqual(changed, expected);
  });
  const root = fs.readFileSync('rork-2026-main/expo/app/_layout.tsx', 'utf8');
  assert.match(root, /<MotionPreferenceProvider>/); assert.match(root, /animation: reducedMotion \? "none" : "default"/);
  for (const result of results) console.log(`${result.status} ${result.name}${result.detail ? '\n' + result.detail : ''}`);
  console.log(JSON.stringify({ passed: results.filter(row => row.status === 'PASS').length, failed: results.filter(row => row.status === 'FAIL').length }));
  if (results.some(row => row.status === 'FAIL')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
