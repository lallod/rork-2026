const assert = require('node:assert/strict');
const fs = require('node:fs');
const { loadSource, evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const { formatting } = require('./local-message-time-check.cjs');
const { messagePagesFixture } = require('./lib/message-pages-fixture.cjs');
const app = 'rork-2026-main/expo/', chat = app + 'app/(tabs)/messages/chat.tsx';
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }

function mapper() {
  const source = ts.createSourceFile(chat, fs.readFileSync(chat, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const functions = source.statements.filter(node => ts.isFunctionDeclaration(node) && ['canonicalMessageTime', 'mapLiveMessageToChat'].includes(node.name?.text));
  assert.equal(functions.length, 2);
  return evaluate(functions.map(node => node.getText(source)).join('\n') + '\nmodule.exports = mapLiveMessageToChat', 'mapping.ts', {
    globals: { ...loadSource(app + 'lib/api/userIds.ts') },
  });
}

function observer(platform, initial = 'active') {
  const listeners = new Map(), timers = new Map(), slots = [], windowListeners = new Set();
  let index = 0, effects = [], dirty = false, mounted = true, nextId = 0, enabled = true, writes = 0, zone = 'Europe/Oslo';
  const react = {
    useState(initialValue) {
      const i = index++; slots[i] ??= { value: typeof initialValue === 'function' ? initialValue() : initialValue };
      return [slots[i].value, value => { assert.ok(mounted, 'No updates after unmount'); if (slots[i].value !== value) { slots[i].value = value; dirty = true; writes++; } }];
    },
    useEffect(setup, deps) {
      const i = index++, old = slots[i];
      if (!old || !deps.every((value, n) => Object.is(value, old.deps[n]))) {
        slots[i] = { deps, setup }; effects.push(() => { old?.cleanup?.(); slots[i].cleanup = setup(); });
      }
    },
  };
  const AppState = { currentState: initial, addEventListener(event, callback) {
    const set = listeners.get(event) ?? new Set(); listeners.set(event, set); set.add(callback); return { remove: () => set.delete(callback) };
  } };
  function DateTimeFormat() { if (zone === 'throws') throw Error('Intl unavailable'); return { resolvedOptions: () => ({ timeZone: zone }) }; }
  const { useMessageTimeZone } = loadSource(app + 'lib/messages/useMessageTimeZone.ts', {
    imports: { react, 'react-native': { AppState, Platform: { OS: platform } } },
    globals: { Intl: { DateTimeFormat }, setInterval: (fn, ms) => { assert.equal(ms, 60000); timers.set(++nextId, fn); return nextId; }, clearInterval: id => timers.delete(id),
      window: { addEventListener: (name, fn) => { assert.equal(name, 'focus'); windowListeners.add(fn); }, removeEventListener: (name, fn) => windowListeners.delete(fn) } },
  });
  const render = () => {
    let value, attempt = 0;
    do { assert.ok(attempt++ < 10); dirty = false; index = 0; value = useMessageTimeZone(enabled); for (const run of effects.splice(0)) run(); } while (dirty);
    return value;
  };
  return { render, timers, windowListeners,
    zone(value) { zone = value; }, enable(value) { enabled = value; return render(); },
    emit(name, value) { if (name === 'change') AppState.currentState = value; for (const fn of listeners.get(name) ?? []) fn(value); },
    tick() { for (const fn of [...timers.values()]) fn(); }, focus() { for (const fn of windowListeners) fn(); },
    replay() { for (const slot of slots) if (slot.setup) { slot.cleanup?.(); slot.cleanup = slot.setup(); } },
    unmount() { for (const slot of slots) slot.cleanup?.(); mounted = false; },
    get writes() { return writes; }, get listeners() { return [...listeners.values()].reduce((n, set) => n + set.size, 0); },
  };
}

async function main() {
  const map = mapper(), pages = messagePagesFixture();
  const raw = Object.freeze({ id: 'one', senderId: 'owner', conversationId: 'conversation', text: 'Unchanged text', createdAt: '2026-09-26T21:30:00.123456+00:00', type: 'text', read: true });
  const second = Object.freeze({ ...raw, id: 'two', createdAt: '2026-09-26T22:30:00.123456+00:00' });
  const mapped = Object.freeze(map(raw, 'owner')), before = JSON.stringify([raw, second, mapped]);
  await test('Live mapping retains UTC instant while raw microsecond cursor remains unchanged', () => {
    assert.equal(mapped.timestamp, '2026-09-26T21:30:00.123Z'); assert.equal(mapped.senderId, 'me');
    assert.equal(mapped.text, raw.text); assert.equal(raw.createdAt, '2026-09-26T21:30:00.123456+00:00');
    assert.equal(map({ ...raw, createdAt: '2026-09-27T00:30:00.123456+03:00' }, 'owner').timestamp, mapped.timestamp);
  });
  for (const fallback of [false, true]) {
    const i18n = await formatting(fallback), helper = loadSource(app + 'lib/messages/messageTime.ts', { imports: { '@/lib/i18n': i18n } });
    for (const zone of ['Europe/Oslo', 'Asia/Baghdad', 'America/New_York']) for (const language of ['en', 'ckb']) await test(`Same cached message renders ${language}/${zone}, fallback=${fallback}`, () => {
      i18n.setActiveLanguage(language === 'en' ? 'ckb' : 'en');
      assert.equal(helper.formatStoredMessageTime(mapped.timestamp, language, zone), i18n.formatAppTime(new Date(raw.createdAt), { hour: 'numeric', minute: '2-digit', timeZone: zone }, language));
      assert.equal(JSON.stringify([raw, second, mapped]), before);
    });
    await test(`Repeated autumn clock hour does not merge separate UTC minutes, fallback=${fallback}`, () => {
      const a = '2026-10-25T00:30:00.000Z', b = '2026-10-25T01:30:00.000Z';
      assert.equal(helper.formatStoredMessageTime(a, 'en', 'Europe/Oslo'), helper.formatStoredMessageTime(b, 'en', 'Europe/Oslo'));
      assert.equal(helper.isSameMessageMinute(a, b), false);
    });
  }
  for (const [zone, count] of [['Europe/Oslo', 2], ['Asia/Baghdad', 1], ['America/New_York', 1]]) for (const partial of [false, true]) await test(`Day separators use displayed zone ${zone}, older history=${partial}`, () => {
    const starts = pages.messageDayStarts([raw, second], partial, zone);
    assert.equal(starts.size, count - Number(partial));
    assert.equal(starts.has('one'), !partial); assert.equal(starts.has('two'), count === 2);
    assert.equal(JSON.stringify([raw, second, mapped]), before);
  });
  for (const platform of ['ios', 'android', 'web']) {
    for (const initial of ['active', 'inactive', 'background', null, 'unknown']) await test(`${platform} observer starts safely in ${initial}`, () => {
      const f = observer(platform, initial); assert.equal(f.render(), 'Europe/Oslo'); assert.equal(f.timers.size, Number(initial === 'active'));
      assert.equal(f.listeners, platform === 'android' ? 3 : 1); f.unmount(); assert.equal(f.listeners, 0); assert.equal(f.timers.size, 0); assert.equal(f.windowListeners.size, 0);
    });
    await test(`${platform} foreground zone change updates locally and unchanged zone does not rerender`, () => {
      const f = observer(platform); f.render(); f.tick(); assert.equal(f.writes, 0);
      f.zone('Asia/Baghdad'); f.tick(); assert.equal(f.render(), 'Asia/Baghdad'); assert.equal(f.writes, 1); assert.equal(f.timers.size, 1); f.unmount();
    });
    await test(`${platform} background suspends polling and resume refreshes immediately`, () => {
      const f = observer(platform); f.render(); const queued = [...f.timers.values()][0]; f.emit('change', 'background'); f.zone('America/New_York');
      queued(); assert.equal(f.writes, 0); assert.equal(f.timers.size, 0); f.emit('change', 'active'); assert.equal(f.render(), 'America/New_York'); assert.equal(f.timers.size, 1); f.unmount();
    });
    await test(`${platform} route departure, replay and unmount remove all work`, () => {
      const f = observer(platform); f.render(); const queued = [...f.timers.values()][0]; f.enable(false); f.zone('Asia/Baghdad'); queued(); assert.equal(f.writes, 0);
      assert.equal(f.timers.size, 0); assert.equal(f.listeners, 0); assert.equal(f.windowListeners.size, 0);
      assert.equal(f.enable(true), 'Asia/Baghdad'); f.replay(); assert.equal(f.timers.size, 1); assert.equal(f.listeners, platform === 'android' ? 3 : 1);
      f.unmount(); const writes = f.writes; queued(); f.tick(); f.focus(); assert.equal(f.writes, writes); assert.equal(f.timers.size, 0); assert.equal(f.listeners, 0); assert.equal(f.windowListeners.size, 0);
    });
  }
  for (const order of ['focus-first', 'active-first']) await test('Android blur and resume ' + order, () => {
    const f = observer('android'); f.render(); f.emit('blur'); f.zone('Asia/Baghdad'); f.tick(); assert.equal(f.render(), 'Europe/Oslo'); assert.equal(f.timers.size, 0);
    f.emit('change', 'background');
    if (order === 'focus-first') { f.emit('focus'); assert.equal(f.timers.size, 0); f.emit('change', 'active'); }
    else { f.emit('change', 'active'); assert.equal(f.timers.size, 0); f.emit('focus'); }
    assert.equal(f.render(), 'Asia/Baghdad'); assert.equal(f.timers.size, 1); f.unmount();
  });
  await test('Web window focus refreshes the detected zone immediately', () => { const f = observer('web'); f.render(); f.zone('Asia/Baghdad'); f.focus(); assert.equal(f.render(), 'Asia/Baghdad'); assert.equal(f.timers.size, 1); f.unmount(); });
  for (const zone of ['throws', '']) await test('Unavailable zone falls back without crashing: ' + zone, () => { const f = observer('ios'); f.zone(zone); assert.equal(f.render(), undefined); f.zone('Europe/Oslo'); f.tick(); assert.equal(f.render(), 'Europe/Oslo'); f.unmount(); });
  await test('Chat display and day grouping depend on language/zone, cache mapping stays neutral', () => {
    for (const name of ['renderMessage', 'liveDayStarts']) {
      const { node, source } = variableInitializer(chat, name); assert.match(node.getText(source), /timeZone/); assert.match(node.arguments[1].getText(source), /timeZone/);
      if (name === 'renderMessage') { assert.match(node.arguments[1].getText(source), /language/); assert.match(node.getText(source), /formatAppDate\(dayStart,[\s\S]*?timeZone \}, language\)/); }
    }
    const { node, source } = variableInitializer(chat, 'messages'); assert.doesNotMatch(node.getText(source), /formatAppTime|formatStoredMessageTime/);
    const inbox = variableInitializer(app + 'app/(tabs)/messages/index.tsx', 'localConversations'); assert.match(inbox.node.arguments[1].getText(inbox.source), /timeZone/);
  });
  const status = results.every(row => row.status === 'PASS') ? 'PASS' : 'FAIL'; console.log(JSON.stringify({ status, checks: results.length, results }, null, 2)); process.exitCode = status === 'PASS' ? 0 : 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
