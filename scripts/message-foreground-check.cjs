const assert = require('node:assert/strict');
const { loadSource, evaluate, variableInitializer } = require('./lib/isolated-source-test.cjs');
const { fixture: receiptFixture, screen: receiptScreen } = require('./message-read-receipt-check.cjs');
const { messagePagesFixture } = require('./lib/message-pages-fixture.cjs');
const root = 'rork-2026-main/expo/';
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}

function hooks({ platform = 'ios', initial = 'active', actions = false } = {}) {
  const listeners = new Map();
  const slots = [];
  let index = 0, effects = [], dirty = false, mounted = true, updates = 0, focused = true;
  let owner = 'owner', context = 'route';
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const react = {
    useRef(value) { const i = index++; return slots[i] ??= { current: value }; },
    useState(value) {
      const i = index++;
      slots[i] ??= { value: typeof value === 'function' ? value() : value };
      return [slots[i].value, next => { assert.equal(mounted, true, 'State update after unmount'); updates++; slots[i].value = typeof next === 'function' ? next(slots[i].value) : next; dirty = true; }];
    },
    useMemo(fn, deps) { const i = index++; if (!same(slots[i]?.deps, deps)) slots[i] = { deps, value: fn() }; return slots[i].value; },
    useCallback(fn, deps) { return react.useMemo(() => fn, deps); },
    useEffect(fn, deps) {
      const i = index++;
      if (!same(slots[i]?.deps, deps)) {
        const old = slots[i]; slots[i] = { deps, setup: fn };
        effects.push(() => { old?.cleanup?.(); slots[i].cleanup = fn(); });
      }
    },
  };
  const AppState = {
    currentState: initial,
    addEventListener(event, fn) {
      const set = listeners.get(event) ?? new Set(); listeners.set(event, set); set.add(fn);
      return { remove() { set.delete(fn); } };
    },
  };
  const foreground = loadSource(root + 'lib/messages/useMessageForeground.ts', { imports: { react, 'react-native': { AppState, Platform: { OS: platform } } } });
  const account = loadSource(root + 'lib/settings/useSettingsAccount.ts', { imports: { react } });
  const action = loadSource(root + 'lib/messages/useMessageAction.ts', { imports: {
    react, 'expo-router': { useIsFocused: () => focused }, '@/lib/messages/useMessageForeground': foreground, '@/lib/settings/useSettingsAccount': account,
  } });
  const render = () => {
    let result, attempts = 0;
    do {
      assert.ok(attempts++ < 10, 'Render loop'); dirty = false; index = 0;
      result = actions ? action.useMessageAction(owner, context) : foreground.useMessageForeground();
      for (const fn of effects.splice(0)) fn();
    } while (dirty);
    return result;
  };
  return {
    render, AppState,
    renderBeforeEffects() { index = 0; return foreground.useMessageForeground(); },
    emit(event, value) { if (event === 'change') AppState.currentState = value; for (const fn of [...listeners.get(event) ?? []]) fn(value); },
    setScreen(user = owner, route = context, focus = focused) { owner = user; context = route; focused = focus; return render(); },
    replayEffects() { for (const slot of slots) if (slot?.setup) { slot.cleanup?.(); slot.cleanup = slot.setup(); } },
    unmount() { for (const slot of slots) slot?.cleanup?.(); mounted = false; },
    get listeners() { return [...listeners.values()].reduce((sum, set) => sum + set.size, 0); },
    get updates() { return updates; },
  };
}

function queryOptions(foreground, focused = true, endedChatBlocked = false) {
  const file = root + 'app/(tabs)/messages/chat.tsx';
  const { node, source } = variableInitializer(file, 'liveMessagePagesQuery');
  return evaluate('module.exports = ' + node.arguments[0].getText(source), file, { globals: {
    queryKeys: { messages: { thread: (...args) => args } }, liveCurrentUserId: 'owner', liveRecipientId: 'peer',
    isLiveMode: true, isCurrentUserLoading: false, hasResolvedRecipient: true, isSyntheticConversation: false,
    isFocused: focused, messageForeground: foreground, endedChatBlocked, fetchLiveMessages: async () => [],
    messagePagesKey: (...args) => args,
    messageHeadKey: (...args) => args, queryClient: { getQueryState: () => undefined },
    messageHistoryRefreshInterval: messagePagesFixture().messageHistoryRefreshInterval, fullHistoryRefreshStartedAt: { current: 0 },
  } });
}

async function main() {
  await test('An unverified or ended conversation cannot reload history on return', () => {
    assert.equal(queryOptions({ active: true }, true, true).enabled, false);
  });
  await test('A cached profile cannot start history before the foreground observer is mounted', () => {
    const f = hooks(); const initial = f.renderBeforeEffects();
    assert.equal(initial.isCurrent(), false);
    assert.equal(queryOptions(initial).enabled, false, 'History must wait for the mounted foreground generation');
    const ready = f.render(); assert.equal(ready.isCurrent(), true); assert.equal(queryOptions(ready).enabled, true); f.unmount();
  });
  for (const platform of ['ios', 'android', 'web']) {
    for (const initial of ['active', 'inactive', 'background', null, 'unknown']) await test(`${platform}: initial ${initial} fails closed unless active`, () => {
      const f = hooks({ platform, initial }); const scope = f.render();
      assert.equal(scope.active, initial === 'active'); assert.equal(scope.isCurrent(), initial === 'active');
      assert.equal(f.listeners, platform === 'android' ? 3 : 1); f.unmount(); assert.equal(f.listeners, 0);
    });
    for (const suspended of ['inactive', 'background', 'unknown']) await test(`${platform}: ${suspended} invalidates synchronously and cannot revive`, () => {
      const f = hooks({ platform }); const old = f.render();
      f.emit('change', suspended); assert.equal(old.isCurrent(), false);
      f.emit('change', 'active'); assert.equal(old.isCurrent(), false);
      const current = f.render(); assert.equal(current.isCurrent(), true); assert.ok(current.revision > old.revision);
      f.emit('change', 'active'); assert.equal(current.isCurrent(), true); assert.equal(f.render(), current);
      f.unmount();
    });
    await test(`${platform}: unmount removes listeners and invalidates without state updates`, () => {
      const f = hooks({ platform }); const old = f.render(); f.unmount(); const before = f.updates;
      assert.equal(old.isCurrent(), false); f.emit('change', 'background'); f.emit('change', 'active');
      assert.equal(f.updates, before); assert.equal(f.listeners, 0);
    });
    await test(`${platform}: effect cleanup/setup invalidates old generations without duplicating subscriptions`, () => {
      const f = hooks({ platform }); const old = f.render(); f.replayEffects(); assert.equal(old.isCurrent(), false);
      assert.equal(f.render().isCurrent(), true); assert.equal(f.listeners, platform === 'android' ? 3 : 1); f.unmount();
    });
  }
  await test('Android notification drawer blur invalidates while AppState remains active', () => {
    const f = hooks({ platform: 'android' }); const old = f.render(); f.emit('blur');
    assert.equal(f.AppState.currentState, 'active'); assert.equal(old.isCurrent(), false); assert.equal(f.render().active, false);
    f.emit('focus'); const resumed = f.render(); assert.equal(resumed.isCurrent(), true); assert.equal(old.isCurrent(), false); f.unmount();
  });
  for (const order of ['focus-first', 'active-first']) await test(`Android resume event order: ${order}`, () => {
    const f = hooks({ platform: 'android' }); f.render(); f.emit('blur'); f.emit('change', 'background');
    if (order === 'focus-first') { f.emit('focus'); assert.equal(f.render().isCurrent(), false); f.emit('change', 'active'); }
    else { f.emit('change', 'active'); assert.equal(f.render().isCurrent(), false); f.emit('focus'); }
    assert.equal(f.render().isCurrent(), true); f.unmount();
  });
  await test('Current native state catches a missed nonactive notification', () => {
    const f = hooks(); const old = f.render(); f.AppState.currentState = 'background'; assert.equal(old.isCurrent(), false); f.unmount();
  });
  for (const platform of ['ios', 'android', 'web']) await test(`${platform}: request actions stop immediately and new action survives old completion`, () => {
    const f = hooks({ platform, actions: true }); const view = f.render(); const old = view.begin(); assert.ok(old);
    assert.equal(view.begin(), null); f.emit(platform === 'android' ? 'blur' : 'change', 'inactive');
    assert.equal(old.isCurrent(), false); assert.equal(view.begin(), null);
    f.emit(platform === 'android' ? 'focus' : 'change', 'active'); assert.equal(old.isCurrent(), false);
    const resumed = f.render(); assert.equal(resumed.busy, false); const next = resumed.begin(); assert.ok(next);
    old.finish(); assert.equal(next.isCurrent(), true); assert.equal(f.render().busy, true);
    next.finish(); assert.equal(f.render().busy, false); f.unmount();
  });
  for (const args of [['other', 'route', true], ['owner', 'other-route', true], ['owner', 'route', false]]) await test(`Foreground does not override account/route/focus ${args.join(',')}`, () => {
    const f = hooks({ actions: true }); const old = f.render().begin(); f.setScreen(...args); assert.equal(old.isCurrent(), false);
    f.emit('change', 'background'); f.emit('change', 'active'); f.render(); assert.equal(old.isCurrent(), false); f.unmount();
  });
  for (const initial of ['inactive', 'background', null]) await test(`Receipt effect does not dispatch while ${initial}`, () => {
    const f = hooks({ initial }); const screen = receiptScreen({ foreground: f.render() }); assert.equal(screen.state.requests.length, 0); f.unmount();
  });
  for (const failed of [false, true]) for (const resumed of [false, true]) await test(`Late receipt result ignored, failed=${failed}, resumed=${resumed}`, async () => {
    const f = hooks(); const screen = receiptScreen({ foreground: f.render() }); assert.equal(screen.state.requests.length, 1);
    f.emit('change', 'background'); if (resumed) f.emit('change', 'active');
    await screen.settle(['m1'], failed ? Error('Lost response') : null);
    assert.equal(screen.state.patches, 0); assert.equal(screen.state.invalidations, 0); screen.cleanup(); f.unmount();
  });
  await test('New foreground receipt effect can confirm still-unread messages', async () => {
    const f = hooks(); const before = receiptScreen({ foreground: f.render() }); f.emit('change', 'inactive'); f.emit('change', 'active');
    const after = receiptScreen({ foreground: f.render() }); await before.settle(['m1']); await after.settle(['m1']);
    assert.equal(before.state.patches, 0); assert.equal(after.state.patches, 1); assert.equal(after.state.rows[0].read, true);
    before.cleanup(); after.cleanup(); f.unmount();
  });
  for (const phase of ['session-2', 'conversation_members', 'messages', 'message_read_receipts', 'session-3']) await test(`Actual receipt transport stops after foreground departure at ${phase}`, async () => {
    const f = hooks(); const foreground = f.render();
    const receipt = receiptFixture({ step(name) { if (name === phase) { f.emit('change', 'inactive'); f.emit('change', 'active'); } } });
    Object.defineProperty(receipt.state, 'current', { get: foreground.isCurrent });
    await assert.rejects(receipt.run(), /Not signed in/);
    assert.equal(receipt.state.writes.length, ['message_read_receipts', 'session-3'].includes(phase) ? 1 : 0); f.unmount();
  });
  for (const active of [false, true]) for (const focused of [false, true]) await test(`History polling enabled only in visible focused chat: ${active}/${focused}`, () => {
    const options = queryOptions({ active }, focused); assert.equal(options.enabled, active && focused);
    assert.equal(options.refetchInterval({ state: { status: 'success' } }), active && focused ? 5000 : false);
    assert.equal(options.refetchInterval({ state: { status: 'error' } }), false);
    assert.equal(options.retry, false);
  });
  console.log(JSON.stringify({ status: results.every(r => r.status === 'PASS') ? 'PASS' : 'FAIL', total: results.length, results }, null, 2));
  if (results.some(r => r.status === 'FAIL')) process.exitCode = 1;
}
module.exports = { hooks };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
