const assert = require('node:assert/strict');
const fs = require('node:fs');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const results = [];
function fixture({ platform = 'android', reduced = false, deferred = false } = {}) {
  const listeners = new Map(), frames = new Map(), cleanup = [], scrolls = [], measures = [], insets = [];
  let sequence = 0, keyboard;
  const api = loadSource('rork-2026-main/expo/lib/ui/useCommentComposerScroll.ts', {
    imports: {
      react: { useCallback: fn => fn, useRef: current => ({ current }), useEffect: fn => cleanup.push(fn()), useState: initial => [initial, value => insets.push(value)] },
      'react-native': { Platform: { OS: platform }, Keyboard: {
        metrics: () => keyboard,
        addListener: (event, fn) => { listeners.set(event, fn); return { remove: () => listeners.delete(event) }; },
      } },
      '@/contexts/MotionPreferenceContext': { useReducedMotion: () => reduced },
    },
    globals: {
      requestAnimationFrame: fn => { frames.set(++sequence, fn); return sequence; },
      cancelAnimationFrame: id => frames.delete(id),
    },
  }).useCommentComposerScroll((offset, animated) => scrolls.push({ offset, animated }));
  const input = (y = 700, height = 44) => ({
    focused: true, isFocused() { return this.focused; },
    measureInWindow(fn) { if (deferred) measures.push(() => fn(20, y, 200, height)); else fn(20, y, 200, height); },
  });
  return { api, input, listeners, frames, scrolls, measures, insets,
    keyboard: value => { keyboard = value; },
    event: name => listeners.get(name)?.(),
    flush: () => { const pending = [...frames.values()]; frames.clear(); pending.forEach(fn => fn()); },
    dispose: () => cleanup.forEach(fn => fn?.()),
  };
}
function test(name, run) {
  try { run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
test('Android waits for keyboard then lifts the focused field above it', () => {
  const f = fixture(); f.api.onComposerFocus(f.input()); f.flush(); assert.equal(f.scrolls.length, 0);
  f.api.onScroll({ nativeEvent: { contentOffset: { y: 120 } } });
  f.keyboard({ screenY: 600 }); f.event('keyboardDidShow'); f.flush();
  assert.deepEqual(f.scrolls, [{ offset: 280, animated: true }]);
});
test('Already-visible field does not jump', () => {
  const f = fixture(); f.keyboard({ screenY: 600 }); f.api.onComposerFocus(f.input(400)); f.flush();
  assert.equal(f.scrolls.length, 0);
});
test('Focus with an already-open keyboard is revealed', () => {
  const f = fixture(); f.keyboard({ screenY: 600 }); f.api.onComposerFocus(f.input()); f.flush();
  assert.equal(f.scrolls[0].offset, 160);
});
test('Repeated focus/content size events coalesce to one pending frame', () => {
  const f = fixture(); f.keyboard({ screenY: 600 }); const input = f.input();
  f.api.onComposerFocus(input); f.api.onComposerFocus(input); assert.equal(f.frames.size, 1); f.flush();
  assert.equal(f.scrolls.length, 1);
});
test('Focus lost before keyboard event never scrolls another screen', () => {
  const f = fixture(); const input = f.input(); f.api.onComposerFocus(input); input.focused = false;
  f.keyboard({ screenY: 600 }); f.event('keyboardDidShow'); f.flush(); assert.equal(f.scrolls.length, 0);
});
test('Late measurement after blur is ignored', () => {
  const f = fixture({ deferred: true }); const input = f.input(); f.keyboard({ screenY: 600 });
  f.api.onComposerFocus(input); f.flush(); input.focused = false; f.measures.shift()(); assert.equal(f.scrolls.length, 0);
});
test('Late measurement from the previous field is ignored', () => {
  const f = fixture({ deferred: true }); f.keyboard({ screenY: 600 });
  f.api.onComposerFocus(f.input()); f.flush(); f.api.onComposerFocus(f.input());
  f.measures.shift()(); assert.equal(f.scrolls.length, 0);
});
test('Keyboard dismissed before measurement cannot trigger a jump', () => {
  const f = fixture({ deferred: true }); f.keyboard({ screenY: 600 });
  f.api.onComposerFocus(f.input()); f.flush(); f.keyboard(undefined); f.measures.shift()(); assert.equal(f.scrolls.length, 0);
});
test('Unmount removes listeners and scheduled work', () => {
  const f = fixture(); f.api.onComposerFocus(f.input()); f.dispose();
  assert.equal(f.listeners.size, 0); assert.equal(f.frames.size, 0);
});
test('Late native measurement after unmount is ignored', () => {
  const f = fixture({ deferred: true }); f.keyboard({ screenY: 600 });
  f.api.onComposerFocus(f.input()); f.flush(); f.dispose(); f.measures.shift()(); assert.equal(f.scrolls.length, 0);
});
test('Reduced motion disables animated scrolling', () => {
  const f = fixture({ reduced: true }); f.keyboard({ screenY: 600 }); f.api.onComposerFocus(f.input()); f.flush();
  assert.equal(f.scrolls[0].animated, false);
});
test('iOS keyboard frame changes remeasure, Android listens to show and hide', () => {
  const f = fixture({ platform: 'ios' }); assert(f.listeners.has('keyboardDidChangeFrame'));
  f.api.onComposerFocus(f.input()); f.keyboard({ screenY: 500 }); f.event('keyboardDidChangeFrame'); f.flush();
  assert.equal(f.scrolls[0].offset, 260); assert.equal(fixture().listeners.size, 2);
});

test('Android reserves scrollable space for a composer at the end of the content', () => {
  const f = fixture(); f.keyboard({ screenY: 600, height: 300 }); f.api.onComposerFocus(f.input());
  assert.deepEqual(f.insets, [300]); f.flush();
  f.api.onContentSizeChange(); f.flush(); assert.equal(f.scrolls.length, 2);
});

test('Hiding the keyboard removes its temporary space and cancels scheduled scrolling', () => {
  const f = fixture(); f.keyboard({ screenY: 600, height: 300 }); f.api.onComposerFocus(f.input());
  f.keyboard(undefined); f.event('keyboardDidHide'); f.flush();
  assert.deepEqual(f.insets, [300, 0]); assert.equal(f.scrolls.length, 0);
});

test('iOS retains automatic insets without adding Android padding', () => {
  const f = fixture({ platform: 'ios' }); f.keyboard({ screenY: 600, height: 300 });
  f.api.onComposerFocus(f.input()); f.flush(); assert.equal(f.insets.length, 0);
});

test('An unrelated keyboard does not add composer padding', () => {
  const f = fixture(); f.keyboard({ screenY: 600, height: 300 }); f.event('keyboardDidShow'); f.flush();
  assert.equal(f.insets.length, 0); assert.equal(f.scrolls.length, 0);
});

test('Invalid keyboard heights cannot add padding', () => {
  const f = fixture(); f.keyboard({ screenY: 600, height: NaN }); f.api.onComposerFocus(f.input()); f.flush();
  assert.equal(f.insets.length, 0);
});
test('Web retains browser focus behavior without native listeners', () => {
  const f = fixture({ platform: 'web' }); f.keyboard({ screenY: 600 }); f.api.onComposerFocus(f.input()); f.flush();
  assert.equal(f.listeners.size, 0); assert.equal(f.scrolls.length, 0);
});
test('Non-finite native geometry is ignored', () => {
  const f = fixture(); f.keyboard({ screenY: 600 }); f.api.onComposerFocus(f.input(NaN)); f.flush();
  assert.equal(f.scrolls.length, 0);
});
test('Both post surfaces and the localized input forward composer focus', () => {
  for (const file of ['app/(tabs)/(feed)/index.tsx', 'app/post-detail.tsx']) {
    const source = fs.readFileSync(`rork-2026-main/expo/${file}`, 'utf8');
    assert(source.includes('useCommentComposerScroll(scrollToComposer)'));
    assert(source.includes('onComposerFocus={onComposerFocus}'));
    assert(source.includes('onScroll={onComposerScroll}'));
    assert(source.includes('onContentSizeChange={onComposerContentSizeChange}'));
    assert(/paddingBottom: \d+ \+ keyboardInset/.test(source));
  }
  const card = fs.readFileSync('rork-2026-main/expo/components/PostCard.tsx', 'utf8');
  const thread = fs.readFileSync('rork-2026-main/expo/components/CommentsSheet.tsx', 'utf8');
  assert(card.includes('onComposerFocus={onComposerFocus}'));
  assert(thread.includes('onFocus={() => onComposerFocus?.(inputRef.current)}'));
  assert(thread.includes('onContentSizeChange={() => onComposerFocus?.(inputRef.current)}'));
});
console.log(JSON.stringify({ status: results.every(x => x.status === 'PASS') ? 'PASS' : 'FAIL', tests: results.length, results }, null, 2));
if (results.some(x => x.status !== 'PASS')) process.exitCode = 1;
