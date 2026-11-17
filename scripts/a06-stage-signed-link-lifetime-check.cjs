const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { PURPOSE, validateRun, validateFixture, validateRequest, validateSignedUrl, snapshot } = require('./a06-stage-private-media-check.cjs');
const current = require('./a06-activate-stage-ai-blocked-content.cjs');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ORIGIN = `https://${STAGING_REF}.supabase.co`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');

async function main() {
  const args = process.argv.slice(2);
  const cachedStorage = args.at(-1) === '--cached-storage';
  validateRun(process.env, cachedStorage ? args.slice(0, -1) : args);
  assert.deepEqual(args, ['--disposable-fixtures', '--confirm-cleanup', ...(cachedStorage ? ['--cached-storage'] : [])]);
  const { Entry } = require('@napi-rs/keyring');
  const { Client } = require('pg');
  const credential = (key) => { const value = new Entry(key, STAGING_REF).getPassword(); assert.ok(value); return value; };
  const options = { ...packageConnectionOptions(process.env), password: credential('kurdlove-supabase') };
  const db = new Client({ ...options, options: '-c default_transaction_read_only=off' });
  const observer = new Client(options);
  const anon = credential('kurdlove-supabase-anon'), service = credential('kurdlove-supabase-service-role');
  const runId = crypto.randomUUID(), fixtures = [], checks = [], cleanup = [];
  const directory = path.join(process.cwd(), 'tmp/a06-signed-link-lifetime', runId);
  fs.mkdirSync(directory, { recursive: true });
  const report = { task: 'A06', runId, projectRef: STAGING_REF, startedAt: new Date().toISOString(), checks, cleanup,
    mode: cachedStorage ? 'cached-storage-lifetime' : 'signed-link-lifetime', probeSourceSha256: hash(fs.readFileSync(__filename)),
    limits: ['Profile photo HTTP/Storage/RPC contracts, not native UI or physical-device acceptance.',
      'Disabled rollout flags remain disabled. Blur states are fixture-only SQL setup, not successful feature activation.',
      'Signed URLs are temporary bearer links; revocation blocks new signing, not already-issued URLs before expiry.',
      'Origin expiry is not proof of CDN/browser cache eviction. Cached mode records an observation separately.',
      'No existing account, admin, production, policy, function, schedule or worker is changed.'] };
  const save = () => fs.writeFileSync(path.join(directory, 'results.json'), `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
  const check = (name, ok, detail) => { checks.push({ name, status: ok ? 'PASS' : 'FAIL', ...(detail ? { detail } : {}) }); save(); };
  const scope = { anon, service, fixtures, runId };
  const request = async (route, { method = 'GET', token = anon, body, raw, expected } = {}) => {
    validateRequest(route, { method, token, body }, scope);
    const response = await fetch(`${ORIGIN}${route}`, { method, redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: { apikey: token === service ? service : anon, Authorization: `Bearer ${token}`,
        ...(body === undefined && raw === undefined ? {} : { 'Content-Type': raw ? 'image/png' : 'application/json' }),
        ...(raw ? { 'x-upsert': 'false', 'cache-control': cachedStorage ? 'max-age=3600' : 'no-store' } : {}) },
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
  let phase = 'connect', before, coreBefore;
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
    assert.equal(before.versions.length, 191);
    coreBefore = await current.readState(observer);
    current.validateApplied(coreBefore, fs.readFileSync(current.FILE, 'utf8'));
    report.preflight.coreFingerprint = hash(JSON.stringify(coreBefore));
    assert.ok(before.flags.every((item) => item.enabled === false), 'Do not change existing rollout state');
    phase = 'fixture-creation';
    for (const label of ['owner', 'viewer']) {
      const fixture = { label, email: `a06-media-${label}-${runId}@qa.invalid`, paths: [], assets: [] }; fixtures.push(fixture);
      const password = crypto.randomBytes(32).toString('base64url') + '!a9';
      const created = await request('/auth/v1/admin/users', { method: 'POST', token: service, expected: [200, 201],
        body: { email: fixture.email, password, email_confirm: true, user_metadata: { purpose: PURPOSE, run_id: runId } } });
      fixture.id = created.data.id; assert.ok(UUID.test(fixture.id));
      const identity = (await observer.query(`select a.id,a.email,a.raw_user_meta_data->>'purpose' purpose,
        a.raw_user_meta_data->>'run_id' run_id,p.role from auth.users a left join public.profiles p on p.user_id=a.id where a.id=$1`, [fixture.id])).rows;
      assert.equal(identity.length, 1); validateFixture(identity[0], fixture, runId);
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

    const links = [];
    const remember = (label, value, object, lifetime) => {
      const url = validateSignedUrl(value.startsWith('/object/') ? `/storage/v1${value}` : value, owner, runId, object);
      const claims = JSON.parse(Buffer.from(url.searchParams.get('token').split('.')[1], 'base64url'));
      assert.equal(claims.exp - claims.iat, lifetime);
      links.push({ label, url, exp: claims.exp, object });
      check(`${label}: exact signed lifetime`, true, { seconds: lifetime });
      return links[links.length - 1];
    };
    const readBearer = async (link, fresh = false) => {
      validateSignedUrl(link.url.href, owner, runId, link.object);
      const target = new URL(link.url);
      if (fresh) target.searchParams.set('cacheNonce', crypto.randomUUID());
      const response = await fetch(target, { redirect: 'error', signal: AbortSignal.timeout(20000),
        ...(cachedStorage && !fresh ? {} : { cache: 'no-store', headers: { 'Cache-Control': 'no-cache, no-store' } }) });
      const bytes = Buffer.from(await response.arrayBuffer());
      return { status: response.status, correctBytes: bytes.equals(PNG), cacheControl: response.headers.get('cache-control'),
        cdnCache: response.headers.get('cf-cache-status'), age: response.headers.get('age') };
    };
    phase = 'grant-and-issue';
    await db.query("insert into public.profile_photo_privacy_settings(user_id,visibility_mode) values($1,'blur_until_approved') on conflict(user_id) do update set visibility_mode=excluded.visibility_mode", [owner.id]);
    const requested = (await rpc(viewer, 'request_profile_photo_access', { owner_user_id: owner.id })).data;
    assert.ok(UUID.test(requested?.id));
    const approval = (await rpc(owner, 'respond_profile_photo_access', { request_id_value: requested.id, approve: true })).data;
    check('Actual owner approval before issuing links', approval.status === 'approved');
    const edge = await resolve(viewer, [owner.v2.photoId], 'full');
    assert.equal(edge.status, 200);
    assert.equal(edge.data?.media?.[0]?.accessLevel, 'full');
    assert.equal(edge.data?.media?.[0]?.variantKind, 'full');
    check('Resolver response prevents application/proxy caching', edge.cache?.includes('private') && edge.cache.includes('no-store'));
    if (!cachedStorage) remember('V2 resolver', edge.data.media[0].url, owner.v2.variants.full, 300);
    const legacy = await sign(viewer, owner.legacy.original);
    assert.equal(legacy.status, 200);
    remember('Legacy Storage', legacy.data.signedURL, owner.legacy.original, 60);
    for (const link of links) {
      const result = await readBearer(link);
      check(`${link.label}: initial bearer download without session`, result.status === 200 && result.correctBytes, result);
      if (cachedStorage) {
        const stored = (await observer.query("select metadata->>'cacheControl' cache_control from storage.objects where bucket_id='profile-photos' and name=$1", [link.object])).rows;
        check('Legacy upload uses application cache lifetime', stored.length === 1 && stored[0].cache_control === 'max-age=3600', { stored, responseCacheControl: result.cacheControl });
      }
    }
    phase = 'revoke-issued-links';
    await rpc(owner, 'revoke_profile_photo_access', { viewer_user_id: viewer.id });
    check('Revocation independently stored', (await observer.query('select count(*)::int n from public.photo_access_grants where owner_id=$1 and viewer_id=$2 and revoked_at is null', [owner.id, viewer.id])).rows[0].n === 0);
    const revoked = await resolve(viewer, [owner.v2.photoId], 'full');
    check('Revoked viewer receives only blur, never a new full URL',
      revoked.status === 200 && revoked.data?.media?.length === 1 && revoked.data.media[0].accessLevel === 'blur'
      && revoked.data.media[0].variantKind === 'blur' && !links.some(link => link.url.href === revoked.data.media[0].url));
    check('Revocation prevents new legacy signing', denied(await sign(viewer, owner.legacy.original)));
    for (const link of links) {
      const result = await readBearer(link);
      check(`${link.label}: previously issued bearer remains valid before expiry`, result.status === 200 && result.correctBytes, result);
    }
    phase = 'block-issued-links';
    await db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)', [owner.id, viewer.id]);
    const blocked = await resolve(viewer, [owner.v2.photoId], 'full');
    check('Block prevents all new resolver URLs', blocked.status === 200 && blocked.data?.media?.length === 0);
    check('Block prevents new legacy signing', denied(await sign(viewer, owner.legacy.original)));
    for (const link of links) {
      const result = await readBearer(link);
      check(`${link.label}: block does not revoke existing bearer early`, result.status === 200 && result.correctBytes, result);
    }
    phase = 'wait-for-real-expiry';
    report.expiryWait = { startedAt: new Date().toISOString(), latestExpiry: new Date(Math.max(...links.map(link => link.exp)) * 1000).toISOString() }; save();
    console.log(JSON.stringify({ phase, runId, latestExpiry: report.expiryWait.latestExpiry }));
    for (const link of [...links].sort((a, b) => a.exp - b.exp)) {
      const remaining = link.exp * 1000 + 3000 - Date.now();
      assert.ok(remaining <= 310000, 'Unexpected lifetime; no unbounded wait');
      if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
      const result = await readBearer(link);
      if (cachedStorage) {
        report.cachedExpiryObservation = result;
        const uncached = await readBearer(link, true);
        check(`${link.label}: fresh origin request rejected after actual expiry`,
          [400, 401, 403, 404].includes(uncached.status) && !uncached.correctBytes, uncached);
        report.cachedExpiryObservation.originDenied = !uncached.correctBytes && [400, 401, 403, 404].includes(uncached.status);
      } else {
        check(`${link.label}: original unmodified URL rejected after actual expiry`,
          [400, 401, 403, 404].includes(result.status) && !result.correctBytes, result);
      }
      console.log(JSON.stringify({ phase: 'expiry-checked', label: link.label, status: result.status }));
    }
    phase = 'owner-control';
    const control = await request(`/storage/v1/object/authenticated/profile-photos/${owner.legacy.original}`, { token: owner.token });
    check('Owner still reads the same stored bytes after viewer links expire', control.status === 200 && control.bytes.equals(PNG));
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
          await db.query("delete from public.user_legal_consents where user_id=$1 and client_platform='a06_media_fixture' and evidence='{\"fixture\":true}'::jsonb", [fixture.id]);
          await request(`/auth/v1/admin/users/${fixture.id}`, { method: 'DELETE', token: service, expected: [200, 204] });
        }
        if (!fixture.id) { cleanup.push({ label: fixture.label, status: 'NOT_CREATED' }); continue; }
        const residue = (await observer.query(`select
          (select count(*)::int from public.user_legal_consents where subject_hash=encode(extensions.digest(($1::uuid)::text,'sha256'),'hex')) as consents,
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
        const coreAfter = await current.readState(observer);
        report.afterCoreFingerprint = hash(JSON.stringify(coreAfter));
        check('Independent existing data/admin/MFA/schema/flags unchanged', report.afterCoreFingerprint === report.preflight.coreFingerprint);
      } catch (error) { report.afterFailure = error.message; process.exitCode = 1; }
    }
    await db.end(); await observer.end();
    report.status = report.failure || report.afterFailure || checks.some((item) => item.status === 'FAIL') || cleanup.some((item) => item.status === 'FAIL') ? 'FAIL' : 'PASS';
    report.finishedAt = new Date().toISOString(); save();
    if (report.status === 'FAIL') process.exitCode = 1;
    console.log(JSON.stringify({ ...report, evidence: path.relative(process.cwd(), path.join(directory, 'results.json')) }, null, 2));
  }
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
