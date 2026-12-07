const assert = require('node:assert/strict');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { fixture: formFixture, expression } = require('./creation-draft-safety-check.cjs');
const { fixture: storageFixture } = require('./local-event-recovery-check.cjs');
const results = [], inline = 'data:image/jpeg;base64,/9j/';
const tick = () => new Promise(resolve => setImmediate(resolve));
function fixture(options = {}) {
  const calls = [], readers = [], timers = new Map();
  let serial = 0;
  class Reader {
    static LOADING = 1;
    readyState = 0;
    result = options.result ?? inline;
    readAsDataURL(blob) {
      calls.push(['read', blob]); this.readyState = 1;
      if (options.pendingReader) return;
      this.readyState = 2;
      if (options.readerError) this.onerror(); else if (options.readerAbort) this.onabort(); else this.onload();
    }
    abort() { calls.push(['abort']); this.readyState = 2; this.onabort?.(); }
    constructor() { readers.push(this); }
  }
  const api = loadSource('rork-2026-main/expo/lib/events/localEventCover.ts', { imports: {
    'react-native': { Platform: { OS: options.platform ?? 'web' } },
    '@/lib/media/uploadMedia': { imageReferenceToBlob: async uri => {
      calls.push(['decode', uri]);
      if (options.decode) return options.decode(uri);
      if (options.decodeError) throw Error('private blob URL/device detail');
      return options.blob ?? { type: 'image/jpeg', size: 3 };
    } },
  }, globals: { FileReader: Reader, setTimeout(fn, delay) { assert.equal(delay, 30000); timers.set(++serial, fn); return serial; }, clearTimeout(id) { timers.delete(id); } } });
  return { api, calls, readers, timers, expire() { for (const fn of timers.values()) fn(); } };
}
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
async function main() {
  await test('Web blob is sanitized once and retained as a self-contained image', async () => {
    const f = fixture(); assert.equal(await f.api.prepareLocalEventCover('blob:test'), inline);
    assert.deepEqual(f.calls.map(row => row[0]), ['decode', 'read']); assert.equal(f.timers.size, 0);
    assert.equal(f.readers[0].onload, null);
  });
  for (const uri of ['', 'https://example.test/image.jpg', inline, 'file:///cache/image.jpg', 'content://image']) {
    await test(`Non-blob reference is unchanged: ${uri.slice(0, 40)}`, async () => {
      const f = fixture(); assert.equal(await f.api.prepareLocalEventCover(uri), uri); assert.deepEqual(f.calls, []); assert.equal(f.timers.size, 0);
    });
  }
  for (const platform of ['ios', 'android']) await test(`${platform}: base helper remains inert; Metro native override is tested separately`, async () => {
    const f = fixture({ platform }); assert.equal(await f.api.prepareLocalEventCover('blob:test'), 'blob:test'); assert.deepEqual(f.calls, []);
  });
  for (const options of [
    { decodeError: true }, { readerError: true }, { readerAbort: true },
    { blob: { type: 'image/png', size: 3 } }, { blob: { type: 'image/jpeg', size: 0 } },
    { blob: { type: 'image/jpeg', size: 5 * 1024 * 1024 + 1 } },
    { result: 'data:text/html;base64,/9j/' }, { result: 'data:image/jpeg;base64,/9j' },
    { result: 'data:image/jpeg;base64,/9j/AA==' }, { result: 'data:image/jpeg;base64,!!!!' }, { result: 123 },
  ]) await test(`Invalid/read failure stays generic: ${JSON.stringify(options)}`, async () => {
    const f = fixture(options); await assert.rejects(() => f.api.prepareLocalEventCover('blob:private'), /^Error: Could not save cover$/);
    assert.equal(f.timers.size, 0); for (const reader of f.readers) assert.equal(reader.onload, null);
  });
  await test('Hung decoder times out; its late result never starts a reader', async () => {
    let resolve; const f = fixture({ decode: () => new Promise(done => { resolve = done; }) });
    const pending = f.api.prepareLocalEventCover('blob:test'); f.expire(); await assert.rejects(pending);
    resolve({ type: 'image/jpeg', size: 3 }); await tick(); assert.equal(f.readers.length, 0); assert.equal(f.timers.size, 0);
  });
  await test('Hung reader times out, aborts and detaches handlers', async () => {
    const f = fixture({ pendingReader: true }), pending = f.api.prepareLocalEventCover('blob:test');
    await tick(); f.expire(); await assert.rejects(pending); assert.ok(f.calls.some(row => row[0] === 'abort'));
    assert.equal(f.readers[0].onload, null); assert.equal(f.timers.size, 0);
  });
  await test('Cover preparation precedes journal/event writes and freezes the durable value', async () => {
    const f = formFixture('event', { local: true, media: true }), order = [];
    f.globals.prepareLocalEventCover = async () => { order.push('prepare'); return inline; };
    f.globals.retainLocalEventRecovery = async (_, event) => { order.push('journal'); assert.equal(event.cover, inline); };
    f.globals.prependLocalEvent = async event => { order.push('event'); assert.equal(event.cover, inline); };
    await f.save(); assert.deepEqual(order, ['prepare', 'journal', 'event']); assert.equal(f.globals.localEventAttempt.current.cover, inline);
    assert.ok(Object.isFrozen(f.globals.localEventAttempt.current)); assert.ok(f.effects.some(row => row[0] === 'CoverImageUrl' && row[1] === inline));
  });
  await test('Expired image leaves an editable draft with no attempt, journal or event write', async () => {
    const f = formFixture('event', { local: true, media: true }); let writes = 0;
    f.globals.prepareLocalEventCover = async () => { throw Error('expired'); };
    f.globals.retainLocalEventRecovery = async () => { writes++; }; await f.save();
    assert.equal(writes, 0); assert.equal(f.calls.includes('create'), false); assert.equal(f.globals.localEventAttempt.current, undefined);
    assert.equal(f.globals.isLocalEventPending, false); assert.equal(f.globals.submitPending.current, false);
    assert.equal(f.effects.find(row => row[0] === 'alert')[1][0], 'Could not save cover');
  });
  for (const reject of [false, true]) await test(`Account departure during cover preparation ignores late ${reject ? 'error' : 'success'}`, async () => {
    let settle; const f = formFixture('event', { local: true, media: true });
    f.globals.prepareLocalEventCover = () => new Promise((resolve, fail) => { settle = reject ? () => fail(Error('failed')) : () => resolve(inline); });
    const pending = f.save(); await tick(); const before = f.effects.length; f.stale(); settle(); await pending;
    assert.equal(f.effects.length, before); assert.equal(f.calls.includes('create'), false); assert.equal(f.globals.localEventAttempt.current, undefined);
  });
  await test('Double press during conversion only starts one preparation', async () => {
    let resolve, count = 0; const f = formFixture('event', { local: true, media: true });
    f.globals.prepareLocalEventCover = () => { count++; return new Promise(done => { resolve = done; }); };
    const pending = f.save(); await tick(); await f.save(); resolve(inline); await pending;
    assert.equal(count, 1); assert.equal(f.calls.filter(row => row === 'create').length, 1);
  });
  await test('Pending retry checks the same event without converting or replacing its cover', async () => {
    let count = 0; const f = formFixture('event', { local: true, media: true, create: async () => { throw Error('uncertain'); } });
    f.globals.prepareLocalEventCover = async () => { count++; return inline; }; await f.save();
    const attempt = f.globals.localEventAttempt.current; await f.save();
    assert.equal(count, 1); assert.equal(f.globals.localEventAttempt.current, attempt); assert.equal(f.calls.filter(row => row === 'create').length, 1);
  });
  await test('Live publication never uses local cover preparation', async () => {
    const f = formFixture('event', { media: true }); f.globals.prepareLocalEventCover = () => { throw Error('Must not run'); };
    await f.save(); assert.ok(f.effects.some(row => row[0] === 'navigate'));
  });
  for (const state of ['editable', 'picker', 'submit', 'pending', 'stale']) await test(`Selected cover removal respects ${state} state`, async () => {
    const f = formFixture('event', { local: true, media: true });
    if (state === 'picker') f.globals.pickerPending.current = true;
    if (state === 'submit') f.globals.submitPending.current = true;
    if (state === 'pending') f.globals.localEventAttempt.current = {};
    if (state === 'stale') f.stale();
    expression('event', 'clearCoverImage', f.globals, true)();
    assert.equal(f.effects.some(row => row[0] === 'CoverImageUrl' && row[1] === ''), state === 'editable');
  });
  await test('Durable cover survives recovery reload and draft cleanup without erasing the published image', async () => {
    const f = formFixture('event', { local: true, media: true }), store = storageFixture();
    f.globals.prepareLocalEventCover = fixture().api.prepareLocalEventCover; f.globals.coverImageUrl = 'blob:test';
    f.globals.retainLocalEventRecovery = store.api.retainLocalEventRecovery;
    f.globals.prependLocalEvent = async event => { await store.events.prependLocalEvent(event); throw Error('lost ack'); };
    await f.save(); store.reload(); const saved = await store.api.readLocalEventRecovery('a');
    assert.equal(saved.event.cover, inline); await store.api.clearLocalEventRecovery('a', saved.event);
    assert.equal(await store.api.readLocalEventRecovery('a'), null); assert.equal((await store.events.fetchLocalEvent(saved.event.id)).cover, inline);
  });
  console.log(JSON.stringify({ status: results.every(row => row.status === 'PASS') ? 'PASS' : 'FAIL', results }, null, 2));
  if (results.some(row => row.status === 'FAIL')) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
