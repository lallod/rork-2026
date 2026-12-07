const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { connection, TARGET } = require('./integration-assurance-stage.cjs');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'docs/verification/c01-operator-profile-2026-10-21');
const sqlPath = path.join(root, 'supabase/candidates/c01-operator-profile/storage.sql');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const save = (name, value) => fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const identifier = value => '"' + value.replaceAll('"', '""') + '"';

function schemaSql() {
  return fs.readFileSync(path.join(root, 'scripts/sql/c02-language-draft-schema-fingerprint.sql'), 'utf8')
    .replace("nspname <> 'information_schema'", "nspname <> 'information_schema' and nspname <> 'c01_operator_profile'")
    .replace('and attnum>0', "and attnum>0 and not (attrelid='public.release_settings'::regclass and attname in ('operator_details','operator_revision'))")
    .replace('where adrelid in (select oid from relations)', "where adrelid in (select oid from relations) and not (adrelid='public.release_settings'::regclass and adnum in (select attnum from pg_attribute where attrelid=adrelid and attname in ('operator_details','operator_revision')))")
    .replace('where connamespace in (select oid from namespaces)', "where connamespace in (select oid from namespaces) and not (conrelid='public.release_settings'::regclass and conname='release_settings_operator_revision_check')")
    .replace('where tgrelid in (select oid from relations)', "where tgrelid in (select oid from relations) and not (tgisinternal and tgconstraint in (select oid from pg_constraint where conrelid=to_regclass('c01_operator_profile.receipts') and contype='f'))")
    .replace('where pronamespace in (select oid from namespaces)', "where pronamespace in (select oid from namespaces) and not (pronamespace='public'::regnamespace and proname='admin_update_operator_profile')");
}
async function state(db) {
  const schema = (await db.query(schemaSql())).rows;
  const tables = (await db.query("select schemaname,tablename from pg_tables where schemaname in ('public','storage') or (schemaname='auth' and tablename in ('users','sessions','mfa_factors')) order by 1,2")).rows;
  const data = {};
  for (const table of tables) {
    const qualified = identifier(table.schemaname) + '.' + identifier(table.tablename);
    const expression = qualified === '"public"."release_settings"' ? "to_jsonb(t)-array['operator_details','operator_revision']" : 'to_jsonb(t)';
    data[table.schemaname + '.' + table.tablename] = (await db.query(`select count(*)::int count,encode(sha256(convert_to(coalesce(string_agg((${expression})::text,E'\n' order by (${expression})::text collate "C"),''),'UTF8')),'hex') sha256 from ${qualified} t`)).rows[0];
  }
  const admins = (await db.query("select count(*)::int n from public.profiles where role in ('admin','super_admin') and status='active' and deleted_at is null and not coalesce(is_synthetic_user,false)")).rows[0].n;
  return { schema, data, admins };
}
async function verifyNew(db, body) {
  const fn = (await db.query("select prosrc,prosecdef,proconfig from pg_proc where pronamespace='public'::regnamespace and proname='admin_update_operator_profile'")).rows;
  assert.equal(fn.length, 1); assert.equal(fn[0].prosrc, body.match(/as \$\$([\s\S]*?)\$\$/)[1]);
  assert.equal(fn[0].prosecdef, true); assert.deepEqual(fn[0].proconfig, ['search_path=""']);
  const access = (await db.query(`select has_function_privilege('anon','public.admin_update_operator_profile(jsonb)','EXECUTE') anon,
    has_function_privilege('authenticated','public.admin_update_operator_profile(jsonb)','EXECUTE') authenticated,
    has_function_privilege('service_role','public.admin_update_operator_profile(jsonb)','EXECUTE') service,
    has_schema_privilege('authenticated','c01_operator_profile','USAGE') private_access,
    (select relrowsecurity from pg_class where oid='c01_operator_profile.receipts'::regclass) rls`)).rows[0];
  assert.deepEqual(access, { anon: false, authenticated: true, service: false, private_access: false, rls: true });
  const foreignKeys = (await db.query("select pg_get_constraintdef(oid) definition from pg_constraint where conrelid='c01_operator_profile.receipts'::regclass and contype='f'")).rows;
  assert.deepEqual(foreignKeys, [{ definition: 'FOREIGN KEY (actor_id) REFERENCES profiles(user_id) ON DELETE CASCADE' }]);
  assert.equal((await db.query("select count(*)::int n from pg_trigger where tgisinternal and tgrelid='public.profiles'::regclass and tgconstraint in (select oid from pg_constraint where conrelid='c01_operator_profile.receipts'::regclass and contype='f')")).rows[0].n, 2);
  assert.equal((await db.query("select count(*)::int n from public.release_settings where operator_details <> '{}'::jsonb or operator_revision<>0")).rows[0].n, 0);
  assert.equal((await db.query('select count(*)::int n from c01_operator_profile.receipts')).rows[0].n, 0);
  return access;
}
async function main() {
  const mode = process.argv[2]; assert.ok(['preflight','rehearse','apply'].includes(mode));
  assert.equal(TARGET.projectRef, 'jajzwkfwuoxkvisvznet'); assert.equal(TARGET.environment, 'staging');
  const sql = fs.readFileSync(sqlPath, 'utf8'); const candidateHash = hash(sql);
  const tested = JSON.parse(fs.readFileSync(path.join(out, 'local-check.json'), 'utf8'));
  assert.equal(tested.candidateSha256, candidateHash); assert.ok(tested.checks.length >= 10 && tested.checks.every(c => c.status === 'PASS'));
  const body = sql.replace(/^--[^\n]*\nbegin;\s*/, '').replace(/commit;\s*$/, '');
  assert.ok(!/\bbegin;/.test(body));
  if (mode === 'apply') {
    assert.equal(process.env.OPERATOR_STAGING_APPROVED, candidateHash);
    const rehearsal = JSON.parse(fs.readFileSync(path.join(out, 'staging-rehearsal.json'))); assert.equal(rehearsal.candidateHash, candidateHash); assert.equal(rehearsal.status, 'PASS');
    assert.equal(fs.existsSync(path.join(out, 'staging-before-install.json')), false, 'Reconcile prior attempt before retrying');
  }
  const db = connection(); let commitAttempted = false;
  try {
    await db.connect();
    await db.query('begin isolation level repeatable read read only');
    const before = await state(db); assert.equal(before.admins, 1);
    assert.equal((await db.query("select to_regnamespace('c01_operator_profile') exists")).rows[0].exists, null);
    assert.equal((await db.query("select count(*)::int n from pg_attribute where attrelid='public.release_settings'::regclass and attname in ('operator_details','operator_revision')")).rows[0].n, 0);
    await db.query('rollback');
    if (mode === 'preflight') { save('staging-preflight', { target: TARGET, candidateHash, before, observedAt: new Date().toISOString() }); console.log('Staging preflight passed; no changes.'); return; }
    if (mode === 'apply') save('staging-before-install', { target: TARGET, candidateHash, before, approved: 'Owner explicitly approved this 19-field staging extension', observedAt: new Date().toISOString() });
    await db.query('begin read write'); await db.query("set local lock_timeout='3s';set local statement_timeout='30s';set local idle_in_transaction_session_timeout='90s'");
    await db.query(body);
    const access = await verifyNew(db, body); const after = await state(db); assert.deepEqual(after, before, 'Protected schema or data changed');
    if (mode === 'rehearse') {
      await db.query('rollback'); save('staging-rehearsal', { status: 'PASS', target: TARGET, candidateHash, access, existingSchemaAndDataPreserved: true, rolledBack: true, observedAt: new Date().toISOString() });
      console.log('Staging DDL rehearsal passed and rolled back.'); return;
    }
    await db.query("notify pgrst, 'reload schema'"); commitAttempted = true; await db.query('commit');
    await db.query('begin isolation level repeatable read read only');
    await verifyNew(db, body); assert.deepEqual(await state(db), before); await db.query('rollback');
    save('staging-installed', { status: 'PASS', target: TARGET, candidateHash, access, existingSchemaAndDataPreserved: true,
      tablesPreserved: Object.keys(before.data).length, adminCount: 1, frontendDeployed: false, productionChanged: false, observedAt: new Date().toISOString() });
    console.log('Staging operator storage installed and verified; existing data, roles, MFA and settings preserved.');
  } catch (error) { await db.query('rollback').catch(() => {}); console.error(JSON.stringify({ code: error.code || error.message, location: error.stack?.split('\n').find(line => line.includes('operator-profile-stage.cjs:')),
    schemaDifferences: error.actual?.schema?.filter(row => JSON.stringify(row) !== JSON.stringify(error.expected?.schema?.find(old => old.kind === row.kind))),
    dataDifferences: error.actual?.data ? Object.keys(error.actual.data).filter(key => JSON.stringify(error.actual.data[key]) !== JSON.stringify(error.expected?.data?.[key])) : undefined,
    commitAttempted, doNotRetryAutomatically: commitAttempted })); process.exitCode = 1; }
  finally { await db.end().catch(() => {}); }
}
main().catch(error => { console.error(error.code || error.message); process.exitCode = 1; });
