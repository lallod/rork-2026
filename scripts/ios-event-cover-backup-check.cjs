const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { fixture, jpeg } = require('./native-event-cover-check.cjs');
const results = [];
const root = 'file:///documents/kurdlove-event-covers-v1/';
const owner = 'a'.repeat(64), name = 'b'.repeat(64) + '.jpg';
const tick = () => new Promise(resolve => setImmediate(resolve));
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
async function main() {
  await test('iOS protects the empty scratch, saved scratch and moved target before acknowledging', async () => {
    const f = fixture(), saved = await f.prepareLocalEventCover('file:///cache/picker.jpg', f.scope);
    assert.equal(f.backupCalls.length, 4);
    assert.deepEqual(f.backupCalls[0], ['directory', saved.split('/').at(-2), 0]);
    assert.match(f.backupCalls[1][2], /\.part$/); assert.equal(f.backupCalls[1][3], 0);
    assert.equal(f.backupCalls[2][2], f.backupCalls[1][2]); assert.equal(f.backupCalls[2][3], jpeg.length);
    assert.equal(f.backupCalls[3][2], saved.split('/').at(-1)); assert.equal(f.backupCalls[3][3], jpeg.length);
  });
  for (const module of [null, { policyVersion: 0 }, { policyVersion: 2 }, { policyVersion: '1' }, { policyVersion: 1 }]) {
    await test(`Missing/old/broken native module fails closed: ${JSON.stringify(module)}`, async () => {
      const f = fixture({ backupModule: module });
      await assert.rejects(f.prepareLocalEventCover('file:///cache/picker.jpg', f.scope), /^Error: Could not save cover$/);
      assert.equal(f.files.size, 0); assert.equal(f.calls.some(row => ['create', 'write', 'directory'].includes(row[0])), false);
    });
  }
  for (const value of [false, undefined, null, 1, 'true', Promise.resolve(true)]) {
    await test(`Only synchronous true acknowledges native protection: ${String(value)}`, async () => {
      const f = fixture({ backup: () => value });
      await assert.rejects(f.prepareLocalEventCover('file:///cache/picker.jpg', f.scope)); assert.equal(f.files.size, 0);
    });
  }
  for (const phase of ['directory', 'empty-scratch', 'saved-scratch', 'target']) {
    await test(`Protection failure at ${phase} preserves ownership and never hands off`, async () => {
      let handoffs = 0, scratchCalls = 0;
      const f = fixture({ backup: (operation, owner, name) => {
        if (name?.endsWith('.part')) scratchCalls++;
        if ((phase === 'directory' && operation === 'directory') || (phase === 'empty-scratch' && scratchCalls === 1)
          || (phase === 'saved-scratch' && scratchCalls === 2) || (phase === 'target' && name?.endsWith('.jpg'))) {
          throw Error('private path /owner/token in native failure');
        }
        return true;
      } });
      await assert.rejects(f.prepareLocalEventCover('file:///cache/picker.jpg', { ...f.scope, onPrepared: () => handoffs++ }), /^Error: Could not save cover$/);
      assert.equal(handoffs, 0);
      assert.ok(![...f.files.keys()].some(key => /\.(active|part|ref)$/.test(key)));
      if (phase === 'directory') assert.equal(f.files.size, 0);
      if (phase === 'empty-scratch') assert.equal(f.calls.filter(row => row[0] === 'write').length, 0);
      if (phase === 'target') assert.equal([...f.files.keys()].filter(key => key.endsWith('.jpg')).length, 1);
      assert.ok(!f.calls.some(row => row[0] === 'delete' && row[1].endsWith('.jpg')));
    });
  }
  await test('Failed target protection is retryable without another copy or data loss', async () => {
    let fail = true;
    const f = fixture({ backup: (_, owner, name) => { if (fail && name?.endsWith('.jpg')) throw Error('disk metadata error'); return true; } });
    await assert.rejects(f.prepareLocalEventCover('file:///cache/picker.jpg', f.scope));
    const saved = [...f.files.keys()].find(key => key.endsWith('.jpg'));
    const writes = f.calls.filter(row => row[0] === 'write').length;
    fail = false;
    assert.equal(await f.prepareLocalEventCover(saved, f.scope), saved);
    assert.equal(f.calls.filter(row => row[0] === 'write').length, writes);
    assert.deepEqual(f.files.get(saved), jpeg);
  });
  await test('An existing managed image is protected again after process reload', async () => {
    const initial = fixture(), saved = await initial.prepareLocalEventCover('file:///cache/picker.jpg', initial.scope);
    const reopened = fixture({ files: initial.files, decodeError: true });
    assert.equal(await reopened.prepareLocalEventCover(saved, reopened.scope), saved);
    assert.equal(reopened.backupCalls.length, 2);
    assert.ok(reopened.backupCalls.every(row => row[0] === 'file' && row[2] === saved.split('/').at(-1)));
    const missing = fixture({ files: initial.files, backupModule: null });
    await assert.rejects(missing.prepareLocalEventCover(saved, missing.scope));
    assert.equal(missing.calls.some(row => ['read', 'delete', 'write'].includes(row[0])), false);
  });
  await test('Duplicate-byte picker saves still reapply the destination file policy', async () => {
    const f = fixture(), saved = await f.prepareLocalEventCover('file:///cache/a.jpg', f.scope);
    f.backupCalls.length = 0;
    assert.equal(await f.prepareLocalEventCover('file:///cache/b.jpg', f.scope), saved);
    assert.equal(f.backupCalls.length, 1); assert.equal(f.backupCalls[0][2], saved.split('/').at(-1));
  });
  await test('Lost move acknowledgement still requires successful backup protection', async () => {
    const f = fixture({ lostAck: true }), saved = await f.prepareLocalEventCover('file:///cache/a.jpg', f.scope);
    assert.equal(f.backupCalls.filter(row => row[2] === saved.split('/').at(-1)).length, 2);
  });
  for (const exit of ['account', 'timeout']) await test(`A move finishing after ${exit} still protects bytes but does not acknowledge`, async () => {
    let release;
    const f = fixture({ beforeMove: () => new Promise(resolve => { release = resolve; }) });
    const operation = f.prepareLocalEventCover('file:///cache/a.jpg', f.scope); await tick();
    if (exit === 'timeout') { f.expire(); await assert.rejects(operation); } else f.stale();
    release(); await assert.rejects(operation); await tick();
    assert.ok(f.backupCalls.some(row => row[0] === 'file' && row[2].endsWith('.jpg'))); assert.equal(f.files.size, 1);
  });
  await test('Scratch cleanup failure retains only the original claim/release evidence', async () => {
    const f = fixture({ deleteError: true, backup: (_, owner, name) => { if (name?.endsWith('.part')) throw Error('attribute failed'); return true; } });
    await assert.rejects(f.prepareLocalEventCover('file:///cache/a.jpg', f.scope));
    assert.equal(f.files.size, 3); assert.ok([...f.files.keys()].every(key => /\.(active|released|part)$/.test(key)));
    assert.equal(f.calls.some(row => row[0] === 'write'), false);
  });
  for (const source of ['', 'https://example.test/a.jpg', 'http://example.test/a.jpg']) await test(`Remote/empty reference is unchanged without iOS module: ${source}`, async () => {
    const f = fixture({ backupModule: null }); assert.equal(await f.prepareLocalEventCover(source), source); assert.deepEqual(f.calls, []);
  });
  await test('Android retains its existing whole-app policy and never loads the iOS module', async () => {
    const f = fixture({ platform: 'android', backupModule: null });
    const saved = await f.prepareLocalEventCover('content://picker/1', f.scope);
    assert.deepEqual(f.files.get(saved), jpeg); assert.deepEqual(f.backupCalls, []);
  });
  for (const reference of [root + '../' + name, root + owner + '/../../' + name, root + owner + '/%2e%2e/' + name,
    root + owner + '/' + name + '\n', root + owner + '/' + name + '\u2028', root + owner + '/' + name + '\u2029',
    root + owner + '/' + name + '?x=1', root + owner + '/' + name + '/',
    root + owner + '/unknown.jpg', root + owner.toUpperCase() + '/' + name, root + owner + '/nested/' + name,
    'file:///documents/other/' + owner + '/' + name, root + owner + '/../../outside', root + owner + '/' + name + '#x']) {
    await test(`iOS bridge rejects unsupported path without a native call: ${reference.slice(-90)}`, async () => {
      const f = fixture(); assert.throws(() => f.backup.protectPrivateEventCoverFile(reference), /^Error: Could not save cover$/);
      assert.deepEqual(f.backupCalls, []);
    });
  }
  for (const directory of [root, root + '../' + owner, root + owner + '/child', root + owner + '\n',
    root + owner + '\u2028', root + owner + '\u2029', root + owner + '?x=1']) {
    await test(`Directory bridge is restricted to an exact owner hash: ${directory.slice(-80)}`, async () => {
      const f = fixture(); assert.throws(() => f.backup.preparePrivateEventCoverDirectory(directory)); assert.deepEqual(f.backupCalls, []);
    });
  }
  await test('The directory bridge tolerates the filesystem trailing slash', async () => {
    const f = fixture(); f.backup.preparePrivateEventCoverDirectory(root + owner + '/');
    assert.deepEqual(f.backupCalls, [['directory', owner, 0]]);
  });
  await test('Native lookup failures are sanitized without preventing Android from loading', async () => {
    class Directory { constructor() { this.uri = root; } }
    const api = loadSource('rork-2026-main/expo/lib/events/privateEventCoverBackup.ios.ts', { imports: {
      'expo-file-system': { Directory, Paths: { document: {} } },
      expo: { requireOptionalNativeModule() { throw Error('secret details'); } },
    } });
    assert.throws(() => api.preparePrivateEventCoverDirectory(root + owner), /^Error: Could not save cover$/);
  });
  const report = { status: results.every(row => row.status === 'PASS') ? 'PASS' : 'FAIL', total: results.length,
    passed: results.filter(row => row.status === 'PASS').length, kind: 'Actual TypeScript with simulated native bridge; not an iOS backup test', results };
  const output = process.env.IOS_BACKUP_CHECK_OUTPUT;
  if (output) { fs.mkdirSync(path.dirname(output), { recursive: true }); fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n'); }
  console.log(JSON.stringify(report, null, 2)); if (report.status !== 'PASS') process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
