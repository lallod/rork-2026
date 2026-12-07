const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { harness, key: registrationKey, project, value: registrationValue } = require('./registration-draft-safety-check.cjs');
const { fixture, key: onboardingKey, envelope, P, Q } = require('./onboarding-draft-cleanup-check.cjs');
const results = [];
const onboardingValue = () => ({ activeStep: 1, updatedAt: '2026-10-03T12:00:00Z', fields: { bio: 'PRIVATE-INTRODUCTION', religion: 'PRIVATE-CHOICE' } });
const regEnvelope = () => JSON.stringify({ version: 2, project, revision: 3, draft: registrationValue() });
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function make(kind, os) {
  if (kind === 'registration') {
    const h = harness({ platform: os });
    return { ...h, key: registrationKey(project), plaintext: regEnvelope, value: registrationValue,
      review: () => h.review(() => true), restart: () => harness({ platform: os, records: h.records, secrets: h.protection.secrets }).create(),
      hookStorage: fn => { const original = h.storage.setItem; h.storage.setItem = (key, raw) => fn(key, raw, original); return () => { h.storage.setItem = original; }; },
    };
  }
  const f = fixture(os);
  return { ...f, key: onboardingKey(), plaintext: envelope, value: onboardingValue,
    create: () => f.api.createOnboardingDraftSession(f.account()), review: () => f.api.reviewOnboardingDraft(f.account()),
    restart: () => f.runtime().createOnboardingDraftSession(f.account()),
    hookStorage: fn => { f.state.hook = async (type, key) => { if (type === 'write') await fn(key); }; return () => { f.state.hook = async () => {}; }; },
  };
}
async function main() {
  for (const kind of ['registration', 'onboarding']) for (const os of ['ios', 'android']) {
    const title = name => `${kind}/${os}: ${name}`;
    await test(title('new draft is encrypted, restores after JS restart, and retires without resurrection'), async () => {
      const f = make(kind, os), s = f.create(), stale = f.create(); await s.load(); await stale.load();
      await s.save(f.value()); const raw = f.records.get(f.key);
      assert.equal(JSON.parse(raw).format, 'kurdlove.private-draft');
      assert.doesNotMatch(raw, /PRIVATE|fixture@example|birthDate|religion|acceptedLegal/);
      assert.equal(f.records.size, 1); assert.equal(f.protection.secrets.size, 1);
      assert.deepEqual(JSON.parse(JSON.stringify((await f.restart().load()).draft)), f.value());
      await s.retire(); assert.equal((await f.restart().load()).draft, null);
      await assert.rejects(stale.save(f.value())); assert.equal((await f.readRecord(f.key)).draft, null);
    });
    await test(title('validated legacy migration preserves exact revision, reset ID and Unicode'), async () => {
      const f = make(kind, os), old = JSON.parse(f.plaintext()); old.resetId = crypto.randomUUID();
      if (kind === 'registration') old.draft.displayName = '\u0626\u0627\u0632\u0627\u062f \ud83d\udc9a';
      else old.draft.fields.bio = '\u0626\u0627\u0632\u0627\u062f \ud83d\udc9a';
      const before = JSON.stringify(old); f.records.set(f.key, before);
      await f.create().load(); assert.notEqual(f.records.get(f.key), before);
      assert.deepEqual(await f.readRecord(f.key), old);
      const encrypted = f.records.get(f.key); await f.restart().load(); assert.equal(f.records.get(f.key), encrypted);
    });
    await test(title('review remains read-only and never creates a key'), async () => {
      const f = make(kind, os); f.records.set(f.key, f.plaintext()); const before = [...f.records];
      await f.review(); assert.deepEqual([...f.records], before); assert.equal(f.protection.secrets.size, 0);
    });
    for (const point of ['available', 'key-read', 'generate', 'key-write', 'encrypt', 'decrypt']) {
      await test(title(`migration interrupted at ${point} preserves original and can retry`), async () => {
        const f = make(kind, os), original = f.plaintext(); f.records.set(f.key, original);
        f.protection.state.hook = async name => { if (name === point) throw Error('PRIVATE NATIVE ERROR'); };
        await assert.rejects(f.create().load(), error => !error.message.includes('PRIVATE'));
        assert.equal(f.records.get(f.key), original);
        f.protection.state.hook = async () => {}; await f.restart().load();
        assert.deepEqual(await f.readRecord(f.key), JSON.parse(original));
      });
    }
    await test(title('unavailable secure storage never writes plaintext'), async () => {
      const f = make(kind, os); f.protection.state.available = false; const s = f.create(); await s.load();
      await assert.rejects(s.save(f.value())); assert.equal(f.records.size, 0); assert.equal(f.protection.secrets.size, 0);
    });
    await test(title('lost key acknowledgement is accepted only after exact readback'), async () => {
      const f = make(kind, os); f.records.set(f.key, f.plaintext());
      f.protection.state.hook = async name => { if (name === 'key-written') throw Error('lost ack'); };
      await f.create().load(); assert.equal(JSON.parse(f.records.get(f.key)).format, 'kurdlove.private-draft');
      assert.deepEqual(await f.readRecord(f.key), JSON.parse(f.plaintext()));
    });
    await test(title('low storage preserves plaintext and retry uses the existing key'), async () => {
      const f = make(kind, os); const original = f.plaintext(); f.records.set(f.key, original);
      const reset = f.hookStorage(async () => { throw Error('Quota'); });
      await assert.rejects(f.create().load()); assert.equal(f.records.get(f.key), original);
      assert.equal(f.protection.secrets.size, 1);
      const keyBefore = [...f.protection.secrets]; reset(); await f.restart().load();
      assert.deepEqual([...f.protection.secrets], keyBefore); assert.deepEqual(await f.readRecord(f.key), JSON.parse(original));
    });
    await test(title('key loss or replacement preserves ciphertext and blocks repair/write'), async () => {
      const f = make(kind, os); const s = f.create(); await s.load(); await s.save(f.value());
      const raw = f.records.get(f.key), [name, secret] = [...f.protection.secrets][0];
      for (const bad of [null, 'bad-key', crypto.randomBytes(32).toString('hex')]) {
        if (bad === null) f.protection.secrets.delete(name); else f.protection.secrets.set(name, bad);
        const blocked = f.restart(); await assert.rejects(blocked.load()); await assert.rejects(blocked.save(f.value()));
        await assert.rejects(blocked.retire()); await assert.rejects(f.review()); assert.equal(f.records.get(f.key), raw);
      }
      f.protection.secrets.set(name, secret); assert.deepEqual(JSON.parse(JSON.stringify((await f.restart().load()).draft)), f.value());
    });
    for (const mutation of ['version', 'format', 'combined', 'extra', 'oversized', 'truncated']) {
      await test(title(`corrupt or unsupported ${mutation} cannot be cleared as damaged plaintext`), async () => {
        const f = make(kind, os); const s = f.create(); await s.load(); await s.save(f.value());
        const data = JSON.parse(f.records.get(f.key));
        if (mutation === 'version') data.version = 2;
        if (mutation === 'format') data.format = 'unknown';
        if (mutation === 'extra') data.extra = true;
        if (mutation === 'oversized') data.combined = 'x'.repeat(270000);
        if (mutation === 'combined') data.combined = (data.combined[0] === 'A' ? 'B' : 'A') + data.combined.slice(1);
        const encoded = JSON.stringify(data), changed = mutation === 'truncated' ? encoded.slice(0, -12) : encoded;
        f.records.set(f.key, changed);
        await assert.rejects(f.restart().load()); await assert.rejects(f.review()); assert.equal(f.records.get(f.key), changed);
      });
    }
    await test(title('a change during encryption is not overwritten'), async () => {
      const f = make(kind, os); const s = f.create(); await s.load();
      f.protection.state.hook = async name => { if (name === 'encrypt') f.records.set(f.key, 'newer unrecognized data'); };
      await assert.rejects(s.save(f.value()), /another window/); assert.equal(f.records.get(f.key), 'newer unrecognized data');
    });
    await test(title('foreign legacy identity and unknown old global keys remain untouched'), async () => {
      const f = make(kind, os); const wrong = JSON.parse(f.plaintext()); wrong.project = Q;
      const raw = JSON.stringify(wrong); f.records.set(f.key, raw); f.records.set('kurdlove.authRegistrationDraft', 'UNPROVEN');
      await assert.rejects(f.create().load()); await assert.rejects(f.review());
      assert.equal(f.records.get(f.key), raw); assert.equal(f.protection.secrets.size, 0);
    });
  }
  await test('authenticated address rejects transplantation even if the same key is copied', async () => {
    const f = make('registration', 'ios'), s = f.create(); await s.load(); await s.save(f.value());
    const other = registrationKey(Q), raw = f.records.get(f.key);
    const otherKey = 'kurdlove.private-draft.v1.' + crypto.createHash('sha256').update(other).digest('hex');
    f.protection.secrets.set(otherKey, [...f.protection.secrets.values()][0]);
    await assert.rejects(f.protection.api.readDraftRecord(other, raw, 8192));
  });
  await test('large Sorani profile stays out of SecureStore and round-trips exactly', async () => {
    const f = make('onboarding', 'ios'), s = f.create(); await s.load();
    const value = onboardingValue(); value.fields.occupation = '\u0626'.repeat(2048); value.fields.aboutMe = '\u06a9'.repeat(800);
    await s.save(value); assert.deepEqual(JSON.parse(JSON.stringify((await f.restart().load()).draft)), value);
    assert.equal([...f.protection.secrets.values()][0].length, 64);
  });
  await test('account expires during encryption: no late onboarding write', async () => {
    const f = fixture('ios'); let current = true;
    const s = f.api.createOnboardingDraftSession(f.account({ isCurrent: () => current })); await s.load();
    f.protection.state.hook = async name => { if (name === 'encrypt') current = false; };
    await assert.rejects(s.save(onboardingValue()), /expired/); assert.equal(f.records.size, 0);
  });
  for (const os of ['ios', 'android']) await test(`${os}: deletion overtaking migration cannot leave a late draft`, async () => {
    const f = fixture(os); f.records.set(onboardingKey(), envelope());
    let release, entered; const gate = new Promise(done => { release = done; }); const started = new Promise(done => { entered = done; });
    f.state.hook = async (type, key) => { if (type === 'write' && key === onboardingKey()) { entered(); await gate; } };
    const loading = assert.rejects(f.api.createOnboardingDraftSession(f.account()).load()); await started;
    await f.runtime().captureOnboardingDraftDeletion('fixture-owner')();
    release(); await loading;
    assert.equal(f.records.has(onboardingKey()), false, 'migration recreated deleted payload');
    assert.equal(await f.runtime().retryOnboardingDraftDeletions(), true);
  });
  for (const kind of ['registration', 'onboarding']) await test(`${kind}: post-commit acknowledgement loss restores the encrypted record`, async () => {
    const f = make(kind, 'ios'); f.records.set(f.key, f.plaintext());
    if (kind === 'registration') f.hookStorage(async (key, raw, original) => { await original(key, raw); throw Error('lost ack'); });
    else f.state.hook = async type => { if (type === 'written') throw Error('lost ack'); };
    await f.create().load(); assert.equal(JSON.parse(f.records.get(f.key)).format, 'kurdlove.private-draft');
    assert.deepEqual(await f.readRecord(f.key), JSON.parse(f.plaintext()));
  });
  await test('native cleanup timeout during encryption cannot later replace the draft', async () => {
    const timers = [], h = harness({ platform: 'ios', timers }); const s = h.create(); await s.load(); await s.save(registrationValue());
    const original = h.records.get(registrationKey(project));
    let release, entered; const gate = new Promise(done => { release = done; }); const started = new Promise(done => { entered = done; });
    h.protection.state.hook = async name => { if (name === 'encrypt') { entered(); await gate; } };
    const retired = assert.rejects(s.retire(), /timed out/); await started; timers[0](); await retired;
    release(); await new Promise(done => setImmediate(done)); await new Promise(done => setImmediate(done));
    assert.equal(h.records.get(registrationKey(project)), original);
  });
  await test('persisted ciphertext survives a post-commit key read error and process restart', async () => {
    const h = harness({ platform: 'ios' }); h.records.set(registrationKey(project), regEnvelope());
    const original = h.storage.setItem;
    h.storage.setItem = async (key, raw) => { await original(key, raw); h.protection.state.hook = async name => { if (name === 'key-read') throw Error('locked'); }; };
    await assert.rejects(h.create().load()); const saved = h.records.get(registrationKey(project));
    assert.equal(JSON.parse(saved).format, 'kurdlove.private-draft');
    const restarted = harness({ platform: 'ios', records: h.records, secrets: h.protection.secrets });
    assert.deepEqual(JSON.parse(JSON.stringify((await restarted.create().load()).draft)), registrationValue());
    assert.equal(h.records.get(registrationKey(project)), saved);
  });
  await test('silent failed key persistence preserves the original draft', async () => {
    const f = make('registration', 'ios'); f.records.set(f.key, f.plaintext());
    f.protection.state.hook = async (name, key) => { if (name === 'key-written') f.protection.secrets.delete(key); };
    await assert.rejects(f.create().load()); assert.equal(f.records.get(f.key), f.plaintext());
  });
  await test('silent failed ciphertext persistence cannot report migrated success', async () => {
    const f = make('registration', 'ios'); f.records.set(f.key, f.plaintext()); f.hookStorage(async () => {});
    await assert.rejects(f.create().load()); assert.equal(f.records.get(f.key), f.plaintext());
  });
  await test('web keeps its existing bytes and never requests secure storage', async () => {
    const h = harness({ platform: 'web' }); h.protection.state.hook = async () => { throw Error('native storage on web'); };
    const s = h.create(); await s.load(); await s.save(registrationValue());
    assert.deepEqual(JSON.parse(h.records.get(registrationKey(project))).draft, registrationValue());
    await s.retire(); assert.equal(h.protection.state.calls.length, 0);
  });
  const output = { date: new Date().toISOString(), scope: 'B05 registration/onboarding local adapter; not native OS acceptance',
    total: results.length, passed: results.filter(row => row.status === 'PASS').length, results };
  if (process.argv.includes('--save-evidence')) {
    const folder = path.resolve('docs/verification/b05-drafts-2026-10-03'); fs.mkdirSync(folder, { recursive: true });
    const sources = ['rork-2026-main/expo/lib/onboarding/draftEncryption.ts', 'rork-2026-main/expo/lib/onboarding/registrationDraft.ts',
      'rork-2026-main/expo/lib/onboarding/onboardingDraft.ts', 'scripts/draft-encryption-check.cjs', 'scripts/lib/draft-encryption-fixture.cjs'];
    output.sources = sources.map(file => ({ file, sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') }));
    fs.writeFileSync(path.join(folder, 'results.json'), JSON.stringify(output, null, 2) + '\n');
  }
  console.log(JSON.stringify(output, null, 2)); if (output.passed !== output.total) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
