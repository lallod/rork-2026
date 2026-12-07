const assert = require('node:assert/strict');
const { evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const file = 'rork-2026-main/expo/app/(tabs)/messages/chat.tsx';
const results = [];
function expression(name, globals) {
  const { node, source } = variableInitializer(file, name);
  const compiled = ts.transpileModule('module.exports = ' + node.getText(source), {
    fileName: file, compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 },
  });
  return evaluate(compiled.outputText, file, { globals: { useCallback: fn => fn, ...globals } });
}
function test(name, run) {
  try { run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
const savedError = 'Saved messages could not be read. Nothing was deleted.';
for (const live of [false, true]) for (const history of [false, true]) for (const recovery of [false, true]) {
  test(`Read feedback preserves independent errors: ${live}/${history}/${recovery}`, () => {
    assert.equal(expression('mergeLocalReadErrors', { isLiveMode: live, historyQuery: { isError: history }, localRecoveryQuery: { isError: recovery } }), !live && history && recovery);
  });
}
for (const merge of [false, true]) {
  test(`Unified retry is read-only and reloads the covered sources: ${merge}`, () => {
    const calls = [];
    expression('retryHistoryRead', { mergeLocalReadErrors: merge,
      historyQuery: { refetch: () => calls.push('history') }, localRecoveryQuery: { refetch: () => calls.push('recovery') } })();
    assert.deepEqual(calls, merge ? ['history', 'recovery'] : ['history']);
  });
}
const base = { chatNoticeTone: 'error', chatNotice: savedError, isLiveMode: false,
  historyQuery: { isError: true }, localRecoveryQuery: { isError: true }, historyReadErrorText: savedError, composerDraft: { error: null } };
for (const [patch, expected] of [[{}, true], [{ historyQuery: { isError: false } }, true],
  [{ localRecoveryQuery: { isError: false } }, true], [{ historyQuery: { isError: false }, localRecoveryQuery: { isError: false } }, false],
  [{ chatNoticeTone: 'success' }, false], [{ chatNoticeTone: 'info' }, false], [{ chatNotice: null }, false],
  [{ chatNotice: 'Different failure' }, false], [{ chatNotice: 'Draft failure', composerDraft: { error: 'Draft failure' } }, true],
  [{ isLiveMode: true, historyReadErrorText: 'Could not load messages. Try again.' }, false]]) {
  test(`Only repeated error notices are suppressed: ${JSON.stringify(patch)}`, () => assert.equal(expression('repeatedChatNotice', { ...base, ...patch }), expected));
}
for (const [live, error, expected] of [[false, null, savedError], [true, 'Offline', 'Could not load messages. Try again.'],
  [true, 'This chat needs a server update to load its full history.', 'This chat needs a server update to load its full history.']]) {
  test(`History feedback retains server-update guidance: ${live}/${error}`, () => assert.equal(expression('historyReadErrorText', {
    isLiveMode: live, liveMessagesQuery: { error: error ? { message: error } : null },
  }), expected));
}
for (const [width, fontScale, expected] of [[320, 1, true], [360, 1, true], [390, 1, true], [430, 1, true],
  [479, 1, true], [480, 1, false], [768, 1, false], [768, 1.5, true]]) {
  test(`Tools never compete with narrow or enlarged input: ${width}/${fontScale}`, () => assert.equal(expression('useNarrowComposer', { windowWidth: width, windowHeight: 844, fontScale }), expected));
}
test('Landscape uses compact tools too', () => assert.equal(expression('useNarrowComposer', { windowWidth: 568, windowHeight: 320, fontScale: 1 }), true));
test('Compact composer preserves touch targets and room for one text line', () => {
  const styles = expression('styles', { StyleSheet: { create: value => value, hairlineWidth: 1 }, Platform: { OS: 'web' } });
  assert.equal(styles.textInput.minHeight, 48);
  assert.equal(styles.textInputCompact.maxHeight, 48);
  assert.ok(styles.textInputCompact.maxHeight - styles.textInputCompact.paddingTop - styles.textInputCompact.paddingBottom >= 32);
  for (const key of ['sendButton', 'micButton', 'composerIcon']) {
    assert.ok(styles[key].width >= 48 && styles[key].height >= 48);
  }
});
for (const windowHeight of [320, 499, 500, 844]) {
  for (const [inputText, count, isBlocked, canUseQuickReplySuggestions] of [
    ['', 2, false, true], ['   ', 2, false, true], ['Draft', 2, false, true],
    ['', 0, false, true], ['', 2, true, true], ['', 2, false, false],
  ]) {
    test(`Optional replies preserve conversation space: ${windowHeight}/${inputText}/${count}/${isBlocked}/${canUseQuickReplySuggestions}`, () => {
      const actual = expression('showQuickReplySuggestions', { windowHeight, inputText, messages: Array(count), isBlocked, canUseQuickReplySuggestions });
      assert.equal(actual, windowHeight >= 500 && inputText.trim() === '' && count > 0 && !isBlocked && canUseQuickReplySuggestions);
    });
  }
}
for (const isLiveMode of [false, true]) {
  test(`Owner-deferred gifts are absent from the actual composer: ${isLiveMode}`, () => {
    const tree = expression('composerTools', {
      React: { createElement: (type, props, ...children) => ({ type, props, children }) },
      View: 'View', TouchableOpacity: 'TouchableOpacity', ImagePlus: 'ImagePlus',
      styles: {}, colors: {}, isRTL: false, isBlocked: false, isImageUploading: false,
      localEventShareBlocked: false, useNarrowComposer: false, smileButton: null, isLiveMode,
    });
    const buttons = [];
    const visit = node => { if (!node || typeof node !== 'object') return;
      if (node.props?.testID) buttons.push(node.props.testID);
      node.children?.forEach(visit); };
    visit(tree);
    assert.equal(buttons.includes('chat-insert-gift'), false);
    assert.ok(buttons.includes('chat-attach-image'));
  });
}
for (const tone of [undefined, 'error', 'success', 'info']) {
  test(`Notice severity and expiry: ${tone ?? 'default'}`, () => {
    const ref = { current: 10 }, messages = [], tones = [], cancelled = [], timers = [];
    const show = expression('showChatNotice', { chatNoticeTimeoutRef: ref,
      clearTimeout: id => cancelled.push(id), setTimeout: fn => { timers.push(fn); return 11; },
      setChatNotice: message => messages.push(message), setChatNoticeTone: value => tones.push(value) });
    show('Result', tone);
    assert.deepEqual(cancelled, [10]); assert.deepEqual(messages, ['Result']); assert.deepEqual(tones, [tone ?? 'error']);
    const expires = tone === 'success' || tone === 'info';
    assert.equal(timers.length, expires ? 1 : 0); assert.equal(ref.current, expires ? 11 : null);
    if (expires) { timers[0](); assert.equal(messages.at(-1), null); assert.equal(ref.current, null); }
  });
}
for (const type of ['voice', 'video']) {
  for (const draft of ['', 'Retained draft', `Can we start a ${type} call?`]) {
    test(`Call invitation only prepares a draft, preserving existing text: ${type}/${draft}`, () => {
      const calls = []; let text = draft;
      expression('addCallRequestToComposer', {
        activeCall: type, hasResolvedRecipient: true, isBlocked: false, isSendingMessage: false,
        setInputText: update => { text = update(text); calls.push('draft'); },
        setActiveCall: value => calls.push(['overlay', value]), showChatNotice: (...args) => calls.push(['notice', ...args]),
      })();
      const request = `Can we start a ${type} call?`;
      assert.equal(text, !draft || draft === request ? request : `${draft}\n${request}`);
      assert.deepEqual(calls, ['draft', ['overlay', null], ['notice', `${type === 'video' ? 'Video' : 'Voice'} call request added to composer`, 'info']]);
    });
  }
  for (const patch of [{ hasResolvedRecipient: false }, { isBlocked: true }, { isSendingMessage: true }, { activeCall: null }]) {
    test(`Call invitation cannot modify a draft when unavailable: ${type}/${JSON.stringify(patch)}`, () => {
      const calls = [];
      expression('addCallRequestToComposer', {
        activeCall: type, hasResolvedRecipient: true, isBlocked: false, isSendingMessage: false, ...patch,
        setInputText: () => calls.push('draft'), setActiveCall: () => calls.push('overlay'), showChatNotice: () => {},
      })();
      assert.deepEqual(calls, []);
    });
  }
  for (const patch of [{}, { hasResolvedRecipient: false }, { isBlocked: true }, { isSyntheticConversation: true }]) {
    test(`Opening a call invitation has no transport or media action: ${type}/${JSON.stringify(patch)}`, () => {
      const calls = [];
      expression('startCall', { hasResolvedRecipient: true, isBlocked: false, isSyntheticConversation: false, ...patch,
        setActiveCall: value => calls.push(value), showChatNotice: () => {} })(type);
      assert.deepEqual(calls, Object.keys(patch).length ? [] : [type]);
    });
  }
}
test('Cancelling a call invitation only closes its overlay', () => {
  const calls = []; expression('endCall', { setActiveCall: value => calls.push(value) })();
  assert.deepEqual(calls, [null]);
});
console.log(JSON.stringify({ total: results.length, passed: results.filter(row => row.status === 'PASS').length, results }, null, 2));
if (results.some(row => row.status === 'FAIL')) process.exitCode = 1;
