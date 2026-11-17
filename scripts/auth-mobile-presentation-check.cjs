const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const file = 'rork-2026-main/expo/app/auth.tsx';
const text = fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function initializer(name, globals, relative = file) {
  const { node, source: parsed } = variableInitializer(relative, name);
  return evaluate('module.exports = ' + node.getText(parsed), relative, { globals });
}
function effectContaining(name, globals) {
  const matches = [];
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText(source) === 'useEffect'
      && node.arguments[0]?.getText(source).includes(name)) matches.push(node.arguments[0]);
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.equal(matches.length, 1);
  return evaluate('module.exports = ' + matches[0].getText(source), file, { globals });
}
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
function draftHarness(overrides = {}) {
  const calls = [], timers = [];
  const globals = {
    hasRestoredDraft: true, isBusy: false, isRecovering: false, draftStorageAvailable: { current: true }, routeMode: null,
    draftEdited: { current: true }, draftScreenMounted: { current: true }, initialDraftRoute: { current: null },
    CURRENT_LEGAL_POLICY_VERSION: '2026-08-02', mode: 'register', displayName: 'Fixture', gender: 'female',
    birthDate: '1995-01-01', email: 'fixture@example.invalid', hasAcceptedLegal: false, hasAcceptedSensitiveData: false,
    pendingEmailConfirmation: false, pendingEmailAddress: '',
    loadAuthRegistrationDraft: async () => null, saveAuthRegistrationDraft: async draft => calls.push(['save', draft]),
    setTimeout: callback => { timers.push(callback); return timers.length; }, clearTimeout: () => calls.push(['cancel']),
    ...Object.fromEntries(['DraftWarning', 'HasLegacyDraft', 'HasRestoredDraft', 'Mode', 'RegisterStep', 'DisplayName', 'Gender', 'BirthDate', 'Email', 'HasAcceptedLegal', 'HasAcceptedSensitiveData', 'PendingEmailConfirmation', 'PendingEmailAddress']
      .map(name => ['set' + name, value => calls.push([name, value])])), ...overrides,
  };
  globals.draftSession = overrides.draftSession ?? {
    load: async () => ({ draft: await globals.loadAuthRegistrationDraft(), hasLegacyDraft: false }),
    save: globals.saveAuthRegistrationDraft,
  };
  return { calls, timers, globals, load: () => effectContaining('draftSession.load', globals)(), save: () => effectContaining('draftSession.save', globals)() };
}
async function main() {
  await test('Unknown errors are not presented as successful status', () => {
    const known = initializer('AUTH_NON_ERROR_STATUSES', { Set });
    for (const status of ['Registration is temporarily unavailable.', 'Network request timed out', 'دەستڕاگەیشتن ڕەتکرایەوە']) {
      assert.equal(initializer('isErrorStatus', { status, AUTH_NON_ERROR_STATUSES: known }), true);
    }
    for (const status of known) assert.equal(initializer('isErrorStatus', { status, AUTH_NON_ERROR_STATUSES: known }), false);
    assert.equal(initializer('isErrorStatus', { status: null, AUTH_NON_ERROR_STATUSES: known }), false);
  });
  await test('Unreadable draft warns, finishes hydration, and blocks autosave', async () => {
    const h = draftHarness({ loadAuthRegistrationDraft: async () => { throw Error('Storage unavailable'); } });
    h.load(); await flush(); h.save();
    assert.equal(h.globals.draftStorageAvailable.current, false);
    assert.ok(h.calls.some(([name, value]) => name === 'DraftWarning' && value.includes('could not be restored')));
    assert.ok(h.calls.some(([name, value]) => name === 'HasRestoredDraft' && value === true));
    assert.equal(h.timers.length, 1, 'Only the bounded hydration timer was scheduled');
  });
  await test('Failed read after leaving the screen cannot change state', async () => {
    let reject;
    const h = draftHarness({ loadAuthRegistrationDraft: () => new Promise((_, fail) => { reject = fail; }) });
    h.load()(); reject(Error('Storage unavailable')); await flush();
    assert.deepEqual(h.calls.filter(([name]) => name !== 'cancel'), []); assert.equal(h.globals.draftStorageAvailable.current, true);
  });
  await test('Failed write is handled with a visible warning', async () => {
    const h = draftHarness({ saveAuthRegistrationDraft: async () => { throw Error('Quota'); } });
    h.save(); h.timers[0](); await flush();
    assert.ok(h.calls.some(([name, value]) => name === 'DraftWarning' && value.includes('could not be saved')));
  });
  await test('Successful write clears warning and never persists a password', async () => {
    const h = draftHarness(); h.save(); h.timers[0](); await flush();
    const draft = h.calls.find(([name]) => name === 'save')[1];
    assert.equal(draft.email, 'fixture@example.invalid');
    assert.equal(Object.hasOwn(draft, 'password'), false);
    assert.equal(Object.hasOwn(draft, 'confirmPassword'), false);
    assert.ok(h.calls.some(([name, value]) => name === 'DraftWarning' && value === null));
  });
  await test('Write rejection after leaving the screen cannot update its warning', async () => {
    let reject;
    const h = draftHarness({ saveAuthRegistrationDraft: () => new Promise((_, fail) => { reject = fail; }) });
    const cleanup = h.save(); h.timers[0](); cleanup(); h.globals.draftScreenMounted.current = false; reject(Error('Quota')); await flush();
    assert.equal(h.calls.some(([name]) => name === 'DraftWarning'), false);
  });
  await test('Typing during a failed write does not hide the storage failure', async () => {
    let reject;
    const h = draftHarness({ saveAuthRegistrationDraft: () => new Promise((_, fail) => { reject = fail; }) });
    const cleanup = h.save(); h.timers[0](); cleanup(); reject(Error('Quota')); await flush();
    assert.equal(h.globals.draftStorageAvailable.current, false);
    assert.ok(h.calls.some(([name, value]) => name === 'DraftWarning' && value.includes('could not be saved')));
  });
  await test('No autosave before restore or while an auth request is pending', () => {
    for (const state of [{ hasRestoredDraft: false }, { isBusy: true }, { isRecovering: true }, { mode: 'login' }, { draftEdited: { current: false } }]) {
      const h = draftHarness(state); h.save(); assert.equal(h.timers.length, 0);
    }
  });
  await test('Late hydration cannot replace newly entered identity or consent', async () => {
    let resolve;
    const h = draftHarness({ draftEdited: { current: false }, loadAuthRegistrationDraft: () => new Promise(done => { resolve = done; }) });
    h.load(); h.globals.draftEdited.current = true;
    resolve({ mode: 'register', displayName: 'Old name', acceptedLegalPolicies: true }); await flush();
    assert.equal(h.calls.some(([name]) => ['DisplayName', 'HasAcceptedLegal', 'Email', 'Mode'].includes(name)), false);
  });
  await test('A timed out read allows continuation but cannot later restore or autosave', async () => {
    let resolve;
    const h = draftHarness({ draftEdited: { current: false }, loadAuthRegistrationDraft: () => new Promise(done => { resolve = done; }) });
    h.load(); h.timers[0](); resolve({ mode: 'register', displayName: 'Old name' }); await flush();
    assert.equal(h.globals.draftStorageAvailable.current, false);
    assert.equal(h.calls.some(([name]) => name === 'DisplayName'), false);
    assert.ok(h.calls.some(([name, value]) => name === 'HasRestoredDraft' && value));
  });
  await test('Legacy presence is disclosed without importing any fields', async () => {
    const h = draftHarness({ draftSession: { load: async () => ({ draft: null, hasLegacyDraft: true }) } });
    h.load(); await flush();
    assert.ok(h.calls.some(([name, value]) => name === 'HasLegacyDraft' && value));
    assert.equal(h.calls.some(([name]) => name === 'DisplayName'), false);
  });
  await test('A current pending registration restores on an explicit login route', async () => {
    const h = draftHarness({ draftEdited: { current: false }, initialDraftRoute: { current: 'login' }, loadAuthRegistrationDraft: async () => ({
      mode: 'login', displayName: 'Fixture', gender: 'female', birthDate: '1995-01-01', email: 'fixture@example.invalid',
      pendingEmailConfirmation: true, pendingEmailAddress: 'fixture@example.invalid', acceptedPolicyVersion: '2026-08-02',
      acceptedLegalPolicies: true, acceptedSensitiveData: true,
    }) });
    h.load(); await flush();
    assert.ok(h.calls.some(([name, value]) => name === 'DisplayName' && value === 'Fixture'));
    assert.ok(h.calls.some(([name, value]) => name === 'HasAcceptedLegal' && value));
    assert.equal(h.calls.some(([name]) => name === 'Mode'), false);
  });
  await test('An unfinished draft restores on the normal registration URL but not on plain login or recovery', async () => {
    for (const route of ['register', 'login', 'recovery']) {
      const h = draftHarness({ draftEdited: { current: false }, initialDraftRoute: { current: route }, loadAuthRegistrationDraft: async () => ({
        mode: 'register', displayName: 'Saved name', gender: 'female', birthDate: '1995-01-01', email: 'fixture@example.invalid',
        pendingEmailConfirmation: false, acceptedPolicyVersion: 'old-version', acceptedLegalPolicies: true, acceptedSensitiveData: true,
      }) });
      h.load(); await flush();
      assert.equal(h.calls.some(([name]) => name === 'DisplayName'), route === 'register');
      assert.equal(h.calls.some(([name, value]) => name === 'HasAcceptedLegal' && value), false, 'Obsolete consent is never restored');
    }
  });
  await test('Auth appearance uses theme tokens, wrapping and LTR credential fields', () => {
    const create = initializer('createStyles', { StyleSheet: { create: value => value, absoluteFill: {} }, KurdLoveBrand: {} });
    const colors = { background: '#101713', foreground: '#F5F7F2', card: '#18211B', primary: '#66B486', primaryButtonText: '#101713', mutedForeground: '#BBC7BD' };
    const styles = create(colors);
    assert.equal(styles.screen.backgroundColor, colors.background);
    assert.equal(styles.formCard.backgroundColor, colors.card);
    assert.equal(styles.submitText.color, colors.primaryButtonText);
    assert.equal(styles.authModeRow.flexWrap, 'wrap');
    assert.equal(styles.credentialInput.writingDirection, 'ltr');
    assert.equal(styles.draftNotice.color, colors.mutedForeground);
    assert.ok(styles.draftNotice.lineHeight >= 20);
    assert.ok(styles.legalConsentRow.minHeight >= 48);
    assert.ok(styles.submitText.flexShrink > 0);
  });
  await test('Birthday picker retains usable targets and a scrollable constrained body', () => {
    const styles = initializer('styles', { StyleSheet: { create: value => value } }, 'rork-2026-main/expo/components/BirthdaySelector.tsx');
    assert.ok(styles.closeButton.height >= 48 && styles.closeButton.width >= 48);
    assert.ok(styles.option.minHeight >= 48 && styles.option.minWidth >= 48);
    assert.equal(styles.options.flexShrink, 1);
    for (const height of [320, 390, 568, 844]) for (const insets of [{ top: 0, bottom: 0 }, { top: 47, bottom: 34 }]) {
      const max = initializer('pickerHeight', { height, insets }, 'rork-2026-main/expo/components/BirthdaySelector.tsx');
      assert.ok(max + insets.top + insets.bottom <= height);
    }
  });
  console.log(JSON.stringify({ total: results.length, passed: results.filter(item => item.status === 'PASS').length, results }, null, 2));
  if (results.some(item => item.status === 'FAIL')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
