const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');
const { fixture } = require('./admin-language-draft-stage-bundle-check.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const install = require('./admin-language-draft-stage-install.cjs');
const { verifyClosed } = require('./admin-language-draft-installed-read-check.cjs');
const { STAGING_REF, STAGING_HOST } = require('./supabase-stage-chat-package.cjs');
const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2), out = argv.length ? outputPath(argv) : null;
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const results = [];
async function check(name, fn) {
  try { await fn(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message, code: error.code }); throw error; }
}
function approvalFor(identity, before) {
  return { format: 'kurdlove.c02-disabled-install-approval.v1', mode: 'install-disabled-only', approved: true,
    approvedAt: new Date().toISOString(), ownerConfirmation: 'DISPOSABLE LOCAL TEST ONLY; NOT LIVE APPROVAL',
    identity, baselineSha256: hash(JSON.stringify(before)) };
}
async function localDb() {
  const engine = new PGlite();
  await fixture(engine);
  await engine.exec(`create table auth.mfa_factors(id text primary key,status text);
    create table public.feature_flags(key text primary key,enabled boolean);
    create table public.release_settings(key text primary key,value text);
    create table public.release_provider_settings(key text primary key,value text);
    create schema supabase_migrations;
    create table supabase_migrations.schema_migrations(version text primary key,statements text[],name text);
    insert into public.feature_flags values('existing',false);
    insert into public.release_settings values('existing','unchanged');
    insert into public.release_provider_settings values('existing','unchanged');
    insert into supabase_migrations.schema_migrations values('202001010001',array['select 1;'],'prior');`);
  // PGlite has no pg wire command tags. Only transaction tags are adapted for this local control-flow test.
  const query = async (sql, values) => {
    if (values || /^\s*(select|with)\b/i.test(sql)) return engine.query(sql, values);
    const rows = await engine.exec(sql);
    const command = /^\s*(commit|rollback)\s*$/i.exec(sql)?.[1].toUpperCase();
    return { ...(rows.at(-1) || { rows: [] }), command };
  };
  return { engine, query };
}
async function main() {
  const current = install.installationIdentity();
  const db = await localDb();
  try {
    const before = await install.readOnlyState(db);
    const approval = approvalFor(current.identity, before);
    const options = { before, ...current, approval, persist: () => {} };
    const unchanged = async () => assert.deepEqual(await install.readOnlyState(db), before);
    await check('Exact local identity and absent-candidate snapshot are accepted', () => {
      install.validateBefore(before); install.validateApproval(approval, current.identity, before);
      assert.deepEqual(install.installationIdentity(), current);
      assert.ok(install.registeredMigrations(false, current.sql).every(row => row.version !== install.VERSION));
    });
    await check('Applying requires the exact registered migration; duplicates and altered source are refused', () => {
      const prior = { version: '202001010001', file: '202001010001_prior.sql', sql: 'select 1;' };
      const candidate = { version: install.VERSION, file: path.basename(install.MIGRATION), sql: current.sql };
      assert.deepEqual(install.validateRegisteredMigrations([prior], false, current.sql), [prior]);
      assert.throws(() => install.validateRegisteredMigrations([prior], true, current.sql), /Promote the exact/);
      assert.deepEqual(install.validateRegisteredMigrations([prior, candidate], true, current.sql), [prior]);
      for (const rows of [[prior, candidate, candidate], [prior, { ...candidate, file: 'wrong.sql' }],
        [prior, { ...candidate, sql: current.sql + '\n' }]]) assert.throws(() => install.validateRegisteredMigrations(rows, true, current.sql));
    });
    await check('Missing, expired, future, altered or unconfirmed approvals fail before any database query', async () => {
      const mutations = [a => { a.approved = false; }, a => { a.ownerConfirmation = ''; }, a => { a.extra = true; },
        a => { a.identity.projectRef = 'production'; }, a => { a.identity.executorSha256 = '0'.repeat(64); },
        a => { a.baselineSha256 = '0'.repeat(64); }, a => { a.mode = 'enable'; }, a => { a.approvedAt = 'invalid'; },
        a => { a.approvedAt = new Date(Date.now() - 86400001).toISOString(); }, a => { a.approvedAt = new Date(Date.now() + 60000).toISOString(); }];
      for (const mutate of mutations) {
        const altered = structuredClone(approval); mutate(altered); let queries = 0;
        await assert.rejects(() => install.applyAtomic({ query: () => { queries++; throw Error('Unexpected query'); } }, { ...options, approval: altered }));
        assert.equal(queries, 0);
      }
    });
    await check('Changed SQL or executor identity cannot enter a transaction', async () => {
      for (const altered of [{ sql: current.sql + '\n' }, { identity: { ...current.identity, version: 'other' } }]) {
        let queries = 0;
        await assert.rejects(() => install.applyAtomic({ query: () => { queries++; } }, { ...options, ...altered }));
        assert.equal(queries, 0);
      }
    });
    const stages = [
      ['protected-table lock', sql => sql.startsWith('lock table ')],
      ['candidate SQL', sql => sql === current.sql],
      ['migration ledger insert', sql => sql.startsWith('insert into supabase_migrations')],
    ];
    for (const [name, matches] of stages) await check(`Database failure at ${name} rolls the entire installation back`, async () => {
      let failed = false;
      const fault = { query: async (sql, values) => {
        if (!failed && matches(sql)) { failed = true; await db.query(sql, values); return db.query('select 1/0'); }
        return db.query(sql, values);
      } };
      await assert.rejects(() => install.applyAtomic(fault, options), { code: 'INSTALLATION_ROLLED_BACK' });
      assert.equal(failed, true); await unchanged();
    });
    await check('Failure to save precommit evidence rolls back schema and migration history', async () => {
      let reached = false;
      await assert.rejects(() => install.applyAtomic(db, { ...options, persist: record => {
        assert.equal(record.status, 'VALIDATED_NOT_YET_COMMITTED'); reached = true; throw Error('Local disk failure');
      } }), { code: 'INSTALLATION_ROLLED_BACK' });
      assert.equal(reached, true); await unchanged();
    });
    await check('A changed approved baseline is refused before candidate SQL', async () => {
      let injected = false, installed = false;
      const fault = { query: async (sql, values) => {
        if (!injected && sql.startsWith('lock table ')) {
          injected = true; await db.query("update public.release_settings set value='changed'");
        }
        if (sql === current.sql) installed = true;
        return db.query(sql, values);
      } };
      await assert.rejects(() => install.applyAtomic(fault, options), { code: 'INSTALLATION_ROLLED_BACK' });
      assert.equal(injected, true); assert.equal(installed, false); await unchanged();
    });
    for (const identity of [{ database: 'other', role: 'postgres', read_only: 'off' },
      { database: 'postgres', role: 'authenticated', read_only: 'off' }, { database: 'postgres', role: 'postgres', read_only: 'on' }]) {
      await check(`Unsafe transaction identity is rejected: ${JSON.stringify(identity)}`, async () => {
        const fault = { query: (sql, values) => sql.startsWith('select current_database()') ? { rows: [identity] } : db.query(sql, values) };
        await assert.rejects(() => install.applyAtomic(fault, options), { code: 'INSTALLATION_ROLLED_BACK' }); await unchanged();
      });
    }
    await check('A connection failure before COMMIT is not misreported as a successful install', async () => {
      let commits = 0, error;
      const fault = { query: (sql, values) => {
        if (sql === 'commit') { commits++; throw Error('Connection lost before commit'); }
        return db.query(sql, values);
      } };
      try { await install.applyAtomic(fault, options); } catch (caught) { error = caught; }
      assert.equal(error.code, 'COMMIT_ACKNOWLEDGEMENT_UNCERTAIN'); assert.equal(commits, 1);
      assert.equal(install.classifyObservation(before, error.expectedAfter, await install.readOnlyState(db)), 'NOT_INSTALLED_VERIFIED');
      await unchanged();
    });
    await check('A ROLLBACK command tag cannot be treated as COMMIT', async () => {
      let error;
      const fault = { query: async (sql, values) => sql === 'commit' ? db.query('rollback') : db.query(sql, values) };
      try { await install.applyAtomic(fault, options); } catch (caught) { error = caught; }
      assert.equal(error.code, 'COMMIT_ACKNOWLEDGEMENT_UNCERTAIN'); await unchanged();
    });
    await check('An unacknowledged rollback requires observation, not an automatic retry', async () => {
      let error, rollbacks = 0;
      const fault = { query: async (sql, values) => {
        if (sql === current.sql) { await db.query(sql, values); throw Error('Injected post-DDL failure'); }
        if (sql === 'rollback') { rollbacks++; throw Error('Connection lost'); }
        return db.query(sql, values);
      } };
      try { await install.applyAtomic(fault, options); } catch (caught) { error = caught; }
      assert.equal(error.code, 'TRANSACTION_OUTCOME_UNCERTAIN'); assert.equal(rollbacks, 1);
      await db.query('rollback'); await unchanged();
    });
    await check('A committed install and exact migration ledger remain closed in a later transaction', async () => {
      let saved;
      const result = await install.applyAtomic(db, { ...options, persist: record => { saved = record; } });
      assert.equal(result.commitAcknowledged, true); assert.equal(saved.status, 'VALIDATED_NOT_YET_COMMITTED');
      const observed = await install.readOnlyState(db);
      assert.equal(install.classifyObservation(before, result.after, observed), 'INSTALLED_DISABLED_VERIFIED');
      assert.equal(install.validateAfter(before, observed, current.sql).checkedFunctions, 11);
      for (const role of ['anon', 'authenticated', 'service_role']) for (const rpc of ['command', 'read']) {
        await db.query('begin');
        try {
          await db.query(`set local role ${role}`);
          await assert.rejects(() => db.query(`select public.admin_language_draft_${rpc}('{}')`), { code: '42501' });
        } finally { await db.query('rollback'); }
      }
      assert.deepEqual(observed.protectedData, before.protectedData);
    });
    await check('A repeated install cannot overwrite an already-installed package or ledger', async () => {
      const committed = await install.readOnlyState(db);
      await assert.rejects(() => install.applyAtomic(db, options), { code: 'INSTALLATION_ROLLED_BACK' });
      assert.deepEqual(await install.readOnlyState(db), committed);
    });
    await check('Observer drift or incomplete observations always require reconciliation', async () => {
      const after = await install.readOnlyState(db);
      for (const alter of [x => { x.tables[0].rows = 1; }, x => { x.privateAccess.callable = true; },
        x => { x.ledger[0].statements = ['different']; }, x => { x.functions[0].body += ' '; },
        x => { x.functions[0].foreign_grants = true; }, x => { x.existingSchema[0].sha256 = 'changed'; }]) {
        const changed = structuredClone(after); alter(changed);
        assert.equal(install.classifyObservation(before, after, changed), 'RECONCILIATION_REQUIRED');
        assert.throws(() => install.validateAfter(before, changed, current.sql));
      }
      assert.equal(install.classifyObservation(before, undefined, after), 'RECONCILIATION_REQUIRED');
    });
    const installed = await install.readOnlyState(db);
    const runReadCheck = target => verifyClosed(target, before, installed, current.sql, (_name, fn) => fn());
    const isRpc = sql => sql.startsWith('select public.admin_language_draft_');
    await check('The real read-only verifier completes all eight local checks without changing state', async () => {
      const names = [];
      await verifyClosed(db, before, installed, current.sql, async (name, fn) => { await fn(); names.push(name); });
      assert.equal(names.length, 8); assert.equal(new Set(names).size, 8);
      assert.deepEqual(await install.readOnlyState(db), installed);
    });
    await check('A mismatched initial snapshot prevents every RPC probe', async () => {
      let calls = 0;
      const changed = structuredClone(installed); changed.tables[0].rows = 1;
      const target = { query: (sql, values) => { if (isRpc(sql)) calls++; return db.query(sql, values); } };
      await assert.rejects(() => verifyClosed(target, before, changed, current.sql, (_name, fn) => fn()));
      assert.equal(calls, 0); assert.deepEqual(await install.readOnlyState(db), installed);
    });
    await check('An unexpected execute grant stops before any RPC invocation', async () => {
      let calls = 0, injected = false;
      const target = { query: (sql, values) => {
        if (isRpc(sql)) calls++;
        if (sql.startsWith('select has_function_privilege(current_user,')) { injected = true; return { rows: [{ allowed: true }] }; }
        return db.query(sql, values);
      } };
      await assert.rejects(() => runReadCheck(target));
      assert.equal(injected, true); assert.equal(calls, 0);
      assert.deepEqual(await install.readOnlyState(db), installed);
    });
    await check('Wrong role or writable transaction identity cannot produce a passing read-only probe', async () => {
      for (const identity of [{ role: 'postgres', read_only: 'on' }, { role: 'anon', read_only: 'off' }]) {
        let calls = 0, injected = false;
        const target = { query: (sql, values) => {
          if (isRpc(sql)) calls++;
          if (sql.startsWith('select current_user as role,')) { injected = true; return { rows: [identity] }; }
          return db.query(sql, values);
        } };
        await assert.rejects(() => runReadCheck(target));
        assert.equal(injected, true); assert.equal(calls, 0);
        assert.deepEqual(await install.readOnlyState(db), installed);
      }
    });
    await check('Unexpected RPC success or timeout is not mistaken for an access denial', async () => {
      for (const outcome of ['success', 'timeout']) {
        let calls = 0;
        const target = { query: (sql, values) => {
          if (isRpc(sql)) {
            calls++;
            if (outcome === 'timeout') return Promise.reject(Object.assign(new Error('Injected timeout'), { code: '57014' }));
            return { rows: [{ unexpected: true }] };
          }
          return db.query(sql, values);
        } };
        await assert.rejects(() => runReadCheck(target)); assert.equal(calls, 1);
        assert.deepEqual(await install.readOnlyState(db), installed);
      }
    });
    await check('A lost rollback acknowledgement stops verification before later roles are tested', async () => {
      let calls = 0, failed = false;
      const target = { query: async (sql, values) => {
        if (isRpc(sql)) calls++;
        const result = await db.query(sql, values);
        if (sql === 'rollback' && calls > 0 && !failed) { failed = true; throw new Error('ROLLBACK_RESPONSE_LOST'); }
        return result;
      } };
      await assert.rejects(() => runReadCheck(target), /ROLLBACK_RESPONSE_LOST/);
      assert.equal(failed, true); assert.equal(calls, 1);
      assert.deepEqual(await install.readOnlyState(db), installed);
    });
  } finally { await db.engine.close(); }
  const second = await localDb();
  try {
    await check('Lost COMMIT response after successful storage is classified without repeating writes', async () => {
      const before = await install.readOnlyState(second); let commits = 0, error;
      const fault = { query: async (sql, values) => {
        const response = await second.query(sql, values);
        if (sql === 'commit') { commits++; throw Error('Commit response lost'); }
        return response;
      } };
      try { await install.applyAtomic(fault, { before, ...current, approval: approvalFor(current.identity, before), persist: () => {} }); }
      catch (caught) { error = caught; }
      assert.equal(error.code, 'COMMIT_ACKNOWLEDGEMENT_UNCERTAIN'); assert.equal(commits, 1);
      const observed = await install.readOnlyState(second);
      assert.equal(install.classifyObservation(before, error.expectedAfter, observed), 'INSTALLED_DISABLED_VERIFIED');
      install.validateAfter(before, observed, current.sql);
    });
  } finally { await second.engine.close(); }
  await check('CLI refuses wrong target, missing explicit confirmation, unsupported switches and unsafe output', () => {
    const env = { SUPABASE_TARGET_PROJECT_REF: STAGING_REF, SUPABASE_TARGET_DB_HOST: STAGING_HOST,
      SUPABASE_TARGET_DB_CA_FILE: path.join(ROOT, 'tmp/certificates/supabase-prod-ca-2021.crt') };
    const args = ['--prepare', '--bundle', 'tmp/c02-language-stage-package/2026-10-05', '--out', `tmp/c02-install-check-${crypto.randomUUID()}`];
    assert.equal(install.parseRun(args, env).apply, false);
    assert.throws(() => install.parseRun(args, { ...env, SUPABASE_TARGET_PROJECT_REF: 'production' }));
    assert.throws(() => install.parseRun(['--apply-approved-package', ...args.slice(1), '--approval', 'PLAN.md'], env), /Explicit staging/);
    for (const altered of [['--enable', ...args.slice(1)], [...args, '--extra'], [...args.slice(0, 4), '../escape']]) assert.throws(() => install.parseRun(altered, env));
  });
  await check('Evidence files are exclusive, confined and never overwrite prior receipts', () => {
    const dir = path.join(ROOT, 'tmp', 'c02-install-evidence-' + crypto.randomUUID()); fs.mkdirSync(dir);
    try {
      install.writeEvidence(dir, 'receipt.json', { testOnly: true });
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'receipt.json'))), { testOnly: true });
      assert.throws(() => install.writeEvidence(dir, 'receipt.json', {}));
      assert.throws(() => install.writeEvidence(dir, '../escape.json', {}));
    } finally {
      assert.ok(dir.startsWith(path.join(ROOT, 'tmp') + path.sep)); assert.equal(fs.realpathSync(dir), dir);
      fs.rmSync(dir, { recursive: true });
    }
  });
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; }).finally(() => {
  const report = { ok: !process.exitCode && results.length > 0 && results.every(row => row.status === 'PASS'),
    scope: 'Local PGlite SQL, transaction control and injected transport failures only; no live connection, independent-session proof, hosted Edge, Auth or MFA acceptance',
    sources: [...install.TOOL_FILES, 'scripts/admin-language-draft-stage-install-check.cjs', 'scripts/admin-language-draft-stage-bundle-check.cjs', 'scripts/admin-language-draft-installed-read-check.cjs'].map(file => ({ file, sha256: hash(fs.readFileSync(path.join(ROOT, file))) })), results };
  if (out) { outputPath(argv); fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' }); }
  console.log(JSON.stringify({ ok: report.ok, checks: results.length }));
});
