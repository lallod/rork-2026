const assert = require('node:assert/strict');
const { test } = require('node:test');
const { evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const { fixture: reportFixture, expression: reportExpression } = require('./report-draft-safety-check.cjs');

const file = 'rork-2026-main/expo/app/story-viewer.tsx';
const { node: pauseNode, source } = variableInitializer(file, 'shouldPauseProgress');
const base = {
  isHoldingStory: false,
  hasMissingStory: false, translationPausedStoryId: null, currentStory: { id: 'story-a' },
  replyForeground: { active: true }, isReplyFocused: true, isWaitingForRequestedStory: false,
  isReplyInputFocused: false, replyText: '', hasReplyRecipient: true, isReplyReady: true,
  isSendingReply: false, storyLikeQuery: { isError: false, isFetching: false }, isLiking: false,
};
function paused(overrides = {}) {
  return evaluate('module.exports = ' + pauseNode.getText(source), 'story-pause.ts', {
    globals: { ...base, ...overrides },
  });
}
function findOne(predicate) {
  const matches = [];
  function visit(node) { if (predicate(node)) matches.push(node); ts.forEachChild(node, visit); }
  visit(source);
  assert.equal(matches.length, 1);
  return matches[0];
}

test('Covering the story with a report screen pauses autoplay while the app stays active', () => {
  assert.equal(paused({ isReplyFocused: false }), true);
  assert.equal(paused(), false);
});
for (const [name, patch] of Object.entries({
  heldTouch: { isHoldingStory: true },
  background: { replyForeground: { active: false } }, missing: { hasMissingStory: true },
  loading: { isWaitingForRequestedStory: true }, translation: { translationPausedStoryId: 'story-a' },
  keyboard: { isReplyInputFocused: true }, draft: { replyText: 'Unsent reply' },
  recovery: { isReplyReady: false }, sending: { isSendingReply: true },
  likeError: { storyLikeQuery: { isError: true, isFetching: false } },
  likeFetch: { storyLikeQuery: { isError: false, isFetching: true } }, liking: { isLiking: true },
})) test(`Existing pause condition remains effective: ${name}`, () => assert.equal(paused(patch), true));

test('Reporting stops the animation before navigation and preserves the exact selected target', () => {
  const button = findOne(node => ts.isJsxOpeningElement(node) && node.attributes.properties.some(
    prop => ts.isJsxAttribute(prop) && prop.name.getText(source) === 'testID'
      && prop.initializer && ts.isStringLiteral(prop.initializer) && prop.initializer.text === 'story-report-button'));
  const press = button.attributes.properties.find(prop => ts.isJsxAttribute(prop) && prop.name.getText(source) === 'onPress');
  for (const id of ['member-story-a', 'ai:synthetic-story-b']) {
    const effects = [];
    const handler = evaluate('module.exports = ' + press.initializer.expression.getText(source), 'story-report.ts', {
      globals: { currentStory: { id }, animRef: { current: { stop: () => effects.push('stop') } },
        router: { push: route => effects.push(JSON.parse(JSON.stringify(route))) } },
    });
    handler();
    assert.deepEqual(effects, ['stop', { pathname: '/report', params: { targetType: 'story', targetId: id } }]);
  }
});

test('Blur stops an existing animation; returning to the story restarts only when unpaused', () => {
  const effect = findOne(node => ts.isCallExpression(node) && node.expression.getText(source) === 'useEffect'
    && node.arguments[0]?.getText(source).includes('if (!shouldPauseProgress)'));
  for (const focused of [true, false]) {
    const effects = [];
    const run = evaluate('module.exports = ' + effect.arguments[0].getText(source), 'story-progress-effect.ts', {
      globals: { shouldPauseProgress: paused({ isReplyFocused: focused }),
        currentStory: { id: 'story-a' }, progressStoryId: { current: 'story-a' },
        progressAnim: { stopAnimation: callback => callback(0.4), setValue() {} },
        animRef: { current: { stop: () => effects.push('stop') } }, startProgress: () => effects.push('start') },
    });
    const cleanup = run();
    assert.deepEqual(effects, focused ? ['stop', 'start'] : ['stop']);
    cleanup();
    assert.equal(effects.at(-1), 'stop');
  }
});

for (const synthetic of [false, true]) {
  const id = synthetic ? 'ai:story-b' : 'story-b';
  test(`${synthetic ? 'AI' : 'Member'} story lookup preserves owner and target kind`, () => {
    const context = { targetType: 'story', liveStoryQuery: { data: { id, userId: 'member-b', isSynthetic: synthetic } } };
    assert.equal(reportExpression('liveTargetExists', context), true);
    assert.equal(reportExpression('liveTargetOwnerId', context), 'member-b');
    assert.equal(reportExpression('liveTargetIsSynthetic', context), synthetic);
    assert.equal(reportExpression('liveTargetExists', { ...context, liveStoryQuery: { data: null } }), false);
  });
  test(`${synthetic ? 'AI' : 'Member'} story submission keeps exact target and submits once`, async () => {
    const f = reportFixture();
    Object.assign(f.globals, { targetType: 'story', targetId: id, liveTargetIsSynthetic: synthetic, evidenceImageUris: [] });
    await f.run('handleSubmit'); await f.run('handleSubmit');
    const payloads = f.effects.filter(effect => effect[0] === 'payload');
    assert.equal(payloads.length, 1);
    assert.equal(payloads[0][1].entityType, 'story');
    assert.equal(payloads[0][1].entityId, id);
    assert.equal(payloads[0][1].isSyntheticTarget, synthetic);
    assert.equal(payloads[0][2], 'owner-a');
  });
}

for (const [name, patch] of Object.entries({ ownStory: { isOwnLiveTarget: true },
  missingStory: { hasValidTarget: false, liveTargetExists: false }, missingReason: { reason: null },
})) test(`Story reporting rejects ${name} before any upload or submission`, async () => {
  const f = reportFixture(); Object.assign(f.globals, { targetType: 'story', targetId: 'story-b', ...patch });
  await f.run('handleSubmit'); assert.deepEqual(f.calls, []);
});

test('The form disables submission while the report target is loading', () => {
  assert.equal(reportExpression('submitDisabled', {
    isFormLocked: false, isPickingEvidence: false, isCheckingTarget: true,
  }), true);
  assert.equal(reportExpression('submitLabel', { isCheckingTarget: true }), 'Checking content...');
});

test('A story-report callback from a departed account cannot submit', async () => {
  const f = reportFixture(); Object.assign(f.globals, { targetType: 'story', targetId: 'story-b' });
  f.stale(); await f.run('handleSubmit'); assert.deepEqual(f.calls, []);
});
