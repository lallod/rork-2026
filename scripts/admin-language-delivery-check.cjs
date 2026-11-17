const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { ROOT, TARGET, BASELINE, INSTALLED_GUARD, INSTALLED_GUARD_VERSION, INSTALLED_GUARD_SHA256, UPDATED_FUNCTIONS, isolatedDatabase, footprint, buildBundle,
  bundleOutput, verifyFiles, hash } = require('./admin-language-delivery-bundle.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const tables = ['catalog_versions', 'registry', 'drafts', 'revisions', 'receipts', 'create_intents'];

async function main() {
  const out = process.argv.length > 2 ? outputPath(process.argv.slice(2)) : null;
  const report = { task: 'C02', mode: 'offline identified package and installed-password-guard additive upgrade',
    liveDatabase: false, realAuth: false, installation: false, activation: false, checks: [] };
  const check = async (name, work) => {
    try { await work(); report.checks.push({ name, status: 'PASS' }); }
    catch (error) { report.checks.push({ name, status: 'FAIL', message: error.message }); }
  };
  const bundle = await buildBundle(), body = bundle.files.get('database/upgrade-disabled.body.sql').toString('utf8');
  const db = await isolatedDatabase(true, true);
  const sql = async (text, values = []) => (await db.query(text, values)).rows;
  const transaction = async work => {
    await db.exec('begin');
    try { return await work(); } finally { await db.exec('rollback'); }
  };
  const rejectedUpgrade = async (setup, message) => transaction(async () => {
    await setup(); await assert.rejects(() => db.exec(body), new RegExp(message));
  });
  const data = async () => {
    const result = {};
    for (const table of tables) result[table] = await sql(`select to_jsonb(t)-'review_evidence' value from language_private.${table} t order by (to_jsonb(t)-'review_evidence')::text collate "C"`);
    result.audit = await sql('select to_jsonb(t) value from public.admin_actions t order by id');
    result.profiles = await sql('select to_jsonb(t) value from public.profiles t order by user_id');
    return result;
  };
  const base = { locale: 'ckb-IQ', catalogHash: 'a'.repeat(64), mappingHash: 'b'.repeat(64) }, textId = 'runtime.' + 'c'.repeat(64);
  const claims = async aal => sql("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: uuid(1), role: 'authenticated', aal })]);
  const command = async payload => (await sql('select public.admin_language_draft_command($1::jsonb) value', [JSON.stringify({
    format: 'kurdlove.language-draft.v1', requestId: crypto.randomUUID(), ...payload })]))[0].value;
  const read = async payload => (await sql('select public.admin_language_draft_read($1::jsonb) value', [JSON.stringify({
    format: 'kurdlove.language-draft-read.v1', limit: 50, ...payload })]))[0].value;
  try {
    await check('Original migration plus exact approved installed guard is used, not the newer fresh-schema fixture', async () => {
      assert.equal((await footprint(db)).functions.length, 11);
      assert.doesNotMatch((await footprint(db)).functions.find(row => row.name === 'language_private.require_admin').definition, /aal2/);
      assert.equal((await sql("select count(*)::int n from information_schema.columns where table_schema='language_private' and column_name='review_evidence'"))[0].n, 0);
      assert.equal(bundle.manifest.upgrade.installedBaseline, BASELINE);
      assert.deepEqual(bundle.manifest.upgrade.installedGuard, { version: INSTALLED_GUARD_VERSION, source: INSTALLED_GUARD, sha256: INSTALLED_GUARD_SHA256 });
    });
    await check('An unapproved old AAL2 baseline is rejected without changing its guard', async () => {
      const legacy = await isolatedDatabase(true);
      try {
        const before = await footprint(legacy);
        await legacy.exec('begin');
        try { await assert.rejects(() => legacy.exec(body), /C02_BASELINE_DRIFT/); }
        finally { await legacy.exec('rollback'); }
        assert.deepEqual(await footprint(legacy), before);
      } finally { await legacy.close(); }
    });
    await check('Complete local import closure and both default-off bindings are identified', async () => {
      verifyFiles(bundle.files, bundle.manifest);
      assert.ok(bundle.manifest.sources.length > 40);
      for (const suffix of ['server.ts','languageAdminDeployment.ts','languageImport.worker.ts','language-catalog.generated.json','languagePackRelease.ts']) {
        assert.ok(bundle.manifest.sources.some(row => row.file.endsWith(suffix)), suffix);
      }
      assert.deepEqual(bundle.manifest.defaults, { adminConnection: null, appRelease: null, rpcClientExecution: false, seededCatalogs: 0, seededReleaseScopes: 0 });
      assert.deepEqual(bundle.manifest.upgrade.updatedFunctions, UPDATED_FUNCTIONS);
    });
    await check('Bundle has no executable migration directory, environment file or deployment config', async () => {
      assert.ok([...bundle.files.keys()].every(file => file.startsWith('sources/') || file.startsWith('database/')));
      assert.ok(![...bundle.files.keys()].some(file => /(^|\/)\.env(?:\.|$)|^supabase\/|^apps\//.test(file)));
      assert.doesNotMatch(body, /^create or replace function language_private\.require_admin/im);
      assert.doesNotMatch(body, /^\s*(?:commit|rollback|grant execute on function public\.)\b/im);
    });
    await check('Changed, missing and unexpected artifact bytes fail verification', async () => {
      const key = bundle.manifest.artifacts[0].file;
      for (const kind of ['changed', 'missing', 'extra']) {
        const changed = new Map(bundle.files);
        if (kind === 'changed') changed.set(key, Buffer.from('tampered'));
        if (kind === 'missing') changed.delete(key);
        if (kind === 'extra') changed.set('extra', Buffer.from('unexpected'));
        assert.throws(() => verifyFiles(changed, bundle.manifest));
      }
    });
    await check('Corrupt identities and claimed approval fail verification', async () => {
      for (const edit of [manifest => { manifest.artifactsSha256 = '0'.repeat(64); },
        manifest => { manifest.sourceSha256 = '0'.repeat(64); }, manifest => { manifest.approval.installation = true; },
        manifest => { manifest.approval = {}; }, manifest => { manifest.defaults.rpcClientExecution = true; },
        manifest => { manifest.targetRef = 'wrong'; }, manifest => { manifest.upgrade.installedGuard.version = 'unknown'; },
        manifest => { manifest.upgrade.installedGuard.sha256 = '0'.repeat(64); }, manifest => { delete manifest.upgrade.installedGuard; }]) {
        const changed = structuredClone(bundle.manifest); edit(changed); assert.throws(() => verifyFiles(bundle.files, changed));
      }
    });
    await check('Output rejects deployment roots, traversal, existing directory and apply mode', async () => {
      for (const argv of [['--out', 'supabase/functions/new-delivery'], ['--out', '../outside'],
        ['--out', 'tmp'], ['--apply', '--out', 'tmp/c02-language-delivery/rejected']]) assert.throws(() => bundleOutput(argv));
      assert.ok(bundleOutput(['--out', 'tmp/c02-language-delivery/check-' + crypto.randomUUID()]).startsWith(ROOT));
    });
    await db.exec(`begin;
      insert into public.profiles values('${uuid(1)}','super_admin','active',null,false);
      insert into language_private.catalog_versions(id,locale,catalog_hash,mapping_hash,entries)
        values('${uuid(2)}','ckb-IQ','${base.catalogHash}','${base.mappingHash}',
          '${JSON.stringify({ [textId]: { source: 'Hello {name}', translation: 'Old {name}', reviewReady: true, reviewOnly: false, reviewClass: 'auth' } })}');
      insert into language_private.registry(locale,catalog_id) values('ckb-IQ','${uuid(2)}');
      insert into language_private.drafts(id,catalog_id,created_by,revision) values('${uuid(3)}','${uuid(2)}','${uuid(1)}',3);
      insert into language_private.revisions(draft_id,revision,state,cells,snapshot_hash,actor_id)
        values('${uuid(3)}',1,'draft','{"old:comment":"preserve"}','${'d'.repeat(64)}','${uuid(1)}'),
          ('${uuid(3)}',2,'submitted','{"old:comment":"preserve"}','${'d'.repeat(64)}','${uuid(1)}'),
          ('${uuid(3)}',3,'archived','{"old:comment":"preserve"}','${'d'.repeat(64)}','${uuid(1)}');
      insert into language_private.receipts(actor_id,request_id,intent_hash,original_request_id,result)
        values('${uuid(1)}','${uuid(4)}','${'e'.repeat(64)}','${uuid(4)}','{"legacy":"preserve"}');
      insert into language_private.create_intents values('${uuid(1)}','${'e'.repeat(64)}','${uuid(4)}');
      insert into public.admin_actions(admin_id,action,metadata) values('${uuid(1)}','language_draft.archive','{"legacy":"preserve"}');
      commit;`);
    const oldState = await footprint(db), oldData = await data();
    await check('Wrong target guard refuses before any upgrade', () => rejectedUpgrade(
      () => sql("select set_config('kurdlove.c02.target_ref','wrong',true)"), 'C02_APPROVED_STAGING_TRANSACTION_REQUIRED'));
    await check('A previously present release role or schema blocks blind replay', async () => {
      await rejectedUpgrade(() => db.exec('create role language_release_executor'), 'C02_DELIVERY_ALREADY_PRESENT');
      await rejectedUpgrade(() => db.exec('create schema language_release_private'), 'C02_DELIVERY_ALREADY_PRESENT');
    });
    await check('Changed helper definition fails exact baseline verification', () => rejectedUpgrade(
      () => db.exec("create or replace function language_private.parameters(value text) returns text[] language sql immutable set search_path=pg_catalog as $$ select '{}'::text[] $$"), 'C02_BASELINE_DRIFT'));
    await check('A weakened identity or role guard is not silently accepted or replaced', () => rejectedUpgrade(
      () => db.exec("create or replace function language_private.require_admin() returns uuid language sql as $$ select auth.uid() $$"), 'C02_BASELINE_DRIFT'));
    await check('Unexpected columns and an already added review column block drift', async () => {
      await rejectedUpgrade(() => db.exec('alter table language_private.revisions add column extra text'), 'C02_BASELINE_DRIFT');
      await rejectedUpgrade(() => db.exec('alter table language_private.revisions add column review_evidence jsonb'), 'C02_BASELINE_DRIFT');
    });
    await check('Portable NOT NULL comparison still rejects a removed required-column rule', () => rejectedUpgrade(
      () => db.exec('alter table language_private.registry alter column draft_enabled drop not null'), 'C02_BASELINE_DRIFT'));
    await check('Unvalidated or exceptional NOT NULL metadata remains visible to the baseline guard', async () => {
      for (const change of ['convalidated=false', 'conenforced=false', 'connoinherit=true']) {
        await rejectedUpgrade(() => db.exec(`update pg_constraint set ${change}
          where conrelid='language_private.registry'::regclass and contype='n' and conname='registry_draft_enabled_not_null'`), 'C02_BASELINE_DRIFT');
      }
    });
    await check('Client execution grants are rejected, not silently revoked', () => rejectedUpgrade(
      () => db.exec('grant execute on function public.admin_language_draft_command(jsonb) to authenticated'), 'C02_BASELINE_DRIFT'));
    await check('Disabled RLS or altered immutable trigger blocks upgrade', async () => {
      await rejectedUpgrade(() => db.exec('alter table language_private.drafts disable row level security'), 'C02_BASELINE_DRIFT');
      await rejectedUpgrade(() => db.exec('alter table language_private.revisions disable trigger immutable_revision'), 'C02_BASELINE_DRIFT');
    });
    await check('Enabled draft registry must be separately closed before upgrade', () => rejectedUpgrade(
      () => db.exec('update language_private.registry set draft_enabled=true'), 'C02_DRAFTS_MUST_BE_DISABLED'));
    await check('Legacy approved revisions stop without inventing evidence or rewriting history', () => rejectedUpgrade(
      () => db.exec(`insert into language_private.revisions(draft_id,revision,state,cells,snapshot_hash,actor_id)
        values('${uuid(3)}',4,'approved','{}','${'f'.repeat(64)}','${uuid(1)}')`), 'C02_LEGACY_APPROVAL_REQUIRES_REVIEW'));
    await check('Unexpected inherited default table or function grants roll back the upgrade', async () => {
      for (const objects of ['tables', 'functions']) await rejectedUpgrade(() => db.exec(`create role extra_reader;
        alter default privileges for role postgres grant all on ${objects} to extra_reader`), '(C02_UNEXPECTED_RELEASE_GRANT|UNEXPECTED_DELIVERY_GRANT)');
    });
    await check('Every rejected preflight leaves schema and legacy rows unchanged', async () => {
      assert.deepEqual(await footprint(db), oldState); assert.deepEqual(await data(), oldData);
    });
    await check('Failure after completed DDL rolls back all new objects and original definitions', async () => {
      await transaction(async () => { await db.exec(body); await assert.rejects(() => db.exec("do $$ begin raise exception 'injected failure'; end $$;"), /injected failure/); });
      assert.deepEqual(await footprint(db), oldState); assert.deepEqual(await data(), oldData);
      assert.equal((await sql("select to_regnamespace('language_release_private') is null absent"))[0].absent, true);
    });
    await check('Successful isolated upgrade commits and preserves all original data', async () => {
      await db.exec('begin');
      try { await db.exec(body); await db.exec('commit'); } catch (error) { await db.exec('rollback'); throw error; }
      assert.deepEqual(await data(), oldData);
      assert.equal((await sql('select count(*)::int n from language_private.revisions where review_evidence is not null'))[0].n, 0);
    });
    await check('Only the three named function definitions change; approved password guard remains byte-identical', async () => {
      const after = await footprint(db);
      assert.deepEqual(after.functions.filter(row => oldState.functions.find(old => old.name === row.name).definition !== row.definition)
        .map(row => row.name).sort(), [...UPDATED_FUNCTIONS].sort());
      for (const row of after.functions) {
        const old = oldState.functions.find(old => old.name === row.name);
        assert.equal(row.owner, old.owner);
        const expectedAcl = ['language_private.require_admin','language_private.digest'].includes(row.name)
          ? old.acl.replace(/}$/, ',language_release_executor=X/postgres}') : old.acl;
        assert.equal(row.acl, expectedAcl, row.name);
      }
    });
    await check('Both RPCs and all private data remain closed to client roles', async () => {
      for (const role of ['anon', 'authenticated', 'service_role']) {
        for (const rpc of ['command', 'read']) assert.equal((await sql('select has_function_privilege($1,$2,\'execute\') allowed',
          [role, `public.admin_language_draft_${rpc}(jsonb)`]))[0].allowed, false);
        for (const schema of ['language_private', 'language_release_private']) {
          assert.equal((await sql('select has_schema_privilege($1,$2,\'usage,create\') allowed', [role, schema]))[0].allowed, false);
          assert.equal((await sql("select count(*)::int n from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname=$1 and c.relkind='r' and has_table_privilege($2,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')", [schema, role]))[0].n, 0);
        }
      }
    });
    await check('Release tables are empty and the executor has no login or membership', async () => {
      assert.equal((await sql('select count(*)::int n from language_release_private.scopes'))[0].n, 0);
      const role = (await sql("select rolcanlogin,rolsuper,rolinherit,rolbypassrls from pg_roles where rolname='language_release_executor'"))[0];
      assert.ok(Object.values(role).every(value => value === false));
      assert.equal((await sql("select count(*)::int n from pg_auth_members where roleid=(select oid from pg_roles where rolname='language_release_executor')"))[0].n, 0);
    });
    await check('Existing active superadmin AAL1 is accepted by the unchanged approved guard', () => transaction(async () => {
      await claims('aal1'); assert.equal((await sql('select language_private.require_admin() actor'))[0].actor, uuid(1));
    }));
    await check('Missing identity, wrong role and inactive/synthetic profiles remain rejected', async () => {
      for (const test of [
        { claims: {}, message: 'UNAUTHORIZED' },
        { claims: { sub: uuid(1), role: 'anon', aal: 'aal1' }, message: 'FORBIDDEN' },
        { claims: { sub: uuid(99), role: 'authenticated', aal: 'aal1' }, message: 'FORBIDDEN' },
        ...["role='user'", "status='inactive'", 'deleted_at=now()', 'is_synthetic_user=true'].map(update =>
          ({ claims: { sub: uuid(1), role: 'authenticated', aal: 'aal1' }, update, message: 'FORBIDDEN' })),
      ]) await transaction(async () => {
        await sql("select set_config('request.jwt.claims',$1,true)", [JSON.stringify(test.claims)]);
        if (test.update) await db.exec(`update public.profiles set ${test.update} where user_id='${uuid(1)}'`);
        await assert.rejects(() => sql('select language_private.require_admin()'), new RegExp(test.message));
      });
    });
    await check('Successful upgrade cannot be blindly executed a second time', () => rejectedUpgrade(async () => {}, 'C02_DELIVERY_ALREADY_PRESENT'));
    await check('Upgraded draft SQL supports submit, bound review, approve and pinned read', () => transaction(async () => {
      await claims('aal1'); await db.exec('update language_private.registry set draft_enabled=true');
      const created = await command({ operation: 'create', base, changes: [{ id: textId, field: 'translation', value: 'New {name}' }] });
      const submitted = await command({ operation: 'submit', draftId: created.result.draftId, expectedRevision: 1 });
      const review = await command({ operation: 'record-review', draftId: created.result.draftId, expectedRevision: 2,
        snapshotHash: submitted.result.snapshotHash, review: { kind: 'self-review', reviewer: 'Isolated fixture', evidenceHash: '9'.repeat(64),
          reviewedAt: new Date().toISOString(), confirmations: { linguistic: true, context: true, critical: true } } });
      const approved = await command({ operation: 'approve', draftId: created.result.draftId, expectedRevision: 3, reviewEvidenceId: review.result.reviewEvidenceId });
      assert.equal(approved.result.state, 'approved');
      const detail = await read({ operation: 'read', draftId: created.result.draftId, revision: 4, after: null });
      assert.equal(detail.revision.reviewEvidenceId, review.result.reviewEvidenceId);
      assert.equal(detail.items[0].value, 'New {name}');
      const history = await read({ operation: 'history', draftId: created.result.draftId, before: null });
      assert.deepEqual(history.items.map(row => row.revision), [4, 3, 2, 1]);
    }));
    await check('Malformed placeholders are refused by the updated helper', async () => {
      assert.equal((await sql("select language_private.parameters('Hello {bad') value"))[0].value, null);
      assert.deepEqual((await sql("select language_private.parameters('Hello {{name}}') value"))[0].value, ['{{name}}']);
    });
    await check('Legacy history remains immutable after the upgrade', () => transaction(async () => {
      await assert.rejects(() => db.exec("update language_private.revisions set cells='{}'"), /IMMUTABLE_HISTORY/);
    }));
    await check('Success-path fixture operations were rolled back and default state stays disabled', async () => {
      assert.deepEqual(await data(), oldData);
      assert.equal((await sql('select count(*)::int n from language_private.registry where draft_enabled'))[0].n, 0);
    });
    report.sourceSha256 = bundle.manifest.sourceSha256;
    report.artifactsSha256 = bundle.manifest.artifactsSha256;
    report.manifestSha256 = hash(JSON.stringify(bundle.manifest, null, 2) + '\n');
    report.sources = bundle.manifest.sources;
    report.limits = ['PGlite is one isolated local PostgreSQL engine, not hosted PostgreSQL or independent concurrent sessions.',
      'Fixture JWT claims are simulated; no real account, login, security setting or staging data was accessed.',
      'The bundle is an identified source/SQL candidate, not a deployed server or executable installer.',
      'Fresh hosted preflight, approved executor/ledger, private principal provisioning and hosted acceptance remain open.'];
  } finally { await db.close(); }
  report.ok = report.checks.every(row => row.status === 'PASS');
  if (out) {
    outputPath(process.argv.slice(2)); fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'delivery-results.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  }
  console.log(JSON.stringify({ ok: report.ok, passed: report.checks.filter(row => row.status === 'PASS').length,
    total: report.checks.length, failures: report.checks.filter(row => row.status === 'FAIL') }));
  if (!report.ok) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
