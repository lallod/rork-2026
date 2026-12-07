const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const crypto = require('node:crypto'), http = require('node:http'), net = require('node:net');
const { fork } = require('node:child_process'), esbuild = require('esbuild');
const { PGlite } = require('@electric-sql/pglite');
const { pgcrypto } = require('@electric-sql/pglite/contrib/pgcrypto');
const { load, sha, id } = require('./admin-language-workflow-fixture.cjs');
const root = path.resolve(__dirname, '..'), dir = 'supabase/candidates/c02-language-release/';
const project = 'jajzwkfwuoxkvisvznet', apiOrigin = 'https://capacity.fixture.invalid', adminOrigin = 'https://admin.fixture.invalid';
const authOrigin = `https://${project}.supabase.co`, actor = id(1), keyId = id(30000), key = crypto.randomBytes(32);
const catalogFile = 'apps/web/app/admin/language-catalog.generated.json';
const mappingFile = 'apps/web/app/admin/language-export.generated.json';
const catalog = JSON.parse(fs.readFileSync(path.join(root, catalogFile)));
const mapping = JSON.parse(fs.readFileSync(path.join(root, mappingFile)));
const base = { locale: 'ckb-IQ', catalogHash: catalog.sourceHash, mappingHash: mapping.sourceHash };
const build = { scope: 'c'.repeat(64), sourceHash: catalog.sourceHash, appVersion: '1.0.0', locale: base.locale,
  direction: 'rtl', fallbackLocale: 'en-US', fontId: 'fixture-font', publicOrigin: apiOrigin, sources: catalog.rows.map(row => row.source) };
const jwt = claims => 'e30.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.fixture';
const claims = { sub: actor, role: 'authenticated', aal: 'aal1', exp: Math.floor(Date.now() / 1000) + 3600,
  iss: authOrigin + '/auth/v1', aud: 'authenticated' };
const token = jwt(claims), publicKey = jwt({ role: 'anon', ref: project, exp: claims.exp });
const { createLanguageDraftHandler } = load('supabase/candidates/c02-language-drafts/gateway.ts');
const { createLanguageDraftReadHandler } = load('supabase/candidates/c02-language-drafts/readGateway.ts');
const { createLanguageAdminClient } = load('apps/web/app/admin/languageAdminClient.ts');
const { loadSavedLanguageDraft } = load('apps/web/app/admin/languageSavedDraft.ts');
const checks = [], phases = [], requests = [], fixtureErrors = [], publicResponses = [], sources = new Set([catalogFile, mappingFile,
  'scripts/language-release-capacity-check.cjs', 'scripts/fixtures/language-api-capacity-child.cjs',
  'scripts/admin-language-workflow-fixture.cjs']);
const limits = { oldSpaceMiB: 512, processRssBytes: 512 * 1024 * 1024, activationMs: 20000,
  evidenceUploadMs: 12000, eventLoopDelayMs: 1000, publicResponseBytes: 64 * 1024,
  sourceTimeoutMinMs: 14000, sourceTimeoutMaxMs: 19000, repeatedActivations: 5 };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
async function freePort() {
  const server = net.createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port; await new Promise(resolve => server.close(resolve)); return port;
}
async function main() {
  const attempt = process.argv[2]; assert.match(attempt || '', /^[1-9][0-9]*$/);
  const folder = path.join(root, 'docs/verification/c02-api-capacity-2026-10-22');
  const out = path.join(folder, `attempt-${attempt}.json`), temp = path.join(root, 'tmp/c02-api-capacity', 'attempt-' + attempt);
  assert.equal(fs.existsSync(out) || fs.existsSync(temp), false, 'Keep all earlier attempts');
  fs.mkdirSync(temp, { recursive: true }); fs.mkdirSync(folder, { recursive: true });
  const startedAt = new Date().toISOString(); let db, upstream, child, childEnded, failure, hold, sequence = 0;
  let queue = Promise.resolve(), stdout = '', stderr = '', cleanup = {}, serial = 31000;
  const port = await freePort(), config = { format: 'kurdlove.language-api-runtime.v1', projectRef: project,
    releaseEnabled: true, apiOrigin, adminOrigin, publicKey, port, build, producerKeyId: keyId };
  const check = async (name, run) => { await run(); checks.push({ name, passed: true }); console.log('PASS ' + name); };
  const sql = async (text, params = []) => (await db.query(text, params)).rows;
  const serialSql = run => { const work = queue.then(run); queue = work.catch(() => {}); return work; };
  const rpc = (name, payload, proof) => serialSql(async () => {
    const allowed = ['admin_language_draft_command', 'admin_language_draft_read', 'admin_language_release_read',
      'admin_language_release_evidence', 'admin_language_release_commit']; assert.ok(allowed.includes(name));
    try {
      await db.exec('begin'); await sql("select set_config('request.jwt.claims',$1,true)", [JSON.stringify(claims)]);
      await db.exec('set local role authenticated');
      const value = proof === undefined ? (await sql(`select public.${name}($1::jsonb) value`, [JSON.stringify(payload)]))[0].value
        : (await sql(`select public.${name}($1,$2) value`, [payload, proof]))[0].value;
      await db.exec('commit'); return value;
    } catch (error) { await db.exec('rollback'); throw error; }
  });
  const request = (route, body, headers = {}, method = 'POST') => new Promise((resolve, reject) => {
    const began = performance.now();
    const req = http.request({ host: '127.0.0.1', port, path: route, method, agent: false, headers: {
      Host: new URL(apiOrigin).host, Authorization: 'Bearer ' + token, Origin: adminOrigin,
      'Content-Type': 'application/json', ...headers } }, response => {
      const chunks = []; let size = 0;
      response.on('data', chunk => { size += chunk.length; if (size > limits.publicResponseBytes) response.destroy(); else chunks.push(chunk); });
      response.on('error', reject); response.on('end', () => {
        const text = Buffer.concat(chunks).toString();
        resolve({ status: response.statusCode, text, body: text ? JSON.parse(text) : null, durationMs: performance.now() - began, bytes: size });
      });
    });
    req.on('error', reject); req.setTimeout(35000, () => req.destroy(new Error('CAPACITY_CLIENT_DEADLINE')));
    req.end(body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body));
  });
  const command = operation => ({ format: 'kurdlove.language-release-command.v1', scope: build.scope,
    requestId: id(serial++), expectedSequence: sequence, reason: 'Synthetic local capacity test only', operation });
  const stateRequest = () => request('/admin/language-release/state', { format: 'kurdlove.language-release-state.v1', scope: build.scope });
  let receiver;
  const control = (type, extra = {}) => new Promise((resolve, reject) => {
    assert.equal(receiver, undefined); const timer = setTimeout(() => { receiver = undefined; reject(new Error('CHILD_CONTROL_DEADLINE')); }, 10000);
    receiver = message => { clearTimeout(timer); receiver = undefined; resolve(message); };
    child.send({ type, ...extra });
  });
  const launch = async () => {
    child = fork(path.join(root, 'scripts/fixtures/language-api-capacity-child.cjs'), [path.join(temp, 'api.cjs')], {
      cwd: root, windowsHide: true, execArgv: ['--max-old-space-size=512'], serialization: 'advanced', silent: true,
      env: { SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP } });
    cleanup.apiExited = false;
    child.on('message', message => { if (receiver) receiver(message); });
    child.stdout.on('data', data => { stdout += data; }); child.stderr.on('data', data => { stderr += data; });
    childEnded = new Promise(resolve => { child.on('error', () => resolve({ code: -1 })); child.on('exit', (code, signal) => resolve({ code, signal })); });
    const ready = await control('start', { config, key, upstream: `http://127.0.0.1:${upstream.address().port}` });
    assert.equal(ready.type, 'ready'); assert.notEqual(ready.pid, process.pid); return ready;
  };
  const phase = async (name, run) => {
    await control('reset'); const started = performance.now();
    try { return await run(); }
    finally {
      const { metrics } = await control('metrics'); phases.push({ name, wallMs: performance.now() - started, ...metrics });
      assert.ok(metrics.lifetimeMaxRssBytes < limits.processRssBytes, 'API process exceeded the local RSS budget');
      assert.ok(metrics.eventLoopMaxMs < limits.eventLoopDelayMs, 'API event loop stalled beyond the local budget');
    }
  };
  try {
    await check('Dedicated measured process excludes the database, compiler and fixture from its product bundle', async () => {
      const result = esbuild.buildSync({ absWorkingDir: root, entryPoints: [dir + 'apiRuntime.ts'], bundle: true, write: false,
        platform: 'node', target: 'node22', format: 'cjs', metafile: true, packages: 'external', logLevel: 'silent' });
      for (const file of Object.keys(result.metafile.inputs)) {
        sources.add(file); assert.ok(!/node_modules|(?:pool|server|runtimeEntry|apiKeyMaintenance)\.ts$/.test(file));
      }
      fs.writeFileSync(path.join(temp, 'api.cjs'), result.outputFiles[0].contents);
      for (const entry of ['supabase/candidates/c02-language-drafts/gateway.ts', 'supabase/candidates/c02-language-drafts/readGateway.ts',
        'apps/web/app/admin/languageAdminClient.ts', 'apps/web/app/admin/languageSavedDraft.ts']) {
        const dependencies = esbuild.buildSync({ absWorkingDir: root, entryPoints: [entry], bundle: true, write: false,
          platform: 'node', target: 'node22', format: 'cjs', metafile: true, packages: 'external', logLevel: 'silent' });
        Object.keys(dependencies.metafile.inputs).forEach(file => sources.add(file));
      }
    });
    db = new PGlite({ extensions: { pgcrypto } });
    await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; create schema extensions;
      create extension pgcrypto with schema extensions;
      create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
      create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
      create table public.profiles(user_id uuid primary key,role text,status text,deleted_at timestamptz,is_synthetic_user boolean);
      create table public.admin_actions(id uuid primary key default gen_random_uuid(),admin_id uuid references public.profiles(user_id),
        action text not null,target_type text,target_id uuid,metadata jsonb not null default '{}',created_at timestamptz not null default now());`);
    await sql("insert into public.profiles values($1,'super_admin','active',null,false)", [actor]);
    const sqlFiles = ['supabase/candidates/c02-language-drafts/schema.sql', 'supabase/candidates/c02-language-drafts/read.sql',
      dir + 'storage.sql', dir + 'apiCommit.sql', dir + 'apiAccess.sql', dir + 'apiKeys.sql'];
    await sql("select set_config('kurdlove.c02.target_ref',$1,false)", [project]);
    for (const file of sqlFiles) { sources.add(file); await db.exec(fs.readFileSync(path.join(root, file), 'utf8')); }
    const entries = Object.fromEntries(catalog.rows.map(row => [row.id, { source: row.source, translation: row.source,
      reviewReady: true, reviewOnly: false, reviewClass: 'auth' }]));
    await sql('insert into language_private.catalog_versions(id,locale,catalog_hash,mapping_hash,entries) values($1,$2,$3,$4,$5)',
      [id(10), base.locale, base.catalogHash, base.mappingHash, JSON.stringify(entries)]);
    await sql('insert into language_private.registry(locale,catalog_id,draft_enabled) values($1,$2,true)', [base.locale, id(10)]);
    await sql('insert into language_release_private.scopes(scope,build,enabled) values($1,$2,true)', [build.scope, JSON.stringify(build)]);
    await sql('insert into language_release_private.heads(scope,value) values($1,$2)', [build.scope,
      JSON.stringify({ sequence: 0, release: { scope: build.scope, active: null, fallback: null } })]);
    for (const operation of ['stage', 'activate']) await sql('select language_release_api_private.manage_key($1,$2,$3,$4,$5,$6,$7)',
      [build.scope, id(serial++), operation, keyId, null, 'SYNTHETIC_CAPACITY_FIXTURE', operation === 'stage' ? key : null]);
    upstream = http.createServer(async (req, res) => {
      const started = performance.now();
      const send = (status, value) => { if (!res.destroyed) { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(value)); } };
      try {
        assert.equal(req.headers.authorization, 'Bearer ' + token); assert.equal(req.headers.apikey, publicKey);
        if (req.url === '/auth/v1/user') { assert.equal(req.method, 'GET'); send(200, { id: actor }); return; }
        const name = req.url?.slice('/rest/v1/rpc/'.length);
        assert.ok(['admin_language_release_read', 'admin_language_release_evidence', 'admin_language_release_commit'].includes(name));
        assert.equal(req.method, 'POST'); assert.equal(req.headers['content-profile'], 'public');
        let size = 0; const chunks = [];
        for await (const chunk of req) { size += chunk.length; assert.ok(size <= 17 * 1024 * 1024); chunks.push(chunk); }
        const packet = JSON.parse(Buffer.concat(chunks).toString()), envelope = JSON.parse(packet.payload);
        const observation = { name, operation: envelope.request?.operation, requestBytes: size }; requests.push(observation);
        if (hold && name === 'admin_language_release_read' && envelope.request?.operation === 'source') {
          const current = hold; hold = undefined; current.entered.resolve();
          res.on('close', () => current.closed.resolve()); await current.release.promise;
          if (res.destroyed) { observation.cancelledBeforeSql = true; return; }
        }
        const value = await rpc(name, packet.payload, packet.proof);
        observation.responseBytes = Buffer.byteLength(JSON.stringify(value)); observation.durationMs = performance.now() - started;
        send(200, value);
      } catch (error) {
        fixtureErrors.push({ route: req.url, code: error.code || 'FIXTURE_ERROR' });
        send(/^PT\d{3}$/.test(error.code) ? Number(error.code.slice(2)) : 503, { code: error.code || 'FIXTURE_ERROR', message: 'Fixture request refused' });
      }
    });
    upstream.maxConnections = 8; await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
    const ready = await launch();
    phases.push({ name: 'startup', ...ready.metrics, node: ready.node });
    const authorize = name => async () => ({ execute: async payload => {
      try { return { data: await rpc(name, payload), error: null }; }
      catch (error) { return { data: null, error: { code: error.code, message: error.message } }; }
    } });
    const draftWrite = createLanguageDraftHandler({ authorize: authorize('admin_language_draft_command') });
    const draftRead = createLanguageDraftReadHandler({ authorize: authorize('admin_language_draft_read') });
    const journal = new Map();
    const client = createLanguageAdminClient({ build, base, writeUrl: apiOrigin + '/draft', readUrl: apiOrigin + '/read',
      releaseUrl: apiOrigin + '/admin/language-release', draftEnabled: true, releaseEnabled: true }, {
      session: async () => ({ actorId: actor, token }), journal: {
        getItem: name => journal.get(name) ?? null, setItem: (name, value) => journal.set(name, value), removeItem: name => journal.delete(name) },
      fetch: async (url, init) => {
        const route = new URL(url).pathname;
        if (route === '/draft') return draftWrite(new Request(url, init));
        if (route === '/read') return draftRead(new Request(url, init));
        const result = await request(route, Buffer.from(init.body), Object.fromEntries(new Headers(init.headers)));
        publicResponses.push({ route, status: result.status, bytes: result.bytes, error: result.body?.error });
        return new Response(result.text, { status: result.status, headers: { 'Content-Type': 'application/json' } });
      } });
    const prepareDraft = async (marker, fill) => {
      assert.equal(catalog.rows.length, 4478);
      const receipt = await client.write({ operation: 'create', base, changes: catalog.rows.map(row => ({
        id: row.id, field: 'translation', value: row.source + ' [C02 capacity ' + marker + ']' })) });
      let draft = await loadSavedLanguageDraft(client, receipt.draftId, () => true);
      await client.write({ operation: 'submit', draftId: draft.draft.draftId, expectedRevision: draft.draft.revision });
      draft = await loadSavedLanguageDraft(client, receipt.draftId, () => true);
      const body = Buffer.alloc(10 * 1024 * 1024, fill), hash = sha(body);
      await phase('10MiB-evidence-upload-' + marker, async () => {
        const began = performance.now();
        await client.upload({ draftId: draft.draft.draftId, reviewedRevision: draft.draft.revision,
          snapshotHash: draft.draft.snapshotHash, sha256: hash }, body);
        assert.ok(performance.now() - began < limits.evidenceUploadMs);
      }); body.fill(0);
      await client.write({ operation: 'record-review', draftId: draft.draft.draftId, expectedRevision: draft.draft.revision,
        snapshotHash: draft.draft.snapshotHash, review: { kind: 'self-review', reviewer: 'Synthetic capacity fixture only',
          evidenceHash: hash, reviewedAt: new Date().toISOString(), confirmations: { linguistic: true, context: true, critical: true } } });
      draft = await loadSavedLanguageDraft(client, receipt.draftId, () => true);
      await client.write({ operation: 'approve', draftId: draft.draft.draftId, expectedRevision: draft.draft.revision,
        reviewEvidenceId: draft.revision.reviewEvidenceId });
      return loadSavedLanguageDraft(client, receipt.draftId, () => true);
    };
    let saved;
    await check('All current catalogue rows are saved and reviewed through actual draft RPCs with a maximum-sized retained file',
      async () => { saved = await prepareDraft('initial', 71); });
    const activate = () => ({ ...command('activate'), draftId: saved.draft.draftId, revision: saved.draft.revision });
    const verifyArtifact = async result => {
      assert.equal(result.status, 200, result.text); sequence++;
      assert.equal(result.body.head.sequence, sequence); assert.ok(result.durationMs < limits.activationMs);
      const artifact = (await sql('select artifact from language_release_private.artifacts where sha256=$1',
        [result.body.head.release.active.sha256]))[0].artifact;
      assert.equal(JSON.parse(artifact.body).messages.length, catalog.rows.length);
      assert.equal(sha(artifact.body), result.body.head.release.active.sha256);
    };
    await check('Cold full activation preserves one-work-item admission while health and preflight remain responsive', async () => {
      await phase('cold-activation-with-contention', async () => {
        const gate = { entered: deferred(), release: deferred(), closed: deferred() }; hold = gate;
        const pending = request('/admin/language-release/command', activate());
        await Promise.race([gate.entered.promise, pause(8000).then(() => { throw new Error('SOURCE_NOT_REACHED'); })]);
        try {
          const busy = await stateRequest(); assert.equal(busy.status, 429);
          const health = await request('/healthz', undefined, {}, 'GET'); assert.equal(health.status, 200);
          const preflight = await request('/admin/language-release/command', undefined, { 'Access-Control-Request-Method': 'POST' }, 'OPTIONS');
          assert.equal(preflight.status, 204); assert.ok(health.durationMs < 1000 && preflight.durationMs < 1000);
        } finally { gate.release.resolve(); }
        await verifyArtifact(await pending);
      });
    });
    await check('Five warm full activations and bundled reversals fit the same measured process budget without forced garbage collection', async () => {
      for (let run = 1; run <= limits.repeatedActivations; run++) {
        const bundled = await request('/admin/language-release/command', command('bundled'));
        assert.equal(bundled.status, 200, bundled.text); sequence++;
        assert.equal(bundled.body.head.release.active, null);
        await phase('warm-activation-' + run, async () => verifyArtifact(await request('/admin/language-release/command', activate())));
      }
      const counts = (await sql(`select (select count(*)::int from language_release_private.artifacts) artifacts,
        (select count(*)::int from language_release_private.audit) audit,(select count(*)::int from language_release_private.receipts) receipts`))[0];
      assert.deepEqual(counts, { artifacts: 1 + limits.repeatedActivations, audit: sequence, receipts: sequence });
    });
    await check('Replacing an active full catalogue revalidates both large evidence files and rollback restores the exact previous artifact', async () => {
      const second = await prepareDraft('replacement', 72);
      const previous = (await stateRequest()).body.head.release.active;
      const start = requests.length;
      await phase('active-full-catalogue-replacement', async () => {
        const result = await request('/admin/language-release/command', { ...command('activate'),
          draftId: second.draft.draftId, revision: second.draft.revision });
        await verifyArtifact(result); assert.deepEqual(result.body.head.release.fallback, previous);
      });
      assert.equal(requests.slice(start).filter(row => row.operation === 'source').length, 2);
      await phase('full-catalogue-rollback', async () => {
        const result = await request('/admin/language-release/command', { ...command('rollback'), targetSha256: previous.sha256 });
        await verifyArtifact(result); assert.deepEqual(result.body.head.release.active, previous);
        assert.equal(result.body.head.release.fallback, null);
      });
    });
    await check('A stalled full-source response reaches the real upstream timeout without partial persistence and recovers on retry', async () => {
      const bundled = await request('/admin/language-release/command', command('bundled'));
      assert.equal(bundled.status, 200, bundled.text); sequence++;
      const before = (await sql('select value from language_release_private.heads'))[0].value;
      const retry = activate(), gate = { entered: deferred(), release: deferred(), closed: deferred() }; hold = gate;
      await phase('source-deadline', async () => {
        const pending = request('/admin/language-release/command', retry);
        await Promise.race([gate.entered.promise, pause(8000).then(() => { throw new Error('SOURCE_NOT_REACHED'); })]);
        try {
          const result = await pending; assert.equal(result.status, 503);
          assert.ok(result.durationMs >= limits.sourceTimeoutMinMs && result.durationMs <= limits.sourceTimeoutMaxMs);
          await Promise.race([gate.closed.promise, pause(2000).then(() => { throw new Error('UPSTREAM_NOT_CANCELLED'); })]);
          assert.deepEqual((await sql('select value from language_release_private.heads'))[0].value, before);
          assert.equal((await sql('select count(*)::int n from language_release_private.receipts'))[0].n, sequence);
        } finally { gate.release.resolve(); }
      });
      await phase('full-source-recovery', async () => verifyArtifact(await request('/admin/language-release/command', retry)));
      assert.equal((await stateRequest()).body.head.sequence, sequence);
    });
    await check('Idle state, public responses and shutdown stay bounded after the full repeated workload', async () => {
      await pause(2000); const state = await stateRequest(); assert.equal(state.status, 200); assert.ok(state.bytes < 4096);
      assert.ok(requests.some(row => row.responseBytes > 14 * 1024 * 1024));
      assert.ok(requests.some(row => row.requestBytes > 13 * 1024 * 1024));
      const stopped = await control('stop'); assert.equal(stopped.type, 'stopped'); phases.push({ name: 'stopped', ...stopped.metrics });
      assert.deepEqual(await childEnded, { code: 0, signal: null }); cleanup.apiExited = true;
      assert.equal(stdout, ''); assert.equal(stderr, '');
      await assert.rejects(() => stateRequest(), { code: 'ECONNREFUSED' }); cleanup.listenerClosed = true;
    });
    await check('Losing the test controller closes its child process and releases the port without an orphan server', async () => {
      await launch(); assert.equal((await stateRequest()).status, 200); child.disconnect();
      const result = await Promise.race([childEnded, pause(7000).then(() => { throw new Error('ORPHAN_PROCESS'); })]);
      assert.deepEqual(result, { code: 0, signal: null }); cleanup.apiExited = true;
      await assert.rejects(() => stateRequest(), { code: 'ECONNREFUSED' }); cleanup.parentLossClosed = true;
      assert.equal(stdout, ''); assert.equal(stderr, '');
    });
  } catch (error) { failure = { code: error.code, message: error.message, stack: error.stack }; }
  finally {
    hold?.release.resolve();
    if (child && !cleanup.apiExited) { child.kill(); await childEnded; cleanup.apiExited = true; }
    if (upstream) { upstream.closeAllConnections(); await new Promise(resolve => upstream.close(resolve)); cleanup.fixtureClosed = true; }
    await queue;
    if (db) { await db.close(); cleanup.databaseClosed = true; }
    key.fill(0); cleanup.syntheticKeyCleared = true;
    const report = { task: 'C02', date: '2026-10-22', attempt: Number(attempt), passed: !failure, checks, limits, phases,
      requests, fixtureErrors, publicResponses, startedAt, completedAt: new Date().toISOString(), cleanup, failure,
      boundaries: { measured: 'Dedicated Windows Node API process with actual product code and actual local SQL functions',
        database: 'PGlite in the parent; not a PostgreSQL/PostgREST capacity or lock benchmark',
        auth: 'Synthetic adult fixture identity; no live account or hosted Auth request',
        network: 'Loopback-only test transport substitutes the fixed staging origin; no external requests',
        memory: '512 MiB V8 old-space flag; RSS acceptance threshold is observed, not an OS-enforced memory limit',
        review: 'Synthetic source translations and review metadata only; no human Sorani acceptance',
        stagingChanged: false, appChanged: false, hostedAccepted: false },
      sources: [...sources].sort().map(file => ({ file, sha256: sha(fs.readFileSync(path.join(root, file))) })) };
    fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
  }
  if (failure) { console.error(failure.message); process.exitCode = 1; }
  else console.log(JSON.stringify({ passed: checks.length, report: path.relative(root, out), phases: phases.length }));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
