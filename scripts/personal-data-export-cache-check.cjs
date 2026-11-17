const assert = require('node:assert/strict');
const { exportCacheFixture } = require('./lib/personal-data-export-fixture.cjs');
const fileName = 'kurdlove-personal-data-2026-09-11.json';
const uuid = '00000000-0000-4000-8000-000000000001';
const payload = JSON.stringify({ fixture: 'private synthetic export' });

async function main() {
  const results = [];
  async function test(name, run) {
    try { await run(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FINDING', message: error.message }); }
  }
  for (const os of ['ios', 'android']) {
    await test(`${os}: shared files survive the chooser and expire after the retention period`, async () => {
      const f = exportCacheFixture(os);
      let shared;
      await f.api.sharePersonalDataExportFile(fileName, payload, async (uri) => { shared = uri; });
      const file = f.state.files[0];
      assert.equal(file.uri, shared);
      assert.equal(file.value, payload);
      f.api.cleanupPersonalDataExportCache();
      assert.equal(file.exists, true);
      f.state.now += f.api.PERSONAL_DATA_EXPORT_RETENTION_MS;
      f.api.cleanupPersonalDataExportCache();
      assert.equal(file.exists, false);
    });
  }
  await test('Active share dialogs are protected even when held beyond retention', async () => {
    const f = exportCacheFixture();
    let resolve;
    const pending = f.api.sharePersonalDataExportFile(fileName, payload, () => new Promise((done) => { resolve = done; }));
    f.state.now += f.api.PERSONAL_DATA_EXPORT_RETENTION_MS * 2;
    f.api.cleanupPersonalDataExportCache();
    assert.equal(f.state.files[0].exists, true);
    resolve();
    await pending;
    f.api.cleanupPersonalDataExportCache();
    assert.equal(f.state.files[0].exists, true);
    f.state.now += f.api.PERSONAL_DATA_EXPORT_RETENTION_MS;
    f.api.cleanupPersonalDataExportCache();
    assert.equal(f.state.files[0].exists, false);
  });
  for (const name of [fileName, `${uuid}-${fileName}`, `1789128000000-${uuid}-${fileName}`]) {
    await test(`Old app-owned filename is removed after restart: ${name}`, async () => {
      const f = exportCacheFixture();
      const file = f.seed(name, { time: f.state.now - f.api.PERSONAL_DATA_EXPORT_RETENTION_MS * 2 });
      f.state.now += f.api.PERSONAL_DATA_EXPORT_RETENTION_MS * 2;
      f.reload().cleanupPersonalDataExportCache();
      assert.equal(file.exists, false);
    });
  }
  await test('Recent files survive restart until their timestamp expires', async () => {
    const f = exportCacheFixture();
    await f.api.sharePersonalDataExportFile(fileName, payload, async () => {});
    f.reload().cleanupPersonalDataExportCache();
    assert.equal(f.state.files[0].exists, true);
  });
  await test('Unrelated files, directories, nested paths, and saved copies are untouched', async () => {
    const f = exportCacheFixture();
    const old = f.state.now - f.api.PERSONAL_DATA_EXPORT_RETENTION_MS * 3;
    const untouched = [
      f.seed('profile-photo.jpg', { time: old }),
      f.seed('kurdlove-personal-data-not-a-date.json', { time: old }),
      f.seed(`${fileName}.bak`, { time: old }),
      f.seed(fileName, { time: old, parent: 'file:///fixture-cache/subdirectory' }),
      f.seed(fileName, { time: old, parent: 'file:///fixture-Downloads' }),
      f.seed(fileName, { time: old, parent: 'file:///fixture-cache/../fixture-Downloads' }),
    ];
    const directory = { uri: `file:///fixture-cache/${fileName}`, name: fileName, delete() { throw new Error('directory deletion must never be called'); } };
    f.state.extraItems.push(directory);
    f.api.cleanupPersonalDataExportCache();
    assert.ok(untouched.every((file) => file.exists));
  });
  await test('Missing legacy file metadata uses the end of its filename date', async () => {
    const f = exportCacheFixture();
    const old = f.seed('kurdlove-personal-data-2026-09-01.json', { time: null });
    const recent = f.seed(fileName, { time: null });
    f.api.cleanupPersonalDataExportCache();
    assert.equal(old.exists, false);
    assert.equal(recent.exists, true);
  });
  await test('A clock rollback does not prematurely delete a recent file', async () => {
    const f = exportCacheFixture();
    await f.api.sharePersonalDataExportFile(fileName, payload, async () => {});
    f.state.now -= f.api.PERSONAL_DATA_EXPORT_RETENTION_MS;
    f.reload().cleanupPersonalDataExportCache();
    assert.equal(f.state.files[0].exists, true);
  });
  await test('Failed writes remove partial private files before opening a share dialog', async () => {
    const f = exportCacheFixture();
    let shares = 0;
    f.state.writeFailure = true;
    await assert.rejects(f.api.sharePersonalDataExportFile(fileName, payload, async () => { shares += 1; }));
    assert.equal(shares, 0);
    assert.equal(f.state.files[0].exists, false);
  });
  await test('Create failures cannot delete an existing file', async () => {
    const f = exportCacheFixture();
    const existing = f.seed(`${f.state.now}-${uuid}-${fileName}`);
    f.state.createFailure = true;
    await assert.rejects(f.api.sharePersonalDataExportFile(fileName, payload, async () => {}));
    assert.equal(existing.exists, true);
  });
  await test('Rejected or cancelled shares still receive bounded cleanup', async () => {
    const f = exportCacheFixture();
    await assert.rejects(f.api.sharePersonalDataExportFile(fileName, payload, async () => { throw new Error('fixture cancelled'); }));
    assert.equal(f.state.files[0].exists, true);
    f.state.now += f.api.PERSONAL_DATA_EXPORT_RETENTION_MS;
    f.api.cleanupPersonalDataExportCache();
    assert.equal(f.state.files[0].exists, false);
  });
  await test('Locked files do not prevent other expired files from being removed', async () => {
    const f = exportCacheFixture();
    const old = f.state.now - f.api.PERSONAL_DATA_EXPORT_RETENTION_MS * 2;
    const locked = f.seed(fileName, { time: old });
    const removable = f.seed(`${uuid}-${fileName}`, { time: old });
    f.state.deleteFailures.add(locked.uri);
    f.api.cleanupPersonalDataExportCache();
    assert.equal(locked.exists, true);
    assert.equal(removable.exists, false);
    f.state.deleteFailures.clear();
    f.api.cleanupPersonalDataExportCache();
    assert.equal(locked.exists, false);
  });
  await test('Unavailable cache or metadata does not crash startup and is retried', async () => {
    const f = exportCacheFixture();
    const old = f.seed(fileName, { time: f.state.now - f.api.PERSONAL_DATA_EXPORT_RETENTION_MS * 2 });
    f.state.listFailure = true;
    f.api.cleanupPersonalDataExportCache();
    f.state.listFailure = false;
    f.state.metadataFailure = true;
    f.api.cleanupPersonalDataExportCache();
    assert.equal(old.exists, true);
    f.state.metadataFailure = false;
    f.api.cleanupPersonalDataExportCache();
    assert.equal(old.exists, false);
  });
  await test('Startup, resume, and foreground intervals clean up; unmount removes listeners', async () => {
    const f = exportCacheFixture();
    const stop = f.api.startPersonalDataExportCleanup();
    assert.equal(f.state.listCalls, 1);
    f.appState('background');
    f.tick();
    assert.equal(f.state.listCalls, 1);
    f.appState('active');
    assert.equal(f.state.listCalls, 2);
    f.tick();
    assert.equal(f.state.listCalls, 3);
    stop();
    assert.equal(f.state.timers.size, 0);
    assert.equal(f.state.listeners.size, 0);
  });
  await test('Concurrent exports use separate files and protect only the active share', async () => {
    const f = exportCacheFixture();
    let resolve;
    await f.api.sharePersonalDataExportFile(fileName, payload, async () => {});
    const pending = f.api.sharePersonalDataExportFile(fileName, payload, () => new Promise((done) => { resolve = done; }));
    assert.notEqual(f.state.files[0].uri, f.state.files[1].uri);
    f.state.now += f.api.PERSONAL_DATA_EXPORT_RETENTION_MS;
    f.api.cleanupPersonalDataExportCache();
    assert.equal(f.state.files[0].exists, false);
    assert.equal(f.state.files[1].exists, true);
    resolve();
    await pending;
  });
  await test('Export filenames cannot escape the cache directory', async () => {
    const f = exportCacheFixture();
    await assert.rejects(f.api.sharePersonalDataExportFile('../private.json', payload, async () => {}));
    assert.equal(f.state.files.length, 0);
  });
  await test('Web runtime never touches native files or registers cleanup listeners', async () => {
    const f = exportCacheFixture('web');
    f.api.cleanupPersonalDataExportCache();
    const stop = f.api.startPersonalDataExportCleanup();
    stop();
    assert.equal(f.state.listCalls, 0);
    assert.equal(f.state.listeners.size, 0);
    assert.equal(f.state.timers.size, 0);
  });
  console.log(JSON.stringify({ scope: 'isolated cache fixtures and clock; no real exports or filesystem deletion', results }, null, 2));
  if (results.some((result) => result.status !== 'PASS')) process.exitCode = 1;
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
