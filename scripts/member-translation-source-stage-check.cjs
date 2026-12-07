const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { buildStagePackage, assessRemote, validateOutput, credentialVerifier, STAGING_REF, SLUG, FIXTURE } = require('./member-translation-source-stage-prepare.cjs');
const ROOT = path.resolve(__dirname, '..');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const fakeKey = (role = 'service_role', ref = STAGING_REF, signature = 'synthetic-signature-not-a-real-key') =>
  `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ role, ref, iss: 'supabase', exp: 4102444800 })}.${signature}`;

async function main(args) {
  assert.deepEqual(args, ['--check']);
  const { createSourceProbe } = await import(pathToFileURL(path.join(ROOT, FIXTURE)).href);
  const results = [], at = Date.parse('2026-10-18T15:00:00Z');
  const base = { projectRef: STAGING_REF, slug: SLUG, sourceSha256: 'a'.repeat(64), serviceKeySha256: hash(fakeKey()),
    notBefore: new Date(at - 1000).toISOString(), expiresAt: new Date(at + 60000).toISOString(),
    cases: { en: 'Synthetic English fixture only.', nb: 'Synthetic Norwegian fixture only.', ckb: 'Synthetic Sorani fixture only.' } };
  const request = (key = fakeKey(), suffix = '', options = {}) => new Request(
    `https://${STAGING_REF}.supabase.co/functions/v1/${SLUG}${suffix}`, {
      ...options, headers: { ...(key ? { authorization: 'Bearer ' + key } : {}), ...options.headers },
    });
  function harness(options = {}) {
    const seen = [], env = { SUPABASE_URL: `https://${STAGING_REF}.supabase.co`,
      SUPABASE_SERVICE_ROLE_KEY: fakeKey(), ...options.env };
    let loads = 0, initializations = 0;
    const source = { initialize: async () => { initializations++; return true; }, resolve: document => {
      seen.push(document);
      return { source: Object.entries(base.cases).find(([, text]) => text === document.text)?.[0] };
    }, ...options.source };
    const handler = createSourceProbe({ config: { ...base, ...options.config }, env: name => env[name],
      loadSource: async () => { loads++; return source; }, now: () => at,
      runtime: () => ({ deno: 'synthetic-runtime' }), memoryUsage: () => ({ rss: 1234, heapUsed: 456 }),
      ...options.dependencies });
    return { handler, seen, counts: () => ({ loads, initializations }) };
  }
  const check = async (name, run) => { await run(); results.push({ name, status: 'PASS' }); };
  async function expectStatus(handler, input, status) {
    const response = await handler(input);
    assert.equal(response.status, status);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('access-control-allow-origin'), null);
    return response.json();
  }

  await check('Missing, anonymous, forged and oversized credentials cannot load the detector', async () => {
    const h = harness();
    for (const key of [null, fakeKey('anon'), fakeKey('authenticated'), fakeKey('service_role', STAGING_REF, 'forged'), 'x'.repeat(5000)])
      await expectStatus(h.handler, request(key), 401);
    assert.deepEqual(h.counts(), { loads: 0, initializations: 0 });
  });
  await check('Wrong project and missing or malformed pinned verifiers fail closed', async () => {
    for (const options of [{ env: { SUPABASE_URL: 'https://production.invalid' } },
      { env: { SUPABASE_URL: `https://${STAGING_REF}.supabase.co/` } },
      { config: { serviceKeySha256: undefined } }, { config: { serviceKeySha256: fakeKey() } },
      { config: { serviceKeySha256: 'invalid' } },
      { config: { projectRef: 'another-project' } }]) {
      const h = harness(options);
      await expectStatus(h.handler, request(), 503);
      assert.equal(h.counts().loads, 0);
    }
  });
  await check('Only the pinned staging server key works, regardless of runtime-injected aliases', async () => {
    for (const alias of [undefined, fakeKey('anon'), fakeKey('service_role', 'another-project'), 'different-runtime-key']) {
      const h = harness({ env: { SUPABASE_SERVICE_ROLE_KEY: alias } });
      await expectStatus(h.handler, request(fakeKey('anon')), 401);
      await expectStatus(h.handler, request(fakeKey('service_role', STAGING_REF, 'another-valid-looking-signature')), 401);
      assert.equal(h.counts().loads, 0);
      await expectStatus(h.handler, request(), 200);
    }
    for (const invalidKey of [fakeKey('anon'), fakeKey('authenticated'), fakeKey('service_role', 'another-project')]) {
      const h = harness({ config: { serviceKeySha256: hash(invalidKey) } });
      await expectStatus(h.handler, request(invalidKey), 401);
      assert.equal(h.counts().loads, 0);
    }
    const h = harness({ dependencies: { env: name => {
      assert.equal(name, 'SUPABASE_URL', 'The disposable probe must not read runtime server keys');
      return `https://${STAGING_REF}.supabase.co`;
    } } });
    await expectStatus(h.handler, request(), 200);
  });
  await check('Verifier preparation validates the existing staging role and expiry without keeping a key', async () => {
    assert.equal(credentialVerifier(fakeKey()), hash(fakeKey()));
    for (const key of [undefined, fakeKey('anon'), fakeKey('service_role', 'other'), 'not-a-key',
      `${encode({ alg: 'HS256' })}.${encode({ role: 'service_role', ref: STAGING_REF, exp: 1 })}.expired`])
      assert.throws(() => credentialVerifier(key));
  });
  await check('Time windows are finite, absolute and closed outside their bounds', async () => {
    for (const config of [{ expiresAt: new Date(at).toISOString() },
      { notBefore: new Date(at + 1000).toISOString() }]) {
      const h = harness({ config });
      await expectStatus(h.handler, request(), 410);
      assert.equal(h.counts().loads, 0);
    }
    for (const config of [{ expiresAt: 'invalid' }, { expiresAt: new Date(at + 86400000).toISOString() },
      { slug: 'different-function' }, { sourceSha256: 'invalid' }, { cases: { en: 'incomplete' } }]) {
      const h = harness({ config });
      await expectStatus(h.handler, request(), 503);
      assert.equal(h.counts().loads, 0);
    }
  });
  await check('Only fixed GET requests are accepted, with no browser origin or custom input', async () => {
    const h = harness();
    for (const [input, status] of [[request(fakeKey(), '?text=private'), 400],
      [request(fakeKey(), '/other'), 400], [request(fakeKey(), '', { method: 'POST', body: '{}' }), 405],
      [request(fakeKey(), '', { method: 'HEAD' }), 405],
      [request(fakeKey(), '', { headers: { origin: 'https://example.invalid' } }), 400],
      [request(fakeKey(), '', { headers: { 'content-length': '42' } }), 400],
      [request(fakeKey(), '', { headers: { 'transfer-encoding': 'chunked' } }), 400]])
      await expectStatus(h.handler, input, status);
    assert.equal(h.counts().loads, 0);
  });
  await check('Fixed synthetic results omit text and keys; initialization is lazy and reused', async () => {
    const h = harness();
    assert.equal(h.counts().loads, 0);
    const first = await expectStatus(h.handler, request(), 200);
    const second = await expectStatus(h.handler, request(), 200);
    assert.equal(first.instance, second.instance);
    assert.equal(first.invocation, 1); assert.equal(second.invocation, 2);
    assert.deepEqual(first.predictions.map(item => item.actual), ['en', 'nb', 'ckb']);
    assert.deepEqual(h.seen.map(item => item.text), [...Object.values(base.cases), ...Object.values(base.cases)]);
    const serialized = JSON.stringify(first);
    for (const value of [...Object.values(base.cases), fakeKey()]) assert.ok(!serialized.includes(value));
    assert.equal(first.memberContentAccepted, false); assert.equal(first.providerCalls, 0); assert.equal(first.databaseCalls, 0);
    await expectStatus(h.handler, request(), 429);
    assert.deepEqual(h.counts(), { loads: 1, initializations: 2 });
  });
  await check('Overlapping invocations are rejected without duplicate startup', async () => {
    let release, started;
    const hasStarted = new Promise(resolve => { started = resolve; });
    const pending = new Promise(resolve => { release = resolve; });
    const h = harness({ source: { initialize: () => { started(); return pending; } } });
    const first = h.handler(request());
    await hasStarted;
    await expectStatus(h.handler, request(), 429);
    release(true);
    assert.equal((await first).status, 200);
    assert.equal(h.counts().loads, 1);
  });
  await check('Failures are sanitized and terminal in the isolate, with no automatic retry', async () => {
    for (const options of [{ source: { initialize: async () => false } },
      { source: { initialize: async () => { throw new Error('PRIVATE_ERROR'); } } },
      { source: { resolve: () => { throw new Error('PRIVATE_ERROR'); } } },
      { source: { resolve: () => ({ source: 'unknown' }) } }]) {
      const h = harness(options);
      assert.deepEqual(await expectStatus(h.handler, request(), 503), { code: 'SOURCE_PROBE_FAILED' });
      await expectStatus(h.handler, request(), 429);
      assert.equal(h.counts().loads, 1);
    }
  });
  await check('Canceled and expired requests cannot return detector results', async () => {
    const before = new AbortController(); before.abort();
    const h = harness();
    await expectStatus(h.handler, request(fakeKey(), '', { signal: before.signal }), 408);
    assert.equal(h.counts().loads, 0);
    const during = new AbortController();
    const aborted = harness({ source: { initialize: async () => { during.abort(); return true; } } });
    await expectStatus(aborted.handler, request(fakeKey(), '', { signal: during.signal }), 503);
    let time = at;
    const expired = harness({ source: { initialize: async () => { time = at + 60001; return true; } },
      dependencies: { now: () => time } });
    await expectStatus(expired.handler, request(), 503);
    let initialized = false, disposed = false;
    const late = harness({ dependencies: { now: () => time, loadSource: async () => {
      time = at + 60001;
      return { initialize: () => { initialized = true; }, dispose: () => { disposed = true; } };
    } } });
    time = at;
    await expectStatus(late.handler, request(), 503);
    assert.equal(initialized, false); assert.equal(disposed, true);
  });
  await check('Late work is withheld; unavailable memory metrics do not fabricate values', async () => {
    let time = 0;
    const h = harness({ dependencies: { clock: () => (time += 500) } });
    await expectStatus(h.handler, request(), 503);
    const unavailable = harness({ dependencies: { memoryUsage: () => { throw new Error('UNAVAILABLE'); } } });
    const output = await expectStatus(unavailable.handler, request(), 200);
    assert.equal(output.memoryBefore, null); assert.equal(output.memoryAfter, null);
  });
  await check('Metadata baseline preserves functions but never secret values or digests', async () => {
    const functions = [{ slug: 'retained', name: 'retained', id: 'existing-id', status: 'ACTIVE', version: 3,
      verify_jwt: true, ezbr_sha256: 'a'.repeat(64), updated_at: 123 }];
    const secrets = [{ name: 'SUPABASE_URL', value: 'PRIVATE_DIGEST' }, { name: 'SUPABASE_SERVICE_ROLE_KEY', value: 'PRIVATE_KEY' }];
    const baseline = assessRemote(functions, secrets);
    assert.ok(!JSON.stringify(baseline).includes('PRIVATE'));
    assert.throws(() => assessRemote([{ ...functions[0], slug: SLUG }], secrets));
    assert.throws(() => assessRemote([...functions, ...functions], secrets));
    assert.throws(() => assessRemote(functions, [secrets[0]]));
    assert.throws(() => assessRemote(functions, [...secrets, ...secrets]));
  });

  fs.mkdirSync(path.join(ROOT, 'tmp'), { recursive: true });
  const output = path.join(ROOT, 'tmp/b01-source-stage-check-' + crypto.randomUUID());
  let packaged;
  await check('Isolated package retains exact tested detector bytes and JWT protection', async () => {
    packaged = await buildStagePackage({ output, projectRef: STAGING_REF,
      notBefore: base.notBefore, expiresAt: base.expiresAt, serviceKeySha256: base.serviceKeySha256 });
    assert.equal(packaged.manifest.sourceSha256, 'c9b104818d6a42e5789dbadeb4d6f8618a30974e8042a7990fe122c7c18c5e6f');
    const config = fs.readFileSync(path.join(output, 'supabase/config.toml'), 'utf8');
    assert.match(config, /verify_jwt = true/);
    assert.equal(packaged.manifest.deploymentPerformed, false);
    assert.equal(packaged.manifest.sqlIncluded, false);
    assert.equal(packaged.manifest.credentialVerifierIncluded, true);
    assert.equal(packaged.manifest.credentialIncluded, false);
    assert.deepEqual(packaged.manifest.newSecrets, []);
    for (const file of packaged.manifest.artifacts) {
      const bytes = fs.readFileSync(path.join(output, file.file));
      assert.equal(hash(bytes), file.sha256);
      assert.ok(!bytes.toString('utf8').includes(fakeKey()));
      assert.ok(!file.file.endsWith('.sql'));
      const extension = /\.(?:mjs|ts)$/.test(file.file) ? '.js' : path.extname(file.file);
      const scan = require('./lib/artifact-secret-policy.cjs').scanArtifact(bytes.toString('utf8'), extension,
        { projectRef: STAGING_REF });
      assert.deepEqual(scan.findings, [], 'Prepared code must contain no embedded credential patterns');
    }
    const compiled = await require('esbuild').build({ entryPoints: [path.join(output, `supabase/functions/${SLUG}/index.ts`)],
      bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2022', metafile: true });
    assert.ok(Object.values(compiled.metafile.outputs).every(file => file.imports.length === 0));
  });
  await check('Preparation refuses production, overwrites and outputs outside the isolated directory', async () => {
    const options = { output, projectRef: STAGING_REF, notBefore: base.notBefore, expiresAt: base.expiresAt,
      serviceKeySha256: base.serviceKeySha256 };
    await assert.rejects(buildStagePackage({ ...options, projectRef: 'production-project' }));
    await assert.rejects(buildStagePackage(options));
    await assert.rejects(buildStagePackage({ ...options, serviceKeySha256: fakeKey() }));
    assert.throws(() => validateOutput(path.join(ROOT, 'supabase/functions/unapproved')));
    assert.throws(() => validateOutput(path.join(ROOT, 'tmp/b01-source-stage-x/nested')));
  });
  await check('Completed-attempt runner cannot replay under another filename or delete a changed deployment', async () => {
    const { validateAttemptOutput, cleanupIdentity, safeProbeBody } = require('./member-translation-source-stage-run.cjs');
    assert.throws(() => validateAttemptOutput(path.join(ROOT, 'tmp/b01-source-stage-run-unapproved.json')));
    const owned = { id: 'owned', slug: SLUG, name: SLUG, version: 1,
      ezbr_sha256: 'a'.repeat(64), updated_at: 123, verify_jwt: true };
    assert.equal(cleanupIdentity({ ...owned }, owned), true);
    for (const [key, value] of Object.entries({ id: 'replacement', slug: 'other', name: 'other', version: 2,
      ezbr_sha256: 'b'.repeat(64), updated_at: 124, verify_jwt: false }))
      assert.throws(() => cleanupIdentity({ ...owned, [key]: value }, owned));
    assert.deepEqual(safeProbeBody({ code: fakeKey(), message: fakeKey() }), { code: null, message: null });
  });
  const report = { at: new Date().toISOString(), taskId: 'B01', status: 'LOCAL_STAGING_PROBE_PREPARATION_PASS',
    groupsPassed: results.length, results, sourceSha256: packaged.manifest.sourceSha256,
    sources: [__filename, path.join(ROOT, FIXTURE), path.join(ROOT, 'scripts/member-translation-source-stage-prepare.cjs'),
      path.join(ROOT, 'scripts/member-translation-source-stage-run.cjs')]
      .map(file => ({ file: path.relative(ROOT, file).replaceAll('\\', '/'), sha256: hash(fs.readFileSync(file)) })),
    deploymentPerformed: false, hostedAcceptance: false, realCredentialUsed: false,
    limitations: ['Boundary tests use synthetic keys and an injected detector; actual source bytes are hash-checked, not reaccepted.',
      'Existing source/runtime evidence remains unchanged. Hosted protection and behavior still require the separately approved probe.'] };
  fs.writeFileSync(path.join(output, 'check.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ ...report, output: path.relative(ROOT, output) }, null, 2));
}
if (require.main === module) main(process.argv.slice(2)).catch(error => { console.error(error); process.exitCode = 1; });
