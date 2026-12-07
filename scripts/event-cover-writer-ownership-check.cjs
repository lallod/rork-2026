const assert = require('node:assert/strict');
const { fixture, jpeg } = require('./native-event-cover-check.cjs');
const results = [];
const old = Date.now() - 14 * 86400000;
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
async function suspended(options = {}) {
  const files = new Map(), metadata = new Map(), gate = deferred();
  const writer = fixture({ files, metadata, beforeMove: () => gate.promise, ...options });
  const pending = writer.prepareLocalEventCover('file:///cache/source.jpg', writer.scope);
  await tick(); const part = [...files.keys()].find(uri => uri.endsWith('.part'));
  assert.ok(part); metadata.set(part, { created: old, modified: old });
  const cleaner = fixture({ files, metadata });
  return { writer, cleaner, pending, part, files, metadata, gate };
}
async function main() {
  await test('Second runtime cannot delete scratch still owned by a suspended writer', async () => {
    const f = await suspended();
    const result = await f.cleaner.cleanupLocalEventCovers(f.cleaner.scope);
    const retained = f.files.has(f.part); f.gate.resolve();
    let saved; try { saved = await f.pending; } catch { /* Baseline loses the scratch. */ }
    assert.ok(retained, 'The second runtime deleted the active writer file');
    assert.equal(result.removed, 0); assert.deepEqual(f.files.get(saved), jpeg);
  });
  await test('Timed-out caller does not release another runtime cleanup protection before native work settles', async () => {
    const f = await suspended(); f.writer.expire(); await assert.rejects(f.pending);
    const result = await f.cleaner.cleanupLocalEventCovers(f.cleaner.scope);
    const retained = f.files.has(f.part); f.gate.resolve(); await tick();
    assert.ok(retained, 'The timed-out operation lost its still-active scratch');
    assert.equal(result.removed, 0);
  });
  await test('Marker exists before scratch creation and is removed after verified completion', async () => {
    let sawScratch = false;
    const f = fixture({ onCreate: (uri, files) => {
      if (!uri.endsWith('.part')) return;
      sawScratch = true; assert.ok(files.has(uri.replace(/\.part$/, '.active')));
    } });
    const saved = await f.prepareLocalEventCover('file:///cache/source.jpg', f.scope);
    assert.ok(sawScratch); assert.deepEqual([...f.files.keys()], [saved]);
    assert.ok(f.calls.findIndex(([name, uri]) => name === 'create' && uri.endsWith('.active'))
      < f.calls.findIndex(([name, uri]) => name === 'create' && uri.endsWith('.part')));
  });
  await test('Marker creation failure never exposes unclaimed scratch or deletes another marker', async () => {
    const f = fixture({ createError: true });
    await assert.rejects(f.prepareLocalEventCover('file:///cache/source.jpg', f.scope));
    assert.equal(f.calls.some(([name, uri]) => name === 'create' && uri.endsWith('.part')), false);
    assert.equal(f.calls.some(([name]) => name === 'delete'), false);
    assert.equal(f.files.size, 1); assert.ok([...f.files.keys()][0].endsWith('.active'));
  });
  await test('Ambiguous scratch creation retains the marker and never deletes the unacknowledged file', async () => {
    const f = fixture({ onCreate: (uri, files) => {
      if (uri.endsWith('.part')) { files.set(uri, jpeg); throw Error('ambiguous create'); }
    } });
    await assert.rejects(f.prepareLocalEventCover('file:///cache/source.jpg', f.scope));
    assert.equal(f.files.size, 2); assert.ok([...f.files.keys()].some(uri => uri.endsWith('.part')));
    assert.equal(f.calls.some(([name]) => name === 'delete'), false);
  });
  for (const failure of ['writeError', 'moveError']) await test(`${failure} clears owned marker and scratch without widening cleanup`, async () => {
    const f = fixture({ [failure]: true });
    await assert.rejects(f.prepareLocalEventCover('file:///cache/source.jpg', f.scope));
    assert.equal(f.files.size, 0);
    assert.equal(f.calls.filter(([name]) => name === 'delete').length, 2);
  });
  await test('Failed marker removal does not make a successful image save fail', async () => {
    const f = fixture({ failDelete: uri => uri.endsWith('.active') });
    const saved = await f.prepareLocalEventCover('file:///cache/source.jpg', f.scope);
    assert.deepEqual(f.files.get(saved), jpeg); assert.equal(f.files.size, 2);
    assert.equal(f.calls.some(([name, uri]) => name === 'delete' && uri === saved), false);
  });
  await test('Failed scratch removal releases a settled claim so a later cleanup can retry', async () => {
    const f = fixture({ moveError: true, failDelete: uri => uri.endsWith('.part') });
    await assert.rejects(f.prepareLocalEventCover('file:///cache/source.jpg', f.scope));
    const part = [...f.files.keys()].find(uri => uri.endsWith('.part')); assert.ok(part);
    assert.ok(f.files.has(part.replace(/\.part$/, '.released')));
    const cleaner = fixture({ files: f.files, metadata: new Map([[part, { created: old, modified: old }]]) });
    assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 1);
    assert.equal(f.files.size, 0);
  });
  await test('Failed scratch and claim cleanup preserves both for later investigation', async () => {
    const f = fixture({ writeError: true, deleteError: true });
    await assert.rejects(f.prepareLocalEventCover('file:///cache/source.jpg', f.scope));
    const part = [...f.files.keys()].find(uri => uri.endsWith('.part'));
    assert.ok(part); const cleaner = fixture({ files: f.files, metadata: new Map([[part, { created: old, modified: old }]]) });
    const result = await cleaner.cleanupLocalEventCovers(cleaner.scope);
    assert.equal(result.removed, 0); assert.equal(result.retained, 1); assert.equal(f.files.size, 3);
  });
  await test('Old or empty claims are not expired after an apparent runtime restart', async () => {
    const f = await suspended(), claim = f.part.replace(/\.part$/, '.active');
    f.metadata.set(claim, { created: old, modified: old });
    const restarted = fixture({ files: f.files, metadata: f.metadata });
    const result = await restarted.cleanupLocalEventCovers(restarted.scope);
    assert.equal(result.removed, 0); assert.equal(result.retained, 1);
    assert.ok(f.files.has(claim)); f.gate.resolve(); await f.pending;
  });
  await test('An unreadable claim prevents deletion and returns incomplete cleanup', async () => {
    const f = await suspended(), cleaner = fixture({ files: f.files, metadata: f.metadata, existsError: uri => uri.endsWith('.active') });
    const result = await cleaner.cleanupLocalEventCovers(cleaner.scope);
    assert.equal(result.status, 'skipped'); assert.equal(result.removed, 0);
    assert.ok(f.files.has(f.part)); f.gate.resolve(); await f.pending;
  });
  for (const response of ['different-uri', 'missing-exists']) await test(`Ambiguous claim metadata cannot authorize deletion: ${response}`, async () => {
    const f = await suspended(), cleaner = fixture({ files: f.files, metadata: f.metadata,
      info: uri => response === 'different-uri' ? { uri: 'file:///other', exists: false } : { uri },
    });
    assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 0);
    assert.ok(f.files.has(f.part)); f.gate.resolve(); await f.pending;
  });
  await test('One active claim does not block cleanup of an unrelated abandoned scratch file', async () => {
    const f = await suspended();
    const other = f.part.replace(/[^/]+$/, '87654321-1234-1234-1234-123456789abc.part');
    f.files.set(other, jpeg); f.files.set(other.replace(/\.part$/, '.released'), new Uint8Array());
    f.metadata.set(other, { created: old, modified: old });
    const result = await f.cleaner.cleanupLocalEventCovers(f.cleaner.scope);
    assert.equal(result.removed, 1); assert.equal(result.retained, 1);
    assert.ok(f.files.has(f.part)); assert.equal(f.files.has(other), false);
    f.gate.resolve(); await f.pending;
  });
  await test('Account departure does not end ownership of a still-running native move', async () => {
    const f = await suspended(); f.writer.stale();
    assert.equal((await f.cleaner.cleanupLocalEventCovers(f.cleaner.scope)).removed, 0);
    f.gate.resolve(); await assert.rejects(f.pending); await tick();
    assert.ok([...f.files.keys()].some(uri => uri.endsWith('.jpg')));
    assert.equal([...f.files.keys()].some(uri => uri.endsWith('.active')), false);
  });
  await test('Concurrent identical images have independent writer claims and preserve the shared final file', async () => {
    const files = new Map(), metadata = new Map(), oneGate = deferred(), twoGate = deferred();
    const one = fixture({ files, metadata, beforeMove: () => oneGate.promise });
    const two = fixture({ files, metadata, beforeMove: () => twoGate.promise });
    const a = one.prepareLocalEventCover('file:///cache/one.jpg', one.scope);
    const b = two.prepareLocalEventCover('file:///cache/two.jpg', two.scope); await tick();
    assert.equal([...files.keys()].filter(uri => uri.endsWith('.active')).length, 2);
    for (const uri of files.keys()) metadata.set(uri, { created: old, modified: old });
    const cleaner = fixture({ files, metadata });
    assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 0);
    oneGate.resolve(); const first = await a;
    assert.equal([...files.keys()].filter(uri => uri.endsWith('.active')).length, 1);
    assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 0);
    twoGate.resolve(); assert.equal(await b, first); assert.deepEqual(files.get(first), jpeg);
    assert.deepEqual([...files.keys()], [first]);
  });
  await test('Lost move acknowledgement cleans only its claim and retains verified final bytes', async () => {
    const f = fixture({ lostAck: true }), saved = await f.prepareLocalEventCover('file:///cache/source.jpg', f.scope);
    assert.deepEqual([...f.files.keys()], [saved]); assert.deepEqual(f.files.get(saved), jpeg);
  });
  await test('Old unmarked scratch from an unknown or legacy runtime is preserved', async () => {
    const f = await suspended(); f.files.delete(f.part.replace(/\.part$/, '.active'));
    const result = await f.cleaner.cleanupLocalEventCovers(f.cleaner.scope);
    assert.equal(result.removed, 0); assert.equal(result.retained, 1);
    assert.ok(f.files.has(f.part)); f.gate.resolve(); await f.pending;
  });
  await test('An active claim wins even if a completion receipt is also present', async () => {
    const f = await suspended(); f.files.set(f.part.replace(/\.part$/, '.released'), new Uint8Array());
    assert.equal((await f.cleaner.cleanupLocalEventCovers(f.cleaner.scope)).removed, 0);
    assert.ok(f.files.has(f.part)); f.gate.resolve(); await f.pending;
  });
  await test('Failure to record completion retains the active claim and unfinished file', async () => {
    const f = fixture({ moveError: true, failDelete: uri => uri.endsWith('.part'),
      onCreate: uri => { if (uri.endsWith('.released')) throw Error('receipt storage failed'); },
    });
    await assert.rejects(f.prepareLocalEventCover('file:///cache/source.jpg', f.scope));
    const part = [...f.files.keys()].find(uri => uri.endsWith('.part'));
    assert.ok(part); assert.ok(f.files.has(part.replace(/\.part$/, '.active')));
    assert.equal(f.files.size, 2);
    const cleaner = fixture({ files: f.files, metadata: new Map([[part, { created: old, modified: old }]]) });
    assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 0);
  });
  for (const kind of ['wrong-uri', 'missing-exists', 'missing', 'unreadable']) await test(`Unproven completion never authorizes scratch deletion: ${kind}`, async () => {
    const f = fixture({ moveError: true, failDelete: uri => uri.endsWith('.part') });
    await assert.rejects(f.prepareLocalEventCover('file:///cache/source.jpg', f.scope));
    const part = [...f.files.keys()].find(uri => uri.endsWith('.part'));
    const cleaner = fixture({ files: f.files, metadata: new Map([[part, { created: old, modified: old }]]), info: (uri, files) => {
      if (!uri.endsWith('.released')) return { uri, exists: files.has(uri) };
      if (kind === 'unreadable') throw Error('receipt unreadable');
      if (kind === 'wrong-uri') return { uri: 'file:///elsewhere', exists: true };
      if (kind === 'missing-exists') return { uri };
      return { uri, exists: false };
    } });
    assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 0); assert.ok(f.files.has(part));
  });
  await test('Completion-receipt deletion failure reports partial cleanup without removing a final image', async () => {
    const f = fixture({ moveError: true, failDelete: uri => uri.endsWith('.part') });
    await assert.rejects(f.prepareLocalEventCover('file:///cache/source.jpg', f.scope));
    const part = [...f.files.keys()].find(uri => uri.endsWith('.part'));
    const cleaner = fixture({ files: f.files, metadata: new Map([[part, { created: old, modified: old }]]), failDelete: uri => uri.endsWith('.released') });
    const result = await cleaner.cleanupLocalEventCovers(cleaner.scope);
    assert.equal(result.status, 'skipped'); assert.equal(result.removed, 1);
    assert.equal(f.files.has(part), false); assert.ok(f.files.has(part.replace(/\.part$/, '.released')));
  });
  console.log(JSON.stringify({ check: 'event-cover-writer-ownership', total: results.length,
    passed: results.filter(row => row.status === 'PASS').length, results }, null, 2));
  if (results.some(row => row.status === 'FAIL')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
