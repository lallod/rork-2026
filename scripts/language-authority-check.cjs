const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fixture, load, sha } = require('./admin-language-workflow-fixture.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const root = path.resolve(__dirname, '..'), app = 'rork-2026-main/expo/lib/i18n/';
const { createLanguageDeliveryGateway, createLanguageDeliveryReader } = load('supabase/candidates/c02-language-release/delivery.ts');
const { decodeLanguageAuthority, languageAuthorityUrl, LANGUAGE_AUTHORITY_LIMITS } = load('packages/shared/src/languageAuthorityContract.ts');
const { readLanguageAuthority } = load(app + 'languageAuthorityClient.ts');
const { createAppLanguagePackRuntime, bindLanguagePackVisibility } = load(app + 'languagePackRuntime.ts');
const { createLanguagePackLoader } = load(app + 'languagePackLoader.ts');
const { downloadLanguagePack } = load(app + 'languagePackTransport.ts');
const checks = [];
const check = async (name, work) => { try { await work(); checks.push({ name, status: 'PASS' }); }
  catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); throw error; } };
const flush = async () => { for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve)); };
async function main() {
  const out = process.argv.length > 2 ? outputPath(process.argv.slice(2)) : null;
  const f = await fixture(), client = f.create(), build = f.config.build, nonce = '8'.repeat(64);
  const { loadSavedLanguageDraft } = load('apps/web/app/admin/languageSavedDraft.ts');
  let pin, firstPin;
  const approve = async value => {
    const result = await client.write({ operation: 'create', base: f.config.base, changes: [{ id: f.proposal.changes[0].id, field: 'translation', value }] });
    await client.write({ operation: 'submit', draftId: result.draftId, expectedRevision: 1 });
    let saved = await loadSavedLanguageDraft(client, result.draftId, () => true);
    await client.upload({ draftId: result.draftId, reviewedRevision: saved.draft.revision, snapshotHash: saved.draft.snapshotHash,
      sha256: sha('PRIVATE DOCUMENT') }, new TextEncoder().encode('PRIVATE DOCUMENT'));
    await client.write({ operation: 'record-review', draftId: result.draftId, expectedRevision: saved.draft.revision,
      snapshotHash: saved.draft.snapshotHash, review: { kind: 'self-review', reviewer: 'PRIVATE REVIEWER', evidenceHash: sha('PRIVATE DOCUMENT'),
        reviewedAt: new Date().toISOString(), confirmations: { linguistic: true, context: true, critical: true } } });
    saved = await loadSavedLanguageDraft(client, result.draftId, () => true);
    await client.write({ operation: 'approve', draftId: result.draftId, expectedRevision: saved.draft.revision, reviewEvidenceId: saved.revision.reviewEvidenceId });
    return { draftId: result.draftId, revision: 4 };
  };
  const pool = { acquire: async () => {
    await f.db.exec('set role language_delivery_reader');
    return { query: (text, values) => f.db.query(text, values), release: async () => { await f.db.exec('reset role'); } };
  } };
  let gateway, fetches = 0;
  const fetcher = async (url, init) => {
    fetches++; assert.equal(init.credentials, 'omit'); assert.equal(init.redirect, 'error');
    assert.deepEqual(init.headers, { Accept: 'application/json' });
    const response = await gateway(new Request(url, init));
    return { status: response.status, headers: response.headers, body: response.body, redirected: false, url };
  };
  try {
    await check('Delivery schema adds no login, membership, publication row or app activation', async () => {
      await f.db.exec(fs.readFileSync(path.join(root, 'supabase/candidates/c02-language-release/deliveryStorage.sql'), 'utf8'));
      const role = (await f.sql("select rolcanlogin,rolsuper,rolinherit,rolcreaterole,rolcreatedb,rolreplication,rolbypassrls from pg_roles where rolname='language_delivery_reader'"))[0];
      assert.ok(Object.values(role).every(value => value === false));
      assert.equal((await f.sql("select count(*)::int n from pg_auth_members where roleid=(select oid from pg_roles where rolname='language_delivery_reader')"))[0].n, 0);
      assert.match(fs.readFileSync(app + 'languagePackRelease.ts', 'utf8'), /PINNED_LANGUAGE_RELEASE[^=]*= null/);
    });
    await check('Anonymous, authenticated and service roles cannot call private delivery projections', async () => {
      for (const role of ['anon', 'authenticated', 'service_role']) {
        await f.db.exec('set role ' + role);
        try { await assert.rejects(() => f.sql('select language_delivery_private.read_release($1)', [build.scope]), /permission denied/); }
        finally { await f.db.exec('reset role'); }
      }
    });
    await check('Delivery reader cannot read or mutate drafts, evidence, audit, profiles or release tables', async () => {
      await f.db.exec('set role language_delivery_reader');
      try {
        for (const table of ['language_private.revisions','language_release_private.evidence','language_release_private.artifacts',
          'language_release_private.heads','language_release_private.audit','public.profiles','public.admin_actions']) {
          await assert.rejects(() => f.sql('select * from ' + table), /permission denied/);
          await assert.rejects(() => f.sql('delete from ' + table), /permission denied/);
        }
        await assert.rejects(() => f.sql("select public.admin_language_draft_command('{}')"), /permission denied/);
      } finally { await f.db.exec('reset role'); }
    });
    const reader = createLanguageDeliveryReader(build, pool);
    gateway = createLanguageDeliveryGateway(build, true, { reader, sha256: async raw => sha(raw) });
    await check('Default-off gateway refuses without touching the database', async () => {
      let touched = false;
      const disabled = createLanguageDeliveryGateway(build, false, { reader: { release: async () => { touched = true; }, artifact: async () => { touched = true; } }, sha256: async raw => sha(raw) });
      assert.equal((await disabled(new Request(languageAuthorityUrl(build, nonce)))).status, 404); assert.equal(touched, false);
    });
    await check('Unpublished or unknown artifact is never served', async () => {
      const result = await approve('Approved delivery fixture one');
      assert.equal((await gateway(new Request(build.publicOrigin + '/language-packs/' + '1'.repeat(64) + '.json'))).status, 404);
      await client.release({ operation: 'activate', expectedSequence: 0, draftId: result.draftId, revision: result.revision, reason: 'Isolated fixture activation' });
      pin = firstPin = (await client.state()).release.active;
    });
    let leaseRaw;
    await check('Fresh authority exposes only nonce, sequence, lease and reviewed pins', async () => {
      const response = await gateway(new Request(languageAuthorityUrl(build, nonce)));
      assert.equal(response.status, 200); leaseRaw = await response.text();
      const lease = decodeLanguageAuthority(leaseRaw, build, nonce, Date.now());
      assert.equal(lease.sequence, 1); assert.deepEqual(lease.release.active, pin);
      assert.deepEqual(Object.keys(lease), ['format','nonce','sequence','issuedAt','expiresAt','release']);
      assert.ok(!leaseRaw.includes('PRIVATE')); assert.ok(!leaseRaw.includes(f.actor));
    });
    await check('Authority rejects replayed nonce, expired/overlong lease, wrong scope and extra/duplicate keys', async () => {
      assert.throws(() => decodeLanguageAuthority(leaseRaw, build, '7'.repeat(64), Date.now()));
      for (const mutate of [row => { row.expiresAt = Date.now() - 1; }, row => { row.expiresAt = row.issuedAt + 60001; },
        row => { row.release.scope = '0'.repeat(64); }, row => { row.sequence = -1; }, row => { row.private = 'data'; }]) {
        const row = JSON.parse(leaseRaw); mutate(row); assert.throws(() => decodeLanguageAuthority(JSON.stringify(row), build, nonce, Date.now()));
      }
      assert.throws(() => decodeLanguageAuthority(leaseRaw.replace('{', '{"nonce":"' + nonce + '",'), build, nonce, Date.now()));
    });
    await check('Nonce query is exact; method, origin, paths and unexpected queries are rejected', async () => {
      for (const suffix of ['?nonce=' + nonce + '&extra=1','?nonce=' + nonce + '&nonce=' + nonce,'?nonce=bad','']) {
        assert.equal((await gateway(new Request(build.publicOrigin + '/language-releases/' + build.scope + '.json' + suffix))).status, 404);
      }
      for (const request of [new Request(languageAuthorityUrl(build, nonce), { method: 'POST', body: '{}' }),
        new Request(languageAuthorityUrl(build, nonce).replace('https:', 'http:')), new Request(build.publicOrigin + '/private')]) {
        assert.equal((await gateway(request)).status, 404);
      }
    });
    await check('Artifact bytes exactly match the approved hash and expose no provenance or document', async () => {
      const response = await gateway(new Request(build.publicOrigin + '/language-packs/' + pin.sha256 + '.json'));
      assert.equal(response.status, 200); const raw = await response.text(); assert.equal(sha(raw), pin.sha256);
      assert.equal(new TextEncoder().encode(raw).length, pin.bytes);
      assert.ok(!raw.includes('PRIVATE')); assert.ok(!raw.includes('draftId')); assert.ok(!raw.includes('evidenceHash'));
    });
    await check('Both routes forbid browser/CDN caching and ignore conditional requests', async () => {
      for (const url of [languageAuthorityUrl(build, nonce), build.publicOrigin + '/language-packs/' + pin.sha256 + '.json']) {
        const response = await gateway(new Request(url, { headers: { 'If-None-Match': '*', 'If-Modified-Since': new Date().toUTCString() } }));
        assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store, max-age=0');
        assert.equal(response.headers.get('cdn-cache-control'), 'no-store'); assert.equal(response.headers.get('surrogate-control'), 'no-store');
        assert.equal(response.headers.has('access-control-allow-credentials'), false);
      }
    });
    await check('Fresh client fetch uses exact HTTPS origin, no cookies and validates canonical response', async () => {
      const lease = await readLanguageAuthority(build, nonce, fetcher, new AbortController().signal);
      assert.equal(lease.sequence, 1); assert.deepEqual(lease.release.active, pin);
    });
    await check('Client refuses redirects, changed URL, content type, missing length and cacheable authority', async () => {
      for (const change of [r => { r.redirected = true; }, r => { r.url = 'https://other.invalid'; },
        r => { r.headers.set('content-type','text/html'); }, r => { r.headers.delete('content-length'); },
        r => { r.headers.set('cache-control','public'); }, r => { r.headers.set('content-length','9000'); }]) {
        await assert.rejects(() => readLanguageAuthority(build, nonce, async (url, init) => { const r = await fetcher(url, init); change(r); return r; }, new AbortController().signal));
      }
    });
    await check('Abort returns promptly even if transport never resolves', async () => {
      const control = new AbortController();
      const pending = readLanguageAuthority(build, nonce, async () => new Promise(() => {}), control.signal);
      control.abort(); await assert.rejects(() => pending, /AUTHORITY_UNAVAILABLE/);
    });
    await check('Database and malformed-body failures return bounded non-sensitive errors', async () => {
      const failed = createLanguageDeliveryGateway(build, true, { reader: { release: async () => { throw new Error('PRIVATE PASSWORD'); },
        artifact: async () => ({ body: 'PRIVATE', pin }) }, sha256: async raw => sha(raw) });
      for (const url of [languageAuthorityUrl(build, nonce), build.publicOrigin + '/language-packs/' + pin.sha256 + '.json']) {
        const response = await failed(new Request(url)); assert.equal(response.status, 503); assert.ok(!(await response.text()).includes('PRIVATE'));
      }
    });
    await check('At most eight requests can occupy a slow delivery gateway', async () => {
      let finish; const waiting = new Promise(resolve => { finish = resolve; });
      const slow = createLanguageDeliveryGateway(build, true, { reader: { release: () => waiting, artifact: () => waiting }, sha256: async raw => sha(raw) });
      const work = Array.from({ length: 8 }, () => slow(new Request(languageAuthorityUrl(build, nonce))));
      assert.equal((await slow(new Request(languageAuthorityUrl(build, nonce)))).status, 503);
      finish(null); await Promise.all(work);
    });
    await check('New activation permits its explicit fallback, and bundled rollback withdraws both', async () => {
      const result = await approve('Approved delivery fixture two');
      await client.release({ operation: 'activate', expectedSequence: 1, draftId: result.draftId, revision: result.revision, reason: 'Second fixture' });
      pin = (await client.state()).release.active;
      assert.equal((await gateway(new Request(build.publicOrigin + '/language-packs/' + firstPin.sha256 + '.json'))).status, 200);
      await client.release({ operation: 'bundled', expectedSequence: 2, reason: 'Withdraw fixture' });
      for (const item of [firstPin, pin]) assert.equal((await gateway(new Request(build.publicOrigin + '/language-packs/' + item.sha256 + '.json'))).status, 404);
      const lease = await readLanguageAuthority(build, nonce, fetcher, new AbortController().signal);
      assert.equal(lease.sequence, 3); assert.equal(lease.release.active, null);
    });
    await check('Disabled or foreign scope yields no authority or artifact', async () => {
      await f.db.exec('update language_release_private.scopes set enabled=false');
      assert.equal((await gateway(new Request(languageAuthorityUrl(build, nonce)))).status, 404);
      assert.equal(await createLanguageDeliveryReader({ ...build, scope: '0'.repeat(64) }, pool).release(), null);
      await f.db.exec('update language_release_private.scopes set enabled=true');
    });
    await check('App runtime loads only after fresh authority using actual reader, gateway and package cache', async () => {
      // A fresh isolated approval after withdrawal reactivates the known fixture through the real write path.
      const result = await approve('Approved delivery fixture three');
      await client.release({ operation: 'activate', expectedSequence: 3, draftId: result.draftId, revision: result.revision, reason: 'Runtime fixture' });
      const identity = { schemaVersion: 1, sourceHash: build.sourceHash, appVersion: build.appVersion, sources: build.sources,
        languages: [{ code: 'ckb', locale: build.locale, direction: build.direction, fallbackLocale: build.fallbackLocale, fontId: build.fontId }] };
      const config = { environment: 'staging', projectOrigin: 'https://db.fixture.invalid', publicOrigin: build.publicOrigin,
        sourceHash: build.sourceHash, appVersion: build.appVersion, releases: {}, authority: true };
      const memory = new Map();
      const runtime = createAppLanguagePackRuntime(identity, config, { name: 'staging', projectOrigin: config.projectOrigin }, {
        sha256: async () => build.scope,
        readAuthority: (b, signal) => readLanguageAuthority(b, nonce, fetcher, signal),
        createLoader: async (b, policy) => createLanguagePackLoader(b, policy, { sha256: async raw => sha(raw),
          storage: { getItem: async key => memory.get(key) ?? null, setItem: async (key, value) => { memory.set(key, value); } },
          download: (url, bytes, signal) => downloadLanguagePack(fetcher, url, bytes, signal) }),
      });
      let updated; const changed = new Promise(resolve => { updated = resolve; }); const unsubscribe = runtime.subscribe(() => updated());
      const stop = runtime.start('ckb');
      try { await changed; assert.equal(runtime.lookup(build.locale, build.sources[0]), 'Approved delivery fixture three'); assert.equal(memory.size, 1); }
      finally { stop(); unsubscribe(); }
      assert.equal(runtime.lookup(build.locale, build.sources[0]), undefined);
    });
    await runtimeChecks(build);
  } finally { client.close(); await f.close(); }
  const sources = ['packages/shared/src/languageAuthorityContract.ts', 'supabase/candidates/c02-language-release/deliveryStorage.sql',
    'supabase/candidates/c02-language-release/delivery.ts', 'supabase/candidates/c02-language-release/deliveryServer.ts',
    'supabase/candidates/c02-language-release/pool.ts', app + 'languageAuthorityClient.ts', app + 'languagePackRuntime.ts',
    app + 'appLanguagePacks.ts', app + 'pack-contract.generated/languageAuthorityContract.ts', 'scripts/language-authority-check.cjs']
    .map(file => ({ file, sha256: sha(fs.readFileSync(path.join(root, file))) }));
  const report = { task: 'C02', ok: true, mode: 'isolated SQL/public HTTP/app authority acceptance', checks, sources, fetches,
    actualAuth: false, liveDatabase: false, published: false, activated: false,
    limits: ['No hosted TLS/CDN/independent PostgreSQL-session or physical native lifecycle acceptance.',
      'Public content is already reviewed translation text; downloaded bytes cannot be recalled.',
      'Offline startup falls back to bundled strings. In-memory authority expires within 60 seconds; no persistent downloaded-authority trust.',
      'Fresh HTTPS nonce binding relies on the build-pinned host and verified transport. It is not signed offline authority.'] };
  if (out) { outputPath(process.argv.slice(2)); fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, 'authority-results.json'), JSON.stringify(report, null, 2) + '\n'); }
  console.log(JSON.stringify({ ok: true, groups: checks.length, fetches }));
}

async function runtimeChecks(build) {
  const realSet = global.setTimeout, realClear = global.clearTimeout, realNow = Date.now;
  let now = realNow(), sequence = 1, mode = 'normal', resolvedLoads = 0, authorityCalls = 0;
  const timers = new Map(); let nextTimer = 1;
  global.setTimeout = (fn, ms) => { const key = nextTimer++; timers.set(key, { fn, ms }); return key; };
  global.clearTimeout = key => timers.delete(key); Date.now = () => now;
  const tick = async ms => { for (const [key, timer] of [...timers]) if (timer.ms === ms) { timers.delete(key); timer.fn(); } await flush(); };
  const activePin = { sha256: '1'.repeat(64), bytes: 200, version: 1 };
  const identity = { schemaVersion: 1, sourceHash: build.sourceHash, appVersion: build.appVersion, sources: build.sources,
    languages: [{ code: 'ckb', locale: build.locale, direction: build.direction, fallbackLocale: build.fallbackLocale, fontId: build.fontId }] };
  const config = { environment: 'staging', projectOrigin: 'https://db.fixture.invalid', publicOrigin: build.publicOrigin,
    sourceHash: build.sourceHash, appVersion: build.appVersion, releases: {}, authority: true };
  let stop = () => {};
  try {
    const runtime = createAppLanguagePackRuntime(identity, config, { name: 'staging', projectOrigin: config.projectOrigin }, {
      sha256: async () => build.scope,
      readAuthority: async () => {
        authorityCalls++; if (mode === 'offline') throw new Error('offline');
        return { sequence, expiresAt: now + 60000, release: { scope: build.scope,
          active: mode === 'withdrawn' ? null : mode === 'changed' ? { ...activePin, sha256: '2'.repeat(64) } : activePin, fallback: null } };
      },
      createLoader: async () => ({ cancel() {}, async load() { resolvedLoads++; return { kind: 'package', sha256: activePin.sha256, messages: { [build.sources[0]]: 'remote fixture' } }; } }),
    });
    const lookup = () => runtime.lookup(build.locale, build.sources[0]);
    await check('Fresh lease renders translations and unchanged renewal does not reload the package', async () => {
      stop = runtime.start('ckb'); await flush(); assert.equal(lookup(), 'remote fixture');
      await tick(30000); assert.equal(resolvedLoads, 1); assert.equal(authorityCalls, 2);
    });
    await check('Same sequence with different release is rejected and clears translated override', async () => {
      mode = 'changed'; await tick(30000); assert.equal(lookup(), undefined); assert.equal(resolvedLoads, 1);
    });
    await check('Higher sequence allows explicit withdrawal; lower sequence cannot restore a revoked pack', async () => {
      mode = 'withdrawn'; sequence = 2; await tick(30000); assert.equal(lookup(), undefined);
      mode = 'normal'; sequence = 1; await tick(30000); assert.equal(lookup(), undefined);
    });
    await check('No refresh or cached package can extend an expired in-memory lease', async () => {
      sequence = 3; await tick(30000); assert.equal(lookup(), 'remote fixture');
      now += 60001; assert.equal(lookup(), undefined); await tick(60000); assert.equal(lookup(), undefined);
    });
    await check('Clock rollback cannot extend an active translation lease', async () => {
      await tick(30000); assert.equal(lookup(), 'remote fixture'); now -= 1000; assert.equal(lookup(), undefined);
    });
    await check('Offline refresh and offline restart use bundled strings without loading cached authority', async () => {
      mode = 'offline'; await tick(30000); assert.equal(lookup(), undefined);
      stop(); stop = runtime.start('ckb'); await flush(); assert.equal(lookup(), undefined);
    });
    await check('Stopping removes refresh/expiry timers and cannot restart via old callbacks', async () => {
      stop(); assert.equal(timers.size, 0); const count = authorityCalls; await tick(30000); assert.equal(authorityCalls, count);
    });
    await check('Background/resume binding cancels old state and fetches afresh; cleanup removes listener', async () => {
      let listener, started = 0, cancelled = 0, unsubscribed = 0;
      const close = bindLanguagePackVisibility(() => { started++; return () => { cancelled++; }; }, true,
        next => { listener = next; return () => { unsubscribed++; }; });
      assert.equal(started, 1); listener(true); assert.equal(started, 1); listener(false); assert.equal(cancelled, 1);
      listener(true); assert.equal(started, 2); close(); listener(true); assert.equal(started, 2); assert.equal(unsubscribed, 1);
    });
  } finally { stop(); global.setTimeout = realSet; global.clearTimeout = realClear; Date.now = realNow; }
}
if (require.main === module) main().catch(error => { console.error(JSON.stringify({ ok: false, checks, failure: error.message })); process.exitCode = 1; });
