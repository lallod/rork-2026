const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');

const PURPOSE = 'a06_private_media';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ORIGIN = `https://${STAGING_REF}.supabase.co`;
const RPCS = new Set(['resolve_profile_photo_media', 'set_my_profile_photo_visibility',
  'request_profile_photo_access', 'respond_profile_photo_access', 'revoke_profile_photo_access',
  'profile_photo_access_level']);
const STORAGE_HELPER = 'can_read_profile_storage_object';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');

function validateRun(env, args) {
  packageConnectionOptions(env);
  assert.equal(env.SUPABASE_TARGET_CONFIRM, STAGING_REF);
  assert.ok(JSON.stringify(args) === JSON.stringify(['--disposable-fixtures', '--confirm-cleanup'])
    || JSON.stringify(args) === JSON.stringify(['--disposable-fixtures', '--confirm-cleanup', '--post-activation']));
}

function validateFixture(row, fixture, runId) {
  assert.ok(UUID.test(runId) && UUID.test(row.id));
  assert.equal(row.email, fixture.email);
  assert.equal(row.purpose, PURPOSE);
  assert.equal(row.run_id, runId);
  assert.ok(!fixture.id || row.id === fixture.id);
  assert.ok(!row.role || row.role === 'member', 'Never delete an administrator');
}

function validatePath(value, fixture, runId) {
  assert.ok(UUID.test(fixture.id) && UUID.test(runId));
  const prefix = `${fixture.id}/`;
  assert.ok(value.startsWith(prefix));
  const suffix = value.slice(prefix.length);
  assert.ok(new RegExp(`^(?:v2/)?a06-${runId}/[a-z0-9-]+\\.png$`).test(suffix));
  assert.ok(fixture.paths.includes(value), 'Only exact registered files');
}

function validateRequest(route, { method, token, body }, scope) {
  const { anon, service, fixtures, runId } = scope;
  const url = new URL(route, ORIGIN);
  assert.equal(url.origin, ORIGIN);
  assert.ok(route.startsWith('/') && !route.startsWith('//'));
  if (token === service) {
    if (route === '/auth/v1/admin/users' && method === 'POST') {
      assert.ok(fixtures.some((fixture) => fixture.email === body.email));
      assert.equal(body.user_metadata?.purpose, PURPOSE);
      assert.equal(body.user_metadata?.run_id, runId);
      assert.equal(body.email_confirm, true);
      return;
    }
    if (route === '/storage/v1/object/profile-photos' && method === 'DELETE') {
      assert.ok(Array.isArray(body?.prefixes) && body.prefixes.length > 0);
      for (const value of body.prefixes) {
        const fixture = fixtures.find((item) => item.paths.includes(value));
        assert.ok(fixture?.cleanupValidated);
        validatePath(value, fixture, runId);
      }
      return;
    }
    const id = route.match(/^\/auth\/v1\/admin\/users\/([0-9a-f-]{36})$/)?.[1];
    assert.ok(method === 'DELETE' && UUID.test(id || '') && fixtures.some((item) => item.id === id && item.cleanupValidated));
    return;
  }
  if (route === '/auth/v1/token?grant_type=password') {
    assert.equal(token, anon); assert.equal(method, 'POST');
    assert.ok(fixtures.some((item) => item.email === body.email));
    return;
  }
  assert.ok(token === anon || fixtures.some((item) => item.token === token), 'Only ordinary test sessions');
  if (url.pathname.startsWith('/storage/v1/object/')) {
    const match = url.pathname.match(/^\/storage\/v1\/object\/(?:(authenticated|public|sign)\/)?profile-photos\/(.+)$/);
    assert.ok(match);
    const value = decodeURIComponent(match[2]);
    const fixture = fixtures.find((item) => item.paths.includes(value));
    assert.ok(fixture); validatePath(value, fixture, runId);
    if (match[1] === 'sign') assert.ok(method === 'POST' || method === 'GET');
    else if (method === 'POST') assert.ok(!match[1] && token === fixture.token);
    else assert.equal(method, 'GET');
    return;
  }
  if (url.pathname.startsWith('/rest/v1/rpc/')) {
    assert.equal(method, 'POST');
    const name = url.pathname.slice('/rest/v1/rpc/'.length);
    assert.ok(RPCS.has(name) || name === STORAGE_HELPER);
    return;
  }
  if (url.pathname === '/functions/v1/resolve-profile-media') { assert.equal(method, 'POST'); return; }
  assert.ok(['/rest/v1/media_variants', '/rest/v1/profile_photo_privacy_settings', '/rest/v1/photo_access_grants'].includes(url.pathname));
  assert.ok(['GET', 'POST', 'PATCH'].includes(method));
}

function validateSignedUrl(value, fixture, runId, expectedPath) {
  const url = new URL(value, ORIGIN);
  assert.equal(url.origin, ORIGIN);
  assert.equal(decodeURIComponent(url.pathname), `/storage/v1/object/sign/profile-photos/${expectedPath}`);
  validatePath(expectedPath, fixture, runId);
  const jwt = url.searchParams.get('token');
  assert.ok(jwt && jwt.split('.').length === 3);
  const claims = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());
  assert.ok(Number.isFinite(claims.exp) && Number.isFinite(claims.iat));
  assert.ok(claims.exp > claims.iat && claims.exp - claims.iat <= 300);
  return url;
}

async function snapshot(db) {
  const functions = (await db.query(`select p.oid::regprocedure::text as signature,pg_get_functiondef(p.oid) as definition,p.proacl::text as acl
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname=any($1::text[]) order by p.oid::regprocedure::text`,
  [[...RPCS, 'can_view_public_profile', 'is_public_dating_profile', 'media_feature_enabled']])).rows;
  const policies = (await db.query("select schemaname,tablename,policyname,roles,cmd,qual,with_check from pg_policies where (schemaname='storage' and tablename='objects') or (schemaname='public' and tablename in ('media_assets','profile_photos','media_variants','profile_photo_privacy_settings','photo_access_grants','photo_access_requests')) order by schemaname,tablename,policyname")).rows;
  const flags = (await db.query("select key,enabled,audience,metadata from public.feature_flags where key in ('photo_blur_enabled','media_pipeline_v2','media_cleanup_enabled') order by key")).rows;
  const buckets = (await db.query("select id,public,file_size_limit,allowed_mime_types from storage.buckets where id='profile-photos'")).rows;
  const versions = (await db.query('select version from supabase_migrations.schema_migrations order by version')).rows.map((item) => item.version);
  return { functions, policies, flags, buckets, versions };
}

async function main() {
  validateRun(process.env, process.argv.slice(2));
  const postActivation = process.argv.includes('--post-activation');
  const { Entry } = require('@napi-rs/keyring');
  const { Client } = require('pg');
  const credential = (key) => { const value = new Entry(key, STAGING_REF).getPassword(); assert.ok(value); return value; };
  const options = { ...packageConnectionOptions(process.env), password: credential('kurdlove-supabase') };
  const db = new Client({ ...options, options: '-c default_transaction_read_only=off' });
  const observer = new Client(options);
  const anon = credential('kurdlove-supabase-anon'), service = credential('kurdlove-supabase-service-role');
  const runId = crypto.randomUUID(), fixtures = [], checks = [], cleanup = [];
  const directory = path.join(process.cwd(), 'tmp/a06-private-media', runId);
  fs.mkdirSync(directory, { recursive: true });
  const report = { task: 'A06', runId, projectRef: STAGING_REF, startedAt: new Date().toISOString(), checks, cleanup,
    mode: postActivation ? 'post-activation' : 'baseline', probeSourceSha256: hash(fs.readFileSync(__filename)),
    limits: ['Profile photo HTTP/Storage/RPC contracts, not native UI or physical-device acceptance.',
      'Disabled rollout flags remain disabled. Blur states are fixture-only SQL setup, not successful feature activation.',
      'Signed URLs are temporary bearer links; revocation blocks new signing, not already-issued URLs before expiry.',
      'No existing account, admin, production, policy, function, schedule or worker is changed.'] };
  const save = () => fs.writeFileSync(path.join(directory, 'results.json'), `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
  const check = (name, ok, detail) => { checks.push({ name, status: ok ? 'PASS' : 'FAIL', ...(detail ? { detail } : {}) }); save(); };
  const scope = { anon, service, fixtures, runId };
  const request = async (route, { method = 'GET', token = anon, body, raw, expected } = {}) => {
    validateRequest(route, { method, token, body }, scope);
    const response = await fetch(`${ORIGIN}${route}`, { method, redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: { apikey: token === service ? service : anon, Authorization: `Bearer ${token}`,
        ...(body === undefined && raw === undefined ? {} : { 'Content-Type': raw ? 'image/png' : 'application/json' }),
        ...(raw ? { 'x-upsert': 'false', 'cache-control': 'no-store' } : {}) },
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) });
    const bytes = Buffer.from(await response.arrayBuffer()); let data;
    try { data = JSON.parse(bytes.toString()); } catch { data = null; }
    if (expected) assert.ok(expected.includes(response.status), `${method} ${route.split('?')[0]}: HTTP ${response.status}, code ${data?.code ?? data?.error ?? 'unknown'}`);
    return { status: response.status, data, bytes, cache: response.headers.get('cache-control'), type: response.headers.get('content-type') };
  };
  const rpc = (who, name, body, expected = [200]) => request(`/rest/v1/rpc/${name}`, { method: 'POST', token: who?.token ?? anon, body, expected });
  const resolve = (who, ids, kind = 'card') => request('/functions/v1/resolve-profile-media', { method: 'POST', token: who?.token ?? anon, body: { photoIds: ids, kind } });
  const sign = (who, object) => request(`/storage/v1/object/sign/profile-photos/${object}`, { method: 'POST', token: who?.token ?? anon, body: { expiresIn: 60 } });
  const denied = (result) => [400, 401, 403, 404].includes(result.status) && !result.data?.signedURL;
  let phase = 'connect', before, helperFingerprint;
  const readHelper = async () => (await observer.query("select p.prosrc,p.proacl::text as acl,p.prosecdef,p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=$1", [STORAGE_HELPER])).rows;
  save();
  await db.connect(); await observer.connect();
  try {
    phase = 'read-only-preflight';
    before = await snapshot(observer);
    fs.writeFileSync(path.join(directory, 'before.json'), `${JSON.stringify(before, null, 2)}\n`);
    report.preflight = { fingerprint: hash(JSON.stringify(before)), migrationCount: before.versions.length,
      buckets: before.buckets, flags: before.flags.map(({ key, enabled }) => ({ key, enabled })),
      resolverSourceSha256: hash(fs.readFileSync('supabase/functions/resolve-profile-media/index.ts')) };
    assert.equal(before.buckets[0]?.public, false);
    assert.equal(before.versions.length, postActivation ? 172 : 171);
    if (postActivation) {
      const approved = JSON.parse(fs.readFileSync('docs/verification/a06-private-media-2026-09-28/candidate-package.json', 'utf8'));
      const ledger = (await observer.query('select statements from supabase_migrations.schema_migrations where version=$1', [approved.files[0].version])).rows;
      assert.equal(ledger.length, 1);
      assert.equal(hash(ledger[0].statements.join('\n')), approved.files[0].sha256, 'Exact activated migration source required');
      const helper = await readHelper(); assert.equal(helper.length, 1);
      helperFingerprint = hash(JSON.stringify(helper)); report.preflight.helperFingerprint = helperFingerprint;
    }
    assert.ok(before.flags.every((item) => item.enabled === false), 'Do not change existing rollout state');
    phase = 'fixture-creation';
    for (const label of ['owner', 'viewer']) {
      const fixture = { label, email: `a06-media-${label}-${runId}@qa.invalid`, paths: [], assets: [] }; fixtures.push(fixture);
      const password = crypto.randomBytes(32).toString('base64url') + '!a9';
      const created = await request('/auth/v1/admin/users', { method: 'POST', token: service, expected: [200, 201],
        body: { email: fixture.email, password, email_confirm: true, user_metadata: { purpose: PURPOSE, run_id: runId } } });
      fixture.id = created.data.id; assert.ok(UUID.test(fixture.id));
      report.fixtures = fixtures.map(({ id, label }) => ({ id, label })); save();
      await db.query(`insert into public.profiles(user_id,email,display_name,role,status,is_synthetic_user,profile_visibility,profile_completed_at,completion_score)
        values($1,$2,$3,'member','active',false,'none',now(),100) on conflict(user_id) do update set role='member',status='active',
        is_synthetic_user=false,is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100`,
      [fixture.id, fixture.email, `A06 disposable ${label}`]);
      const session = (await request('/auth/v1/token?grant_type=password', { method: 'POST', token: anon,
        body: { email: fixture.email, password }, expected: [200] })).data;
      fixture.token = session.access_token;
      assert.ok(fixture.token && session.user?.id === fixture.id);
      check(`${label}: real ordinary session`, (await observer.query('select role from public.profiles where user_id=$1', [fixture.id])).rows[0]?.role === 'member');
    }
    const [owner, viewer] = fixtures;
    const upload = async (fixture, name, v2 = true) => {
      const object = `${fixture.id}/${v2 ? 'v2/' : ''}a06-${runId}/${name}.png`;
      fixture.paths.push(object);
      report.fixturePaths = fixtures.flatMap((item) => item.paths); save();
      await request(`/storage/v1/object/profile-photos/${object}`, { method: 'POST', token: fixture.token, raw: PNG, expected: [200, 201] });
      return object;
    };
    for (const flavor of ['v2', 'legacy']) {
      const original = await upload(owner, `${flavor}-original`, flavor === 'v2');
      const asset = (await db.query(`insert into public.media_assets(owner_id,bucket,storage_path,mime_type,byte_size,status,pixel_width,pixel_height)
        values($1,'profile-photos',$2,'image/png',$3,'approved',1,1) returning id`, [owner.id, original, PNG.length])).rows[0].id;
      owner.assets.push(asset);
      const variants = {};
      for (const kind of ['full', 'card', 'avatar', 'blur']) {
        variants[kind] = await upload(owner, `${flavor}-${kind}`);
        await db.query(`insert into public.media_variants(media_asset_id,kind,bucket,storage_path,mime_type,byte_size,pixel_width,pixel_height)
          values($1,$2,'profile-photos',$3,'image/png',$4,1,1)`, [asset, kind, variants[kind], PNG.length]);
      }
      const photoId = (await db.query(`insert into public.profile_photos(user_id,media_asset_id,storage_path,sort_order,is_primary,status)
        values($1,$2,$3,$4,$5,'approved') returning id`, [owner.id, asset, original, flavor === 'v2' ? 0 : 1, flavor === 'v2'])).rows[0].id;
      owner[flavor] = { asset, original, variants, photoId };
    }
    viewer.control = await upload(viewer, 'control');
    const interests = (await observer.query("select label from public.profile_options where active and group_slug like 'interest_%' order by group_slug,sort_order limit 3")).rows.map((item) => item.label);
    assert.equal(interests.length, 3);
    await db.query(`update public.profiles set birthday='1997-04-12',gender='female',bio='A06 disposable media profile',
      about='A06 disposable account for isolated private photo access tests.',interests=$2,profile_visibility='everyone' where user_id=$1`, [owner.id, interests]);
    await db.query(`insert into public.user_locations(user_id,city,country,latitude,longitude,source)
      values($1,'Oslo','Norway',59.9139,10.7522,'a06_media_fixture')`, [owner.id]);
    await db.query(`insert into public.user_legal_consents(user_id,subject_hash,policy_id,policy_type,policy_version,policy_title,policy_checksum,source,client_platform,evidence)
      select $1::uuid,encode(extensions.digest(($1::uuid)::text,'sha256'),'hex'),id,policy_type,version,title,checksum,'email_registration','a06_media_fixture',jsonb_build_object('fixture',true)
      from public.legal_policy_versions where status='current' on conflict(user_id,policy_id) do nothing`, [owner.id]);
    assert.equal((await observer.query('select public.is_public_dating_profile($1) as visible', [owner.id])).rows[0].visible, true);
    report.filesCreated = fixtures.reduce((total, item) => total + item.paths.length, 0);
    report.fixturePaths = fixtures.flatMap((item) => item.paths); save();

    const resolvedCheck = async (label, who, photo, kind, level, expectedKind, canRequest = false) => {
      const result = await resolve(who, [photo.photoId], kind);
      const item = result.data?.media?.[0];
      check(`${label}: correct authorized variant`, result.status === 200 && result.data?.media?.length === 1
        && item.photoId === photo.photoId && item.ownerId === owner.id && item.accessLevel === level
        && item.variantKind === expectedKind && item.canRequestAccess === canRequest);
      if (!item?.url) return;
      const url = validateSignedUrl(item.url, owner, runId, photo.variants[expectedKind]);
      check(`${label}: private no-store response`, result.cache?.includes('private') && result.cache.includes('no-store'));
      check(`${label}: response exposes only authorized URL`, !('storage_path' in item) && !('bucket' in item));
      const image = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20000) });
      const bytes = Buffer.from(await image.arrayBuffer());
      check(`${label}: signed fixture image reachable`, image.ok && image.headers.get('content-type')?.startsWith('image/') && bytes.equals(PNG));
      const badUrl = new URL(url); const jwt = badUrl.searchParams.get('token'); const parts = jwt.split('.');
      parts[2] = (parts[2][0] === 'A' ? 'B' : 'A') + parts[2].slice(1); badUrl.searchParams.set('token', parts.join('.'));
      const bad = await fetch(badUrl, { redirect: 'error', signal: AbortSignal.timeout(20000) });
      await bad.arrayBuffer(); check(`${label}: tampered signed URL rejected`, [400, 401, 403].includes(bad.status));
    };
    const expectNone = async (label, who, ids) => {
      const result = await resolve(who, ids);
      check(label, result.status === 200 && Array.isArray(result.data?.media) && result.data.media.length === 0);
    };
    const originalCheck = async (label, who, object) => {
      const result = await sign(who, object);
      check(`${label}: authorized Storage signing`, result.status === 200 && typeof result.data?.signedURL === 'string');
      if (!result.data?.signedURL) return;
      const value = result.data.signedURL;
      const url = validateSignedUrl(value.startsWith('/object/') ? `/storage/v1${value}` : value, owner, runId, object);
      const image = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20000) });
      check(`${label}: original fixture image reachable`, image.ok && Buffer.from(await image.arrayBuffer()).equals(PNG));
    };
    phase = 'visible-owner-and-viewer';
    for (const kind of ['avatar', 'card', 'full']) await resolvedCheck(`owner ${kind}`, owner, owner.v2, kind, 'full', kind);
    await resolvedCheck('visible viewer', viewer, owner.v2, 'card', 'full', 'card');
    const anonymous = await resolve(null, [owner.v2.photoId]);
    check('Anonymous Edge resolver denied', anonymous.status === 401);
    check('Anonymous SQL resolver denied', (await rpc(null, 'resolve_profile_photo_media', { photo_ids_value: [owner.v2.photoId] }, [401, 403])).data?.code === '42501');
    for (const kind of ['blur', 'original', '../full']) check(`Unsupported resolver kind rejected: ${kind}`,
      (await resolve(viewer, [owner.v2.photoId], kind)).status === 400);
    await expectNone('Raw asset ID is not a profile-photo alias', viewer, [owner.v2.asset]);
    await expectNone('Unknown profile-photo ID reveals nothing', viewer, [crypto.randomUUID()]);
    check('Duplicate photo IDs resolved once', (await resolve(viewer, [owner.v2.photoId, owner.v2.photoId])).data?.media?.length === 1);
    check('Internal access helper not client callable', (await rpc(viewer, 'profile_photo_access_level', { owner_user_id: owner.id, viewer_user_id: owner.id }, [401, 403])).data?.code === '42501');
    check('Foreign direct variant metadata is hidden', (await request(`/rest/v1/media_variants?select=id&media_asset_id=eq.${owner.v2.asset}`, { token: viewer.token, expected: [200] })).data?.length === 0);
    for (const who of [null, viewer]) {
      const label = who ? 'viewer' : 'anonymous';
      check(`${label}: v2 original direct signing denied`, denied(await sign(who, owner.v2.original)));
      check(`${label}: v2 full variant direct signing denied`, denied(await sign(who, owner.v2.variants.full)));
      check(`${label}: public bucket URL denied`, denied(await request(`/storage/v1/object/public/profile-photos/${owner.v2.original}`, { token: who?.token ?? anon })));
    }
    check('Owner can sign own original for retry', (await sign(owner, owner.v2.original)).status === 200);
    check('Viewer cannot sign ownerless/unpublished foreign control', denied(await sign(owner, viewer.control)));
    if (postActivation) {
      await originalCheck('Visible legacy viewer compatibility', viewer, owner.legacy.original);
      await originalCheck('Legacy owner retry compatibility', owner, owner.legacy.original);
      check('Anonymous Storage helper returns only denial', (await rpc(null, STORAGE_HELPER, { object_path: owner.legacy.original })).data === false);
      check('Raw helper cannot override V2 ownership', (await rpc(viewer, STORAGE_HELPER, { object_path: owner.v2.variants.full })).data === false);
    }

    phase = 'private-photo-fixtures';
    const disabled = await rpc(owner, 'set_my_profile_photo_visibility', { visibility_mode_value: 'blur_until_approved' }, [400]);
    check('Disabled blur rollout blocks user activation', disabled.data?.code === 'P0001' && disabled.data.message.includes('not available'));
    check('Direct privacy write denied', (await request('/rest/v1/profile_photo_privacy_settings', { method: 'POST', token: viewer.token,
      body: { user_id: owner.id, visibility_mode: 'visible' } })).status === 403);
    await db.query("insert into public.profile_photo_privacy_settings(user_id,visibility_mode) values($1,'blur_until_approved') on conflict(user_id) do update set visibility_mode=excluded.visibility_mode", [owner.id]);
    for (const kind of ['avatar', 'card', 'full']) await resolvedCheck(`private viewer requests ${kind}`, viewer, owner.v2, kind, 'blur', 'blur', true);
    await resolvedCheck('private owner', owner, owner.v2, 'full', 'full', 'full');
    await resolvedCheck('private legacy viewer', viewer, owner.legacy, 'full', 'blur', 'blur', true);
    const legacySigning = await sign(viewer, owner.legacy.original);
    check('Private legacy original cannot bypass blur through Storage signing', denied(legacySigning), { httpStatus: legacySigning.status, signedUrlIssued: Boolean(legacySigning.data?.signedURL) });
    const directLegacy = await request(`/storage/v1/object/authenticated/profile-photos/${owner.legacy.original}`, { token: viewer.token });
    check('Private legacy original cannot bypass blur through direct download', denied(directLegacy), { httpStatus: directLegacy.status, fixtureBytesReturned: directLegacy.bytes.equals(PNG) });

    phase = 'request-approve-revoke';
    const requested = (await rpc(viewer, 'request_profile_photo_access', { owner_user_id: owner.id })).data;
    assert.ok(UUID.test(requested?.id));
    check('Request is bound to actual requester and owner', requested.owner_id === owner.id && requested.requester_id === viewer.id && requested.status === 'pending');
    check('Requester cannot approve own request', (await rpc(viewer, 'respond_profile_photo_access', { request_id_value: requested.id, approve: true }, [400])).data?.code === 'P0001');
    check('Direct grant creation denied', (await request('/rest/v1/photo_access_grants', { method: 'POST', token: viewer.token,
      body: { owner_id: owner.id, viewer_id: viewer.id, granted_by: owner.id, request_id: requested.id } })).status === 403);
    const approval = (await rpc(owner, 'respond_profile_photo_access', { request_id_value: requested.id, approve: true })).data;
    check('Owner approval returns approved request with exact identities', approval.status === 'approved'
      && approval.id === requested.id && approval.owner_id === owner.id && approval.requester_id === viewer.id);
    check('Approval independently stored', (await observer.query('select count(*)::int as n from public.photo_access_grants where owner_id=$1 and viewer_id=$2 and revoked_at is null', [owner.id, viewer.id])).rows[0].n === 1);
    await resolvedCheck('approved viewer', viewer, owner.v2, 'full', 'full', 'full');
    if (postActivation) {
      await originalCheck('Approved legacy viewer', viewer, owner.legacy.original);
      check('Already handled approval cannot be replayed', (await rpc(owner, 'respond_profile_photo_access', { request_id_value: requested.id, approve: true }, [400])).data?.code === 'P0001');
      await db.query("update public.photo_access_grants set expires_at=now()-interval '1 second' where owner_id=$1 and viewer_id=$2 and revoked_at is null", [owner.id, viewer.id]);
      check('Expired grant cannot sign legacy original', denied(await sign(viewer, owner.legacy.original)));
      await resolvedCheck('expired viewer', viewer, owner.v2, 'full', 'blur', 'blur', true);
      await db.query('update public.photo_access_grants set expires_at=null where owner_id=$1 and viewer_id=$2 and revoked_at is null', [owner.id, viewer.id]);
    }
    await rpc(owner, 'revoke_profile_photo_access', { viewer_user_id: viewer.id });
    check('Revocation independently stored', (await observer.query('select count(*)::int as n from public.photo_access_grants where owner_id=$1 and viewer_id=$2 and revoked_at is null', [owner.id, viewer.id])).rows[0].n === 0);
    await resolvedCheck('revoked viewer', viewer, owner.v2, 'full', 'blur', 'blur', true);
    if (postActivation) {
      check('Revoked grant cannot sign legacy original', denied(await sign(viewer, owner.legacy.original)));
      const pending = (await rpc(viewer, 'request_profile_photo_access', { owner_user_id: owner.id })).data;
      const rejected = (await rpc(owner, 'respond_profile_photo_access', { request_id_value: pending.id, approve: false })).data;
      check('Owner can reject a request without enum failure', rejected.id === pending.id && rejected.status === 'rejected');
      check('Rejection creates no active grant', (await observer.query('select count(*)::int as n from public.photo_access_grants where owner_id=$1 and viewer_id=$2 and revoked_at is null', [owner.id, viewer.id])).rows[0].n === 0);
      check('Rejected viewer cannot sign legacy original', denied(await sign(viewer, owner.legacy.original)));
    }
    await db.query("update public.profile_photo_privacy_settings set visibility_mode='blur_until_match' where user_id=$1", [owner.id]);
    await resolvedCheck('unmatched viewer', viewer, owner.v2, 'full', 'blur', 'blur');
    if (postActivation) {
      const matchId = (await db.query('insert into public.matches(user_a_id,user_b_id) values($1,$2) returning id', [owner.id, viewer.id])).rows[0].id;
      await resolvedCheck('matched viewer', viewer, owner.v2, 'full', 'full', 'full');
      await originalCheck('Matched legacy viewer', viewer, owner.legacy.original);
      await db.query('update public.matches set unmatched_at=now() where id=$1', [matchId]);
      check('Unmatch prevents new legacy signing', denied(await sign(viewer, owner.legacy.original)));
      await resolvedCheck('unmatched again', viewer, owner.v2, 'full', 'blur', 'blur');
    }

    phase = 'block-hide-moderation';
    await db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)', [viewer.id, owner.id]);
    await expectNone('Block prevents new profile media signing', viewer, [owner.v2.photoId, owner.legacy.photoId]);
    check('Block prevents direct legacy signing', denied(await sign(viewer, owner.legacy.original)));
    await db.query('delete from public.blocks where blocker_id=$1 and blocked_id=$2', [viewer.id, owner.id]);
    if (postActivation) {
      await db.query("update public.profile_photo_privacy_settings set visibility_mode='blur_until_approved' where user_id=$1", [owner.id]);
      const pending = (await rpc(viewer, 'request_profile_photo_access', { owner_user_id: owner.id })).data;
      await db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)', [owner.id, viewer.id]);
      check('Owner block prevents approving a pending request', (await rpc(owner, 'respond_profile_photo_access', { request_id_value: pending.id, approve: true }, [400])).data?.code === 'P0001');
      await expectNone('Owner block prevents new profile media signing', viewer, [owner.v2.photoId, owner.legacy.photoId]);
      check('Owner block prevents legacy original signing', denied(await sign(viewer, owner.legacy.original)));
      await db.query('delete from public.blocks where blocker_id=$1 and blocked_id=$2', [owner.id, viewer.id]);
    }
    await db.query("update public.profiles set profile_visibility='none' where user_id=$1", [owner.id]);
    await expectNone('Hidden profile prevents viewer signing', viewer, [owner.v2.photoId]);
    if (postActivation) check('Hidden profile prevents direct legacy signing', denied(await sign(viewer, owner.legacy.original)));
    await resolvedCheck('hidden owner retains access', owner, owner.v2, 'card', 'full', 'card');
    await db.query("update public.profiles set profile_visibility='everyone' where user_id=$1", [owner.id]);
    for (const status of ['pending', 'rejected']) {
      await db.query('update public.media_assets set status=$2 where id=$1 and owner_id=$3', [owner.v2.asset, status, owner.id]);
      await expectNone(`${status} asset not signed for viewer`, viewer, [owner.v2.photoId]);
    }
    await db.query("update public.media_assets set status='approved' where id=$1 and owner_id=$2", [owner.v2.asset, owner.id]);
    await db.query('update public.media_assets set deleted_at=now() where id=$1 and owner_id=$2', [owner.v2.asset, owner.id]);
    await expectNone('Soft-deleted asset is not resolved even to owner', owner, [owner.v2.photoId]);
    await db.query('update public.media_assets set deleted_at=null where id=$1 and owner_id=$2', [owner.v2.asset, owner.id]);
    if (postActivation) {
      await db.query("update public.profile_photo_privacy_settings set visibility_mode='visible' where user_id=$1", [owner.id]);
      for (const table of ['media_assets', 'profile_photos']) {
        const id = table === 'media_assets' ? owner.legacy.asset : owner.legacy.photoId;
        for (const status of ['pending', 'rejected']) {
          await db.query(`update public.${table} set status=$2 where id=$1`, [id, status]);
          check(`${table} ${status}: legacy original cannot be signed`, denied(await sign(viewer, owner.legacy.original)));
          await expectNone(`${table} ${status}: legacy photo cannot be resolved`, viewer, [owner.legacy.photoId]);
        }
        await db.query(`update public.${table} set status='approved',deleted_at=now() where id=$1`, [id]);
        check(`${table} deleted: legacy original cannot be signed`, denied(await sign(viewer, owner.legacy.original)));
        await expectNone(`${table} deleted: legacy photo cannot be resolved`, viewer, [owner.legacy.photoId]);
        await db.query(`update public.${table} set deleted_at=null where id=$1`, [id]);
      }
      await originalCheck('Restored approved legacy compatibility', viewer, owner.legacy.original);
    }
    check('Control account file still owner-readable', (await request(`/storage/v1/object/authenticated/profile-photos/${viewer.control}`, { token: viewer.token })).bytes.equals(PNG));
  } catch (error) {
    report.failure = { phase, message: error.message }; process.exitCode = 1;
  } finally {
    for (const fixture of fixtures) {
      try {
        const rows = (await observer.query(`select a.id,a.email,a.raw_user_meta_data->>'purpose' as purpose,a.raw_user_meta_data->>'run_id' as run_id,p.role
          from auth.users a left join public.profiles p on p.user_id=a.id where a.email=$1`, [fixture.email])).rows;
        assert.ok(rows.length <= 1);
        if (rows.length) {
          validateFixture(rows[0], fixture, runId); fixture.id = rows[0].id; fixture.cleanupValidated = true;
          if (fixture.paths.length) await request('/storage/v1/object/profile-photos', { method: 'DELETE', token: service, body: { prefixes: fixture.paths }, expected: [200] });
          await request(`/auth/v1/admin/users/${fixture.id}`, { method: 'DELETE', token: service, expected: [200, 204] });
        }
        if (!fixture.id) { cleanup.push({ label: fixture.label, status: 'NOT_CREATED' }); continue; }
        const residue = (await observer.query(`select
          (select count(*)::int from auth.users where id=$1) as auth,
          (select count(*)::int from auth.sessions where user_id=$1) as sessions,
          (select count(*)::int from public.profiles where user_id=$1) as profiles,
          (select count(*)::int from public.media_assets where owner_id=$1) as assets,
          (select count(*)::int from public.profile_photos where user_id=$1) as photos,
          (select count(*)::int from public.media_variants where media_asset_id=any($3::uuid[])) as variants,
          (select count(*)::int from public.profile_photo_privacy_settings where user_id=$1) as privacy,
          (select count(*)::int from public.photo_access_requests where owner_id=$1 or requester_id=$1) as requests,
          (select count(*)::int from public.photo_access_grants where owner_id=$1 or viewer_id=$1) as grants,
          (select count(*)::int from public.matches where user_a_id=$1 or user_b_id=$1) as matches,
          (select count(*)::int from public.blocks where blocker_id=$1 or blocked_id=$1) as blocks,
          (select count(*)::int from storage.objects where bucket_id='profile-photos' and name=any($2::text[])) as files`,
        [fixture.id, fixture.paths, fixture.assets])).rows[0];
        assert.ok(Object.values(residue).every((value) => value === 0), 'Fixture residue remains');
        cleanup.push({ label: fixture.label, id: fixture.id, status: 'PASS', residue });
      } catch (error) { cleanup.push({ label: fixture.label, status: 'FAIL', message: error.message }); process.exitCode = 1; }
      save();
    }
    if (before) {
      try {
        const after = await snapshot(observer);
        report.afterFingerprint = hash(JSON.stringify(after));
        check('Policies, functions, buckets, flags and migration history unchanged', report.afterFingerprint === report.preflight.fingerprint);
        if (helperFingerprint) check('Activated Storage helper and permissions unchanged', hash(JSON.stringify(await readHelper())) === helperFingerprint);
      } catch (error) { report.afterFailure = error.message; process.exitCode = 1; }
    }
    await db.end(); await observer.end();
    report.status = report.failure || report.afterFailure || checks.some((item) => item.status === 'FAIL') || cleanup.some((item) => item.status === 'FAIL') ? 'FAIL' : 'PASS';
    report.finishedAt = new Date().toISOString(); save();
    if (report.status === 'FAIL') process.exitCode = 1;
    console.log(JSON.stringify({ ...report, evidence: path.relative(process.cwd(), path.join(directory, 'results.json')) }, null, 2));
  }
}

module.exports = { PURPOSE, validateRun, validateFixture, validatePath, validateRequest, validateSignedUrl, snapshot };
if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
