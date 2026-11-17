const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { evaluate, ts } = require('./lib/isolated-source-test.cjs');
const { fixture, OWNER, OTHER, key, removalKey, registered, flush } = require('./push-registration-account-check.cjs');
const relative = 'rork-2026-main/expo/app/(tabs)/profile/settings.tsx';
const root = path.resolve(__dirname, '..');
const source = ts.createSourceFile(relative, fs.readFileSync(path.join(root, relative), 'utf8'), ts.ScriptTarget.Latest, true);
const matches = [];
function visit(node) {
  if (ts.isFunctionDeclaration(node) && node.name?.text === 'handleSettingsItemPress') matches.push(node);
  ts.forEachChild(node, visit);
}
visit(source);
assert.equal(matches.length, 1);
const handlerSource = matches[0].getText(source);
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
const settle = async () => { await flush(); await new Promise(resolve => setImmediate(resolve)); await flush(); };
function assertCleanupMode(calls) {
  for (const call of calls.filter(c => c[0] === 'remove' || c[0] === 'clear')) assert.equal(call[2], true);
}

function screen(options = {}) {
  const calls = []; let current = true, confirm;
  const invoke = async (phase, id, mode) => {
    calls.push([phase, id, mode?.registerDevice]);
    assert.equal(id, OWNER);
    if (phase !== 'logout') assert.equal(mode?.registerDevice, true);
    await options[phase]?.();
    if (options.stale === phase) current = false;
    if (options.fail === phase) throw Error('Fixture interruption');
  };
  const globals = {
    isConfirmingAction: false, logoutPending: { current: false }, isLiveMode: !options.local,
    liveCurrentUserId: OWNER, settingsAccount: { isCurrent: () => current },
    Haptics: { impactAsync: async () => {}, ImpactFeedbackStyle: { Light: 'light' } },
    setPendingConfirmAction: action => { confirm = action.onConfirm; },
    setIsConfirmingAction: value => calls.push(['busy', value]),
    setSettingsNotice: value => calls.push(['notice', value]),
    queryClient: { clear: () => calls.push(['cache']) },
    router: { replace: route => calls.push(['navigate', route]) },
    unregisterForPushNotifications: (id, mode) => invoke('remove', id, mode),
    clearStoredPushRegistration: (id, mode) => invoke('clear', id, mode),
    logoutLiveUser: async (id, isCurrent) => {
      assert.equal(isCurrent(), true);
      await invoke('logout', id);
      return !options.cancel;
    },
  };
  const handler = evaluate(`module.exports = ${options.source ?? handlerSource};`, 'logout.ts', { globals });
  handler('Log Out', 'action');
  return { calls, confirm: () => confirm(), invalidate: () => { current = false; } };
}

async function main() {
  for (const scenario of [
    {}, { fail: 'remove' }, { fail: 'clear' }, { fail: 'logout' },
    { stale: 'remove' }, { stale: 'clear' }, { stale: 'logout' },
    { stale: 'remove', fail: 'remove' }, { stale: 'clear', fail: 'clear' },
    { cancel: true }, { local: true },
  ]) await test(`Logout order and double-submit: ${JSON.stringify(scenario)}`, async () => {
    let release; const wait = new Promise(resolve => { release = resolve; });
    const f = screen({ ...scenario, remove: () => wait });
    f.confirm(); f.confirm(); await settle(); release(); await settle();
    assertCleanupMode(f.calls);
    const operations = f.calls.filter(c => ['remove', 'clear', 'logout'].includes(c[0])).map(c => c[0]);
    assert.deepEqual(operations, scenario.local ? [] : scenario.stale === 'remove' ? ['remove']
      : scenario.stale === 'clear' ? ['remove', 'clear'] : ['remove', 'clear', 'logout']);
    assert.equal(f.calls.some(c => c[0] === 'navigate'), !scenario.stale && !scenario.cancel && scenario.fail !== 'logout');
    assert.equal(f.calls.some(c => c[0] === 'notice'), scenario.fail === 'logout');
    assert.equal(f.calls.some(c => c[0] === 'cache'), Boolean(scenario.local));
    if (scenario.stale) assert.equal(f.calls.some(c => c[0] === 'busy' && c[1] === false), false);
  });
  await test('Stale confirmation cannot begin push cleanup or logout', async () => {
    const f = screen(); f.invalidate(); f.confirm(); await settle(); assert.deepEqual(f.calls, []);
  });
  await test('Failed sign-out can be explicitly retried', async () => {
    const f = screen({ fail: 'logout' }); f.confirm(); await settle(); f.confirm(); await settle();
    assert.equal(f.calls.filter(c => c[0] === 'logout').length, 2);
    assert.equal(f.calls.some(c => c[0] === 'navigate'), false);
  });
  for (const failed of [false, true]) await test(`Actual native cleanup, journal and account isolation: remote failure=${failed}`, async () => {
    const f = fixture();
    await f.native.savePushRegistration(OWNER, registered);
    await f.native.savePushRegistration(OTHER, registered);
    await f.native.savePushRegistration(OWNER, registered, undefined, { registerDevice: false });
    const legacy = [`kurdlove_push_registration:${OWNER}`, `kurdlove_push_removal:${OWNER}`];
    legacy.forEach(k => f.state.storage.set(k, 'UNPROVEN ORIGINAL BYTES'));
    f.state.failRpc = failed;
    const ui = screen({
      remove: () => f.native.unregisterForPushNotifications(OWNER, { registerDevice: true }),
      clear: () => f.native.clearStoredPushRegistration(OWNER, { registerDevice: true }),
      logout: () => { f.state.user = null; },
    });
    ui.confirm(); await settle();
    assert.equal(ui.calls.some(c => c[0] === 'navigate'), true);
    assert.equal(f.state.storage.has(key(OWNER)), false);
    assert.equal(f.state.storage.has(key(OTHER)), true);
    assert.equal(f.state.storage.has(key(OWNER, { registerDevice: false })), true);
    assert.equal(f.state.storage.has(removalKey(OWNER)), failed);
    assert.equal(f.state.calls.length, 1);
    assert.equal(f.state.calls[0].name, 'disable_push_device');
    assert.match(f.state.calls[0].authorization, new RegExp(OWNER));
    legacy.forEach(k => {
      assert.equal(f.state.storage.get(k), 'UNPROVEN ORIGINAL BYTES');
      assert.equal(f.state.storageOps.some(op => op.key === k && op.type !== 'read'), false);
    });
    const restarted = fixture({ storage: f.state.storage, secure: f.state.secure });
    restarted.state.user = OTHER;
    assert.equal(await restarted.native.retryPendingPushRemoval(OTHER), false);
    assert.equal(restarted.state.calls.length, 0);
    restarted.state.user = OWNER;
    assert.equal(await restarted.native.retryPendingPushRemoval(OWNER), failed);
    assert.equal(restarted.state.storage.has(removalKey(OWNER)), false);
    assert.equal(restarted.state.calls.length, failed ? 1 : 0);
  });
  await test('Mode assertion detects a regression to unscoped cleanup', async () => {
    const mutated = handlerSource.replace('clearStoredPushRegistration(liveCurrentUserId, { registerDevice: isLiveMode })', 'clearStoredPushRegistration(liveCurrentUserId)');
    assert.notEqual(mutated, handlerSource);
    const f = screen({ source: mutated }); f.confirm(); await settle();
    // The application intentionally swallows cleanup errors; inspect the actual call, not the swallowed assertion.
    assert.throws(() => assertCleanupMode(f.calls), { name: 'AssertionError' });
  });
  const files = [relative, 'rork-2026-main/expo/lib/notifications/pushNotifications.ts', 'rork-2026-main/expo/lib/notifications/pushStorageScope.ts', 'scripts/push-logout-reconciliation-check.cjs'];
  const report = { task: 'B04', status: results.every(r => r.status === 'PASS') ? 'PASS' : 'FAIL', total: results.length, results,
    sourceHashes: Object.fromEntries(files.map(file => [file, createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex')])),
    limits: ['Actual extracted screen handler and actual native push modules with in-memory storage and mocked remote calls.', 'No provider delivery, native OS, real account, backend mutation or legacy migration acceptance.'] };
  if (process.argv.includes('--record')) {
    const dir = path.join(root, 'docs/verification/b04-logout-2026-09-30'); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  }
  console.log(JSON.stringify(report, null, 2));
  if (report.status !== 'PASS') process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
