const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');
const { transport, callback } = require('./chat-image-account-safety-check.cjs');
const { fixture: outboxFixture } = require('./chat-outbox-draft-recovery-check.cjs');
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const owner = uid(1), other = uid(2), peer = uid(3), second = uid(4), hidden = uid(5);
const source = uid(6), source2 = uid(7), asset = uid(8), asset2 = uid(9), attempt = uid(10);
const oldSql = fs.readFileSync('supabase/migrations/202608290005_real_interactions_on_disclosed_ai_content.sql', 'utf8');
const sql = fs.readFileSync('supabase/migrations/202609250002_synthetic_message_send_receipts.sql', 'utf8');
const rpc = 'send_beta_synthetic_profile_message_v2';
const legacy = 'send_beta_synthetic_profile_message';
const signature = '(uuid,text,text,uuid,text,uuid,text,uuid,text,text,text,uuid)';
const argumentNames = ['profile_id_value', 'body_value', 'message_type_value', 'media_asset_id_value', 'media_uri_value',
  'source_activity_id_value', 'shared_entity_type_value', 'shared_entity_id_value', 'shared_entity_title_value',
  'shared_entity_image_value', 'shared_entity_meta_value', 'client_message_id_value'];
const base = { profile_id_value: peer, body_value: 'Hello', message_type_value: 'text', client_message_id_value: attempt };
function definition(text, name) {
  const start = text.indexOf(`create or replace function public.${name}(`);
  assert.ok(start >= 0, name);
  return text.slice(start, text.indexOf('$$;', start) + 3);
}
function table(name) {
  const start = oldSql.indexOf(`create table if not exists public.${name} (`);
  assert.ok(start >= 0, name);
  return oldSql.slice(start, oldSql.indexOf('create index', start));
}
async function fixture() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create table profiles(user_id uuid primary key, active boolean default true);
    create table beta_synthetic_profiles(id uuid primary key, status text, photo_identity_key text);
    create table media_assets(id uuid primary key, owner_id uuid, deleted_at timestamptz);
    create table beta_synthetic_activities(id uuid primary key, actor_profile_id uuid, status text, visible_to_users boolean, activity_type text);
    create table beta_synthetic_pool_settings(singleton boolean, enabled boolean);
    create table beta_synthetic_activity_settings(singleton boolean, enabled boolean);
    create table synthetic_photo_pool(identity_key text, image_slot integer, status text, deleted_at timestamptz, external_url text);
    create function is_real_active_profile(id uuid) returns boolean language sql stable security definer
      set search_path=public as $$ select exists(select 1 from profiles where user_id=id and active) $$;
    insert into profiles(user_id) values ('${owner}'), ('${other}');
    insert into beta_synthetic_profiles values ('${peer}','available','photos'), ('${second}','available','photos'), ('${hidden}','hidden','photos');
    insert into media_assets values ('${asset}','${owner}',null), ('${asset2}','${owner}',null), ('${uid(11)}','${other}',null);
    insert into beta_synthetic_activities values ('${source}','${peer}','available',true,'story'), ('${source2}','${peer}','available',true,'story'),
      ('${uid(12)}','${second}','available',true,'story');
    insert into beta_synthetic_pool_settings values (true,true);
    insert into beta_synthetic_activity_settings values (true,true);
    insert into synthetic_photo_pool select 'photos',n,'available',null,'https://example.invalid/photo' from generate_series(0,3) n;
  `);
  await db.exec(table('beta_synthetic_profile_messages') + table('beta_synthetic_profile_interactions'));
  await db.exec(definition(oldSql, 'is_visible_beta_synthetic_profile'));
  await db.exec(definition(oldSql, 'is_visible_beta_synthetic_activity'));
  await db.exec(definition(fs.readFileSync('supabase/migrations/202607100010_user_activity_write_guards.sql', 'utf8'), 'require_real_active_profile'));
  await db.exec(`alter table beta_synthetic_profile_messages enable row level security;
    revoke all on beta_synthetic_profile_messages from public,anon,authenticated;
    create table message_write_events(operation text);
    create function record_message_write() returns trigger language plpgsql as $$
      begin insert into message_write_events values (TG_OP); return new; end;
    $$;
    create trigger message_write_audit after insert or update on beta_synthetic_profile_messages
      for each row execute function record_message_write();`);
  await db.exec(sql);
  let tail = Promise.resolve();
  const call = (args = {}, user = owner, role = 'authenticated', name = rpc) => {
    // PGlite is single-connection. Serialize fixture identities, not production writes.
    const task = tail.then(async () => {
      assert.ok([rpc, legacy].includes(name)); assert.ok(['authenticated', 'anon'].includes(role));
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user || '']);
      await db.exec(`set role ${role}`);
      try {
        const values = { ...base, ...args };
        const query = `select public.${name}($1::uuid,$2::text,$3::text,$4::uuid,$5::text,$6::uuid,$7::text,$8::uuid,$9::text,$10::text,$11::text,$12::uuid) as receipt`;
        return (await db.query(query, argumentNames.map(key => values[key] ?? null))).rows[0].receipt;
      } finally { await db.exec('reset role'); }
    });
    tail = task.catch(() => {}); return task;
  };
  return { db, call, close: () => db.close() };
}
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
async function main() {
  const f = await fixture(), { db, call } = f;
  try {
    await test('Versioned receipt includes exact owner, peer, attempt, null source and persisted time', async () => {
      const row = await call();
      assert.equal(row.senderId, owner); assert.equal(row.recipientId, peer); assert.equal(row.clientMessageId, attempt);
      assert.equal(row.sourceActivityId, null); assert.equal(row.text, 'Hello'); assert.ok(Date.parse(row.createdAt));
    });
    await test('Repeated requests preserve one row, timestamp and only one insert audit event', async () => {
      const before = await call(); const rows = await Promise.all(Array.from({ length: 12 }, () => call()));
      rows.forEach(row => assert.deepEqual(row, before));
      assert.equal((await db.query('select count(*)::int as count from beta_synthetic_profile_messages')).rows[0].count, 1);
      assert.deepEqual((await db.query('select operation from message_write_events')).rows, [{ operation: 'INSERT' }]);
    });
    await test('Legacy and versioned endpoints share the same saved identity', async () => assert.deepEqual(await call({}, owner, 'authenticated', legacy), await call()));
    await test('Migration is repeatable without changing saved receipts', async () => {
      const before = await call(); await db.exec(sql); assert.deepEqual(await call(), before);
    });
    await test('A saved pre-migration attempt upgrades without changing its ID or time', async () => {
      await db.exec(definition(oldSql, legacy));
      const old = await call({ client_message_id_value: uid(55) }, owner, 'authenticated', legacy);
      assert.equal(old.clientMessageId, undefined);
      await db.exec(sql);
      const current = await call({ client_message_id_value: uid(55) });
      assert.equal(current.id, old.id); assert.equal(current.createdAt, old.createdAt); assert.equal(current.clientMessageId, uid(55));
      await assert.rejects(call({ client_message_id_value: uid(55), body_value: 'Changed' }), /different content/);
    });
    const full = { ...base, client_message_id_value: uid(20), body_value: '  Shared\ntext  ', message_type_value: ' IMAGE ',
      media_asset_id_value: asset, media_uri_value: ' https://example.invalid/media ', source_activity_id_value: source,
      shared_entity_type_value: ' story ', shared_entity_id_value: source, shared_entity_title_value: ' Title ',
      shared_entity_image_value: ' https://example.invalid/preview ', shared_entity_meta_value: ' Meta ' };
    await test('Every persisted field roundtrips with SQL normalization and source identity', async () => {
      const row = await call(full); assert.equal(row.text, 'Shared\ntext'); assert.equal(row.type, 'image');
      assert.equal(row.sourceActivityId, source); assert.equal(row.mediaAssetId, asset); assert.equal(row.sharedEntityTitle, 'Title');
      assert.equal(row.sharedEntityImage, 'https://example.invalid/preview'); assert.equal(row.sharedEntityMeta, 'Meta');
      assert.equal(row.mediaUri, 'https://example.invalid/media'); assert.equal(row.sharedEntityType, 'story');
    });
    const conflicts = {
      body_value: 'Different', message_type_value: 'voice', media_asset_id_value: asset2,
      media_uri_value: 'https://example.invalid/other', source_activity_id_value: source2,
      shared_entity_type_value: 'event', shared_entity_id_value: source2, shared_entity_title_value: 'Other',
      shared_entity_image_value: 'https://example.invalid/other-preview', shared_entity_meta_value: 'Other',
    };
    for (const [field, value] of Object.entries(conflicts)) for (const next of [value, null]) {
      await test(`Reject mismatched ${field}=${next} without overwriting original`, async () => {
        const before = await call(full);
        await assert.rejects(call({ ...full, [field]: next }), /different content/);
        assert.deepEqual(await call(full), before);
      });
    }
    await test('Same attempt cannot be redirected to another visible profile', async () => {
      await assert.rejects(call({ profile_id_value: second }), /different content/);
    });
    await test('Same attempt under another real owner creates a distinct private message', async () => {
      const a = await call(), b = await call({}, other); assert.notEqual(a.id, b.id); assert.equal(b.senderId, other);
    });
    await test('New ID intentionally permits the same text again', async () => assert.notEqual((await call({ client_message_id_value: uid(21) })).id, (await call()).id));
    await test('Legacy no-ID clients keep separate-send semantics', async () => {
      const a = await call({ client_message_id_value: null }, owner, 'authenticated', legacy);
      const b = await call({ client_message_id_value: null }, owner, 'authenticated', legacy);
      assert.notEqual(a.id, b.id); assert.notEqual(a.clientMessageId, b.clientMessageId);
    });
    for (const id of [null, 'not-a-uuid']) await test(`Versioned contract rejects missing/malformed attempt ${id}`, async () => {
      await assert.rejects(call({ client_message_id_value: id }), /attempt ID|invalid input syntax/);
    });
    await test('No auth identity cannot send', async () => assert.rejects(call({}, null), /Authentication required/));
    for (const name of [rpc, legacy]) await test(`Anonymous role cannot call ${name} even with fixture identity`, async () => assert.rejects(call({}, owner, 'anon', name), /permission denied/));
    await test('Clients cannot directly inspect private message rows', async () => {
      await db.exec('set role authenticated');
      try { await assert.rejects(db.query('select * from beta_synthetic_profile_messages'), /permission denied/); }
      finally { await db.exec('reset role'); }
    });
    for (const target of [hidden, uid(999), null]) await test(`Hidden/missing/null profile cannot receive a message: ${target}`, async () => assert.rejects(call({ profile_id_value: target }), /not available/));
    for (const [label, change, reset, pattern] of [
      ['inactive sender', `update profiles set active=false where user_id='${owner}'`, `update profiles set active=true where user_id='${owner}'`, /active real profile/],
      ['hidden profile', `update beta_synthetic_profiles set status='hidden' where id='${peer}'`, `update beta_synthetic_profiles set status='available' where id='${peer}'`, /not available/],
      ['disabled pool', 'update beta_synthetic_pool_settings set enabled=false', 'update beta_synthetic_pool_settings set enabled=true', /not available/],
      ['blocked peer', `insert into beta_synthetic_profile_interactions(profile_id,user_id,interaction_type) values ('${peer}','${owner}','block')`, 'delete from beta_synthetic_profile_interactions', /Unblock/],
    ]) await test(`Previously saved attempt is not acknowledged after ${label}`, async () => {
      const before = await call(); await db.exec(change);
      try { await assert.rejects(call(), pattern); await assert.rejects(call({ client_message_id_value: uid(80) }), pattern); }
      finally { await db.exec(reset); }
      assert.deepEqual(await call(), before);
    });
    for (const sourceId of [uid(12), uid(999)]) await test(`Wrong-owner/missing source ${sourceId} rejected`, async () => assert.rejects(call({ source_activity_id_value: sourceId }), /source content is not available/));
    await test('Source hidden after first commit prevents replay acknowledgement', async () => {
      await db.query('update beta_synthetic_activities set visible_to_users=false where id=$1', [source]);
      try { await assert.rejects(call(full), /source content is not available/); }
      finally { await db.query('update beta_synthetic_activities set visible_to_users=true where id=$1', [source]); }
    });
    for (const media of [uid(11), uid(999)]) await test(`Foreign/missing media ${media} rejected`, async () => assert.rejects(call({ media_asset_id_value: media }), /media is not available/));
    await test('Deleted media after commit prevents replay acknowledgement', async () => {
      await db.query('update media_assets set deleted_at=now() where id=$1', [asset]);
      try { await assert.rejects(call(full), /media is not available/); }
      finally { await db.query('update media_assets set deleted_at=null where id=$1', [asset]); }
    });
    await test('Soft-deleted attempt cannot be resurrected or returned as success', async () => {
      const row = await call({ client_message_id_value: uid(30) });
      await db.query('update beta_synthetic_profile_messages set deleted_at=now() where id=$1', [row.id]);
      await assert.rejects(call({ client_message_id_value: uid(30) }), /no longer available/);
      assert.equal((await db.query('select count(*)::int as n from beta_synthetic_profile_messages where client_message_id=$1', [uid(30)])).rows[0].n, 1);
    });
    for (const patch of [{ body_value: ' '.repeat(4) }, { body_value: 'x'.repeat(4001) }, { message_type_value: 'html' }]) await test('Invalid message body/type rejected before a write', async () => {
      await assert.rejects(call({ ...patch, client_message_id_value: uid(40) }), /empty|too long|Unsupported/);
    });
    await test('Insert trigger/storage failure is atomic and a deliberate retry can succeed', async () => {
      await db.exec(`create function fail_message_insert() returns trigger language plpgsql as $$ begin raise exception 'Injected storage failure'; end; $$;
        create trigger fail_message_insert after insert on beta_synthetic_profile_messages for each row execute function fail_message_insert();`);
      try { await assert.rejects(call({ client_message_id_value: uid(41) }), /Injected storage failure/); }
      finally { await db.exec('drop trigger fail_message_insert on beta_synthetic_profile_messages'); }
      assert.equal((await db.query('select count(*)::int as n from beta_synthetic_profile_messages where client_message_id=$1', [uid(41)])).rows[0].n, 0);
      assert.equal((await call({ client_message_id_value: uid(41) })).clientMessageId, uid(41));
    });
    await test('Security-definer functions fix their search path and expose no anonymous grant', async () => {
      for (const name of [rpc, legacy]) {
        const meta = (await db.query('select prosecdef,provolatile,proconfig from pg_proc where oid=$1::regprocedure', [name + signature])).rows[0];
        assert.equal(meta.prosecdef, true); assert.equal(meta.provolatile, 'v'); assert.deepEqual(meta.proconfig, ['search_path=public, pg_temp']);
        assert.equal((await db.query("select has_function_privilege('anon',$1,'EXECUTE') as allowed", [name + signature])).rows[0].allowed, false);
      }
    });
    await test('Actual client retries an actual SQL commit after a lost response with identical ID', async () => {
      let fail = true; const ids = [];
      const client = transport({ rpcResponse: async (_, args) => {
        ids.push(args.client_message_id_value); const data = await call(args);
        if (fail) { fail = false; throw Error('Lost response'); } return { data, error: null };
      } });
      client.change(owner);
      const payload = { recipientId: peer, recipientIsSynthetic: true, text: 'Client retry', clientMessageId: uid(50), syntheticSourceActivityId: `ai:${source}` };
      await assert.rejects(client.send(payload, owner), /Lost response/);
      const sent = await client.send(payload, owner); assert.equal(sent.text, 'Client retry'); assert.deepEqual(ids, [uid(50), uid(50)]);
      assert.equal((await db.query('select count(*)::int as n from beta_synthetic_profile_messages where client_message_id=$1', [uid(50)])).rows[0].n, 1);
    });
  } finally { await f.close(); }

  for (const [field, value] of [['clientMessageId', undefined], ['clientMessageId', null], ['clientMessageId', 'wrong'],
    ['sourceActivityId', undefined], ['sourceActivityId', null], ['sourceActivityId', uid(99)]]) await test(`Client rejects missing/wrong story identity ${field}=${value}`, async () => {
    const c = transport({ rpcResponse: row => ({ data: { ...row, [field]: value }, error: null }) });
    await assert.rejects(c.send({ recipientId: 'peer', recipientIsSynthetic: true, text: 'Reply', clientMessageId: 'fixed', syntheticSourceActivityId: `ai:${source}` }, 'owner'), /Could not read the saved message/);
  });
  for (const code of ['PGRST202', '42883']) await test(`Missing versioned RPC ${code} never falls back to old writes`, async () => {
    const c = transport({ rpcResponse: () => ({ data: null, error: { code, message: 'Missing function' } }) });
    await assert.rejects(c.send({ recipientId: 'peer', recipientIsSynthetic: true, text: 'Reply' }, 'owner'), /server update before sending/);
    assert.deepEqual(c.state.calls.filter(x => x.name === 'rpc').map(x => x.data.name), [rpc]);
  });
  await test('Absent nullable source echo is rejected even for plain text', async () => {
    const c = transport({ rpcResponse: row => { delete row.sourceActivityId; return { data: row, error: null }; } });
    await assert.rejects(c.send({ recipientId: 'peer', recipientIsSynthetic: true, text: 'Reply' }, 'owner'), /Could not read the saved message/);
  });
  for (const message of ['AI test chat needs a server update before sending. Your draft was kept.',
    'This message attempt already belongs to different content', 'This message is no longer available. Your draft was kept.']) {
    await test(`Automatic retry preserves attempt/draft and displays actionable failure: ${message}`, async () => {
      const f = outboxFixture(), draft = f.drafts.createChatDraft(JSON.stringify(['live', 'owner', 'peer', 'plain', 'https://fixture.invalid']), 'Original');
      await draft.start(); const item = await f.outbox.preparePendingLiveMessage('owner', { recipientId: 'peer', recipientIsSynthetic: true, text: 'Original' }, await draft.captureSend('Original').persist());
      draft.setText('Newer draft'); await draft.flush(); const chat = f.chat();
      chat.globals.sendLiveMessage = async () => { throw Error(message); };
      await callback('retryPendingLiveMessage', chat.globals)();
      const queue = await f.outbox.loadPendingLiveMessages('owner', 'peer'); assert.equal(queue[0].clientMessageId, item.clientMessageId);
      assert.equal(queue[0].confirmed, undefined); assert.equal(draft.getSnapshot().text, 'Newer draft');
      assert.ok(chat.state.notices.includes(message));
    });
  }
  const failures = results.filter(row => row.status === 'FAIL');
  console.log(JSON.stringify({ checks: results.length, passed: results.length - failures.length, failures,
    scope: 'Local PGlite PostgreSQL engine, real migration/table/visibility SQL and client; fixture auth/active-profile dependency. Single connection, no live database or real concurrent sessions.' }, null, 2));
  if (failures.length) process.exitCode = 1;
}
module.exports = { fixture, uid, owner, peer, source, rpc };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
