const assert = require('node:assert/strict');
const fs = require('node:fs');
const { evaluate, ts } = require('./lib/isolated-source-test.cjs');
const file = 'rork-2026-main/expo/app/story-viewer.tsx';
const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const callbacks = new Map(); let progressEffect;
function visit(node) {
  if (ts.isVariableDeclaration(node) && node.initializer && ts.isCallExpression(node.initializer)
    && node.initializer.expression.getText(source) === 'useCallback') {
    callbacks.set(node.name.getText(source), node.initializer.arguments[0].getText(source));
  }
  if (ts.isCallExpression(node) && node.expression.getText(source) === 'useEffect'
    && node.arguments[0]?.getText(source).includes('progressAnim.stopAnimation')) progressEffect = node.arguments[0].getText(source);
  ts.forEachChild(node, visit);
}
visit(source); assert(progressEffect, 'Progress must preserve its position across a held touch');
const events = [], state = { held: false }, heldStoryPress = { current: false }, progressStoryId = { current: undefined };
let value = 0, running = null, deferredStop;
const progressAnim = { setValue(next) { value = next; }, stopAnimation(callback) { if (deferredStop) deferredStop.push(callback); else callback(value); } };
const animRef = { current: null };
const globals = { progressAnim, animRef, heldStoryPress, progressStoryId, STORY_DURATION: 5000,
  setIsHoldingStory: next => { state.held = next; }, goNext: () => events.push('next'), goPrev: () => events.push('previous'),
  Animated: { timing(_value, options) {
    const animation = { options, active: false, start(callback) { this.callback = callback; this.active = true; running = this; },
      stop() { if (this.active) { this.active = false; this.callback({ finished: false }); } } };
    return animation;
  } },
};
const handlers = evaluate([...['startProgress', 'handleStoryPressIn', 'handleStoryPressOut', 'handleStoryLongPress', 'handleTap']
  .map(name => { assert(callbacks.has(name), name); return `exports.${name} = ${callbacks.get(name)};`; })].join('\n'), file, { globals });
function effect(storyId, blocked = false) {
  return evaluate('exports.run = ' + progressEffect, file, { globals: { ...globals, startProgress: handlers.startProgress,
    currentStory: { id: storyId }, shouldPauseProgress: state.held || blocked } }).run();
}
let cleanup = effect('first'); assert.equal(running.options.duration, 5000);
value = 0.4; handlers.handleStoryPressIn(); assert.equal(running.active, false, 'Touch down stops immediately');
cleanup(); cleanup = effect('first'); assert.equal(running.active, false, 'Hold cannot restart timer');
handlers.handleStoryLongPress(); handlers.handleStoryPressOut(); handlers.handleTap('right');
assert.deepEqual(events, [], 'Long hold release must not navigate');
cleanup(); cleanup = effect('first'); assert.equal(value, 0.4); assert.equal(running.options.duration, 3000);
cleanup(); cleanup = effect('first', true); assert.equal(running.active, false, 'Existing focus/reply/error pause remains effective');
cleanup(); cleanup = effect('second', true); assert.equal(value, 0, 'New story resets even while paused');
cleanup(); cleanup = effect('second'); assert.equal(running.options.duration, 5000);
handlers.handleStoryPressIn(); handlers.handleStoryPressOut(); handlers.handleTap('left'); assert.deepEqual(events, ['previous']);
handlers.handleStoryPressIn(); handlers.handleStoryPressOut(); handlers.handleTap('right'); assert.deepEqual(events, ['previous', 'next']);
cleanup(); deferredStop = []; const cancelledCleanup = effect('third'); cancelledCleanup();
const oldRunning = running; deferredStop[0](0.7); assert.equal(running, oldRunning, 'Disposed effect cannot restart late animation');
assert.equal(running.active, false);
deferredStop = null; cleanup = effect('third'); running.active = false; running.callback({ finished: true });
assert.deepEqual(events, ['previous', 'next', 'next']); cleanup();
console.log('PASS: actual story callbacks/effect pause immediately, consume holds, resume remaining time, reset identity, retain other pause gates, cancel late work, and preserve short taps/auto progression.');
