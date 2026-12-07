const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const base = 'rork-2026-main/expo/lib/release/';
const policyModule = loadSource(`${base}nativeReleasePolicy.ts`, { globals: { URL } });
const transport = loadSource(`${base}nativeReleaseTransport.ts`, { globals: { URL, TextDecoder } });
const clientModule = loadSource(`${base}nativeReleaseClient.ts`, { imports: {
  './nativeReleasePolicy': policyModule, './nativeReleaseTransport': transport,
} });
const NOW = Date.parse('2026-10-11T12:00:00.000Z');
const SOURCE = 'https://release.example.test/native-policy.json';
const DESTINATION = 'https://release.example.test/install';
const scope = { platform: 'android', applicationId: 'com.kurdlove.app', environment: 'preview',
  projectId: '11111111-1111-4111-8111-111111111111', backendOrigin: 'https://fixture.supabase.co' };
const build = () => ({ scope: { ...scope }, installed: { version: '1.0.0', build: '3' }, allowedUpdateUrls: [DESTINATION] });
const policy = () => ({ schemaVersion: 1, revision: 5, scope: { ...scope }, mode: 'required',
  issuedAt: new Date(NOW - 1000).toISOString(), expiresAt: new Date(NOW + 10000).toISOString(),
  minimum: { version: '1.0.0', build: '4' }, latest: { version: '1.0.0', build: '5' }, updateUrl: DESTINATION });
const defer = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
async function flush() { for (let i = 0; i < 50; i += 1) await Promise.resolve(); }
function fixture(options = {}) {
  const state = { stored: options.stored ?? null, writes: [], reads: [], downloads: [], now: NOW, current: true, next: policy() };
  const client = clientModule.createNativeReleaseClient(options.build ?? build(), options.source ?? SOURCE, {
    now: () => state.now, isCurrent: () => state.current,
    storage: {
      async getItem(key) { state.reads.push(key); await state.beforeRead?.(); return state.stored; },
      async setItem(key, value) { state.writes.push({ key, value }); await state.beforeWrite?.(); state.stored = value; },
    },
    async download(url, signal) { state.downloads.push({ url, signal }); await state.beforeDownload?.(); return state.next; },
  });
  return { state, client, check: signal => client.check(signal ?? new AbortController().signal) };
}
function network(options = {}) {
  const payload = options.bytes ?? new TextEncoder().encode(JSON.stringify(policy()));
  const state = { cancelled: 0, released: 0, calls: [], index: 0 };
  const chunks = options.chunks ?? [payload];
  const reader = { async read() {
    await options.beforeRead?.();
    return state.index < chunks.length ? { done: false, value: chunks[state.index++] } : { done: true };
  }, async cancel() { state.cancelled++; }, releaseLock() { state.released++; } };
  const response = { status: options.status ?? 200, redirected: options.redirected ?? false,
    url: options.responseUrl ?? SOURCE, headers: { get(name) { return name === 'content-type' ? options.type ?? 'application/json'
      : name === 'content-length' ? Object.hasOwn(options, 'length') ? options.length : String(payload.byteLength)
      : name === 'content-encoding' ? options.encoding ?? null : null; } },
    body: options.bodyAbsent ? null : { async cancel() { state.cancelled++; }, getReader: () => reader } };
  const fetcher = async (url, init) => { state.calls.push({ url, init }); return response; };
  return { state, download: signal => transport.downloadNativeReleasePolicy(fetcher, SOURCE, signal ?? new AbortController().signal) };
}
function monitoring(options = {}) {
  const state = { now: NOW, current: true, results: [], checks: [], opened: [], timers: new Map(), timerId: 0 };
  const { createNativeReleaseMonitor } = loadSource(`${base}nativeReleaseMonitor.ts`, { globals: {
    AbortController,
    setTimeout(fn, ms) { const id = ++state.timerId; state.timers.set(id, { fn, at: state.now + ms }); return id; },
    clearTimeout(id) { state.timers.delete(id); },
  } });
  const runtime = createNativeReleaseMonitor({ now: () => state.now, isCurrent: () => state.current,
    onChange: value => state.results.push(value),
    check(signal) { const pending = defer(); state.checks.push({ signal, ...pending }); return pending.promise; },
    async openUrl(url) { state.opened.push(url); await options.open?.(); },
  });
  const result = () => ({ decision: policyModule.evaluateNativeReleasePolicy(policy(), { ...build(), nowMs: state.now, lastAcceptedRevision: 0 }),
    issuedAtMs: NOW - 1000, expiresAtMs: NOW + 10000 });
  const advance = async ms => { state.now += ms; for (const [id, timer] of [...state.timers]) {
    if (timer.at <= state.now) { state.timers.delete(id); timer.fn(); }
  } await flush(); };
  return { state, runtime, result, advance, latest: () => state.results.at(-1) };
}
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function main() {
  await test('Public bounded GET parses actual JSON without session headers or cookies', async () => {
    const f = network(); assert.equal((await f.download()).revision, 5);
    const init = f.state.calls[0].init; assert.equal(init.method, 'GET'); assert.equal(init.credentials, 'omit'); assert.equal(init.redirect, 'error');
    assert.deepEqual(Object.keys(init.headers).sort(), ['Accept', 'Cache-Control']); assert.equal(f.state.released, 1);
  });
  for (const [label, options] of Object.entries({ redirect: { redirected: true }, otherSource: { responseUrl: 'https://other.test/' },
    unavailable: { status: 503 }, html: { type: 'text/html' }, missingStream: { bodyAbsent: true },
    oversizedHeader: { length: '16385' }, badLength: { length: 'not-a-length' }, shortBody: { length: '1' },
    oversizedStream: { length: null, bytes: new Uint8Array(16385) }, invalidJson: { bytes: new TextEncoder().encode('{bad') },
    invalidUtf8: { bytes: new Uint8Array([0xff]) } })) {
    await test(`Transport rejects ${label}`, async () => { const f = network(options); await assert.rejects(f.download()); assert.ok(f.state.cancelled || options.bodyAbsent); });
  }
  await test('Stream without content-length is still byte-bounded', async () => {
    const f = network({ length: null }); assert.equal((await f.download()).revision, 5);
  });
  await test('Compressed wire length is not mistaken for decoded JSON length', async () => {
    const f = network({ length: '100', encoding: 'gzip' }); assert.equal((await f.download()).revision, 5);
    const tooLarge = network({ length: '100', encoding: 'gzip', bytes: new Uint8Array(16385) }); await assert.rejects(tooLarge.download());
  });
  await test('Abort during stream read never returns partial policy', async () => {
    const abort = new AbortController(); const f = network({ beforeRead: () => abort.abort() });
    await assert.rejects(f.download(abort.signal)); assert.equal(f.state.released, 1);
  });
  for (const url of ['http://fixture.test/policy', 'https://u:p@fixture.test/policy', `${SOURCE}?token=x`, `${SOURCE}#fragment`, 'https://fixture.test/', 'not a URL']) {
    await test(`Untrusted source ${url} makes no request`, async () => { const f = fixture({ source: url }); assert.equal(await f.check(), null); assert.equal(f.state.reads.length, 0); });
  }
  await test('Validated live result is persisted in a separate public metadata key', async () => {
    const f = fixture(); assert.equal((await f.check()).decision.status, 'update-required');
    assert.equal(f.state.writes.length, 1); assert.ok(f.state.writes[0].key.startsWith('kurdlove.native-release.v1:'));
    assert.equal(JSON.parse(f.state.stored).revision, 5);
  });
  await test('Offline startup never enforces a cached requirement', async () => {
    const f = fixture({ stored: JSON.stringify(policy()) }); f.state.beforeDownload = () => { throw Error('offline'); };
    assert.equal(await f.check(), null); assert.equal(f.state.writes.length, 0);
  });
  await test('Earlier revision is rejected even when the cached policy expired', async () => {
    const old = policy(); old.revision = 8; old.issuedAt = new Date(NOW - 20000).toISOString(); old.expiresAt = new Date(NOW - 10000).toISOString();
    const f = fixture({ stored: JSON.stringify(old) }); assert.equal(await f.check(), null); assert.equal(f.state.writes.length, 0);
  });
  await test('Same revision with changed contents is rejected and left untouched', async () => {
    const old = policy(); const f = fixture({ stored: JSON.stringify(old) }); f.state.next.latest.build = '6';
    assert.equal(await f.check(), null); assert.equal(f.state.stored, JSON.stringify(old));
  });
  await test('Whitespace and property order do not change the revision identity', async () => {
    const f = fixture({ stored: JSON.stringify(Object.fromEntries(Object.entries(policy()).reverse()), null, 2) });
    assert.equal((await f.check()).decision.status, 'update-required'); assert.equal(f.state.writes.length, 0);
  });
  for (const stored of ['{broken', 'null', '[]', '{}', 'x'.repeat(16385)]) {
    await test(`Unproven cache ${stored.slice(0, 8)} fails open without deleting bytes`, async () => {
      const f = fixture({ stored }); assert.equal(await f.check(), null); assert.equal(f.state.stored, stored); assert.equal(f.state.downloads.length, 0);
    });
  }
  await test('Cache from another environment is not adopted', async () => {
    const old = policy(); old.scope.environment = 'production'; const f = fixture({ stored: JSON.stringify(old) });
    assert.equal(await f.check(), null); assert.equal(f.state.writes.length, 0);
  });
  for (const part of ['platform', 'applicationId', 'environment', 'projectId', 'backendOrigin']) {
    await test(`Metadata key isolates ${part}`, async () => {
      const first = fixture(); await first.check(); const b = build();
      b.scope[part] = { platform: 'ios', applicationId: 'com.other.app', environment: 'production',
        projectId: '22222222-2222-4222-8222-222222222222', backendOrigin: 'https://other.supabase.co' }[part];
      const second = fixture({ build: b }); await second.check(); assert.notEqual(first.state.reads[0], second.state.reads[0]);
    });
  }
  for (const step of ['beforeRead', 'beforeWrite']) {
    await test(`Storage error at ${step} cannot force an update`, async () => {
      const f = fixture(); f.state[step] = () => { throw Error('unavailable storage'); }; assert.equal(await f.check(), null);
    });
  }
  for (const step of ['beforeRead', 'beforeDownload', 'beforeWrite']) {
    await test(`Scope change at ${step} cannot return a stale decision`, async () => {
      const f = fixture(); f.state[step] = () => { f.state.current = false; }; assert.equal(await f.check(), null);
      if (step !== 'beforeWrite') assert.equal(f.state.writes.length, 0);
    });
  }
  await test('Expiry during persistence is rechecked before showing a requirement', async () => {
    const f = fixture(); f.state.beforeWrite = () => { f.state.now += 10001; }; assert.equal(await f.check(), null);
  });
  await test('A stalled operation returns immediately on abort without clearing any data', async () => {
    const f = fixture(); const pending = defer(); f.state.beforeRead = () => pending.promise;
    const abort = new AbortController(); const work = f.check(abort.signal); await flush(); abort.abort();
    assert.equal(await work, null); pending.resolve(); await flush(); assert.equal(f.state.downloads.length, 0); assert.equal(f.state.writes.length, 0);
  });
  await test('Aborted persistence cannot overtake a newer revision write', async () => {
    const f = fixture(); const pending = defer(); f.state.beforeWrite = () => pending.promise;
    const abort = new AbortController(); const first = f.check(abort.signal); await flush(); abort.abort(); assert.equal(await first, null);
    f.state.next = { ...policy(), revision: 6 }; const second = f.check(); await flush(); assert.equal(f.state.downloads.length, 1);
    pending.resolve(); assert.equal((await second).decision.revision, 6); assert.equal(JSON.parse(f.state.stored).revision, 6);
  });
  await test('A higher disabled revision can retire the requirement without data deletion', async () => {
    const f = fixture({ stored: JSON.stringify(policy()) }); f.state.next = { ...policy(), revision: 6, mode: 'disabled', minimum: null, latest: null, updateUrl: null };
    assert.equal((await f.check()).decision.status, 'disabled'); assert.equal(JSON.parse(f.state.stored).revision, 6);
  });
  await test('Monitor does not block startup while network work is pending', async () => {
    const f = monitoring(); f.runtime.setActive(true); assert.equal(f.latest(), null); assert.equal(f.state.checks.length, 1); f.runtime.stop();
  });
  await test('Five-second timeout ignores a late response and aborts its request', async () => {
    const f = monitoring(); f.runtime.setActive(true); await f.advance(5000); assert.equal(f.latest(), null); assert.equal(f.state.checks[0].signal.aborted, true);
    f.state.checks[0].resolve(f.result()); await flush(); assert.equal(f.latest(), null); f.runtime.stop();
  });
  await test('Background clears the decision and rejects the old response', async () => {
    const f = monitoring(); f.runtime.setActive(true); f.runtime.setActive(false); f.state.checks[0].resolve(f.result()); await flush();
    assert.equal(f.latest(), null); f.runtime.stop(); assert.equal(f.state.timers.size, 0);
  });
  await test('Foreground checks again, with short request coalescing', async () => {
    const f = monitoring(); f.runtime.setActive(true); f.runtime.setActive(false); f.runtime.setActive(true); assert.equal(f.state.checks.length, 1);
    await f.advance(5000); assert.equal(f.state.checks.length, 2); f.runtime.stop();
  });
  await test('An expired requirement disappears without needing another navigation', async () => {
    const f = monitoring(); f.runtime.setActive(true); f.state.checks[0].resolve(f.result()); await flush(); assert.equal(f.latest().decision.status, 'update-required');
    await f.advance(10000); assert.equal(f.latest(), null); assert.equal(f.state.checks.length, 2); f.runtime.stop();
  });
  await test('Required update is not dismissed normally; a failed open can be dismissed', async () => {
    const f = monitoring({ open: () => { throw Error('no handler'); } }); f.runtime.setActive(true); f.state.checks[0].resolve(f.result()); await flush();
    f.runtime.dismiss(); assert.equal(f.latest().decision.status, 'update-required'); assert.equal(await f.runtime.openUpdate(), false);
    f.runtime.dismiss(); assert.equal(f.latest(), null); f.runtime.stop();
  });
  await test('Optional update can be dismissed without opening a link', async () => {
    const f = monitoring(); const value = f.result(); value.decision.status = 'update-available'; f.runtime.setActive(true); f.state.checks[0].resolve(value); await flush();
    f.runtime.dismiss(); assert.equal(f.latest(), null); assert.equal(f.state.opened.length, 0); f.runtime.stop();
  });
  await test('Expired, wrong-scope and stopped monitors cannot open a link', async () => {
    for (const kind of ['expired', 'scope', 'stopped']) {
      const f = monitoring(); f.runtime.setActive(true); f.state.checks[0].resolve(f.result()); await flush();
      if (kind === 'expired') f.state.now += 10000; if (kind === 'scope') f.state.current = false; if (kind === 'stopped') f.runtime.stop();
      assert.equal(await f.runtime.openUpdate(), false); assert.equal(f.state.opened.length, 0); f.runtime.stop();
    }
  });
  await test('Rapid update taps open only one exact destination', async () => {
    const pending = defer(); const f = monitoring({ open: () => pending.promise }); f.runtime.setActive(true); f.state.checks[0].resolve(f.result()); await flush();
    const first = f.runtime.openUpdate(); assert.equal(await f.runtime.openUpdate(), false); pending.resolve(); assert.equal(await first, true);
    assert.deepEqual(f.state.opened, [DESTINATION]); f.runtime.stop();
  });
  await test('Stopped monitor suppresses callbacks, aborts request and removes timers', async () => {
    const f = monitoring(); f.runtime.setActive(true); const count = f.state.results.length; f.runtime.stop(); f.state.checks[0].resolve(f.result()); await flush();
    assert.equal(f.state.results.length, count); assert.equal(f.state.timers.size, 0); assert.equal(f.state.checks[0].signal.aborted, true);
  });

  function device(options = {}) {
    const config = options.disabled ? null : { scope: { ...scope }, policyUrl: SOURCE, allowedUpdateUrls: [DESTINATION] };
    const state = { clients: [], monitors: [] };
    const constants = { executionEnvironment: 'standalone', easConfig: { projectId: scope.projectId }, expoConfig: { extra: { eas: { projectId: scope.projectId } }, version: '9.9.9' } };
    const application = { applicationId: scope.applicationId, nativeApplicationVersion: '1.0.0', nativeBuildVersion: '3' };
    const env = { EXPO_PUBLIC_SUPABASE_URL: scope.backendOrigin, EXPO_PUBLIC_AUTH_PROVIDER: 'supabase' };
    options.change?.({ config, constants, application, env });
    const loaded = loadSource(`${base}nativeReleaseDevice.ts`, { globals: { __DEV__: options.dev ?? false, process: { env } }, imports: {
      '@react-native-async-storage/async-storage': { default: {} }, 'expo-application': application, 'expo-constants': { default: constants },
      'expo/fetch': { fetch() { throw Error('Unexpected real fetch'); } },
      'react-native': { Platform: { OS: options.platform ?? 'android' }, Linking: { openURL() { throw Error('Unexpected link'); } } },
      './nativeReleaseConfig': { NATIVE_RELEASE_CONFIGURATION: config }, './nativeReleasePolicy': policyModule,
      './nativeReleaseTransport': transport,
      './nativeReleaseClient': { createNativeReleaseClient(build, url, deps) { state.clients.push({ build, url, deps }); return { check: async () => null }; } },
      './nativeReleaseMonitor': { createNativeReleaseMonitor(deps) { state.monitors.push(deps); return deps; } },
    } });
    return { state, constants, application, env, start: () => loaded.createDeviceNativeReleaseMonitor(() => {}) };
  }
  await test('Device identity uses compiled values, not expoConfig.version', async () => {
    const f = device(); assert.ok(f.start()); assert.equal(f.state.clients[0].build.installed.version, '1.0.0'); assert.equal(f.state.clients[0].build.installed.build, '3');
    f.start(); assert.equal(f.state.clients.length, 1);
  });
  for (const [label, options] of Object.entries({ disabled: { disabled: true }, development: { dev: true }, web: { platform: 'web' },
    expoGo: { change: f => f.constants.executionEnvironment = 'storeClient' }, package: { change: f => f.application.applicationId = 'host.exp.exponent' },
    nativeMissing: { change: f => f.application.nativeBuildVersion = null }, backend: { change: f => f.env.EXPO_PUBLIC_SUPABASE_URL = 'https://other.supabase.co' },
    provider: { change: f => f.env.EXPO_PUBLIC_AUTH_PROVIDER = 'api' }, project: { change: f => f.constants.easConfig.projectId = 'other-project' },
    conflictingProject: { change: f => f.constants.expoConfig.extra.eas.projectId = 'other-project' },
    absentProject: { change: f => { f.constants.easConfig = null; f.constants.expoConfig.extra = {}; } } })) {
    await test(`Device ${label} does no work`, async () => { const f = device(options); assert.equal(f.start(), null); assert.equal(f.state.clients.length, 0); });
  }
  await test('Changed device binding invalidates in-flight work', async () => {
    const f = device(); f.start(); assert.equal(f.state.clients[0].deps.isCurrent(), true);
    f.env.EXPO_PUBLIC_SUPABASE_URL = 'https://other.supabase.co'; assert.equal(f.state.clients[0].deps.isCurrent(), false);
  });
  await test('Actual configuration remains null; root mounts only a sibling notice', async () => {
    const config = loadSource(`${base}nativeReleaseConfig.ts`); assert.equal(config.NATIVE_RELEASE_CONFIGURATION, null);
    const layout = fs.readFileSync('rork-2026-main/expo/app/_layout.tsx', 'utf8');
    assert.ok(layout.includes('<NativeReleaseNotice />')); assert.ok(layout.includes('</Stack>'));
    const source = fs.readFileSync('rork-2026-main/expo/components/NativeReleaseNotice.tsx', 'utf8');
    for (const route of ['/welcome', '/auth', '/legal-consent', '/profile/settings', '/settings-detail', '/report', '/safety']) assert.ok(source.includes(`'${route}'`));
    assert.doesNotMatch(source, /signOut|removeItem|clearStorage|deleteAccount|fetchUpdateAsync/);
  });
  const failures = results.filter(r => r.status === 'FAIL');
  if (process.argv.includes('--json')) {
    const sources = ['nativeReleasePolicy.ts', 'nativeReleaseTransport.ts', 'nativeReleaseClient.ts', 'nativeReleaseMonitor.ts', 'nativeReleaseConfig.ts', 'nativeReleaseDevice.ts']
      .map(name => base + name).concat(['rork-2026-main/expo/components/NativeReleaseNotice.tsx', 'rork-2026-main/expo/app/_layout.tsx', __filename]);
    console.log(JSON.stringify({ task: 'C05/H08', checkedAt: new Date().toISOString(), passed: results.length - failures.length,
      total: results.length, results, sources: sources.map(file => ({ file, sha256: createHash('sha256').update(fs.readFileSync(file)).digest('hex') })),
      scope: 'Actual local policy/client/transport/monitor/device sources with isolated dependencies; no hosted policy, native build or physical acceptance' }, null, 2));
  } else {
    for (const r of results) console.log(`${r.status} ${r.name}${r.detail ? `\n${r.detail}` : ''}`);
    console.log(`Native release runtime: ${results.length - failures.length}/${results.length} checks passed.`);
  }
  if (failures.length) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { fixture, monitoring, policy, build, NOW, SOURCE, DESTINATION };
