const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const { TABLES, DIR, sha, ident } = require('./admin-moderation-schema-stage.cjs');
const { options } = require('./admin-language-draft-concurrency-check.cjs');
const ROOT = path.resolve(__dirname, '..');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const actor = id(1), member = id(2), peer = id(3), target = id(10), report = id(20);
const literal = value => "'" + value.replace(/'/g, "''") + "'";

function closure(schema) {
  const tables = new Set(TABLES);
  const functions = new Set(['admin_moderate_profile_photo_media', 'is_real_active_profile', 'is_visible_moderation_target']);
  let changed = true;
  while (changed) {
    changed = false;
    const add = (set, name) => { if (!set.has(name)) { set.add(name); changed = true; } };
    for (const table of schema.tables.filter(t => tables.has(t.name))) {
      for (const trigger of schema.triggers.filter(t => t.table_oid === table.oid)) {
        const fn = schema.functions.find(f => f.oid === trigger.function_oid);
        assert.ok(fn, trigger.function); add(functions, fn.name);
      }
      for (const constraint of schema.constraints.filter(c => c.table_oid === table.oid && c.kind === 'f')) {
        if (constraint.referenced_table === 'auth.users') continue;
        assert.ok(!constraint.referenced_table.includes('.'), constraint.definition);
        add(tables, constraint.referenced_table);
      }
    }
    for (const fn of schema.functions.filter(f => functions.has(f.name))) {
      for (const table of schema.tables) if (new RegExp('\\bpublic\\.' + table.name + '\\b').test(fn.source)) add(tables, table.name);
      for (const dep of schema.functions) if (new RegExp('\\b' + dep.schema + '\\.' + dep.name + '\\s*\\(').test(fn.source)) add(functions, dep.name);
    }
  }
  return { tables: schema.tables.filter(t => tables.has(t.name)), functions: schema.functions.filter(f => functions.has(f.name)) };
}

async function restore(db, schema, selected) {
  await db.query(`set check_function_bodies=off; set timezone='UTC'; create extension postgis;
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    grant usage on schema public,auth to anon,authenticated,service_role;`);
  for (const item of schema.enums) {
    const labels = Array.isArray(item.labels) ? item.labels : require('pg').types.getTypeParser(1009)(item.labels);
    await db.query(`create type public.${ident(item.name)} as enum (${labels.map(literal).join(',')})`);
  }
  for (const table of selected.tables) {
    const columns = schema.columns.filter(c => c.table_oid === table.oid);
    await db.query(`create table public.${ident(table.name)} (${columns.map(c => ident(c.name) + ' ' + c.type +
      (c.generated ? ` generated always as (${c.default_expression}) stored` : c.identity ? ' generated always as identity' : '') +
      (c.not_null ? ' not null' : '')).join(',')})`);
  }
  for (const fn of selected.functions) await db.query(fn.definition);
  for (const table of selected.tables) {
    for (const column of schema.columns.filter(c => c.table_oid === table.oid && c.default_expression && !c.generated)) {
      await db.query(`alter table public.${ident(table.name)} alter column ${ident(column.name)} set default ${column.default_expression}`);
    }
  }
  for (const kind of ['p', 'u', 'c', 'f']) for (const constraint of schema.constraints.filter(c => c.kind === kind)) {
    const table = selected.tables.find(t => t.oid === constraint.table_oid);
    if (table) await db.query(`alter table public.${ident(table.name)} add constraint ${ident(constraint.name)} ${constraint.definition}`);
  }
  const constraintIndexes = new Set(schema.constraints.filter(c => ['p','u'].includes(c.kind)).map(c => c.name));
  for (const index of schema.indexes.filter(i => !constraintIndexes.has(i.name) && selected.tables.some(t => t.oid === i.table_oid))) await db.query(index.definition);
  for (const trigger of schema.triggers.filter(t => selected.tables.some(s => s.oid === t.table_oid))) {
    assert.equal(trigger.enabled, 'O', 'Review non-standard trigger mode before replay');
    await db.query(trigger.definition);
  }
  for (const table of selected.tables) {
    if (table.rls) await db.query(`alter table public.${ident(table.name)} enable row level security`);
    if (table.force_rls) await db.query(`alter table public.${ident(table.name)} force row level security`);
  }
  await db.query('set check_function_bodies=on');
}

async function seed(db, selected) {
  await db.query('begin');
  try {
    // Fixture setup bypasses only user triggers. Foreign keys and CHECK constraints remain enabled.
    for (const table of selected.tables) await db.query(`alter table public.${ident(table.name)} disable trigger user`);
    await db.query(`truncate ${selected.tables.map(t => 'public.' + ident(t.name)).join(',')},auth.users,c03_moderation.receipts cascade`);
    const insert = async (table, row) => {
      const keys = Object.keys(row);
      await db.query(`insert into public.${ident(table)} (${keys.map(ident)}) values (${keys.map((_, i) => '$' + (i + 1))})`, Object.values(row));
    };
    for (const user of [actor, member, peer]) {
      await db.query('insert into auth.users(id) values($1)', [user]);
      await insert('profiles', { user_id: user, display_name: 'C03 isolated fixture', role: user === actor ? 'super_admin' : 'member',
        status: 'active', profile_completed_at: '2026-01-01T00:00:00Z', completion_score: 100 });
    }
    const asset = async (value, bucket) => insert('media_assets', { id: value, owner_id: peer, bucket, storage_path: peer + '/fixture.jpg', status: 'approved' });
    await asset(id(100), 'profile-photos'); await asset(id(101), 'story-media');
    await asset(id(102), 'verification-media');
    await insert('profile_photos', { id: target, user_id: peer, media_asset_id: id(100), storage_path: peer + '/fixture.jpg', status: 'approved' });
    await insert('profile_photo_reviews', { profile_photo_id: target, user_id: peer, status: 'pending' });
    await insert('profile_verifications', { id: target, user_id: peer, selfie_media_asset_id: id(102), status: 'pending' });
    await insert('service_providers', { id: target, owner_id: peer, display_name: 'C03 fixture provider', status: 'approved' });
    await insert('services', { id: target, provider_id: target, title: 'C03 fixture service', status: 'approved' });
    await insert('service_offerings', { id: target, provider_id: target, service_id: target, name: 'C03 fixture offering', status: 'approved' });
    await insert('payment_transactions', { id: target, user_id: peer, provider: 'fixture', purpose: 'service_listing', status: 'succeeded' });
    await insert('service_listings', { id: target, provider_id: target, payment_transaction_id: target, status: 'pending_review' });
    await insert('service_reviews', { id: target, service_id: target, reviewer_id: member, rating: 5, status: 'approved' });
    await insert('posts', { id: target, author_id: peer, body: 'C03 fixture post', status: 'approved' });
    await insert('post_comments', { id: target, post_id: target, author_id: member, body: 'C03 fixture comment', status: 'approved' });
    await insert('questions', { id: target, author_id: peer, title: 'C03 fixture question', body: 'C03 fixture body', status: 'approved' });
    await insert('answers', { id: target, question_id: target, author_id: member, body: 'C03 fixture answer', status: 'approved' });
    await insert('stories', { id: target, author_id: peer, media_asset_id: id(101), status: 'approved', expires_at: '2099-01-01T00:00:00Z' });
    await insert('events', { id: target, organizer_id: peer, title: 'C03 fixture event', starts_at: '2099-01-01T00:00:00Z', status: 'approved' });
    await insert('conversations', { id: target });
    for (const user of [member, peer]) await insert('conversation_members', { conversation_id: target, user_id: user });
    await insert('messages', { id: target, conversation_id: target, sender_id: peer, body: 'C03 fixture message' });
    await insert('reports', { id: report, reporter_id: member, target_type: 'post', target_id: target, reason: 'C03 fixture' });
    await insert('blocks', { id: target, blocker_id: member, blocked_id: peer });
    await insert('profile_hides', { viewer_id: member, hidden_user_id: peer });
    await insert('post_hides', { user_id: member, post_id: target });
    for (const type of ['profile_verification','service_provider','service','service_offering','service_listing','service_review','profile_photo','post','post_comment','question','answer','story','event']) {
      await insert('content_moderation_queue', { target_type: type, target_id: target, status: 'pending' });
    }
    for (const table of selected.tables) await db.query(`alter table public.${ident(table.name)} enable trigger user`);
    await db.query('commit');
  } catch (error) { await db.query('rollback'); throw error; }
}

async function main() {
  const opt = options(process.argv.slice(2));
  const schemaBytes = fs.readFileSync(path.join(DIR, 'schema.json'), 'utf8'), schema = JSON.parse(schemaBytes);
  const selected = closure(schema), results = [], candidates = ['operations.sql', 'photo-queue-type.sql', 'replay.sql'];
  const settings = { host: '127.0.0.1', port: opt.port, user: 'postgres', database: 'postgres', password: opt.password, ssl: false,
    connectionTimeoutMillis: 5000, query_timeout: 20000, options: '-c statement_timeout=15000' };
  const db = new Client(settings); db.on('error', () => {});
  let gateway;
  const test = async (name, fn) => {
    await seed(db, selected);
    try { await fn(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FAIL', code: error.code, detail: error.message, context: error.where }); }
    console.log(results.at(-1).status + ' ' + name + (results.at(-1).detail ? ': ' + results.at(-1).detail : ''));
  };
  try {
    await db.connect();
    const identity = (await db.query("select current_setting('data_directory') data,current_setting('cluster_name') cluster,current_setting('listen_addresses') listen,host(inet_server_addr()) host")).rows[0];
    assert.equal(path.resolve(identity.data), opt.data); assert.equal(identity.cluster, 'c02_' + opt.run);
    assert.equal(identity.listen, '127.0.0.1'); assert.equal(identity.host, '127.0.0.1');
    await restore(db, schema, selected);
    for (const file of candidates) await db.query(fs.readFileSync(path.join(ROOT, 'supabase/candidates/c03-moderation-transactions', file), 'utf8'));
    await db.query(`create role c03_gateway login password ${literal(opt.password)}; grant service_role to c03_gateway;`);
    gateway = new Client({ ...settings, user: 'c03_gateway' }); gateway.on('error', () => {}); await gateway.connect();
    await gateway.query("set role service_role; select set_config('request.jwt.claim.role','service_role',false),set_config('request.jwt.claims','{\"role\":\"service_role\"}',false)");
    const ctx = (await gateway.query('select session_user,current_user,auth.role() jwt_role')).rows[0];
    assert.deepEqual(ctx, { session_user: 'c03_gateway', current_user: 'service_role', jwt_role: 'service_role' });
    const prepare = async (operation, command) => (await gateway.query('select public.admin_prepare_moderation($1,$2,$3::jsonb) result', [actor, operation, JSON.stringify(command)])).rows[0].result;
    const execute = async (operation, command, version, requestId) => (await gateway.query('select public.admin_execute_moderation($1,$2,$3::jsonb,$4,$5) result', [actor, operation, JSON.stringify(command), requestId, version])).rows[0].result;
    const fingerprint = async () => {
      const hashes = [];
      for (const table of selected.tables) hashes.push((await db.query(`select encode(sha256(convert_to(coalesce(
        string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),''),'UTF8')),'hex') value from public.${ident(table.name)} t`)).rows[0].value);
      hashes.push((await db.query("select coalesce(jsonb_agg(to_jsonb(t) order by request_id),'[]'::jsonb) value from c03_moderation.receipts t")).rows[0].value);
      return sha(hashes);
    };
    const rejectedWithoutWrites = async (operation, command, matcher) => {
      const prepared = await prepare(operation, command), before = await fingerprint();
      await assert.rejects(execute(operation, command, prepared.version, require('node:crypto').randomUUID()), matcher);
      assert.equal(await fingerprint(), before, 'All public data and receipts must roll back');
    };
    const run = async (operation, command) => {
      const prepared = await prepare(operation, command), requestId = require('node:crypto').randomUUID();
      const receipt = await execute(operation, command, prepared.version, requestId);
      assert.deepEqual(await execute(operation, command, prepared.version, requestId), receipt);
      assert.equal((await db.query('select count(*)::int n from admin_actions')).rows[0].n, 1);
      assert.equal((await db.query('select count(*)::int n from c03_moderation.receipts')).rows[0].n, 1);
      return receipt;
    };
    const choices = {
      profile_verification: ['approved','rejected'], service_provider: ['approved','rejected','hidden','deleted'],
      service: ['approved','rejected','hidden','deleted'], service_offering: ['approved','rejected','hidden','deleted'],
      service_listing: ['active','rejected','cancelled','expired'], service_review: ['approved','rejected','hidden','deleted'],
      event: ['approved','rejected','hidden','deleted'], post: ['approved','rejected','hidden','deleted'],
      post_comment: ['approved','rejected','hidden','deleted'], story: ['approved','rejected','hidden','deleted'],
      question: ['approved','rejected','hidden','deleted'], answer: ['approved','rejected','hidden','deleted'],
      profile_photo: ['approved','rejected','hidden'],
    };
    for (const [targetType, statuses] of Object.entries(choices)) for (const status of statuses) await test(`actual schema content ${targetType}/${status} and exact replay`, async () => {
      await run('content', { targetType, targetId: target, status });
      const table = { profile_verification:'profile_verifications',service_provider:'service_providers',service:'services',service_offering:'service_offerings',service_listing:'service_listings',service_review:'service_reviews',event:'events',post:'posts',post_comment:'post_comments',story:'stories',question:'questions',answer:'answers',profile_photo:'profile_photos' }[targetType];
      assert.equal((await db.query(`select status from public.${ident(table)} where id=$1`, [target])).rows[0].status, status);
    });
    const reportTypes = ['profile','user','account','service_provider','service','service_review','event','post','comment','post_comment','story','question','answer','profile_photo','conversation','message'];
    for (const targetType of reportTypes) for (const status of ['hidden','deleted']) await test(`actual schema report ${targetType}/${status} and exact replay`, async () => {
      // Fixture retargeting is not a client operation; retain all triggers during the actual command.
      await db.query('alter table reports disable trigger user');
      try { await db.query('update reports set target_type=$1,target_id=$2 where id=$3', [targetType, ['profile','user','account'].includes(targetType) ? peer : target, report]); }
      finally { await db.query('alter table reports enable trigger user'); }
      await run('report', { reportId: report, status });
      assert.equal((await db.query('select status from reports where id=$1', [report])).rows[0].status, status);
    });
    for (const action of ['deactivate_block','restore_block','deactivate_profile_hide','restore_profile_hide','deactivate_post_hide','restore_post_hide']) await test(`actual schema safety ${action} and exact replay`, async () => {
      const command = action.endsWith('block') ? { action, blockId: target } : action.endsWith('profile_hide') ? { action, viewerId: member, hiddenUserId: peer } : { action, userId: member, postId: target };
      if (action.startsWith('restore_')) {
        const table = action.endsWith('block') ? 'blocks' : action.endsWith('profile_hide') ? 'profile_hides' : 'post_hides';
        await db.query(`update public.${ident(table)} set deleted_at=now()`);
      }
      await run('safety', command);
    });
    await test('actual payment trigger rejects unpaid activation atomically', async () => {
      await db.query("update payment_transactions set status='pending' where id=$1", [target]);
      const command = { targetType:'service_listing',targetId:target,status:'active' }, prepared = await prepare('content', command);
      await assert.rejects(execute('content', command, prepared.version, require('node:crypto').randomUUID()), /payment succeeds/);
      assert.equal((await db.query('select count(*)::int n from admin_actions')).rows[0].n, 0);
      assert.equal((await db.query('select count(*)::int n from c03_moderation.receipts')).rows[0].n, 0);
      assert.equal((await db.query('select status from service_listings')).rows[0].status, 'pending_review');
    });
    await test('actual parent visibility trigger rejects comment approval without writes', async () => {
      await db.query("update posts set status='hidden' where id=$1", [target]);
      await rejectedWithoutWrites('content', { targetType:'post_comment',targetId:target,status:'approved' }, /visible/);
    });
    await test('actual profile cleanup and safety guard reject restoring an unavailable profile', async () => {
      await db.query("select set_config('request.jwt.claim.role','service_role',false)");
      await db.query("update profiles set status='hidden' where user_id=$1", [peer]);
      await rejectedWithoutWrites('safety', { action:'restore_block',blockId:target }, error => error.code === '22023');
    });
    for (const status of ['hidden','deleted']) await test(`actual last-admin report ${status} rolls back self-moderation and cleanup`, async () => {
      await db.query('alter table reports disable trigger user');
      try { await db.query("update reports set target_type='profile',target_id=$1 where id=$2", [actor, report]); }
      finally { await db.query('alter table reports enable trigger user'); }
      await rejectedWithoutWrites('report', { reportId:report,status }, /active real admin/);
      assert.equal((await db.query('select status from profiles where user_id=$1', [actor])).rows[0].status, 'active');
    });
    await test('actual staging schema rejects stale prepared row without writes', async () => {
      const command = { targetType:'post',targetId:target,status:'hidden' }, prepared = await prepare('content', command);
      await db.query("update posts set body='Changed since preparation' where id=$1", [target]);
      const before = await fingerprint();
      await assert.rejects(execute('content', command, prepared.version, require('node:crypto').randomUUID()), error => error.code === '40001');
      assert.equal(await fingerprint(), before);
    });
    for (const table of ['admin_actions','moderation_status_events','content_moderation_queue']) await test(`actual schema ${table} fault rolls back target, cleanup, queue and receipt`, async () => {
      await db.query("create or replace function public.c03_fixture_fault() returns trigger language plpgsql as $$ begin raise exception 'C03 fixture fault'; end $$");
      await db.query(`create trigger c03_fixture_fault before insert or update on public.${ident(table)} for each row execute function public.c03_fixture_fault()`);
      try { await rejectedWithoutWrites('content', { targetType:'post',targetId:target,status:'hidden' }, /C03 fixture fault/); }
      finally { await db.query(`drop trigger c03_fixture_fault on public.${ident(table)}`); await db.query('drop function public.c03_fixture_fault()'); }
    });
    const local = (await db.query('select version() postgres,postgis_lib_version() postgis')).rows[0];
    const output = { task:'C03', scope:'Actual captured staging table/constraint/index/trigger/function definitions replayed locally. Isolated fixture users only; Auth transport, storage files, remote policies and live writes are not proven. auth.users is an id-only FK fixture; public RLS flags preserved but client policies/ACLs are not exercised by owner-defined RPCs. PostGIS version differs from staging.',
      sourceSha256:sha(schemaBytes), local, remote:schema.identity.version,
      tables:selected.tables.map(t=>t.name), functions:selected.functions.map(f=>({signature:f.signature,sha256:sha(f.definition)})),
      triggers:schema.triggers.filter(t=>selected.tables.some(s=>s.oid===t.table_oid)).length,
      candidates:candidates.map(file=>({file,sha256:sha(fs.readFileSync(path.join(ROOT,'supabase/candidates/c03-moderation-transactions',file),'utf8'))})),
      passed:results.filter(r=>r.status==='PASS').length,failed:results.filter(r=>r.status==='FAIL').length,results };
    fs.mkdirSync(path.dirname(opt.out),{recursive:true});fs.writeFileSync(opt.out,JSON.stringify(output,null,2)+'\n',{flag:'wx'});
    console.log(JSON.stringify({passed:output.passed,failed:output.failed,tables:output.tables.length,triggers:output.triggers,local}));
    if(output.failed)process.exitCode=1;
  } finally { if(gateway)await gateway.end();await db.end(); }
}

module.exports = { closure };
if(require.main===module)main().catch(error=>{console.error(error.message,error.where||'');process.exitCode=1;});
