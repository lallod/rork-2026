const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const current = require('./a06-activate-stage-ai-blocked-content.cjs');
const { PURPOSE, ORIGIN, validateRun, validateFixture, validateRequest: authRequest } = require('./a06-stage-reaction-values-check.cjs');
const { readState: workerState } = require('./a06-stage-worker-access-check.cjs');
const BUCKETS = ['post-media', 'story-media', 'event-media', 'service-media'];
const TABLES = ['media_assets', 'posts', 'post_media', 'stories', 'events', 'service_providers', 'services', 'service_gallery', 'service_listings', 'payment_transactions'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
function objectFor(bucket, name, scope) {
  assert.ok(BUCKETS.includes(bucket) && UUID.test(scope.runId));
  const file = scope.files.find(f => f.bucket === bucket && f.name === name);
  assert.ok(file && scope.fixtures.some(f => f.id === file.ownerId));
  assert.match(name, new RegExp(`^${file.ownerId}/a06-content-${scope.runId}/[a-z-]+\\.png$`));
  return file;
}
function validateRequest(route, options, scope) {
  const u = new URL(route, ORIGIN);
  assert.equal(u.origin, ORIGIN); assert.ok(route.startsWith('/') && !route.startsWith('//'));
  if (u.pathname.startsWith('/auth/v1/')) return authRequest(route, options, scope);
  const deletion = u.pathname.match(/^\/storage\/v1\/object\/([a-z-]+)$/);
  if (options.token === scope.service) {
    assert.ok(deletion && options.method === 'DELETE' && !u.search);
    assert.deepEqual(Object.keys(options.body), ['prefixes']); assert.ok(options.body.prefixes.length);
    for (const name of options.body.prefixes) {
      const f = objectFor(deletion[1], name, scope);
      assert.ok(scope.fixtures.find(a => a.id === f.ownerId)?.cleanupValidated);
    }
    return;
  }
  assert.ok(options.token === scope.anon || scope.fixtures.some(f => f.token === options.token));
  const match = u.pathname.match(/^\/storage\/v1\/object\/(?:(sign|authenticated|public)\/)?([a-z-]+)\/(.+)$/);
  assert.ok(match, 'Only exact fixture Storage objects');
  const file = objectFor(match[2], decodeURIComponent(match[3]), scope);
  if (!match[1]) {
    assert.equal(options.method, 'POST'); assert.ok(!u.search);
    assert.equal(options.token, scope.fixtures.find(f => f.id === file.ownerId).token);
    assert.ok(Buffer.isBuffer(options.raw) && options.raw.equals(PNG));
  } else if (match[1] === 'sign' && options.method === 'POST') {
    assert.ok(!u.search); assert.deepEqual(options.body, { expiresIn: 60 });
  } else {
    assert.equal(options.method, 'GET');
    if (match[1] === 'sign') assert.ok(scope.signedRoutes.has(route), 'Only a URL issued by this run');
      else if (match[1] === 'authenticated' && u.search) {
        assert.deepEqual([...u.searchParams.keys()], ['cacheNonce']);
        assert.match(u.searchParams.get('cacheNonce'), new RegExp(`^${scope.runId}-[0-9]+$`));
      } else assert.ok(!u.search);
  }
}
function validateMutation(table, id, patch, scope) {
  const columns = { media_assets: ['status', 'deleted_at'], posts: ['status', 'deleted_at', 'visibility'], stories: ['status', 'deleted_at', 'expires_at'],
    events: ['status', 'deleted_at', 'visibility'], service_providers: ['status', 'deleted_at'], services: ['status', 'deleted_at'], service_listings: ['status'], profiles: ['profile_visibility'] };
  assert.ok(columns[table] && scope.rowIds[table]?.has(id));
  assert.ok(Object.keys(patch).length && Object.keys(patch).every(k => columns[table].includes(k)));
}
async function readState(db) {
  const state = await workerState(db), data = {};
  for (const table of TABLES) data[table] = (await db.query(`select count(*)::int count, md5(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) digest from public.${table} t`)).rows[0];
  const storage = (await db.query("select count(*)::int count,md5(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) digest from storage.objects t")).rows[0];
  const policies = (await db.query("select schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check from pg_policies where (schemaname='storage' and tablename='objects') or (schemaname='public' and tablename=any($1)) order by 1,2,3", [TABLES])).rows;
  const triggers = (await db.query("select n.nspname,c.relname,t.tgname,pg_get_functiondef(t.tgfoid) definition from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname='public' and c.relname=any($1) order by 1,2,3", [TABLES])).rows;
  return { state, data, storage, policies, triggers };
}
async function main() {
  const args = process.argv.slice(2), cacheObservation = args[0] === '--cache-observation';
  validateRun(process.env, cacheObservation ? args.slice(1) : args);
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const secret = key => { const v = new Entry(key, STAGING_REF).getPassword(); assert.ok(v); return v; };
  const options = { ...packageConnectionOptions(process.env), password: secret('kurdlove-supabase') };
  const db = new Client({ ...options, options: '-c default_transaction_read_only=off' }), observer = new Client(options);
  const s = { runId: crypto.randomUUID(), fixtures: [], files: [], signedRoutes: new Set(), rowIds: {}, anon: secret('kurdlove-supabase-anon'), service: secret('kurdlove-supabase-service-role') };
  const directory = path.join('tmp/a06-content-file-access', s.runId); fs.mkdirSync(directory, { recursive: true });
  const result = { task: 'A06', projectRef: STAGING_REF, runId: s.runId, cacheObservation, startedAt: new Date().toISOString(), sourceSha256: hash(fs.readFileSync(__filename)), checks: [], cleanup: [],
    limits: ['Real Auth and Storage file access; SQL only prepares/varies exact disposable fixtures.', 'No new SQL policy, deployment, admin, MFA, flag, schedule, worker or production change.', 'Issued URLs keep normal expiry; this checks new signing/direct download, not immediate revocation of existing URLs.', 'No physical device, video playback or complete admin workflow proof.'] };
  const write = (name, data) => fs.writeFileSync(path.join(directory, name), JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  const save = () => write('results.json', result);
  const check = (name, pass, detail) => { result.checks.push({ name, status: pass ? 'PASS' : 'FAIL', detail }); save(); };
  const request = async (route, config = {}) => {
    const o = { method: 'GET', token: s.anon, ...config }; validateRequest(route, o, s);
    const r = await fetch(ORIGIN + route, { method: o.method, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20000),
      headers: { apikey: o.token === s.service ? s.service : s.anon, Authorization: 'Bearer ' + o.token, 'Content-Type': o.raw ? 'image/png' : 'application/json', ...(o.raw ? { 'x-upsert': 'false', 'cache-control': '0' } : {}) },
      body: o.raw ?? (o.body === undefined ? undefined : JSON.stringify(o.body)) });
    const bytes = Buffer.from(await r.arrayBuffer()); let data; try { data = JSON.parse(bytes.toString()); } catch { data = null; }
    assert.ok(r.status < 500, 'Storage/Auth service failure is not a valid denial: ' + r.status + ' ' + (data?.code ?? data?.error ?? ''));
    return { status: r.status, data, bytes, cache: r.headers.get('cf-cache-status'), cacheControl: r.headers.get('cache-control') };
  };
  const must = r => { assert.ok([200, 201, 204].includes(r.status), `Fixture HTTP ${r.status}: ${r.data?.code ?? r.data?.error ?? ''}`); return r.data; };
  const identity = email => observer.query("select a.id,a.email,a.raw_user_meta_data->>'purpose' purpose,a.raw_user_meta_data->>'run_id' run_id,p.role from auth.users a left join public.profiles p on p.user_id=a.id where a.email=$1", [email]);
  const register = (table, id = crypto.randomUUID()) => { (s.rowIds[table] ??= new Set()).add(id); return id; };
  const mutate = async (table, id, patch) => {
    validateMutation(table, id, patch, s); const keys = Object.keys(patch), pk = table === 'profiles' ? 'user_id' : 'id';
    const r = await db.query(`update public.${table} set ${keys.map((k, i) => `${k}=$${i + 2}`).join(',')} where ${pk}=$1 returning ${pk}`, [id, ...Object.values(patch)]);
    assert.equal(r.rowCount, 1);
  };
  let nonce = 0;
  const access = async (file, who, allowed, label) => {
    const base = `${file.bucket}/${file.name}`;
    const download = await request('/storage/v1/object/authenticated/' + base + `?cacheNonce=${s.runId}-${++nonce}`, { token: who?.token ?? s.anon });
    check(`${file.label}: ${label}: direct bytes ${allowed ? 'allowed' : 'denied'}`, allowed ? download.status === 200 && download.bytes.equals(PNG) : [400, 401, 403, 404].includes(download.status), { httpStatus: download.status, cache: download.cache, cacheControl: download.cacheControl });
    const signed = await request('/storage/v1/object/sign/' + base, { method: 'POST', token: who?.token ?? s.anon, body: { expiresIn: 60 } });
    check(`${file.label}: ${label}: new signing ${allowed ? 'allowed' : 'denied'}`, allowed ? signed.status === 200 && typeof signed.data?.signedURL === 'string' : [400, 401, 403, 404].includes(signed.status), { httpStatus: signed.status });
    if (allowed && signed.status === 200 && signed.data?.signedURL) {
      const route = '/storage/v1' + signed.data.signedURL; s.signedRoutes.add(route);
      const r = await request(route); check(`${file.label}: ${label}: signed PNG bytes`, r.status === 200 && r.bytes.equals(PNG));
    }
  };
  let before, phase = 'preflight'; save();
  try {
    await db.connect(); await observer.connect(); before = await readState(observer);
    current.validateApplied(before.state.active, fs.readFileSync(current.FILE, 'utf8'));
    assert.ok(!before.triggers.some(t => /(?:net\s*\.\s*http_|http_post\s*\(|dblink\s*\(|pg_notify\s*\()/i.test(t.definition)), 'Unexpected externally active trigger');
    result.beforeFingerprint = hash(JSON.stringify(before)); write('before.json', before);
    phase = 'fixtures';
    for (const label of ['owner', 'actor']) {
      const f = { label, email: `a06-reaction-${label}-${s.runId}@qa.invalid` }; s.fixtures.push(f);
      const password = crypto.randomBytes(32).toString('base64url') + '!a9';
      f.id = must(await request('/auth/v1/admin/users', { method: 'POST', token: s.service, body: { email: f.email, password, email_confirm: true, user_metadata: { purpose: PURPOSE, run_id: s.runId, display_name: 'A06 reaction fixture' } } })).id;
      validateFixture((await identity(f.email)).rows[0], f, s.runId); register('profiles', f.id);
      await db.query("update public.profiles set status='active',is_synthetic_user=false,is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100 where user_id=$1 and role='member'", [f.id]);
      const session = must(await request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: f.email, password } }));
      assert.equal(session.user.id, f.id); f.token = session.access_token;
      const claims = JSON.parse(Buffer.from(f.token.split('.')[1], 'base64url')); assert.equal(claims.role, 'authenticated'); assert.equal(claims.sub, f.id);
      check(label + ': real ordinary Auth session', true);
    }
    const [owner, viewer] = s.fixtures;
    await db.query(`update public.profiles set birthday='1997-04-12',gender='female',bio='A06 isolated content fixture',about='A06 file access fixture.',profile_visibility='everyone',
      interests=(select array_agg(label) from(select label from public.profile_options where active and group_slug like 'interest_%' order by group_slug,sort_order limit 3) choices) where user_id=$1`, [owner.id]);
    await db.query("insert into public.user_locations(user_id,city,country,latitude,longitude,source) values($1,'Oslo','Norway',59.9139,10.7522,'a06_content_fixture')", [owner.id]);
    await db.query("insert into public.profile_photos(user_id,storage_path,is_primary,status) values($1,$2,true,'approved')", [owner.id, owner.id + '/a06-content-profile-metadata.png']);
    await db.query(`insert into public.user_legal_consents(user_id,subject_hash,policy_id,policy_type,policy_version,policy_title,policy_checksum,source,client_platform,evidence)
      select $1::uuid,encode(extensions.digest(($1::uuid)::text,'sha256'),'hex'),id,policy_type,version,title,checksum,'email_registration','a06_content_fixture','{"fixture":true}'::jsonb
      from public.legal_policy_versions where status='current' on conflict(user_id,policy_id) do nothing`, [owner.id]);
    assert.equal((await db.query('select public.is_public_dating_profile($1) ok', [owner.id])).rows[0].ok, true);
    for (const [label, bucket] of [['post', 'post-media'], ['story', 'story-media'], ['event', 'event-media'], ['provider', 'service-media'], ['gallery', 'service-media']]) {
      const file = { label, bucket, name: `${owner.id}/a06-content-${s.runId}/${label}.png`, ownerId: owner.id, assetId: register('media_assets') }; s.files.push(file);
      result.files = s.files; save();
      must(await request(`/storage/v1/object/${bucket}/${file.name}`, { method: 'POST', token: owner.token, raw: PNG }));
      await db.query("insert into public.media_assets(id,owner_id,bucket,storage_path,mime_type,byte_size,status) values($1,$2,$3,$4,'image/png',$5,'approved')", [file.assetId, owner.id, bucket, file.name, PNG.length]);
    }
    const files = Object.fromEntries(s.files.map(f => [f.label, f]));
    const ids = Object.fromEntries(['posts', 'stories', 'events', 'service_providers', 'services', 'service_listings', 'payment_transactions'].map(t => [t, register(t)]));
    await db.query("insert into public.posts(id,author_id,body,status,visibility) values($1,$2,'A06 file fixture','approved','public')", [ids.posts, owner.id]);
    await db.query('insert into public.post_media(post_id,media_asset_id,sort_order) values($1,$2,0)', [ids.posts, files.post.assetId]);
    await db.query("insert into public.stories(id,author_id,media_asset_id,status,expires_at) values($1,$2,$3,'approved',now()+interval '1 day')", [ids.stories, owner.id, files.story.assetId]);
    await db.query("insert into public.events(id,organizer_id,title,starts_at,status,visibility,cover_media_asset_id) values($1,$2,'A06 file fixture',now()+interval '10 days','approved','public',$3)", [ids.events, owner.id, files.event.assetId]);
    await db.query("insert into public.service_providers(id,owner_id,display_name,business_name,status,cover_media_asset_id) values($1,$2,'A06 file fixture','A06 fixture','approved',$3)", [ids.service_providers, owner.id, files.provider.assetId]);
    await db.query("insert into public.services(id,provider_id,title,status) values($1,$2,'A06 gallery fixture','approved')", [ids.services, ids.service_providers]);
    await db.query('insert into public.service_gallery(service_id,media_asset_id,sort_order) values($1,$2,0)', [ids.services, files.gallery.assetId]);
    await db.query("insert into public.payment_transactions(id,user_id,provider,purpose,status,amount_cents,currency,metadata) values($1,$2,'a06_content_fixture','service_listing','succeeded',0,'NOK',$3)", [ids.payment_transactions, owner.id, JSON.stringify({ fixture: true, runId: s.runId })]);
    await db.query("insert into public.service_listings(id,provider_id,status,payment_transaction_id) values($1,$2,'active',$3)", [ids.service_listings, ids.service_providers, ids.payment_transactions]);
    phase = 'file-access';
    if (cacheObservation) {
      const file = files.post, route = `/storage/v1/object/authenticated/${file.bucket}/${file.name}`;
      const describe = r => ({ httpStatus: r.status, cache: r.cache, cacheControl: r.cacheControl, exactPng: r.bytes.equals(PNG) });
      result.cacheEvidence = { metadata: (await observer.query('select metadata from storage.objects where bucket_id=$1 and name=$2', [file.bucket, file.name])).rows[0]?.metadata };
      for (const label of ['firstApprovedRead', 'secondApprovedRead']) {
        const r = await request(route, { token: viewer.token }); result.cacheEvidence[label] = describe(r);
        check(label + ': approved PNG bytes', r.status === 200 && r.bytes.equals(PNG));
      }
      await mutate('posts', ids.posts, { visibility: 'private' });
      try {
        const warm = await request(route, { token: viewer.token }); result.cacheEvidence.afterPrivateWarmRead = describe(warm); save();
        await access(file, viewer, false, 'private post with fresh cache key');
        await access(file, null, false, 'anonymous private post with fresh cache key');
      } finally { await mutate('posts', ids.posts, { visibility: 'public' }); }
    } else {
    for (const file of s.files) {
      await access(file, owner, true, 'owner'); await access(file, viewer, true, 'approved public content');
      const publicPath = await request(`/storage/v1/object/public/${file.bucket}/${file.name}`);
      check(file.label + ': unsigned public endpoint denied', [400, 401, 403, 404].includes(publicPath.status));
      for (const [label, patch, restore] of [['pending asset', { status: 'pending' }, { status: 'approved' }], ['rejected asset', { status: 'rejected' }, { status: 'approved' }], ['deleted asset', { deleted_at: new Date().toISOString() }, { deleted_at: null }]]) {
        await mutate('media_assets', file.assetId, patch);
        try { await access(file, viewer, false, label); await access(file, null, false, 'anonymous ' + label); }
        finally { await mutate('media_assets', file.assetId, restore); }
      }
      const table = { post: 'posts', story: 'stories', event: 'events', provider: 'service_providers', gallery: 'services' }[file.label];
      for (const [label, patch, restore] of [['pending parent', { status: 'pending' }, { status: 'approved' }], ['rejected parent', { status: 'rejected' }, { status: 'approved' }], ['deleted parent', { deleted_at: new Date().toISOString() }, { deleted_at: null }]]) {
        await mutate(table, ids[table], patch);
        try { await access(file, viewer, false, label); await access(file, null, false, 'anonymous ' + label); }
        finally { await mutate(table, ids[table], restore); }
      }
    }
    for (const file of [files.post, files.event]) {
      const table = file.label === 'post' ? 'posts' : 'events'; await mutate(table, ids[table], { visibility: 'private' });
      try { await access(file, viewer, false, 'private parent'); await access(file, null, false, 'anonymous private parent'); await access(file, owner, true, 'own private parent'); }
      finally { await mutate(table, ids[table], { visibility: 'public' }); }
    }
    await mutate('stories', ids.stories, { expires_at: new Date(Date.now() - 60000).toISOString() });
    try { await access(files.story, viewer, false, 'expired story'); await access(files.story, null, false, 'anonymous expired story'); }
    finally { await mutate('stories', ids.stories, { expires_at: new Date(Date.now() + 86400000).toISOString() }); }
    await mutate('service_providers', ids.service_providers, { deleted_at: new Date().toISOString() });
    try { await access(files.gallery, viewer, false, 'deleted gallery provider'); }
    finally { await mutate('service_providers', ids.service_providers, { deleted_at: null }); }
    await mutate('service_listings', ids.service_listings, { status: 'expired' });
    try { for (const f of [files.provider, files.gallery]) await access(f, viewer, false, 'inactive listing'); }
    finally { await mutate('service_listings', ids.service_listings, { status: 'active' }); }
    await mutate('profiles', owner.id, { profile_visibility: 'none' });
    try { for (const f of s.files) await access(f, viewer, false, 'hidden owner'); }
    finally { await mutate('profiles', owner.id, { profile_visibility: 'everyone' }); }
    for (const [a, b, label] of [[owner, viewer, 'owner blocks viewer'], [viewer, owner, 'viewer blocks owner']]) {
      await db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)', [a.id, b.id]);
      try { for (const f of s.files) await access(f, viewer, false, label); }
      finally { await db.query('delete from public.blocks where blocker_id=$1 and blocked_id=$2', [a.id, b.id]); }
    }
    for (const f of s.files) await access(f, viewer, true, 'restored public access');
    }
  } catch (error) { result.failure = { phase, message: error.message }; }
  finally {
    for (const f of s.fixtures) try {
      const rows = (await identity(f.email)).rows; assert.ok(rows.length <= 1);
      if (!rows.length) { result.cleanup.push({ label: f.label, status: 'NOT_CREATED' }); continue; }
      validateFixture(rows[0], f, s.runId); f.id = rows[0].id; f.cleanupValidated = true;
      await db.query('delete from public.posts where author_id=$1', [f.id]);
      await db.query('delete from public.stories where author_id=$1', [f.id]);
      await db.query('delete from public.events where organizer_id=$1', [f.id]);
      await db.query('delete from public.service_providers where owner_id=$1', [f.id]);
      await db.query("delete from public.payment_transactions where user_id=$1 and provider='a06_content_fixture' and metadata->>'runId'=$2", [f.id, s.runId]);
      await db.query("delete from public.user_legal_consents where user_id=$1 and client_platform='a06_content_fixture' and evidence='{\"fixture\":true}'::jsonb", [f.id]);
      for (const bucket of BUCKETS) {
        const prefixes = s.files.filter(x => x.ownerId === f.id && x.bucket === bucket).map(x => x.name);
        if (prefixes.length) must(await request('/storage/v1/object/' + bucket, { method: 'DELETE', token: s.service, body: { prefixes } }));
      }
      must(await request('/auth/v1/admin/users/' + f.id, { method: 'DELETE', token: s.service }));
      const residue = (await observer.query(`select (select count(*)::int from auth.users where id=$1) auth,
        (select count(*)::int from auth.sessions where user_id=$1) sessions,(select count(*)::int from public.profiles where user_id=$1) profiles,
        (select count(*)::int from public.media_assets where owner_id=$1) assets,
        (select count(*)::int from storage.objects where name=any($2::text[])) files,
        (select count(*)::int from public.user_legal_consents where subject_hash=encode(extensions.digest(($1::uuid)::text,'sha256'),'hex')) consents`, [f.id, s.files.filter(x => x.ownerId === f.id).map(x => x.name)])).rows[0];
      assert.ok(Object.values(residue).every(n => n === 0)); result.cleanup.push({ label: f.label, status: 'PASS', residue }); save();
    } catch (error) { result.cleanup.push({ label: f.label, status: 'FAIL', message: error.message }); }
    if (before) try {
      const after = await readState(observer); result.afterFingerprint = hash(JSON.stringify(after)); write('after.json', after);
      check('Independent existing data, Storage, schema, admin/MFA, flags and jobs unchanged', result.afterFingerprint === result.beforeFingerprint);
    } catch (error) { result.afterFailure = error.message; }
    await db.end(); await observer.end(); result.finishedAt = new Date().toISOString();
    result.status = result.failure || result.afterFailure || result.cleanup.some(c => c.status === 'FAIL') || result.checks.some(c => c.status === 'FAIL') ? 'FAIL' : 'PASS'; save();
    console.log(JSON.stringify({ status: result.status, checks: result.checks.length, failed: result.checks.filter(c => c.status === 'FAIL'), failure: result.failure, afterFailure: result.afterFailure, cleanup: result.cleanup, evidence: directory }, null, 2));
    if (result.status !== 'PASS') process.exitCode = 1;
  }
}
module.exports = { BUCKETS, PNG, validateRequest, validateMutation, objectFor, readState };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
