const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { loadSource, ts } = require('./lib/isolated-source-test.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const root = path.resolve(__dirname, '..');
const file = 'supabase/candidates/c02-provider-email/deduplication.ts';
const sqlFile = 'supabase/candidates/c02-provider-email/deduplication.sql';
const bindingFile = 'supabase/functions/_shared/providerEmailBinding.ts';
const eventFile = 'supabase/functions/_shared/providerEmailEvent.ts';
const localeFile = 'supabase/functions/_shared/providerEmailLocale.ts';
const locale = loadSource(localeFile, { globals: { AbortController, setTimeout, clearTimeout } });
const events = loadSource(eventFile, { imports: { 'npm:standardwebhooks@1.0.0': require('standardwebhooks'), './providerEmailLocale.ts': locale }, globals: { TextEncoder, TextDecoder, atob, btoa } });
const binding = loadSource(bindingFile, { imports: { 'node:crypto': crypto, './providerEmailEvent.ts': events }, globals: { TextEncoder, TextDecoder, URL } });
const api = loadSource(file, { imports: { 'node:crypto': crypto, '../../functions/_shared/providerEmailBinding.ts': binding }, globals: { Buffer } });
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const secret = '09'.repeat(32), signingKey = Buffer.alloc(32, 4).toString('base64');
const account = '11111111-1111-4111-8111-111111111111';
const redirect = 'https://kurdlove-beta.pages.dev/auth?mode=recovery';
const fixture = (action = 'signup') => {
  const user = { id: account, email: 'fixture@example.invalid', new_email: 'next@example.invalid', user_metadata: { app_language: 'ckb' } };
  return { user, email_data: { email_action_type: action, token: '000123', token_hash: crypto.createHash('sha224').update(user.email + '000123').digest('hex'), redirect_to: redirect,
    ...(action === 'email_change' ? { token_new: '000456', token_hash: crypto.createHash('sha224').update(user.new_email + '000456').digest('hex'),
      token_hash_new: crypto.createHash('sha224').update(user.email + '000123').digest('hex') } : {}) } };
};
function signed(value, id = crypto.randomUUID(), seconds = Math.floor(Date.now() / 1000), key = signingKey) {
  const body = JSON.stringify(value), timestamp = String(seconds);
  return { body, headers: { 'webhook-id': id, 'webhook-timestamp': timestamp,
    'webhook-signature': 'v1,' + crypto.createHmac('sha256', Buffer.from(key, 'base64')).update(`${id}.${timestamp}.${body}`).digest('base64') } };
}
const reader = code => async id => ({ data: { user_id: id, app_language: code }, error: null });
const rejection = (promise, code) => assert.rejects(promise, e => e.code === code && e.message === code && !e.cause);
const plain = value => JSON.parse(JSON.stringify(value));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  const args = process.argv.slice(2), native = args.includes('--port');
  const opt = native ? require('./admin-language-draft-concurrency-check.cjs').options(args) : null;
  const out = native ? path.dirname(opt.out) : args.length ? outputPath(args) : path.join(root, 'tmp', 'c02-email-dedupe-' + crypto.randomUUID());
  fs.mkdirSync(out, { recursive: true });
  const checks = [], races = [], releases = []; let regressionGroups = 0, db, pool, server, policy, tempData, nativeClients = [];
  const test = async (name, work) => { await work(); checks.push({ name, status: 'PASS' }); console.log('PASS ' + name); };
  let failure;
  try {
    await test('Existing binding, signed-event and real bilingual Excel regressions remain green', () => {
      const folder = path.join(out, 'binding-regression');
      const run = spawnSync(process.execPath, ['scripts/provider-email-binding-check.cjs', '--out', folder], { cwd: root, encoding: 'utf8', timeout: 180000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
      assert.equal(run.status, 0, run.stderr || run.stdout || run.error?.message);
      const report = JSON.parse(fs.readFileSync(path.join(folder, 'readback.json'), 'utf8'));
      assert.equal(report.ok, true); regressionGroups = report.checks.length + report.regressionGroups;
      const draft = code => { const json = fs.readFileSync(path.join(folder, 'event-regression/email-regression', `${code}-email-review.json`), 'utf8'); return { json, sha256: sha(json) }; };
      policy = { projectOrigin: 'https://fixture-project.supabase.co', allowedRedirects: [redirect], secureEmailChange: true, drafts: { en: draft('en'), ckb: draft('ckb') } };
    });
    let connect;
    if (native) {
      const { Client } = require('pg');
      connect = async () => {
        const client = new Client({ host: '127.0.0.1', port: opt.port, user: 'postgres', database: 'postgres', password: opt.password, ssl: false,
          connectionTimeoutMillis: 5000, query_timeout: 10000, options: '-c statement_timeout=8000 -c idle_in_transaction_session_timeout=15000' });
        client.on('error', () => {}); await client.connect(); nativeClients.push(client); return client;
      };
      db = await connect();
      const row = (await db.query(`select current_setting('data_directory') data,current_setting('cluster_name') cluster,
        current_setting('listen_addresses') listen,current_setting('server_version') version,host(inet_server_addr()) host,current_setting('port')::int port`)).rows[0];
      assert.equal(path.resolve(row.data), opt.data); assert.equal(row.cluster, 'c02_' + opt.run);
      assert.equal(row.host, '127.0.0.1'); assert.equal(row.listen, '127.0.0.1'); assert.equal(row.port, opt.port);
      server = { version: row.version, port: row.port, runId: opt.run, host: row.host };
      pool = { acquire: async () => { const c = await connect(); return { query: (s, v) => c.query(s, v), release: async discard => { releases.push(discard); await c.end(); } }; } };
      assert.equal((await db.query("select count(*)::int n from pg_tables where schemaname not in ('pg_catalog','information_schema')")).rows[0].n, 0);
    } else {
      const { PGlite } = require('@electric-sql/pglite');
      tempData = path.join(root, 'tmp/c02-email-dedupe-db', crypto.randomUUID()); fs.mkdirSync(tempData, { recursive: true });
      db = new PGlite(tempData); await db.waitReady;
      // Single-connection engine for portable regressions; actual races use the native suite.
      pool = { acquire: async () => ({ query: (s, v) => db.query(s, v), release: discard => { releases.push(discard); } }) };
      server = { version: (await db.query('select version() value')).rows[0].value, engine: 'PGlite', concurrentSessions: false };
    }
    await test('Candidate installs only private revoked objects in the disposable database', async () => {
      const sql = fs.readFileSync(sqlFile, 'utf8');
      if (native) await db.query(sql); else await db.exec(sql);
      assert.equal((await db.query("select count(*)::int n from pg_tables where schemaname='email_delivery_private'")).rows[0].n, 2);
      assert.equal((await db.query("select count(*)::int n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='email_delivery_private' and p.prosecdef")).rows[0].n, 0);
      assert.equal(fs.existsSync('supabase/functions/provider-email/index.ts'), false);
    });
    const guard = api.createProviderEmailDedupeGuard(pool, secret);
    const prepare = (g = guard, envelope = signed(fixture()), lang = 'ckb', p = policy, signal) => g.prepare(envelope.body, envelope.headers, signingKey, reader(lang), p, signal);
    const rows = () => db.query('select to_jsonb(e) row from email_delivery_private.events e order by event_hash');
    const attempts = () => db.query('select to_jsonb(a) row from email_delivery_private.attempts a order by event_hash,purpose');
    await test('Bad signatures, unsafe bindings and unresolved unlink never acquire the store', async () => {
      let calls = 0;
      const g = api.createProviderEmailDedupeGuard({ acquire: () => { calls++; throw Error('must not run'); } }, secret);
      const bad = signed(fixture(), 'bad', undefined, Buffer.alloc(32, 3).toString('base64'));
      await rejection(prepare(g, bad), 'INVALID_SIGNATURE');
      const wrong = fixture(); wrong.email_data.redirect_to = 'http://127.0.0.1/auth';
      await rejection(prepare(g, signed(wrong)), 'UNSAFE_REDIRECT');
      await rejection(prepare(g, signed(fixture('identity_unlinked_notification'))), 'RECIPIENT_UNRESOLVED');
      assert.equal(calls, 0);
    });
    await test('Stable event identity ignores retry timestamps but keeps exact payload/content pins', async () => {
      const body = fixture(), id = 'same-event', time = Math.floor(Date.now() / 1000);
      const a = await prepare(guard, signed(body, id, time)), b = await prepare(guard, signed(body, id, time - 1));
      assert.deepEqual(plain(a), plain(b));
      assert.notEqual((await prepare()).eventHash, a.eventHash);
      const different = await prepare(guard, signed(body, id), 'ckb', { ...policy, projectOrigin: 'https://other-project.supabase.co' });
      assert.notEqual(different.scopeHash, a.scopeHash); assert.notEqual(different.eventHash, a.eventHash);
    });
    await test('Plans are immutable, private-content-free and cannot be forged or imported as JSON', async () => {
      const plan = await prepare();
      assert.ok(Object.isFrozen(plan) && Object.isFrozen(plan.purposes)); assert.equal(plan.runtimeReady, false);
      assert.doesNotMatch(JSON.stringify(plan), /fixture@|000123|token|secret|html|subject/);
      await rejection(guard.reserve(plain(plan), plan.purposes[0]), 'INVALID_PLAN');
      await rejection(guard.reserve(plan, 'another-purpose'), 'INVALID_PLAN');
      for (const key of ['bad', secret + '\n', secret + 'a', secret.toUpperCase().replace('09', 'FF')]) {
        assert.throws(() => api.createProviderEmailDedupeGuard(pool, key), { code: 'INVALID_CONFIGURATION' });
      }
    });
    await test('A committed claim can be obtained only once; in-flight retries never permit dispatch', async () => {
      const plan = await prepare(), claim = await guard.reserve(plan, plan.purposes[0]);
      assert.equal(claim.status, 'RESERVED_REVIEW_ONLY'); assert.equal(claim.dispatchAllowed, false); assert.ok(Object.isFrozen(claim));
      const duplicate = await guard.reserve(plan, plan.purposes[0]);
      assert.equal(duplicate.status, 'UNRESOLVED'); assert.equal(duplicate.dispatchAllowed, false);
      await rejection(guard.recordOutcome(duplicate, 'receipt'), 'INVALID_PLAN');
      await rejection(guard.recordOutcome({ ...claim }, 'receipt'), 'INVALID_PLAN');
    });
    await test('Acknowledgement is idempotent, cannot be replaced and is distinct from inbox delivery', async () => {
      const plan = await prepare(), claim = await guard.reserve(plan, plan.purposes[0]);
      assert.equal((await guard.recordOutcome(claim, 'opaque-receipt')).status, 'ACCEPTED');
      assert.equal((await guard.recordOutcome(claim, 'opaque-receipt')).status, 'ALREADY_ACCEPTED');
      await rejection(guard.recordOutcome(claim, 'different-receipt'), 'CONTENT_CONFLICT');
      assert.equal((await guard.recordOutcome(claim, null)).status, 'ALREADY_ACCEPTED');
      assert.equal((await guard.reserve(plan, plan.purposes[0])).status, 'ALREADY_ACCEPTED');
      for (const bad of ['', '\r\nBcc:x', 'x\n', 'x\r', 'x\u202e', 'x'.repeat(257)]) await rejection(guard.recordOutcome(claim, bad), 'INVALID_RECEIPT');
    });
    await test('Uncertain outcomes never expire or auto-reclaim; same claimant may record a late acknowledgement', async () => {
      const plan = await prepare(), claim = await guard.reserve(plan, plan.purposes[0]);
      assert.equal((await guard.recordOutcome(claim, null)).status, 'UNRESOLVED');
      await db.query("update email_delivery_private.attempts set updated_at='2000-01-01' where event_hash=$1", [plan.eventHash]);
      assert.equal((await guard.reserve(plan, plan.purposes[0])).status, 'UNRESOLVED');
      assert.equal((await guard.recordOutcome(claim, 'late-receipt')).status, 'ACCEPTED');
    });
    await test('Two-recipient email changes have separate claims without repeating the accepted recipient', async () => {
      const plan = await prepare(guard, signed(fixture('email_change')));
      assert.deepEqual(plain(plan.purposes), ['current-email', 'new-email']);
      const first = await guard.reserve(plan, 'current-email'); await guard.recordOutcome(first, 'current-receipt');
      const next = await guard.reserve(plan, 'new-email'); assert.equal(next.status, 'RESERVED_REVIEW_ONLY');
      assert.equal((await guard.reserve(plan, 'current-email')).status, 'ALREADY_ACCEPTED');
      assert.equal((await guard.reserve(plan, 'new-email')).status, 'UNRESOLVED');
      await guard.recordOutcome(next, 'next-receipt');
    });
    await test('Same webhook ID with changed payload, language, draft or fingerprint key fails closed', async () => {
      const envelope = signed(fixture()), plan = await prepare(guard, envelope); await guard.reserve(plan, plan.purposes[0]);
      const value = fixture(); value.user.user_metadata.changed = 'different';
      const changed = await prepare(guard, signed(value, envelope.headers['webhook-id']));
      await rejection(guard.reserve(changed, changed.purposes[0]), 'CONTENT_CONFLICT');
      const en = await prepare(guard, envelope, 'en'); await rejection(guard.reserve(en, en.purposes[0]), 'CONTENT_CONFLICT');
      const p = structuredClone(policy), doc = JSON.parse(p.drafts.ckb.json); doc.templates[0].blocks[0].text += ' revision';
      p.drafts.ckb.json = JSON.stringify(doc); p.drafts.ckb.sha256 = sha(p.drafts.ckb.json);
      const changedDraft = await prepare(guard, envelope, 'ckb', p); await rejection(guard.reserve(changedDraft, changedDraft.purposes[0]), 'CONTENT_CONFLICT');
      const rotated = api.createProviderEmailDedupeGuard(pool, '08'.repeat(32)), other = await prepare(rotated, envelope);
      assert.equal(other.eventHash, plan.eventHash); await rejection(rotated.reserve(other, other.purposes[0]), 'CONTENT_CONFLICT');
    });
    await test('Header mutation during language lookup cannot change the authenticated deduplication identity', async () => {
      const envelope = signed(fixture()); let resolve;
      const promise = guard.prepare(envelope.body, envelope.headers, signingKey, () => new Promise(r => { resolve = r; }), policy);
      await Promise.resolve(); envelope.headers['webhook-id'] = 'attacker';
      resolve({ data: { user_id: account, app_language: 'ckb' }, error: null });
      const plan = await promise;
      assert.notEqual(plan.eventHash, sha(JSON.stringify([plan.scopeHash, 'attacker'])));
    });
    const faultPool = change => ({ acquire: async () => {
      const actual = await pool.acquire(); return { query: (s, v) => change(actual, s, v), release: d => actual.release(d) };
    } });
    await test('Reservation is returned only after commit; lost commit response never permits a repeat', async () => {
      let commitCount = 0;
      const fault = api.createProviderEmailDedupeGuard(faultPool(async (c, s, v) => {
        const r = await c.query(s, v); if (s === 'commit') { commitCount++; throw Error('PRIVATE-LOST-RESPONSE'); } return r;
      }), secret);
      const envelope = signed(fixture()), plan = await prepare(fault, envelope);
      await rejection(fault.reserve(plan, plan.purposes[0]), 'OUTCOME_UNCERTAIN'); assert.equal(commitCount, 1);
      const repeat = await prepare(guard, envelope); assert.equal((await guard.reserve(repeat, repeat.purposes[0])).status, 'UNRESOLVED');
    });
    await test('Failure before commit rolls back; a clean exact retry may reserve once', async () => {
      const fault = api.createProviderEmailDedupeGuard(faultPool(async (c, s, v) => {
        if (s === 'commit') throw Error('PRIVATE-BEFORE-COMMIT'); return c.query(s, v);
      }), secret);
      const envelope = signed(fixture()), plan = await prepare(fault, envelope);
      await rejection(fault.reserve(plan, plan.purposes[0]), 'OUTCOME_UNCERTAIN');
      const repeat = await prepare(guard, envelope); assert.equal((await guard.reserve(repeat, repeat.purposes[0])).status, 'RESERVED_REVIEW_ONLY');
    });
    await test('Cancellation before/after write rolls back; cancellation after commit remains unresolved', async () => {
      const abort = new AbortController(), plan = await prepare(); abort.abort();
      await rejection(guard.reserve(plan, plan.purposes[0], abort.signal), 'CANCELLED');
      for (const stage of ['claim', 'commit']) {
        const controller = new AbortController(), envelope = signed(fixture());
        const fault = api.createProviderEmailDedupeGuard(faultPool(async (c, s, v) => {
          const result = await c.query(s, v); if (stage === 'claim' ? s.includes('private.claim') : s === 'commit') controller.abort(); return result;
        }), secret);
        const current = await prepare(fault, envelope);
        await rejection(fault.reserve(current, current.purposes[0], controller.signal), stage === 'claim' ? 'CANCELLED' : 'OUTCOME_UNCERTAIN');
        const retry = await prepare(guard, envelope);
        assert.equal((await guard.reserve(retry, retry.purposes[0])).status, stage === 'claim' ? 'RESERVED_REVIEW_ONLY' : 'UNRESOLVED');
      }
    });
    await test('Lost outcome acknowledgement reconciles as accepted and cannot create another claim', async () => {
      let lose = false;
      const fault = api.createProviderEmailDedupeGuard(faultPool(async (c, s, v) => {
        const result = await c.query(s, v); if (lose && s === 'commit') throw Error('PRIVATE'); return result;
      }), secret);
      const envelope = signed(fixture()), plan = await prepare(fault, envelope), claim = await fault.reserve(plan, plan.purposes[0]);
      lose = true; await rejection(fault.recordOutcome(claim, 'accepted-before-disconnect'), 'OUTCOME_UNCERTAIN');
      const retry = await prepare(guard, envelope); assert.equal((await guard.reserve(retry, retry.purposes[0])).status, 'ALREADY_ACCEPTED');
    });
    await test('Provider errors and pool failures are redacted; tainted connections are discarded', async () => {
      const unavailable = api.createProviderEmailDedupeGuard({ acquire: async () => { throw Error('password=PRIVATE'); } }, secret);
      const plan = await prepare(unavailable); await rejection(unavailable.reserve(plan, plan.purposes[0]), 'STORE_UNAVAILABLE');
      const faulty = api.createProviderEmailDedupeGuard(faultPool(async () => { throw Error('recipient=PRIVATE'); }), secret);
      const next = await prepare(faulty); await rejection(faulty.reserve(next, next.purposes[0]), 'STORE_UNAVAILABLE');
      assert.ok(releases.includes(true));
    });
    await test('Raw SQL rejects invalid purpose sets and foreign claim capabilities without modification', async () => {
      const before = JSON.stringify([(await rows()).rows, (await attempts()).rows]);
      const hashes = ['a','b','c','d'].map(x => x.repeat(64));
      for (const purposes of [null, {}, [], ['current-email'], ['new-email','current-email'], ['account-email','account-email']]) {
        const r = await db.query('select email_delivery_private.claim($1,$2,$3,$4,$5::jsonb,$6,$7) status', [...hashes, JSON.stringify(purposes), 'account-email', 'e'.repeat(64)]);
        assert.equal(r.rows[0].status, 'INVALID');
      }
      const stored = (await attempts()).rows[0].row;
      const r = await db.query('select email_delivery_private.finish($1,$2,$3,$4,$5) status', [stored.scope_hash,stored.event_hash,stored.purpose,'f'.repeat(64),'1'.repeat(64)]);
      assert.equal(r.rows[0].status, 'INVALID'); assert.equal(JSON.stringify([(await rows()).rows, (await attempts()).rows]), before);
    });
    await test('Persisted records contain only hashes, purpose, state and timestamps, never private email data', async () => {
      const text = JSON.stringify([(await rows()).rows, (await attempts()).rows]);
      assert.doesNotMatch(text, /fixture@|next@|example\.invalid|000123|000456|opaque-receipt|PRIVATE|subject|html|whsec_/);
      assert.ok((await attempts()).rows.length > 0);
    });
    await test('Anonymous/authenticated/service fixtures cannot access private data or execute functions', async () => {
      for (const role of ['anon', 'authenticated', 'service_role']) {
        await db.query(`create role ${role} nologin`);
        const privileges = (await db.query("select has_schema_privilege($1,'email_delivery_private','usage') s,has_table_privilege($1,'email_delivery_private.attempts','select') t,has_function_privilege($1,'email_delivery_private.claim(text,text,text,text,jsonb,text,text)','execute') f", [role])).rows[0];
        assert.ok(Object.values(privileges).every(v => v === false));
        await db.query(`set role ${role}`);
        await assert.rejects(db.query('select * from email_delivery_private.attempts'), e => e.code === '42501');
        await db.query('reset role');
      }
      const noPolicies = (await db.query("select count(*)::int n from pg_policies where schemaname='email_delivery_private'")).rows[0].n;
      assert.equal(noPolicies, 0);
    });
    if (native) {
      const beginRaw = async (c, plan, claimHash) => {
        await c.query('begin isolation level read committed');
        return c.query('select email_delivery_private.claim($1,$2,$3,$4,$5::jsonb,$6,$7) status',
          [plan.scopeHash,plan.eventHash,plan.payloadHash,plan.contentHash,JSON.stringify(plan.purposes),plan.purposes[0],claimHash]);
      };
      await test('Native simultaneous contenders block on the real lock and only one receives a claim', async () => {
        const a = await connect(), b = await connect(), plan = await prepare();
        assert.notEqual(a.processID, b.processID);
        assert.equal((await beginRaw(a, plan, 'a'.repeat(64))).rows[0].status, 'RESERVED');
        let settled = false;
        const pending = beginRaw(b, plan, 'b'.repeat(64)).then(value => ({ value }), error => ({ error })).finally(() => { settled = true; });
        try {
          let observed = false;
          for (let i = 0; i < 100; i++) {
            const blockers = (await db.query('select pg_blocking_pids($1) ids', [b.processID])).rows[0].ids;
            if (blockers.includes(a.processID)) { observed = true; break; } if (settled) break; await pause(20);
          }
          assert.equal(observed, true); assert.equal(settled, false); races.push({ name: 'claim-versus-claim', observed: true });
          await a.query('commit'); const result = await pending; assert.ifError(result.error);
          assert.equal(result.value.rows[0].status, 'UNRESOLVED'); await b.query('commit');
        } finally { await a.query('rollback'); await b.query('rollback'); await pending; }
      });
      await test('Native lock timeout rolls back the waiter and never returns a reservation', async () => {
        const a = await connect(), plan = await prepare(); await beginRaw(a, plan, 'a'.repeat(64));
        try { await rejection(guard.reserve(plan, plan.purposes[0]), 'STORE_UNAVAILABLE'); }
        finally { await a.query('rollback'); }
        assert.equal((await guard.reserve(plan, plan.purposes[0])).status, 'RESERVED_REVIEW_ONLY');
      });
      await test('Native disconnect before commit releases the lock without leaving a claim', async () => {
        const a = await connect(), plan = await prepare(); await beginRaw(a, plan, 'a'.repeat(64));
        await db.query('select pg_terminate_backend($1)', [a.processID]); await a.end().catch(() => {});
        assert.equal((await guard.reserve(plan, plan.purposes[0])).status, 'RESERVED_REVIEW_ONLY');
      });
    } else {
      await test('Disk-backed database reopen and a new process-local guard retain duplicate suppression', async () => {
        const envelope = signed(fixture()), storedEnvelope = signed(fixture());
        const stored = await prepare(guard, storedEnvelope); const claim = await guard.reserve(stored, stored.purposes[0]); await guard.recordOutcome(claim, 'disk-receipt');
        const unresolved = await prepare(guard, envelope); await guard.reserve(unresolved, unresolved.purposes[0]);
        const prior = JSON.stringify([(await rows()).rows, (await attempts()).rows]); await db.close();
        db = new (require('@electric-sql/pglite').PGlite)(tempData); await db.waitReady;
        assert.equal(JSON.stringify([(await rows()).rows, (await attempts()).rows]), prior);
        const restarted = api.createProviderEmailDedupeGuard(pool, secret), repeated = await prepare(restarted, storedEnvelope);
        assert.equal((await restarted.reserve(repeated, repeated.purposes[0])).status, 'ALREADY_ACCEPTED');
        const waiting = await prepare(restarted, envelope); assert.equal((await restarted.reserve(waiting, waiting.purposes[0])).status, 'UNRESOLVED');
      });
    }
    await test('Strict TypeScript checks the candidate against actual binding, crypto and verifier types', () => {
      const options = { noEmit: true, strict: true, skipLibCheck: true, types: [], target: ts.ScriptTarget.ES2022, allowImportingTsExtensions: true,
        module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
        paths: { 'npm:standardwebhooks@1.0.0': [path.join(root, 'node_modules/standardwebhooks/dist/index.d.ts')] } };
      const errors = ts.getPreEmitDiagnostics(ts.createProgram([path.join(root, file)], options));
      assert.equal(errors.length, 0, ts.formatDiagnosticsWithColorAndContext(errors, { getCanonicalFileName: x => x, getCurrentDirectory: () => root, getNewLine: () => '\n' }));
    });
    await test('No sender, public endpoint, automatic reclaim, timer, environment access or production installation', () => {
      const source = fs.readFileSync(file, 'utf8'), sql = fs.readFileSync(sqlFile, 'utf8');
      assert.doesNotMatch(source, /fetch\(|process\.|Deno\.|console\.|setTimeout|setInterval|new Response|dispatchAllowed: true/);
      assert.doesNotMatch(sql, /security definer|create role|grant |delete from|truncate|drop |public\./i);
      assert.doesNotMatch(sql, /expires_at|lease_until|retry_after/i);
      assert.equal(require('./master-scan-runner.cjs').stages.find(s => s.id === 'provider_email_deduplication').risk, 'local');
    });
  } catch (error) { failure = { message: error.message, stack: error.stack }; }
  finally {
    if (native) { for (const c of nativeClients) { try { await c.query('rollback'); } catch {} await c.end().catch(() => {}); } }
    else if (db) await db.close().catch(() => {});
    if (tempData) {
      assert.ok(path.resolve(tempData).startsWith(path.join(root, 'tmp/c02-email-dedupe-db') + path.sep));
      assert.equal(fs.lstatSync(tempData).isSymbolicLink(), false); fs.rmSync(tempData, { recursive: true });
    }
  }
  const report = { task: 'C02', checkedAt: new Date().toISOString(), ok: !failure, checks, regressionGroups, races, server, failure,
    scope: native ? 'Disposable password-protected loopback PostgreSQL with independent TCP sessions.' : 'Disk-backed local PostgreSQL engine, reopened from disk; no simultaneous-session claim.',
    boundary: 'Inactive candidate only. No real email, SMTP, hook, provider write, live database, account, endpoint, activation or deployment. Simulated accepted receipts are not inbox delivery. Retention, stable key provisioning, least-privilege hosted pool and host/sender acceptance remain required. Never automatically reclaim uncertain rows.',
    sourceReferences: ['https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md', 'https://www.postgresql.org/docs/16/transaction-iso.html'],
    sources: [file,sqlFile,bindingFile,eventFile,localeFile,'scripts/provider-email-deduplication-check.cjs'].map(file => ({ file, sha256: sha(fs.readFileSync(file)) })) };
  const reportFile = native ? opt.out : path.join(out, 'readback.json');
  fs.writeFileSync(reportFile, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ ok: report.ok, groups: checks.length, regressionGroups, races: races.length, failure })); if (failure) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
