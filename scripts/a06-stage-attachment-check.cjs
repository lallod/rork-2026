const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');

const PURPOSE = 'a06_attachment_contract';
const ORIGIN = `https://${STAGING_REF}.supabase.co`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BUCKETS = ['message-media', 'reports-media'];
const TABLES = ['media_assets', 'messages', 'message_attachments', 'reports'];
const FUNCTIONS = ['send_message_idempotent', 'guard_message_attachment_visible_target', 'guard_message_visible_sender_and_conversation',
  'is_valid_report_evidence_media', 'guard_pending_report_visible_target', 'can_access_conversation', 'guard_media_asset_visible_owner'];
const PACKAGE_VERSION = '202609280002';
const PACKAGE_SHA = 'd2d3091761507fcae0504f411d9bab964b6d00074eace3bb6f494901f8ea7022';
const BASELINE = '5199b8f05b845abb0ed4736c184b50291f8ec5d57d751c05fadac1af35e2cdb1';
const ACTIVATED = '88303858db5022e544e8d03cb8ad388db39ca212e070eba669901cdb37fd0322';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const denied = (reply) => [400, 401, 403, 404, 409, 422].includes(reply.status);
const hidden = (reply) => denied(reply) || reply.status === 200 && Array.isArray(reply.data) && reply.data.length === 0;

function validateRun(env, args) {
  packageConnectionOptions(env);
  assert.equal(env.SUPABASE_TARGET_CONFIRM, STAGING_REF);
  const afterActivation = args.includes('--after-activation');
  assert.deepEqual(args, ['--disposable-fixtures', '--confirm-cleanup', ...(afterActivation ? ['--after-activation'] : [])]);
  return afterActivation;
}
function validatePreflight(before, ledger, afterActivation) {
  assert.equal(before.versions.length, afterActivation ? 173 : 172);
  assert.equal(hash(JSON.stringify(before)), afterActivation ? ACTIVATED : BASELINE, 'Attachment schema changed');
  assert.equal(before.buckets.length, 2); assert.ok(before.buckets.every((item) => !item.public));
  if (afterActivation) {
    assert.equal(ledger.length, 1); assert.equal(ledger[0].version, PACKAGE_VERSION);
    assert.equal(ledger[0].statements.length, 1); assert.equal(hash(ledger[0].statements[0]), PACKAGE_SHA);
  } else assert.deepEqual(ledger, []);
}
function validateFixture(row, fixture, runId) {
  assert.ok(UUID.test(row.id) && UUID.test(runId));
  assert.equal(row.id, fixture.id);
  assert.equal(row.email, fixture.email);
  assert.equal(row.purpose, PURPOSE);
  assert.equal(row.run_id, runId);
  assert.ok(!row.role || row.role === 'member');
}
function validateObject(bucket, name, scope) {
  assert.ok(BUCKETS.includes(bucket));
  const fixture = scope.fixtures.find((item) => item.files.some((file) => file.bucket === bucket && file.name === name));
  assert.ok(fixture && UUID.test(fixture.id) && UUID.test(scope.runId));
  assert.match(name, new RegExp(`^${fixture.id}/a06-${scope.runId}/[a-z0-9-]+\\.png$`));
  return fixture;
}
function validateRequest(route, { method, token, body }, scope) {
  const url = new URL(route, ORIGIN);
  assert.equal(url.origin, ORIGIN);
  assert.ok(route.startsWith('/') && !route.startsWith('//'));
  if (token === scope.service) {
    if (route === '/auth/v1/admin/users' && method === 'POST') {
      assert.ok(scope.fixtures.some((item) => item.email === body.email));
      assert.equal(body.email_confirm, true);
      assert.equal(body.user_metadata?.purpose, PURPOSE);
      assert.equal(body.user_metadata?.run_id, scope.runId);
      return;
    }
    const bucket = route.match(/^\/storage\/v1\/object\/(message-media|reports-media)$/)?.[1];
    if (bucket && method === 'DELETE') {
      assert.ok(Array.isArray(body?.prefixes) && body.prefixes.length);
      for (const name of body.prefixes) assert.ok(validateObject(bucket, name, scope).cleanupValidated);
      return;
    }
    const id = route.match(/^\/auth\/v1\/admin\/users\/([0-9a-f-]{36})$/)?.[1];
    assert.ok(method === 'DELETE' && UUID.test(id || '') && scope.fixtures.some((item) => item.id === id && item.cleanupValidated));
    return;
  }
  if (route === '/auth/v1/token?grant_type=password') {
    assert.equal(method, 'POST'); assert.equal(token, scope.anon);
    assert.ok(scope.fixtures.some((item) => item.email === body.email)); return;
  }
  assert.ok(token === scope.anon || scope.fixtures.some((item) => item.token === token));
  const storage = url.pathname.match(/^\/storage\/v1\/object\/(?:(sign|authenticated|public)\/)?(message-media|reports-media)\/(.+)$/);
  if (storage) {
    const fixture = validateObject(storage[2], decodeURIComponent(storage[3]), scope);
    if (!storage[1]) { assert.equal(method, 'POST'); assert.equal(token, fixture.token); }
    else if (storage[1] === 'sign') assert.ok(['GET', 'POST'].includes(method));
    else assert.equal(method, 'GET');
    return;
  }
  if (url.pathname === '/rest/v1/rpc/send_message_idempotent') {
    assert.equal(method, 'POST');
    assert.ok(scope.fixtures.some((item) => item.id === body.target_user_id));
    assert.ok(scope.ids.has(body.message_client_id)); return;
  }
  assert.ok(TABLES.some((table) => url.pathname === `/rest/v1/${table}`));
  assert.ok(['GET', 'POST', 'PATCH'].includes(method));
  if (method === 'POST') assert.ok(scope.ids.has(body.id));
  else {
    const id = url.searchParams.get('id')?.replace(/^eq\./, '');
    assert.ok(scope.ids.has(id), 'Only exact fixture records');
  }
}
async function snapshot(db) {
  return {
    versions: (await db.query('select version from supabase_migrations.schema_migrations order by version')).rows,
    buckets: (await db.query('select id,public,file_size_limit,allowed_mime_types from storage.buckets where id=any($1) order by id', [BUCKETS])).rows,
    policies: (await db.query(`select schemaname,tablename,policyname,permissive,roles::text[],cmd,qual,with_check from pg_policies
      where (schemaname='storage' and tablename='objects') or (schemaname='public' and tablename=any($1)) order by schemaname,tablename,policyname`, [TABLES])).rows,
    functions: (await db.query(`select p.oid::regprocedure::text as signature,pg_get_functiondef(p.oid) as definition,p.proacl::text as acl
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=any($1) order by 1`, [FUNCTIONS])).rows,
    triggers: (await db.query(`select c.relname,t.tgname,pg_get_triggerdef(t.oid) as definition from pg_trigger t join pg_class c on c.oid=t.tgrelid
      join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname=any($1) and not t.tgisinternal order by 1,2`, [TABLES])).rows,
    flags: (await db.query('select key,enabled,audience,metadata from public.feature_flags order by key')).rows,
  };
}
async function main() {
  const afterActivation = validateRun(process.env, process.argv.slice(2));
  const { Entry } = require('@napi-rs/keyring');
  const { Client } = require('pg');
  const secret = (key) => { const value = new Entry(key, STAGING_REF).getPassword(); assert.ok(value); return value; };
  const options = { ...packageConnectionOptions(process.env), password: secret('kurdlove-supabase') };
  const db = new Client({ ...options, options: '-c default_transaction_read_only=off' }), observer = new Client(options);
  const scope = { runId: crypto.randomUUID(), fixtures: [], ids: new Set(), anon: secret('kurdlove-supabase-anon'), service: secret('kurdlove-supabase-service-role') };
  const directory = path.join('tmp/a06-attachments', scope.runId);
  fs.mkdirSync(directory, { recursive: true });
  const report = { task: 'A06', projectRef: STAGING_REF, runId: scope.runId, startedAt: new Date().toISOString(),
    mode: afterActivation ? 'after-activation' : 'baseline', migration: afterActivation ? { version: PACKAGE_VERSION, sha256: PACKAGE_SHA } : null,
    sourceSha256: hash(fs.readFileSync(__filename)), checks: [], cleanup: [],
    limits: ['Only disposable accounts/files in staging; no existing administrator, production, flag or schedule changes.',
      'Ordinary JWT/HTTP checks; SQL is limited to test setup/state transitions and exact fixture cleanup.',
      'Not native UI, physical-device or actual administrator review acceptance. Previously issued signed links remain valid until expiry.'] };
  const save = () => fs.writeFileSync(path.join(directory, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  const freshId = () => { const id = crypto.randomUUID(); scope.ids.add(id); return id; };
  const check = (name, pass, detail) => { report.checks.push({ name, status: pass ? 'PASS' : 'FAIL', ...(detail ? { detail } : {}) }); save(); };
  const request = async (route, { method = 'GET', token = scope.anon, body, raw } = {}) => {
    validateRequest(route, { method, token, body }, scope);
    const response = await fetch(ORIGIN + route, { method, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20000),
      headers: { apikey: token === scope.service ? scope.service : scope.anon, Authorization: `Bearer ${token}`,
        ...(body || raw ? { 'Content-Type': raw ? 'image/png' : 'application/json' } : {}),
        'Cache-Control': 'no-cache, no-store', ...(raw ? { 'x-upsert': 'false' } : { Prefer: 'return=representation' }) }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
    const bytes = Buffer.from(await response.arrayBuffer()); let data;
    try { data = JSON.parse(bytes.toString()); } catch { data = null; }
    return { status: response.status, data, bytes };
  };
  const must = (reply, statuses = [200, 201]) => { assert.ok(statuses.includes(reply.status), `HTTP ${reply.status}, code ${reply.data?.code ?? reply.data?.error ?? 'unknown'}`); return reply.data; };
  const read = (who, table, id) => request(`/rest/v1/${table}?id=eq.${id}&select=*`, { token: who?.token });
  const insert = (who, table, body) => request(`/rest/v1/${table}`, { method: 'POST', token: who.token, body });
  const sign = (who, file) => request(`/storage/v1/object/sign/${file.bucket}/${file.name}`, { method: 'POST', token: who?.token, body: { expiresIn: 60 } });
  const download = (who, file) => request(`/storage/v1/object/authenticated/${file.bucket}/${file.name}?probe=${crypto.randomUUID()}`, { token: who?.token });
  let phase = 'connect', before;
  const conversations = new Set();
  save(); await db.connect(); await observer.connect();
  try {
    phase = 'preflight'; before = await snapshot(observer);
    fs.writeFileSync(path.join(directory, 'before.json'), JSON.stringify(before, null, 2) + '\n');
    const ledger = (await observer.query('select version,statements from supabase_migrations.schema_migrations where version=$1', [PACKAGE_VERSION])).rows;
    validatePreflight(before, ledger, afterActivation);
    report.beforeFingerprint = hash(JSON.stringify(before)); save();
    const interests = (await observer.query("select label from public.profile_options where active and group_slug like 'interest_%' order by group_slug,sort_order limit 3")).rows.map((row) => row.label);
    assert.equal(interests.length, 3);
    phase = 'fixture-setup';
    for (const label of ['sender', 'recipient', 'outsider']) {
      const fixture = { label, email: `a06-attachment-${label}-${scope.runId}@qa.invalid`, files: [] }; scope.fixtures.push(fixture);
      const password = crypto.randomBytes(32).toString('base64url') + '!a9';
      const user = must(await request('/auth/v1/admin/users', { method: 'POST', token: scope.service, body: {
        email: fixture.email, password, email_confirm: true, user_metadata: { purpose: PURPOSE, run_id: scope.runId } } }));
      fixture.id = user.id; assert.ok(UUID.test(fixture.id)); scope.ids.add(fixture.id);
      report.fixtures = scope.fixtures.map(({ id, label }) => ({ id, label })); save();
      await db.query(`insert into public.profiles(user_id,email,display_name,role,status,is_synthetic_user,profile_visibility,profile_completed_at,completion_score)
        values($1,$2,$3,'member','active',false,'none',now(),100) on conflict(user_id) do update set role='member',status='active',
        is_synthetic_user=false,is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100`, [fixture.id, fixture.email, `A06 attachment ${label}`]);
      const session = must(await request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: fixture.email, password } }));
      assert.equal(session.user?.id, fixture.id); fixture.token = session.access_token; assert.ok(fixture.token);
      await db.query(`insert into public.profile_photos(user_id,storage_path,is_primary,status) values($1,$2,true,'approved')`, [fixture.id, `${fixture.id}/a06-${scope.runId}/gate-only.png`]);
      await db.query(`update public.profiles set birthday='1997-04-12',gender='female',bio='A06 disposable attachment profile',
        about='Disposable account for private attachment contract testing.',interests=$2,profile_visibility='everyone' where user_id=$1`, [fixture.id, interests]);
      await db.query("insert into public.user_locations(user_id,city,country,latitude,longitude,source) values($1,'Oslo','Norway',59.9139,10.7522,'a06_attachment')", [fixture.id]);
      await db.query(`insert into public.user_legal_consents(user_id,subject_hash,policy_id,policy_type,policy_version,policy_title,policy_checksum,source,client_platform,evidence)
        select $1::uuid,encode(extensions.digest(($1::uuid)::text,'sha256'),'hex'),id,policy_type,version,title,checksum,'email_registration','a06_attachment',jsonb_build_object('fixture',true)
        from public.legal_policy_versions where status='current' on conflict(user_id,policy_id) do nothing`, [fixture.id]);
      assert.equal((await observer.query('select public.is_public_dating_profile($1) as visible', [fixture.id])).rows[0].visible, true);
    }
    const [sender, recipient, outsider] = scope.fixtures;
    await db.query('insert into public.matches(user_a_id,user_b_id) values(least($1::uuid,$2::uuid),greatest($1::uuid,$2::uuid))', [sender.id, recipient.id]);
    const upload = async (who, bucket, label, metadata = true) => {
      const file = { bucket, name: `${who.id}/a06-${scope.runId}/${label}.png` }; who.files.push(file);
      report.files = scope.fixtures.flatMap((item) => item.files); save();
      must(await request(`/storage/v1/object/${bucket}/${file.name}`, { method: 'POST', token: who.token, raw: PNG }));
      if (metadata) { file.assetId = freshId(); must(await insert(who, 'media_assets', { id: file.assetId, owner_id: who.id, bucket, storage_path: file.name, mime_type: 'image/png', byte_size: PNG.length, status: 'approved' })); }
      return file;
    };
    const image = await upload(sender, 'message-media', 'sent');
    const unlinked = await upload(outsider, 'message-media', 'unlinked', false);
    const foreign = await upload(outsider, 'message-media', 'private');
    const evidence = await upload(sender, 'reports-media', 'evidence');
    const otherEvidence = await upload(outsider, 'reports-media', 'evidence');
    const send = async (overrides = {}) => {
      const client = freshId();
      const body = { target_user_id: recipient.id, message_client_id: client, message_body: 'A06 fixture attachment', message_kind_value: 'image',
        message_media_asset_id: image.assetId, message_media_uri: null, shared_entity_type_value: null, shared_entity_id_value: null,
        shared_entity_title_value: null, shared_entity_image_value: null, shared_entity_meta_value: {}, attachment_storage_path: image.name,
        attachment_media_url: null, attachment_media_type: 'image', ...overrides };
      const result = await request('/rest/v1/rpc/send_message_idempotent', { method: 'POST', token: sender.token, body });
      const row = Array.isArray(result.data) ? result.data[0] : result.data;
      if (result.status === 200 && UUID.test(row?.id || '')) { scope.ids.add(row.id); conversations.add(row.conversation_id); }
      return { ...result, row };
    };
    phase = 'message-compatibility';
    check('Owner can sign an unlinked upload for retry', (await sign(outsider, unlinked)).status === 200);
    check('Unrelated user cannot sign an unlinked upload', denied(await sign(sender, unlinked)));
    const sent = await send(); must(sent); const message = sent.row; assert.ok(UUID.test(message.id));
    check('Recipient sees the exact sent message', (await read(recipient, 'messages', message.id)).data?.[0]?.id === message.id);
    check('Outsider cannot read the sent message', (await read(outsider, 'messages', message.id)).data?.length === 0);
    const attachment = (await observer.query('select id from public.message_attachments where message_id=$1', [message.id])).rows[0];
    assert.ok(attachment); scope.ids.add(attachment.id);
    check('Recipient reads linked attachment metadata', (await read(recipient, 'message_attachments', attachment.id)).data?.length === 1);
    check('Outsider cannot read linked attachment metadata', (await read(outsider, 'message_attachments', attachment.id)).data?.length === 0);
    for (const who of [sender, recipient]) {
      const signed = await sign(who, image);
      check(`${who.label}: linked image signing allowed`, signed.status === 200 && typeof signed.data?.signedURL === 'string');
      check(`${who.label}: actual linked PNG bytes readable`, (await download(who, image)).bytes.equals(PNG));
    }
    for (const who of [outsider, null]) {
      check(`${who?.label ?? 'anonymous'}: linked file signing denied`, denied(await sign(who, image)));
      check(`${who?.label ?? 'anonymous'}: linked file download denied`, denied(await download(who, image)));
    }
    check('Private bucket has no public image URL', denied(await request(`/storage/v1/object/public/${image.bucket}/${image.name}`)));
    check('Private message asset metadata is hidden from outsider', (await read(outsider, 'media_assets', image.assetId)).data?.length === 0);
    const anonymousImage = await read(null, 'media_assets', image.assetId);
    check('Private message asset metadata is hidden from anonymous', hidden(anonymousImage), { status: anonymousImage.status });
    check('Recipient can read canonical message asset metadata', (await read(recipient, 'media_assets', image.assetId)).data?.length === 1);
    phase = 'reports';
    const reportId = freshId();
    const reportBody = { id: reportId, reporter_id: sender.id, target_type: 'message', target_id: message.id, category: 'other', reason: 'A06 fixture only', evidence_media_asset_ids: [evidence.assetId], severity: 'low' };
    check('Reporter can submit own report evidence', [200, 201].includes((await insert(sender, 'reports', reportBody)).status));
    check('Reporter can read own submitted report', (await read(sender, 'reports', reportId)).data?.length === 1);
    check('Reported recipient cannot read private report', (await read(recipient, 'reports', reportId)).data?.length === 0);
    check('Unrelated user cannot read private report', (await read(outsider, 'reports', reportId)).data?.length === 0);
    for (const who of [recipient, outsider, null]) {
      check(`${who?.label ?? 'anonymous'}: report file signing denied`, denied(await sign(who, evidence)));
      check(`${who?.label ?? 'anonymous'}: report file download denied`, denied(await download(who, evidence)));
    }
    check('Private report asset metadata is hidden from outsider', (await read(outsider, 'media_assets', evidence.assetId)).data?.length === 0);
    const anonymousReport = await read(null, 'media_assets', evidence.assetId);
    check('Private report asset metadata is hidden from anonymous', hidden(anonymousReport), { status: anonymousReport.status });
    // Existing report Storage is write-only for reporters; only administrator review can read it.
    const reporterSign = await sign(sender, evidence), reporterRead = await download(sender, evidence);
    check('Reporter file signing remains denied by existing admin-only report policy', denied(reporterSign), { status: reporterSign.status });
    check('Reporter file download remains denied by existing admin-only report policy', denied(reporterRead) && !reporterRead.bytes.equals(PNG), { status: reporterRead.status });
    check('Report cannot attach foreign evidence', denied(await insert(sender, 'reports', { ...reportBody, id: freshId(), evidence_media_asset_ids: [otherEvidence.assetId] })));
    check('Report cannot attach a message bucket asset', denied(await insert(sender, 'reports', { ...reportBody, id: freshId(), evidence_media_asset_ids: [image.assetId] })));
    check('Report cannot forge reporter identity', denied(await insert(sender, 'reports', { ...reportBody, id: freshId(), reporter_id: outsider.id })));
    phase = 'raw-reference-boundaries';
    check('RPC cannot attach another user asset', denied(await send({ message_media_asset_id: foreign.assetId, attachment_storage_path: foreign.name })));
    check('RPC cannot attach report evidence to chat', denied(await send({ message_media_asset_id: evidence.assetId, attachment_storage_path: evidence.name })));
    check('RPC cannot mismatch attachment path and asset', denied(await send({ attachment_storage_path: foreign.name })));
    check('RPC cannot persist a foreign raw image URL', denied(await send({ message_media_asset_id: null, message_media_uri: `${ORIGIN}/storage/v1/object/authenticated/message-media/${foreign.name}`, attachment_storage_path: foreign.name, attachment_media_url: null })));
    check('RPC cannot override owned asset with raw attachment URL', denied(await send({ attachment_media_url: `${ORIGIN}/storage/v1/object/authenticated/message-media/${foreign.name}` })));
    const rawId = freshId();
    check('Direct message insert cannot use foreign asset without attachment row', denied(await insert(sender, 'messages', { id: rawId, conversation_id: message.conversation_id, sender_id: sender.id, body: 'A06 raw fixture', message_type: 'image', media_asset_id: foreign.assetId })));
    const patch = await request(`/rest/v1/messages?id=eq.${message.id}`, { method: 'PATCH', token: sender.token, body: { media_asset_id: foreign.assetId } });
    const storedAsset = (await observer.query('select media_asset_id from public.messages where id=$1', [message.id])).rows[0].media_asset_id;
    check('Direct message update cannot replace asset with foreign ID', (denied(patch) || patch.data?.length === 0) && storedAsset === image.assetId, { status: patch.status, foreignIdPersisted: storedAsset === foreign.assetId });
    // Restore only the exact disposable message if a negative test exposed a gap.
    await db.query('update public.messages set media_asset_id=$2 where id=$1 and sender_id=$3', [message.id, image.assetId, sender.id]);
    for (const [column, value] of [['storage_path', foreign.name], ['media_url', 'https://example.invalid/foreign.png']]) {
      const changed = await request(`/rest/v1/message_attachments?id=eq.${attachment.id}`, { method: 'PATCH', token: sender.token, body: { [column]: value } });
      const stored = (await observer.query('select storage_path,media_url from public.message_attachments where id=$1', [attachment.id])).rows[0];
      check(`Direct attachment ${column} edit cannot override canonical asset`, denied(changed) && stored.storage_path === image.name && stored.media_url === null);
    }
    const moveAsset = await request(`/rest/v1/media_assets?id=eq.${image.assetId}`, { method: 'PATCH', token: sender.token, body: { storage_path: foreign.name } });
    const storedPath = (await observer.query('select storage_path from public.media_assets where id=$1', [image.assetId])).rows[0].storage_path;
    check('Existing media metadata cannot move to another owner folder', hidden(moveAsset) && storedPath === image.name,
      { status: moveAsset.status, foreignPathPersisted: storedPath === foreign.name });
    const aliasId = freshId();
    const alias = await insert(sender, 'media_assets', { id: aliasId, owner_id: sender.id, bucket: unlinked.bucket, storage_path: unlinked.name, status: 'approved' });
    check('Media metadata cannot alias another owner Storage folder', denied(alias));
    if (!denied(alias)) {
      const aliasSend = await send({ message_media_asset_id: aliasId, attachment_storage_path: unlinked.name });
      check('Forged owner alias cannot become a readable chat attachment', denied(aliasSend) || denied(await sign(sender, unlinked)));
      check('Forged owner alias cannot expose actual foreign PNG bytes', !(await download(sender, unlinked)).bytes.equals(PNG));
    } else {
      check('Rejected owner alias grants no foreign file signing', denied(await sign(sender, unlinked)));
      check('Rejected owner alias exposes no foreign PNG bytes', denied(await download(sender, unlinked)));
    }
    const textReply = await send({ message_body: 'A06 text compatibility', message_kind_value: 'text', message_media_asset_id: null, attachment_storage_path: null });
    check('Ordinary text remains sendable', textReply.status === 200 && textReply.row?.body === 'A06 text compatibility' && textReply.row?.media_asset_id === null);
    // This checks the voice RPC reference contract, not native recording or audio decoding.
    const voiceReply = await send({ message_kind_value: 'voice', attachment_media_type: 'audio' });
    check('Voice RPC reference contract retained (PNG fixture, not playback)', voiceReply.status === 200 && voiceReply.row?.message_type === 'voice' && voiceReply.row?.media_asset_id === image.assetId);
    phase = 'state-boundaries';
    // Use a separate image: earlier negative sends may have legitimately linked their asset more than once.
    const stateImage = await upload(sender, 'message-media', 'state-only');
    const stateReply = await send({ message_media_asset_id: stateImage.assetId, attachment_storage_path: stateImage.name });
    must(stateReply); const stateMessage = stateReply.row;
    const stateAttachment = (await observer.query('select id from public.message_attachments where message_id=$1', [stateMessage.id])).rows[0];
    assert.ok(stateAttachment); scope.ids.add(stateAttachment.id);
    assert.equal((await observer.query('select count(*)::int as count from public.message_attachments where media_asset_id=$1', [stateImage.assetId])).rows[0].count, 1);
    for (const [blocker, blocked] of [[sender, recipient], [recipient, sender]]) {
      await db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)', [blocker.id, blocked.id]);
      check(`${blocker.label} block: recipient cannot sign`, denied(await sign(recipient, stateImage)));
      const response = await download(recipient, stateImage);
      check(`${blocker.label} block: fresh recipient download denied`, denied(response), { status: response.status, containsFixtureBytes: response.bytes.equals(PNG) });
      await db.query('delete from public.blocks where blocker_id=$1 and blocked_id=$2', [blocker.id, blocked.id]);
    }
    for (const [table, id] of [['messages', stateMessage.id], ['message_attachments', stateAttachment.id], ['media_assets', stateImage.assetId]]) {
      await db.query(`update public.${table} set deleted_at=now() where id=$1`, [id]);
      check(`${table} soft-deleted: recipient cannot sign`, denied(await sign(recipient, stateImage)));
      check(`${table} soft-deleted: fresh recipient file read denied`, denied(await download(recipient, stateImage)));
      await db.query(`update public.${table} set deleted_at=null where id=$1`, [id]);
    }
    for (const status of ['hidden', 'rejected']) {
      await db.query('update public.media_assets set status=$2 where id=$1', [stateImage.assetId, status]);
      check(`${status} attachment: recipient cannot sign`, denied(await sign(recipient, stateImage)));
      check(`${status} attachment: fresh recipient file read denied`, denied(await download(recipient, stateImage)));
      check(`${status} attachment: cannot send again`, denied(await send({ message_media_asset_id: stateImage.assetId, attachment_storage_path: stateImage.name })));
    }
    await db.query("update public.media_assets set status='approved' where id=$1", [stateImage.assetId]);
    check('Restored attachment remains readable by recipient', (await download(recipient, stateImage)).bytes.equals(PNG));
  } catch (error) { report.failure = { phase, message: error.message }; }
  finally {
    // Revalidate all fixture identities before any privileged cleanup, including orphan-prone reports/conversations.
    try {
      for (const fixture of scope.fixtures.filter((item) => item.id)) {
        const row = (await observer.query(`select a.id,a.email,a.raw_user_meta_data->>'purpose' as purpose,a.raw_user_meta_data->>'run_id' as run_id,p.role
          from auth.users a left join public.profiles p on p.user_id=a.id where a.id=$1`, [fixture.id])).rows[0];
        validateFixture(row, fixture, scope.runId); fixture.cleanupValidated = true;
      }
      const ids = scope.fixtures.filter((item) => item.cleanupValidated).map((item) => item.id);
      if (ids.length) {
        const found = (await observer.query('select distinct conversation_id from public.messages where sender_id=any($1)', [ids])).rows;
        for (const row of found) conversations.add(row.conversation_id);
        for (const id of conversations) {
          const members = (await observer.query('select user_id from public.conversation_members where conversation_id=$1', [id])).rows;
          assert.ok(members.length > 0 && members.every((row) => ids.includes(row.user_id)));
          await db.query('delete from public.conversations where id=$1', [id]);
        }
        await db.query('delete from public.reports where reporter_id=any($1)', [ids]);
      }
      for (const fixture of scope.fixtures.filter((item) => item.cleanupValidated)) {
        await db.query(`delete from public.user_legal_consents where user_id=$1
          and subject_hash=encode(extensions.digest(($1::uuid)::text,'sha256'),'hex')
          and client_platform='a06_attachment' and evidence='{"fixture":true}'::jsonb`, [fixture.id]);
        for (const bucket of BUCKETS) {
          const prefixes = fixture.files.filter((file) => file.bucket === bucket).map((file) => file.name);
          if (prefixes.length) must(await request(`/storage/v1/object/${bucket}`, { method: 'DELETE', token: scope.service, body: { prefixes } }), [200]);
        }
        must(await request(`/auth/v1/admin/users/${fixture.id}`, { method: 'DELETE', token: scope.service }), [200, 204]);
        const residue = (await observer.query(`select
          (select count(*)::int from auth.users where id=$1) as auth,(select count(*)::int from auth.sessions where user_id=$1) as sessions,
          (select count(*)::int from public.profiles where user_id=$1) as profiles,(select count(*)::int from public.media_assets where owner_id=$1) as assets,
          (select count(*)::int from public.reports where id=any($2::uuid[])) as reports,
          (select count(*)::int from public.messages where sender_id=$1) as messages,
          (select count(*)::int from public.conversations where id=any($4::uuid[])) as conversations,
          (select count(*)::int from public.message_attachments where id=any($2::uuid[])) as attachments,
          (select count(*)::int from public.matches where user_a_id=$1 or user_b_id=$1) as matches,
          (select count(*)::int from public.blocks where blocker_id=$1 or blocked_id=$1) as blocks,
          (select count(*)::int from public.user_legal_consents where subject_hash=encode(extensions.digest(($1::uuid)::text,'sha256'),'hex')) as consents,
          (select count(*)::int from storage.objects where bucket_id=any($5) and name=any($3)) as files`,
        [fixture.id, [...scope.ids], fixture.files.map((file) => file.name), [...conversations], BUCKETS])).rows[0];
        assert.ok(Object.values(residue).every((value) => value === 0)); report.cleanup.push({ label: fixture.label, status: 'PASS', residue }); save();
      }
    } catch (error) { report.cleanup.push({ status: 'FAIL', message: error.message }); }
    if (before) {
      report.afterFingerprint = hash(JSON.stringify(await snapshot(observer)));
      check('Existing policies/functions/triggers/buckets/flags/history unchanged', report.afterFingerprint === report.beforeFingerprint);
    }
    await db.end(); await observer.end();
    report.finishedAt = new Date().toISOString();
    report.status = report.failure || report.cleanup.some((row) => row.status === 'FAIL') || report.checks.some((row) => row.status === 'FAIL') ? 'FAIL' : 'PASS'; save();
    console.log(JSON.stringify({ status: report.status, runId: scope.runId, checks: report.checks.length,
      failed: report.checks.filter((row) => row.status === 'FAIL'), failure: report.failure, cleanup: report.cleanup, evidence: path.join(directory, 'results.json') }, null, 2));
    if (report.status !== 'PASS') process.exitCode = 1;
  }
}
module.exports = { PURPOSE, hidden, validateRun, validatePreflight, validateFixture, validateObject, validateRequest, snapshot };
if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
