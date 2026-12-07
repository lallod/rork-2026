const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const root = path.resolve(__dirname, '..');
const api = loadSource('apps/web/app/admin/operatorProfileModel.ts', { globals: { Date } });
const editorApi = loadSource('apps/web/app/admin/operatorProfileEditor.ts', { imports: { './operatorProfileModel': api }, globals: { crypto } });
const plain = value => JSON.parse(JSON.stringify(value));
const actor = '00000000-0000-4000-8000-000000000001';
const values = { ...api.emptyOperatorDraft(), legal_entity_name: 'Fixture Operator', legal_country: 'Norway', support_email: 'support@example.invalid',
  privacy_email: 'privacy@example.invalid', organization_type: 'individual', launch_countries: 'NO, SE', address_line_1: 'Fixture Road 1' };
const checks = [];
async function test(name, fn) { await fn(); checks.push({ name, status: 'PASS' }); console.log('PASS ' + name); }
const readFile = file => fs.readFileSync(path.join(root, file), 'utf8');
const block = (file, start, end) => { const text = readFile(file), a = text.indexOf(start), b = text.indexOf(end, a + start.length); assert.ok(a >= 0 && b > a); return text.slice(a, b); };

async function main() {
  const db = new PGlite(); await db.waitReady;
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth; grant usage on schema auth to authenticated,anon,service_role;
      create function auth.uid() returns uuid language sql stable as $$ select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid $$;
      create type public.user_role as enum ('member','admin','super_admin');
      create table public.profiles(user_id uuid primary key,role public.user_role,status text,deleted_at timestamptz,is_synthetic_user boolean);
      insert into public.profiles values ('${actor}','super_admin','active',null,false);
      create table public.admin_launch_tasks(status text,priority text);`);
    await db.exec(block('supabase/migrations/202606260001_initial_platform.sql', 'create table if not exists public.admin_actions (', 'create or replace function public.create_profile_for_new_auth_user()'));
    const audit = 'supabase/migrations/202607100017_admin_audit_and_review_guards.sql';
    await db.exec(block(audit, 'create or replace function public.is_active_admin_profile(', 'create or replace function public.cleanup_admin_audit_dependents_for_unavailable_profile('));
    await db.exec(block(audit, 'create or replace function public.guard_admin_action_active_admin()', 'create or replace function public.guard_moderation_status_event_admin_actor()'));
    await db.exec(readFile('supabase/migrations/202607100034_active_real_admin_gate.sql'));
    await db.exec(readFile('supabase/migrations/202608020022_admin_release_settings.sql'));
    await db.exec(readFile('supabase/migrations/202608040002_release_build_status_gate.sql'));
    const initial = (await db.query('select to_jsonb(r) row from public.release_settings r')).rows[0].row;
    const request = async (sql, params = [], role = 'authenticated', user = actor) => {
      assert.ok(['authenticated','anon','service_role'].includes(role)); await db.query('begin');
      await db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: user, role, aal: 'aal1' })]);
      await db.query('set local role ' + role);
      try { const result = await db.query(sql, params); await db.query('commit'); return result.rows[0]?.value; }
      catch (error) { await db.query('rollback'); throw error; }
    };
    const read = () => request('select to_jsonb(r) value from public.release_settings r');
    const write = command => request('select public.admin_update_operator_profile($1::jsonb) value', [JSON.stringify(command)]);
    const command = async (fields = values) => { const row = await read(); return { operationId: crypto.randomUUID(), expectedUpdatedAt: row.updated_at, expectedRevision: row.operator_revision, values: fields }; };
    const denied = promise => assert.rejects(promise, error => error.code === '42501');
    await test('Additive candidate preserves existing settings and the single admin', async () => {
      await db.exec(readFile('supabase/candidates/c01-operator-profile/storage.sql'));
      const row = await read(); for (const key of Object.keys(initial)) assert.deepEqual(row[key], initial[key]);
      assert.deepEqual(row.operator_details, {}); assert.equal(row.operator_revision, 0);
      assert.equal((await db.query('select count(*)::int n from public.profiles')).rows[0].n, 1);
      assert.deepEqual(plain(api.parseOperatorSnapshot(row).draft), plain(api.emptyOperatorDraft()));
    });
    await test('Anonymous, service-role RPC, members and inactive/deleted/synthetic admins cannot write', async () => {
      const cmd = await command();
      for (const role of ['anon','service_role']) await denied(request('select public.admin_update_operator_profile($1::jsonb) value', [JSON.stringify(cmd)], role, null));
      for (const update of ["role='member'", "status='suspended'", "deleted_at=now()", 'is_synthetic_user=true']) {
        await db.query('update public.profiles set ' + update); await denied(write(cmd));
        assert.equal(await read(), undefined);
        await db.query("update public.profiles set role='super_admin',status='active',deleted_at=null,is_synthetic_user=false");
      }
      await db.query("update public.profiles set role='admin'"); assert.ok(await read()); await denied(write(cmd));
      await db.query("update public.profiles set role='super_admin'");
      await denied(request("update public.release_settings set operator_details='{}'::jsonb"));
      await denied(request('select * from c01_operator_profile.receipts'));
      const fn = (await db.query("select prosecdef,proconfig from pg_proc where proname='admin_update_operator_profile'")).rows[0];
      assert.equal(fn.prosecdef, true); assert.ok(fn.proconfig.includes('search_path=""'));
    });
    let first;
    await test('Password-only super-admin saves atomically; receipt and field-only audit match', async () => {
      first = await command(); const receipt = await write(first); api.parseOperatorReceipt(receipt, first);
      assert.deepEqual(plain(api.parseOperatorSnapshot(await read()).draft), values);
      const event = (await db.query("select * from public.admin_actions where action='operator_profile_updated'")).rows[0];
      assert.equal(event.admin_id, actor); assert.equal(event.metadata.publication, false);
      assert.ok(event.metadata.changed_fields.includes('address_line_1'));
      assert.ok(!JSON.stringify(event).includes('Fixture Road')); assert.ok(!JSON.stringify(event).includes('support@example'));
    });
    await test('Repeated operation is idempotent, changed reuse is rejected, old revision conflicts', async () => {
      assert.deepEqual(await write(first), { operationId: first.operationId, revision: 1 });
      await assert.rejects(write({ ...first, values: { ...values, city: 'Elsewhere' } }), /OP_REPLAY_CONFLICT/);
      await assert.rejects(write({ ...first, operationId: crypto.randomUUID() }), /OP_CONFLICT/);
      assert.equal((await db.query('select count(*)::int n from public.admin_actions')).rows[0].n, 1);
    });
    await test('Unknown fields, nulls, controls, invalid emails, markets and overlong values are rejected', async () => {
      const bad = [{ ...values, token: 'blocked' }, { ...values, city: null }, { ...values, legal_country: 'x'.repeat(81) },
        { ...values, city: '<script>' }, { ...values, city: 'one\ntwo' }, { ...values, city: 'a\u202eb' },
        { ...values, privacy_email: 'not-email' }, { ...values, organization_type: 'verified' },
        { ...values, launch_countries: 'NO, NO' }, { ...values, launch_countries: 'NOR' }];
      for (const fields of bad) await assert.rejects(write(await command(fields)), /OP_INVALID/);
      for (const fields of bad.filter(v => !('token' in v) && v.city !== null)) assert.ok(Object.keys(api.operatorErrors(fields)).length);
      const cmd = await command();
      for (const changed of [{ ...cmd, secret: 'extra' }, { ...cmd, expectedRevision: null }, { ...cmd, expectedUpdatedAt: 'infinity' }, { ...cmd, values: null }, { ...cmd, operationId: 'wrong' }]) {
        await assert.rejects(write(changed), /OP_INVALID/);
      }
      const row = await read();
      assert.throws(() => api.parseOperatorSnapshot({ ...row, operator_details: { secret: 'extra' } }), /OP_INVALID_RESPONSE/);
    });
    await test('Drafts may remain incomplete; candidate cannot erase required existing identity', async () => {
      await write(await command({ ...values, city: 'Tromso' }));
      await db.query("update public.release_settings set release_stage='candidate'");
      await assert.rejects(write(await command({ ...values, support_email: '' })), /OP_REQUIRED/);
      await db.query("update public.release_settings set release_stage='draft'");
    });
    await test('Legacy release writes invalidate old operator drafts and cannot overwrite new details', async () => {
      const stale = await command({ ...values, city: 'Oslo' });
      await request("select to_jsonb(public.admin_update_release_settings($1::jsonb)) value", [JSON.stringify({ notes: 'Build decision fixture' })]);
      await assert.rejects(write(stale), /OP_CONFLICT/);
      await write(await command({ ...values, city: 'Oslo' }));
      await request("select to_jsonb(public.admin_update_release_settings($1::jsonb)) value", [JSON.stringify({ notes: 'Updated build fixture' })]);
      const row = await read(); assert.equal(row.operator_details.city, 'Oslo'); assert.equal(row.notes, 'Updated build fixture');
      for (const field of ['release_stage','app_version','ios_bundle_id','android_package_name','public_origin']) assert.deepEqual(row[field], initial[field]);
    });
    await test('Partial draft, unicode and whitespace normalization round trip', async () => {
      const fields = { ...api.emptyOperatorDraft(), legal_entity_name: 'Sølvi Ås', city: 'سلێمانی', launch_countries: ' no , se ' };
      await write(await command(fields));
      assert.deepEqual(plain(api.parseOperatorSnapshot(await read()).draft), plain(api.normalizeOperatorDraft(fields)));
    });
    await test('Editor locks unknown save result, retries identical command and reads confirmed state', async () => {
      let state, attempt = 0, saved;
      const original = api.parseOperatorSnapshot(await read());
      let row = original;
      const editor = editorApi.createOperatorEditor({ read: async () => row, close() {}, save: async cmd => {
        attempt++; if (attempt === 1) { saved = plain(cmd); throw new Error('network'); }
        assert.deepEqual(plain(cmd), saved); row = { draft: cmd.values, revision: cmd.expectedRevision + 1, updatedAt: new Date().toISOString() };
        return { operationId: cmd.operationId, revision: row.revision };
      } }, true, value => { state = value; }, () => {});
      await editor.load(); editor.change({ ...state.draft, city: 'Bergen' }); await editor.save();
      assert.equal(state.pending, true); editor.change({ ...state.draft, city: 'Changed' }); assert.equal(state.draft.city, 'Bergen');
      await editor.load(true); await editor.save(); assert.equal(attempt, 1);
      await editor.retry(); assert.equal(attempt, 2); assert.equal(state.pending, false); assert.equal(state.dirty, false); assert.equal(state.draft.city, 'Bergen'); editor.close();
    });
    await test('Editor rejects stale save, supports explicit discard, read-only role and late-result isolation', async () => {
      let state, row = api.parseOperatorSnapshot(await read()), reads = 0;
      const editor = editorApi.createOperatorEditor({ read: async () => { reads++; return row; }, close() {}, save: async () => { throw new Error('OP_CONFLICT'); } }, true, value => { state = value; }, () => {});
      await editor.load(); editor.change({ ...state.draft, city: 'Changed' }); await editor.load(); assert.equal(reads, 1);
      await editor.save(); assert.equal(state.conflict, true); assert.equal(state.dirty, true); await editor.load(true); assert.equal(state.conflict, false); assert.equal(state.dirty, false); editor.close();
      const ro = editorApi.createOperatorEditor({ read: async () => row, save: () => assert.fail(), close() {} }, false, value => { state = value; }, () => {});
      await ro.load(); ro.change(values); assert.equal(state.dirty, false); await ro.save(); ro.close();
      let resolve, count = 0;
      const late = editorApi.createOperatorEditor({ read: () => new Promise(r => { resolve = r; }), close() {}, save: () => assert.fail() }, true, () => count++, () => assert.fail());
      const waiting = late.load(); late.close(); const before = count; resolve(row); await waiting; assert.equal(count, before);
    });
    const output = path.join(root, 'docs/verification/c01-operator-profile-2026-10-21/local-check.json');
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, JSON.stringify({ taskIds: ['C01','H01'], testedAt: new Date().toISOString(), environment: 'isolated PGlite and pure editor tests',
      liveChanges: false, checks, candidateSha256: crypto.createHash('sha256').update(readFile('supabase/candidates/c01-operator-profile/storage.sql')).digest('hex') }, null, 2) + '\n');
  } finally { await db.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
