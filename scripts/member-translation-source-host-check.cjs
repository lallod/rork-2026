const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { buildSourcePackage } = require('./member-translation-source-package.cjs');
const { examples } = require('./member-translation-source-check.cjs');
const root = path.resolve(__dirname, '..'), base = 'supabase/candidates/b01-member-translation/';
const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const turn = () => new Promise(resolve => setImmediate(resolve));

function harness({ factory, loader, resolve, disposalThrows = false } = {}) {
  const counts = { loads: 0, creates: 0, resolves: 0, disposes: 0 }, timers = new Map();
  let now = 0, sequence = 0;
  const source = { resolve(...args) { counts.resolves++; return resolve ? resolve(...args) : { source: 'en', preserve: [] }; },
    dispose() { counts.disposes++; if (disposalThrows) throw new Error('private detector detail'); } };
  const module = loadSource(base + 'sourceHost.ts', { imports: {
    './localSource.ts': { createLocalTranslationSource: async () => { counts.creates++; return factory ? factory(source) : source; } },
  }, globals: { performance: { now: () => now }, setTimeout: fn => { timers.set(++sequence, fn); return sequence; },
    clearTimeout: id => timers.delete(id) } });
  const host = module.createTranslationSourceHost(async () => { counts.loads++; return loader ? loader() : {}; });
  return { host, counts, timers, source, advance: time => { now += time; }, timeout() { for (const fn of [...timers.values()]) fn(); } };
}

async function main() {
  const results = [];
  const test = async (name, run) => { try { await run(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FAIL', detail: String(error.stack || error) }); } };
  await test('Initialization is lazy, single-flight and shared without an automatic retry', async () => {
    const h = harness(); assert.equal(h.host.getState(), 'idle'); assert.equal(h.host.resolve({}), null);
    assert.equal(h.counts.loads, 0); const first = h.host.initialize(); assert.equal(first, h.host.initialize());
    assert.equal(await first, true); assert.equal(h.host.getState(), 'ready'); assert.equal(await h.host.initialize(), true);
    assert.equal(h.counts.loads, 1); assert.equal(h.counts.creates, 1); assert.equal(h.timers.size, 0);
    h.host.dispose();
  });
  await test('Initialization errors are sanitized and failed initialization cannot retry', async () => {
    for (const failure of ['loader', 'engine']) {
      const h = harness(failure === 'loader' ? { loader: () => { throw new Error('secret-looking test detail'); } }
        : { factory: () => { throw new Error('secret-looking test detail'); } });
      assert.equal(await h.host.initialize(), false); assert.equal(h.host.getState(), 'failed');
      assert.equal(await h.host.initialize(), false); assert.equal(h.counts.loads, 1); assert.equal(h.host.resolve({}), null);
      assert.equal(h.timers.size, 0); h.host.dispose();
    }
  });
  await test('A timed-out loader cannot allocate an engine when its bytes arrive late', async () => {
    let release; const h = harness({ loader: () => new Promise(resolve => { release = resolve; }) });
    const ready = h.host.initialize(); await turn(); h.timeout(); assert.equal(await ready, false);
    release({}); await turn(); assert.equal(h.counts.creates, 0); assert.equal(h.host.getState(), 'failed');
    assert.equal(h.timers.size, 0); h.host.dispose();
  });
  await test('A timed-out or disposed startup disposes its late engine exactly once', async () => {
    for (const action of ['timeout', 'dispose']) {
      let release; const h = harness({ factory: source => new Promise(resolve => { release = () => resolve(source); }) });
      const ready = h.host.initialize(); await turn(); action === 'timeout' ? h.timeout() : h.host.dispose();
      assert.equal(await ready, false); release(); await turn(); assert.equal(h.counts.disposes, 1);
      assert.equal(h.host.getState(), action === 'timeout' ? 'failed' : 'disposed');
      assert.equal(await h.host.initialize(), false); assert.equal(h.timers.size, 0);
    }
  });
  await test('Elapsed startup budget is enforced even when a timer could not preempt synchronous work', async () => {
    let h; h = harness({ factory: source => { h.advance(1501); return source; } });
    assert.equal(await h.host.initialize(), false); assert.equal(h.counts.disposes, 1); assert.equal(h.host.getState(), 'failed');
  });
  await test('Disposing before startup microtasks run prevents resource reads', async () => {
    const h = harness(); const ready = h.host.initialize(); h.host.dispose();
    assert.equal(await ready, false); await turn(); assert.equal(h.counts.loads, 0); assert.equal(h.counts.creates, 0);
    assert.equal(h.timers.size, 0); assert.equal(await h.host.initialize(), false);
  });
  await test('Pre-abort, reentrant access and cancellation during resolution withhold output', async () => {
    let h, nested, cancelled; const controller = new AbortController();
    h = harness({ resolve: () => { nested = h.host.resolve({}); controller.abort(); return { source: 'en', preserve: [] }; } });
    await h.host.initialize(); cancelled = h.host.resolve({}, [], controller.signal);
    assert.equal(nested, null); assert.equal(cancelled, null); assert.equal(h.counts.resolves, 1);
    assert.equal(h.host.resolve({}, [], controller.signal), null); assert.equal(h.counts.resolves, 1); h.host.dispose();
  });
  await test('Over-budget or throwing resolutions close the detector without retry or leaked errors', async () => {
    for (const mode of ['elapsed', 'throw']) {
      let h; h = harness({ resolve: () => { if (mode === 'throw') throw new Error('private text'); h.advance(101); return { source: 'en', preserve: [] }; }, disposalThrows: true });
      await h.host.initialize(); assert.equal(h.host.resolve({}), null); assert.equal(h.counts.disposes, 1);
      assert.equal(h.host.getState(), 'failed'); assert.equal(await h.host.initialize(), false); h.host.dispose();
      assert.equal(h.counts.disposes, 1);
    }
  });
  await test('Disposal during resolve discards the result and remains idempotent', async () => {
    let h; h = harness({ resolve: () => { h.host.dispose(); return { source: 'en', preserve: [] }; } });
    await h.host.initialize(); assert.equal(h.host.resolve({}), null); assert.equal(h.host.getState(), 'disposed');
    h.host.dispose(); assert.equal(h.counts.disposes, 1); assert.equal(h.host.resolve({}), null);
  });
  await test('No translation result is cached across repeated source resolutions', async () => {
    const seen = [], h = harness({ resolve: input => { seen.push(input.text); return { source: 'en', preserve: [] }; } });
    await h.host.initialize(); h.host.resolve({ text: 'first synthetic text' }); h.host.resolve({ text: 'second synthetic text' });
    assert.deepEqual(seen, ['first synthetic text', 'second synthetic text']); assert.equal(h.counts.resolves, 2); h.host.dispose();
  });

  fs.mkdirSync(path.join(root, 'tmp'), { recursive: true });
  const output = fs.mkdtempSync(path.join(root, 'tmp/b01-source-host-'));
  let artifact, deno;
  await test('Pinned engine/model package builds deterministically with no external imports and complete attribution', async () => {
    artifact = await buildSourcePackage(path.join(output, 'package'));
    const repeat = await buildSourcePackage(path.join(output, 'repeat'));
    assert.deepEqual(artifact.manifest.files, repeat.manifest.files);
    assert.ok(artifact.manifest.files.find(file => file.name === 'source-host.mjs').bytes < 4 * 1024 * 1024);
    assert.match(fs.readFileSync(path.join(artifact.destination, 'NOTICE.txt'), 'utf8'), /Attribution-ShareAlike 3.0/);
    assert.match(fs.readFileSync(path.join(artifact.destination, 'LICENSE.fasttext.txt'), 'utf8'), /Facebook/);
    assert.match(fs.readFileSync(path.join(artifact.destination, 'LICENSE.wasm-package.txt'), 'utf8'), /Loreto Parisi/);
    await assert.rejects(buildSourcePackage(artifact.destination), /NEW_LOCAL_OUTPUT_DIRECTORY_REQUIRED/);
    await assert.rejects(buildSourcePackage(path.join(root, 'supabase/functions/unapproved')),
      /NEW_LOCAL_OUTPUT_DIRECTORY_REQUIRED/);
  });
  await test('Corrupted pinned assets reject before artifact creation', async () => {
    const dependency = path.join(root, base, 'node_modules/@echogarden/fasttext-wasm'), altered = path.join(output, 'altered');
    fs.mkdirSync(altered);
    for (const file of ['package.json', 'lid.176.ftz', 'fasttext_wasm.wasm', 'fasttext_wasm.cjs', 'LICENSE'])
      fs.copyFileSync(path.join(dependency, file), path.join(altered, file));
    const file = path.join(altered, 'fasttext_wasm.cjs'), bytes = fs.readFileSync(file); bytes[0] ^= 1; fs.writeFileSync(file, bytes);
    await assert.rejects(buildSourcePackage(path.join(output, 'rejected'), altered), /PINNED_SOURCE_RESOURCE_REQUIRED/);
    assert.equal(fs.existsSync(path.join(output, 'rejected')), false);
  });
  await test('Actual embedded package runs in permission-restricted Deno 1.46 with capped WASM and no Node or Worker dependency', async () => {
    assert.ok(artifact);
    const binary = path.join(root, 'tmp/b01-deno-1.46.3/deno.exe');
    assert.equal(sha256(binary), '15d0a97b5dadbfa632cb773c966d98bd0f48f9add3bc6ad74d78a612ecf0a566');
    const fixture = path.join(artifact.destination, 'source-host-test.mjs');
    fs.copyFileSync(path.join(__dirname, 'fixtures/member-translation-source-host-deno.mjs'), fixture);
    const args = ['run', '--no-config', '--no-npm', '--no-remote', '--cached-only', '--no-prompt', '--no-check',
      '--v8-flags=--max-heap-size=128', fixture, JSON.stringify(examples)];
    const result = spawnSync(binary, args, { encoding: 'utf8', timeout: 20000, windowsHide: true,
      env: { ...process.env, DENO_NO_UPDATE_CHECK: '1', DENO_DIR: path.join(output, 'deno-cache') } });
    assert.equal(result.status, 0, result.stderr || result.error?.message);
    assert.equal(result.stderr.trim(), ''); deno = JSON.parse(result.stdout);
    assert.equal(deno.status, 'LOCAL_DENO_SOURCE_PACKAGE_PASS'); assert.equal(deno.predictions, 90);
    assert.equal(deno.serverBoundNamesChecked, true);
    assert.equal(deno.networkCalls, 0); assert.equal(deno.workerCalls, 0); assert.equal(deno.logCalls, 0);
  });
  const regressions = [];
  for (const [name, args] of [
    ['local-source', ['scripts/member-translation-source-check.cjs']],
    ['local-access', ['scripts/member-translation-access-check.cjs', '--questions']],
    ...(process.argv.includes('--known-names') ? [
      ['runtime-gateway', ['scripts/member-translation-runtime-check.cjs']],
      ['mobile-contract', ['scripts/member-translation-mobile-check.cjs']],
    ] : []),
    ['strict-types', ['node_modules/typescript/bin/tsc', '--noEmit', '--strict', '--target', 'es2022', '--lib', 'es2022,dom',
      '--module', 'esnext', '--moduleResolution', 'bundler', '--allowImportingTsExtensions', '--skipLibCheck', base + 'packagedSource.ts']],
  ]) await test('Relevant regression: ' + name, async () => {
    const result = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', timeout: 120000, windowsHide: true });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    regressions.push({ name, status: 'PASS', command: ['node', ...args], output: name === 'strict-types' ? null : JSON.parse(result.stdout) });
  });
  const sources = ['localSource.ts', 'fasttext.d.ts', 'sourceHost.ts', 'packagedSource.ts', 'contentFields.ts',
    'supabaseAccess.ts', 'memberBoundary.ts', 'pilotTransport.ts', 'pilotContract.ts', 'persistence.sql',
    'memberCommentSource.sql', 'memberReviewSource.sql', 'questionSources.sql',
    'NOTICE.txt', 'LICENSE.fasttext.txt', 'package.json', 'package-lock.json']
    .map(name => base + name).concat(['scripts/member-translation-source-package.cjs', 'scripts/fixtures/member-translation-source-host-deno.mjs',
      'scripts/member-translation-runtime-check.cjs', 'scripts/member-translation-mobile-check.cjs',
      'scripts/member-translation-source-check.cjs', 'scripts/member-translation-access-check.cjs', 'scripts/lib/isolated-source-test.cjs']);
  const receipt = { recordedAt: new Date().toISOString(), taskId: 'B01', status: results.every(item => item.status === 'PASS') ? 'LOCAL_SOURCE_HOST_PASS' : 'LOCAL_SOURCE_HOST_FAIL',
    passedGroups: results.filter(item => item.status === 'PASS').length, totalGroups: results.length, results, deno, regressions,
    sourceFiles: sources.map(file => ({ path: file, sha256: sha256(path.join(root, file)) })), testSha256: sha256(__filename),
    artifact: artifact ? { path: path.relative(root, artifact.destination).replaceAll('\\', '/'), manifest: artifact.manifest,
      manifestSha256: sha256(path.join(artifact.destination, 'manifest.json')) } : null,
    runtime: { version: '1.46.3', source: 'https://github.com/denoland/deno/releases/tag/v1.46.3',
      archiveSha256: 'd9428daa1b3763bdf562054d0fc40832658515b7071c7f7e98d61961adc2d61a',
      executableSha256: '15d0a97b5dadbfa632cb773c966d98bd0f48f9add3bc6ad74d78a612ecf0a566',
      verification: 'Downloaded from official GitHub release over HTTPS; byte count checked against release metadata. Hashes measured locally, not independently signed upstream checksums.',
      installedGlobally: false, networkPermission: false, filesystemPermission: false, processTimeoutMs: 20000 },
    activation: false, deployment: false, memberData: false, providerInferenceCalls: 0,
    documentation: ['https://supabase.com/docs/guides/functions/limits', 'https://supabase.com/docs/guides/functions/wasm',
      'https://docs.deno.com/runtime/reference/permissions/'],
    limits: ['Deno CLI is not the Supabase Edge Runtime; hosted compatibility and resource accounting remain unverified.',
      '64 MiB is the WASM linear-memory cap, not total process memory. JavaScript clock checks cannot interrupt synchronous WASM.',
      'The hosting service must enforce CPU and total-memory limits. No Worker or node:vm isolation is claimed in Supabase.',
      'Synthetic classification tests are not Sorani translation quality acceptance. Provider v2, privacy, hosted authorization and native acceptance remain open.',
      'No source detector is initialized automatically or wired into a live gateway. App translation switches remain off.'],
  };
  if (process.argv.includes('--write-receipt') && receipt.status === 'LOCAL_SOURCE_HOST_PASS')
    fs.writeFileSync(path.join(root, 'docs/verification/b01-cloudflare-pilot-2026-10-16/' +
      (process.argv.includes('--known-names') ? 'local-known-names-2026-10-18.json' : 'local-source-host-2026-10-18.json')),
    JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ status: receipt.status, passedGroups: receipt.passedGroups, totalGroups: results.length, deno,
    artifact: receipt.artifact?.path, failures: results.filter(item => item.status !== 'PASS') }, null, 2));
  if (receipt.status !== 'LOCAL_SOURCE_HOST_PASS') process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
