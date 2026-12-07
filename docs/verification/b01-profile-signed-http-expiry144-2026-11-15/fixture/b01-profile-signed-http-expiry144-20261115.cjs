const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Entry } = require('@napi-rs/keyring');
const control = require('./b01-profile-sign144-20261112.cjs');
const { STAGING_REF } = require('../scripts/supabase-stage-chat-package.cjs');
const q = control.q;
const { createClient } = require(require.resolve('@supabase/supabase-js', { paths: [path.join(q.root, 'rork-2026-main/expo')] }));
const out = path.join(q.root, 'docs/verification/b01-profile-signed-http-expiry144-2026-11-15');
const origin = 'https://' + STAGING_REF + '.supabase.co';
const read = file => JSON.parse(fs.readFileSync(path.join(q.root, file), 'utf8'));
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
function save(name, value) {
  assert.match(name, /^[a-z0-9-]+$/);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
}

async function main() {
  assert.equal(STAGING_REF, 'jajzwkfwuoxkvisvznet');
  assert.notEqual(process.env.NODE_TLS_REJECT_UNAUTHORIZED, '0');
  const existingStorageProof = read('docs/verification/b01-profile-storage-denial144-2026-11-15/completion.json');
  assert(existingStorageProof.accepted);
  const removal = read('docs/verification/b01-profile-photo-save134-2026-11-09/removal-readback.json');
  const photo = removal.added.photos[0];
  assert(photo.storage_path.startsWith(q.x.stage.member + '/'));
  assert.equal(removal.added.photos.length, 1);
  const before = await control.controls();
  assert.equal(before.first.version, 144);
  assert.equal(before.profile.profiles[0].role, 'member');
  const matchingPhoto = before.media.photos.find(row => row.id === photo.id);
  const object = before.media.objects.find(row => row.name === photo.storage_path);
  assert(matchingPhoto && matchingPhoto.deleted_at === photo.deleted_at && object);
  assert.equal(object.metadata.mimetype, 'image/jpeg');
  const originalDeadline = removal.added.queue[0].not_before;
  assert(new Date(originalDeadline).getTime() > Date.now());
  let serviceKey = new Entry('kurdlove-supabase-service-role', STAGING_REF).getPassword();
  assert(serviceKey && serviceKey.split('.').length === 3, 'Existing protected staging signing access is unavailable');
  const keyClaims = JSON.parse(Buffer.from(serviceKey.split('.')[1], 'base64url').toString('utf8'));
  assert.equal(keyClaims.ref, STAGING_REF); assert.equal(keyClaims.role, 'service_role');
  const client = createClient(origin, serviceKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  serviceKey = null;
  save('baseline', { at: new Date().toISOString(), taskId: 'B01', package: 1, ...before,
    scope: 'One natural 300-second HTTP signed-media expiry observation for the already removed neutral fixture. Existing service signing access stays in process memory only; no auth/session or privacy authorization acceptance is inferred from service signing.',
    basis: 'The preceding live role-scoped Storage proof permits the ordinary owner retention access to this exact existing neutral object. Owner identity and object metadata are checked before signing.',
    signedUrlOrTokenPersisted: false, payloadPersisted: false, clockChanged: false,
    noNewPhotoOrExport: true, noNativeInteraction: true, noAutomaticRetry: true });
  let phase = 'issue-initial-link';
  let failure;
  try {
    async function sign() {
      const { data, error } = await client.storage.from('profile-photos').createSignedUrl(photo.storage_path, 300);
      if (error || !data?.signedUrl) throw Error('Scoped storage signing did not succeed');
      const url = new URL(data.signedUrl);
      assert.equal(url.origin, origin);
      assert.equal(decodeURIComponent(url.pathname), '/storage/v1/object/sign/profile-photos/' + photo.storage_path);
      const token = url.searchParams.get('token'); assert(token && token.split('.').length === 3);
      const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
      assert.equal(claims.exp - claims.iat, 300);
      assert(Math.abs(claims.iat * 1000 - Date.now()) < 30000);
      return { url: url.href, metadata: { urlSha256: hash(url.href), pathSha256: hash(url.pathname),
        issuedAt: new Date(claims.iat * 1000).toISOString(), expiresAt: new Date(claims.exp * 1000).toISOString(), ttlSeconds: 300 } };
    }
    async function inspect(url) {
      const response = await fetch(url, { method: 'GET', redirect: 'error', cache: 'no-store',
        headers: { Range: 'bytes=0-31', 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
        signal: AbortSignal.timeout(20000) });
      const meta = { at: new Date().toISOString(), status: response.status,
        contentType: response.headers.get('content-type'), contentLength: response.headers.get('content-length'),
        contentRange: response.headers.get('content-range'), cacheControl: response.headers.get('cache-control'),
        cacheStatus: response.headers.get('cf-cache-status'), age: response.headers.get('age'),
        serverDate: response.headers.get('date') };
      const reader = response.body?.getReader();
      const first = reader ? await reader.read() : { done: true };
      if (reader) await reader.cancel();
      const bytes = first.value ? Buffer.from(first.value) : Buffer.alloc(0);
      assert(bytes.length <= 1024 * 1024, 'Unexpected response chunk size');
      if (response.ok) {
        assert(meta.contentType && meta.contentType.includes('image/jpeg'));
        assert(bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff);
        meta.imageHeaderVerified = true;
        meta.first32BytesSha256 = hash(bytes.subarray(0, 32));
        meta.bytesReceivedInMemory = bytes.length;
      } else {
        const text = bytes.subarray(0, 2048).toString('utf8');
        meta.imagePayloadReturned = meta.contentType?.includes('image/') || false;
        meta.errorMentionsExpiryOrJwt = /expired|expiry|expiration|\bexp\b|\bjwt\b|token/i.test(text);
        meta.errorBodySha256 = hash(bytes);
      }
      bytes.fill(0);
      return meta;
    }
    const initial = await sign();
    save('initial-link-metadata', { at: new Date().toISOString(), ...initial.metadata, rawUrlOrTokenStored: false });
    phase = 'valid-link-http-read';
    const positive = await inspect(initial.url);
    assert([200,206].includes(positive.status));
    save('valid-http-observation', positive);
    phase = 'natural-expiry-wait';
    const waitUntil = Date.parse(initial.metadata.expiresAt) + 3500;
    assert(waitUntil - Date.now() > 0 && waitUntil - Date.now() < 335000);
    console.log(JSON.stringify({ phase, expiresAt: initial.metadata.expiresAt, waitSeconds: Math.ceil((waitUntil - Date.now()) / 1000) }));
    while (Date.now() < waitUntil) await new Promise(resolve => setTimeout(resolve, Math.min(1000, waitUntil - Date.now())));
    phase = 'expired-link-http-read';
    const expired = await inspect(initial.url);
    save('expired-http-observation', { ...expired, sameExactSignedUrl: true, clockUnchanged: true });
    phase = 'fresh-link-positive-control';
    const fresh = await sign(); assert.notEqual(fresh.metadata.urlSha256, initial.metadata.urlSha256);
    const renewed = await inspect(fresh.url);
    assert([200,206].includes(renewed.status));
    assert.equal(renewed.first32BytesSha256, positive.first32BytesSha256);
    save('fresh-http-observation', { ...renewed, link: fresh.metadata, sameObjectVerified: true });
    const accepted = [400,401,403,404,410].includes(expired.status)
      && !expired.imagePayloadReturned && expired.errorMentionsExpiryOrJwt;
    save('http-result', { at: new Date().toISOString(), accepted,
      status: accepted ? 'PASS_NATURAL_PROFILE_SIGNED_URL_HTTP_EXPIRY' : 'NOT_ACCEPTED_PROFILE_SIGNED_URL_HTTP_EXPIRY',
      initialStatus: positive.status, expiredStatus: expired.status, freshStatus: renewed.status,
      sameExactExpiredUrlUsed: true, sameObjectFreshUrlSucceeded: true,
      tokenExpiredNaturally: true, noClockOrServerPolicyChange: true,
      nativeCacheOrIssuerAuthorizationAccepted: false });
  } catch (error) {
    failure = true;
    save('attempt-disposition', { at: new Date().toISOString(), phase, accepted: false,
      message: /https?:|eyJ/.test(error.message) ? 'Scoped HTTP observation failed; URL/key details withheld' : error.message,
      noAutomaticRetry: true });
  }
  const after = await control.controls();
  for (const key of Object.keys(after).filter(key => key !== 'network')) assert.deepEqual(after[key], before[key], key);
  for (const key of ['wifi','mobileData','airplane']) assert.equal(after.network[key], before.network[key], key);
  save('postflight', { at: new Date().toISOString(), all119TablesUnchanged: true,
    appIdentitySessionProfileMediaSettingsAndScopeUnchanged: true, sourceControlsUnchanged: 517,
    newExportCreated: false, newPhotoCreated: false, noSigningCredentialWritten: true,
    payloadOrSignedUrlsPersisted: false, noNativeInteraction: true, originalRetentionDeadline: originalDeadline });
  const resultFile = path.join(out, 'http-result.json');
  const result = fs.existsSync(resultFile) ? JSON.parse(fs.readFileSync(resultFile)) : { accepted: false, status: 'NOT_ACCEPTED_HTTP_EXPIRY_SETUP' };
  save('completion', { at: new Date().toISOString(), taskId: 'B01', package: 1, ...result,
    closesOnly: result.accepted ? 'A 300-second signed link to the existing neutral profile object is usable before expiry, rejected by the HTTP server after natural expiry, and a fresh link to the same object works. No bearer credential accompanies the image GETs.' : null,
    evidence: ['baseline.json', resultFile && fs.existsSync(resultFile) ? 'http-result.json' : 'attempt-disposition.json', 'postflight.json'],
    limitations: ['Not a native image-refresh/cache test.', 'Service-issued fixture link, not member authentication or authorization acceptance.',
      'Not a browser/CDN full-image cache lifetime, pre-expiry revocation or physical deletion test.'],
    fullPackage1Accepted: false, package2Started: false });
  const fixture = path.join(out, 'fixture'); fs.mkdirSync(fixture);
  fs.copyFileSync(__filename,path.join(fixture,path.basename(__filename)),fs.constants.COPYFILE_EXCL);
  const files=fs.readdirSync(out).filter(name=>name.endsWith('.json')).map(name=>({file:name,sha256:hash(fs.readFileSync(path.join(out,name)))}));
  files.push({file:'fixture/'+path.basename(__filename),sha256:hash(fs.readFileSync(__filename))});
  save('manifest',{at:new Date().toISOString(),taskId:'B01',files});
  console.log(JSON.stringify({status:result.status,accepted:result.accepted,all119TablesUnchanged:true}));
  if (failure) process.exitCode=1;
}

main().catch(error=>{console.error(/https?:|eyJ/.test(error.message)?'Scoped HTTP test failed; sensitive details withheld':error.message);process.exitCode=1;});
