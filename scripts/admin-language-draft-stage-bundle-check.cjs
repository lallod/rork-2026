const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');
const { buildBundle, validateEvidence, bundleOutput, writeBundle, REHEARSAL } = require('./admin-language-draft-stage-bundle.cjs');
const { validateBundle } = require('./admin-language-draft-stage-runtime-check.cjs');
const { sourceManifest, outputPath } = require('./admin-language-draft-package.cjs');
const { block } = require('./admin-language-draft-concurrency-check.cjs');
const { APPROVED, exercise } = require('./admin-language-draft-stage-rehearsal.cjs');
const { STAGING_REF } = require('./supabase-stage-chat-package.cjs');
const ROOT = path.resolve(__dirname, '..'), argv = require.main === module ? process.argv.slice(2) : [];
const out = argv.length ? outputPath(argv) : null;
const results = [];
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
async function check(name, fn) {
  try { await fn(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message, code: error.code }); throw error; }
}
async function fixture(db) {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth; create table auth.users(id uuid primary key);
    alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;`);
  const captured = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/verification/c02-language-draft-package-2026-10-05/staging/metadata.json')));
  for (const name of ['auth.uid()', 'auth.jwt()']) await db.exec(captured.functions.find(f => f.signature === name).definition);
  const initial = 'supabase/migrations/202606260001_initial_platform.sql';
  const audit = 'supabase/migrations/202607100017_admin_audit_and_review_guards.sql';
  await db.exec(block(initial, 'do $$', 'do $$\nbegin\n  create type public.moderation_status'));
  await db.exec(block(initial, 'create table if not exists public.profiles (', 'create table if not exists public.user_locations ('));
  await db.exec(block(initial, 'create table if not exists public.admin_actions (', 'create or replace function public.touch_updated_at()'));
  await db.exec(block('supabase/migrations/202606290001_synthetic_user_metadata.sql', 'alter table public.profiles', '\n\n'));
  await db.exec(block(audit, 'create or replace function public.is_active_admin_profile(', 'create or replace function public.cleanup_admin_audit_dependents_for_unavailable_profile('));
  await db.exec(block(audit, 'create or replace function public.guard_admin_action_active_admin()', 'create or replace function public.guard_moderation_status_event_admin_actor()'));
  await db.exec("insert into auth.users values('00000000-0000-4000-8000-000000000001'); insert into public.profiles(user_id,role,status) values('00000000-0000-4000-8000-000000000001','super_admin','active');");
}
async function main() {
  const bundle = buildBundle();
  const sql = name => bundle.files.get(`database/${name}.body.sql`).toString('utf8');
  await check('Deterministic exact package includes reviewed SQL and untouched source bytes', () => {
    assert.deepEqual(buildBundle().manifest, bundle.manifest);
    for (const item of bundle.manifest.artifacts) {
      assert.equal(hash(bundle.files.get(item.file)), item.sha256);
      assert.equal(bundle.files.get(item.file).length, item.bytes);
    }
    for (const item of sourceManifest()) assert.equal(hash(bundle.files.get(item.file)), item.sha256);
    assert.equal(bundle.manifest.installationApproved, false);
    assert.equal(bundle.manifest.installationPerformed, false);
    assert.equal(bundle.manifest.deployedEdgeAcceptance, false);
  });
  await check('Failed, altered or non-rollback staging evidence cannot authorize a package', () => {
    const receipt = JSON.parse(fs.readFileSync(path.join(ROOT, REHEARSAL)));
    for (const mutate of [x => { x.ok = false; }, x => { x.projectRef = 'production'; }, x => { x.rolledBack = false; },
      x => { x.observerVerified = false; }, x => { x.activationApproved = true; }, x => { x.realAuthMfaHttpAcceptance = true; },
      x => { x.checks[0].status = 'FAIL'; }, x => { x.after.data = {}; }, x => { x.sources[0].sha256 = '0'.repeat(64); }]) {
      const altered = structuredClone(receipt); mutate(altered); assert.throws(() => validateEvidence(altered, sourceManifest()));
    }
  });
  await check('Only a new dedicated offline directory is accepted; no apply, live root or traversal', () => {
    bundleOutput(['--out', `tmp/c02-language-stage-package/${crypto.randomUUID()}`]);
    for (const args of [['--apply', 'x'], ['--out', '../escape'], ['--out', 'supabase/functions/test-package'],
      ['--out', 'supabase/migrations/test-package'], ['--out', 'tmp/other-package'], ['--out', 'PLAN.md'],
      ['--out', 'tmp/c02-language-stage-package/../../elsewhere'], ['--out', 'tmp/c02-language-stage-package/x', '--commit']]) assert.throws(() => bundleOutput(args));
  });
  await check('Both isolated entrypoints keep JWT checks, dependency locks and disabled configuration', () => {
    const config = bundle.files.get('supabase/config.toml').toString();
    assert.match(config, new RegExp(`project_id = "${STAGING_REF}"`));
    assert.equal((config.match(/enabled = false/g) || []).length, 2);
    assert.equal((config.match(/verify_jwt = true/g) || []).length, 2);
    for (const name of ['command', 'read']) {
      const prefix = `supabase/functions/c02-language-draft-${name}/`;
      const config = JSON.parse(bundle.files.get(prefix + 'deno.json'));
      assert.equal(config.lock.frozen, true);
      assert.equal(JSON.parse(bundle.files.get(prefix + 'deno.lock')).version, '5');
      for (const match of bundle.files.get(prefix + 'index.ts').toString().matchAll(/from "([^"]+)"/g)) {
        assert.ok(bundle.files.has(path.posix.normalize(path.posix.join(prefix, match[1]))));
      }
    }
  });
  await check('SQL bodies never commit, enable the registry, remove data or weaken MFA', () => {
    for (const name of ['install-disabled', 'disable-access']) assert.doesNotMatch(sql(name), /^\s*(?:(?:begin|commit|rollback)\s*;|(?:drop|delete|truncate)\s)/im);
    assert.doesNotMatch(sql('disable-access'), /\b(?:insert|update|grant|create|alter|drop|delete|truncate)\b/i);
    assert.match(sql('disable-access'), /revoke all on function public.admin_language_draft_command/);
    assert.match(sql('disable-access'), /revoke all on function public.admin_language_draft_read/);
    assert.equal(bundle.manifest.initialState.registryRows, 0);
  });
  const packageArgs = ['--out', `tmp/c02-language-stage-package/test-${crypto.randomUUID()}`];
  const generated = writeBundle(packageArgs);
  try {
    await check('Written offline bundle validates all 24 artifact identities before runtime tools run', () => {
      assert.deepEqual(validateBundle(generated.out).manifest, bundle.manifest);
      assert.throws(() => writeBundle(packageArgs));
    });
    await check('Changed bytes, a forged manifest and unexpected config files refuse runtime validation', () => {
      const target = path.join(generated.out, 'supabase/functions/c02-language-draft-read/index.ts');
      const original = fs.readFileSync(target);
      fs.appendFileSync(target, '\n// changed');
      try { assert.throws(() => validateBundle(generated.out)); } finally { fs.writeFileSync(target, original); }
      const manifestPath = path.join(generated.out, 'manifest.json'), originalManifest = fs.readFileSync(manifestPath);
      fs.writeFileSync(manifestPath, JSON.stringify({ ...bundle.manifest, installationApproved: true }));
      try { assert.throws(() => validateBundle(generated.out)); } finally { fs.writeFileSync(manifestPath, originalManifest); }
      const extra = path.join(generated.out, 'deno.json'); fs.writeFileSync(extra, '{}');
      try { assert.throws(() => validateBundle(generated.out)); } finally { fs.unlinkSync(extra); }
      assert.deepEqual(validateBundle(generated.out).manifest, bundle.manifest);
    });
    await check('A linked package subdirectory is refused before reading its contents', () => {
      const linked = path.join(generated.out, 'unexpected-link');
      fs.symlinkSync(path.join(generated.out, 'database'), linked, process.platform === 'win32' ? 'junction' : 'dir');
      try { assert.throws(() => validateBundle(generated.out), /Linked package entries/); } finally { fs.unlinkSync(linked); }
    });
  } finally {
    const expectedRoot = path.join(ROOT, 'tmp/c02-language-stage-package');
    assert.ok(generated.out.startsWith(expectedRoot + path.sep));
    assert.equal(fs.realpathSync(generated.out), generated.out);
    fs.rmSync(generated.out, { recursive: true });
  }
  const db = new PGlite();
  try {
    await fixture(db);
    const schemaSql = fs.readFileSync(path.join(ROOT, 'scripts/sql/c02-language-draft-schema-fingerprint.sql'), 'utf8');
    const original = (await db.query(schemaSql)).rows;
    const begin = async () => { await db.exec('begin'); await db.query("select set_config('kurdlove.c02.target_ref',$1,true)", [STAGING_REF]); };
    const assertClosed = async () => {
      for (const role of ['anon', 'authenticated', 'service_role']) for (const rpc of ['command', 'read']) {
        assert.equal((await db.query("select has_function_privilege($1,$2,'execute') as allowed", [role, `public.admin_language_draft_${rpc}(jsonb)`])).rows[0].allowed, false);
        await db.exec('savepoint denied');
        try { await db.exec(`set local role ${role}`); await assert.rejects(() => db.query(`select public.admin_language_draft_${rpc}('{}')`), { code: '42501' }); }
        finally { await db.exec('rollback to savepoint denied;release savepoint denied'); }
      }
    };
    for (const target of [null, 'not-staging']) await check(`SQL refuses missing/wrong executor target: ${target}`, async () => {
      await db.exec('begin');
      try {
        if (target) await db.query("select set_config('kurdlove.c02.target_ref',$1,true)", [target]);
        await assert.rejects(() => db.exec(sql('install-disabled')), /C02_APPROVED_STAGING_TRANSACTION_REQUIRED/);
      } finally { await db.exec('rollback'); }
      assert.deepEqual((await db.query(schemaSql)).rows, original);
    });
    await check('Exact target does not bypass a read-only transaction', async () => {
      await db.exec('begin read only');
      try {
        await db.query("select set_config('kurdlove.c02.target_ref',$1,true)", [STAGING_REF]);
        await assert.rejects(() => db.exec(sql('install-disabled')), /C02_APPROVED_STAGING_TRANSACTION_REQUIRED/);
      } finally { await db.exec('rollback'); }
      assert.deepEqual((await db.query(schemaSql)).rows, original);
    });
    await check('Client role cannot install by setting the exact target marker', async () => {
      await begin();
      try {
        await db.exec('set local role authenticated');
        await assert.rejects(() => db.exec(sql('install-disabled')), /C02_APPROVED_STAGING_TRANSACTION_REQUIRED/);
      } finally { await db.exec('rollback'); }
      assert.deepEqual((await db.query(schemaSql)).rows, original);
    });
    await check('Exact installation is empty and closed to all client roles', async () => {
      await begin();
      try {
        await db.exec(sql('install-disabled')); await assertClosed();
        const tables = (await db.query("select relname,relrowsecurity from pg_class where relnamespace='language_private'::regnamespace and relkind='r'")).rows;
        assert.equal(tables.length, 6);
        for (const table of tables) {
          assert.equal(table.relrowsecurity, true);
          assert.equal((await db.query(`select count(*)::int n from language_private.${table.relname}`)).rows[0].n, 0);
        }
      } finally { await db.exec('rollback'); }
      assert.deepEqual((await db.query(schemaSql)).rows, original);
    });
    await check('Installation collision refuses replacement of an existing private schema', async () => {
      await begin();
      try { await db.exec('create schema language_private'); await assert.rejects(() => db.exec(sql('install-disabled')), /C02_INSTALLATION_ALREADY_PRESENT/); }
      finally { await db.exec('rollback'); }
      assert.deepEqual((await db.query(schemaSql)).rows, original);
    });
    for (const name of ['command', 'read']) await check(`Existing ${name} RPC overload prevents installation without replacing it`, async () => {
      await begin();
      try {
        await db.exec(`create function public.admin_language_draft_${name}(text) returns text language sql as $$ select $1 $$;`);
        await assert.rejects(() => db.exec(sql('install-disabled')), /C02_INSTALLATION_ALREADY_PRESENT/);
      } finally { await db.exec('rollback'); }
      assert.deepEqual((await db.query(schemaSql)).rows, original);
    });
    await check('A failure after the full installation rolls all candidate changes back', async () => {
      await begin();
      try { await assert.rejects(() => db.exec(sql('install-disabled') + '\nselect 1/0;'), { code: '22012' }); }
      finally { await db.exec('rollback'); }
      assert.deepEqual((await db.query(schemaSql)).rows, original);
    });
    const adapter = { query: async (text, values) => values || text.trimStart().startsWith('select') ? db.query(text, values) : db.exec(text).then(rows => rows.at(-1) || { rows: [] }) };
    const sources = Object.fromEntries(Object.keys(APPROVED).map(name => [name, fs.readFileSync(path.join(ROOT, 'supabase/candidates/c02-language-drafts', name))]));
    await begin();
    try {
      await exercise(adapter, { query: async () => ({ rows: [{ absent: true }] }) }, sources, (name, fn) => check('Local data fixture: ' + name, fn));
      const data = async () => {
        const state = {};
        for (const table of ['catalog_versions', 'registry', 'drafts', 'revisions', 'receipts', 'create_intents']) {
          state[table] = (await db.query(`select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]') data from language_private.${table} t`)).rows[0].data;
        }
        for (const table of ['public.admin_actions', 'public.profiles', 'auth.users']) state[table] = (await db.query(`select jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text) data from ${table} t`)).rows[0].data;
        return state;
      };
      const before = await data();
      assert.equal(before.revisions.length, 3); assert.equal(before['public.admin_actions'].length, 3);
      await check('Error between the two revocations restores both original grants and every stored row', async () => {
        const firstRevoke = 'revoke all on function public.admin_language_draft_command(jsonb) from public, anon, authenticated, service_role;';
        assert.equal(sql('disable-access').split(firstRevoke).length, 2);
        await db.exec('savepoint disable_failure');
        try {
          await assert.rejects(() => db.exec(sql('disable-access').replace(firstRevoke, firstRevoke + '\nselect 1/0;')), { code: '22012' });
        } finally { await db.exec('rollback to savepoint disable_failure;release savepoint disable_failure'); }
        for (const rpc of ['command', 'read']) {
          assert.equal((await db.query("select has_function_privilege('authenticated',$1,'execute') as allowed", [`public.admin_language_draft_${rpc}(jsonb)`])).rows[0].allowed, true);
        }
        assert.deepEqual(await data(), before);
      });
      await check('Disable blocks both RPCs while preserving all private, audit and account rows exactly', async () => {
        await db.exec(sql('disable-access')); await assertClosed(); assert.deepEqual(await data(), before);
      });
      await check('Repeated disable is idempotent and never removes retained history', async () => {
        await db.exec(sql('disable-access')); await assertClosed(); assert.deepEqual(await data(), before);
      });
    } finally { await db.exec('rollback'); }
    await check('Disposable database returns to its original schema after all package trials', async () => assert.deepEqual((await db.query(schemaSql)).rows, original));
    await check('Committed installation stays closed in a subsequent transaction of the disposable database', async () => {
      await begin();
      await db.exec(sql('install-disabled'));
      await db.exec('commit');
      await db.exec('begin');
      try {
        await assertClosed();
        assert.equal((await db.query('select count(*)::int n from language_private.registry')).rows[0].n, 0);
        assert.equal((await db.query('select count(*)::int n from public.admin_actions')).rows[0].n, 0);
      } finally { await db.exec('rollback'); }
    });
    await check('A committed repeated disable retains the closed state without creating data', async () => {
      await begin();
      await db.exec(sql('disable-access'));
      await db.exec(sql('disable-access'));
      await db.exec('commit');
      await db.exec('begin');
      try {
        await assertClosed();
        assert.equal((await db.query('select count(*)::int n from language_private.drafts')).rows[0].n, 0);
        assert.equal((await db.query('select count(*)::int n from public.profiles')).rows[0].n, 1);
      } finally { await db.exec('rollback'); }
    });
  } finally { await db.close(); }
}
module.exports = { fixture };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => {
  const report = { ok: !process.exitCode && results.length > 0 && results.every(row => row.status === 'PASS'), scope: 'Offline exact-package and disposable PGlite checks; no live database connection, observer isolation or real Auth/MFA acceptance', results };
  if (out) { outputPath(argv); fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' }); }
  console.log(JSON.stringify({ ok: report.ok, checks: results.length }));
});
