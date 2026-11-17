const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { evaluate, loadSource, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');

const app = 'rork-2026-main/expo/';
const admin = 'apps/web/app/admin/page.tsx';
const results = [];
const realTimezone = process.env.TZ;

function functionsFrom(file, names, globals = {}) {
  const text = fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const declarations = source.statements.filter(node => ts.isFunctionDeclaration(node) && names.includes(node.name?.text));
  assert.equal(declarations.length, names.length, `Missing tested functions in ${file}`);
  return evaluate(`${declarations.map(node => node.getText(source)).join('\n')}\nexport { ${names.join(',')} };`, file, { globals });
}

function frozenDate(instant) {
  return class extends Date {
    constructor(...args) { super(...(args.length ? args : [instant])); }
    static now() { return Date.parse(instant); }
  };
}

async function check(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FINDING', detail: error.message }); }
}

async function main() {
  await check('01 URL validation rejects malformed references', () => {
    const urls = loadSource(`${app}lib/validation/urls.ts`, { globals: { URL } });
    for (const value of ['https://?', 'https://#fragment', 'https://[broken', 'https://example.com/a b', 'https://example.com/\npath']) {
      assert.equal(urls.isHttpUrl(value), false, value);
    }
    assert.equal(urls.isImageReference('file:///photo.jpg invalid suffix'), false);
    for (const value of ['https://example.com/a%20b.jpg?width=20', ' HTTP://localhost:8098/image.jpg ']) assert.equal(urls.isHttpUrl(value), true);
    for (const value of ['file:///photo.jpg', 'content://media/1', 'ph://asset/1', 'assets-library://asset/1', 'blob:https://example.com/id', 'data:image/png;base64,iVBORw0KGgo=']) assert.equal(urls.isImageReference(value), true, value);
    assert.equal(urls.isHttpUrl('javascript:alert(1)'), false);
  });

  await check('02 Service maps do not invent locations from city substrings', () => {
    const maps = loadSource(`${app}lib/services/mapInfo.ts`);
    for (const location of ['East London, South Africa', 'London, Canada', 'New Berlin, Wisconsin', 'Berlin, United States', 'Oslofjord']) {
      assert.equal(maps.getServiceMapInfo(location).latitude, undefined, location);
      assert.equal(maps.getServiceMapInfo(location).query, location);
    }
    for (const location of ['Berlin', 'Berlin, Germany', 'Hewler', 'Erbil, Iraq', 'Slemani, Kurdistan Region']) assert.equal(typeof maps.getServiceMapInfo(location).latitude, 'number', location);
    assert.equal(maps.getServiceMapInfo('Online').latitude, undefined);
    assert.equal(maps.getServiceMapInfo('36.1, 44.2 My venue').latitude, 36.1);
  });

  await check('03 Membership benefits stop at the stored expiry', () => {
    const Date = frozenDate('2026-09-11T12:00:00Z');
    const limits = loadSource(`${app}lib/social/datingLimits.ts`, { globals: { Date } });
    for (const status of ['active', 'restored', 'cancelled']) {
      for (const renewsAt of ['2026-09-10T12:00:00Z', '2026-09-11T12:00:00Z', 'invalid']) {
        assert.equal(limits.hasActivePaidMembership({ plan: 'gold', status, renewsAt }), false, `${status}/${renewsAt}`);
        assert.equal(limits.getDailyDatingLimits({ plan: 'gold', status, renewsAt }).likes, 10);
      }
      assert.equal(limits.hasActivePaidMembership({ plan: 'gold', status, renewsAt: '2026-09-12T12:00:00Z' }), true);
    }
    assert.equal(limits.hasActivePaidMembership({ plan: 'premium', status: 'active' }), true);
    assert.equal(limits.hasActivePaidMembership({ plan: 'premium', status: 'cancelled' }), false);
    assert.equal(limits.hasActivePaidMembership({ plan: 'free', status: 'active' }), false);
    const server = functionsFrom(`${app}lib/api/membership.ts`, ['membershipIsServerActive'], { Date, hasActivePaidMembership: limits.hasActivePaidMembership });
    assert.equal(server.membershipIsServerActive({ plan: 'gold', status: 'active', renewsAt: '2026-09-10T12:00:00Z' }, 'gold'), false);
  });

  await check('04 Clearing an onboarding draft waits for pending saves', async () => {
      const records = new Map();
      let release;
      let started;
      const writing = new Promise(resolve => { started = resolve; });
      const gate = new Promise(resolve => { release = resolve; });
      const storage = {
        async getItem(key) { return records.get(key) ?? null; },
        async getAllKeys() { return [...records.keys()]; },
        async setItem(key, value) { started(); await gate; records.set(key, value); },
      };
      const protection = require('./lib/draft-encryption-fixture.cjs').draftEncryptionFixture(storage, 'ios');
      const drafts = loadSource(`${app}lib/onboarding/onboardingDraft.ts`, { imports: {
        './draftEncryption': protection.api,
        '@react-native-async-storage/async-storage': { default: storage }, 'react-native': { Platform: { OS: 'ios' } },
        '@/lib/messages/chatDraftProject': { getChatDraftProject: () => 'https://fixture.supabase.co', isChatDraftProject: value => value === 'https://fixture.supabase.co' },
        'expo-crypto': require('node:crypto'),
      }, globals: { setTimeout, clearTimeout } });
      const session = drafts.createOnboardingDraftSession({ userId: 'test-id', mode: 'live', isCurrent: () => true });
      await session.load();
      const save = session.save({ activeStep: 1, updatedAt: '2026-09-27T12:00:00Z', fields: { location: 'Oslo, Norway' } });
      await writing;
      const clearing = session.retire();
      await Promise.resolve();
      release();
      await Promise.all([save, clearing]);
      assert.equal(records.size, 1, 'Keep only a revision tombstone');
      assert.equal((await protection.readRecord([...records.keys()][0])).draft, null, 'Onboarding draft was resurrected');
  });

  await check('05 Event capacity rejects truncated and fractional input', () => {
    const { node, source } = variableInitializer(`${app}app/create-event.tsx`, 'capacityValue');
    const helper = fs.existsSync(path.resolve(__dirname, '..', app, 'lib/events/capacity.ts')) ? loadSource(`${app}lib/events/capacity.ts`) : {};
    const parse = capacity => evaluate(`export const value = ${node.getText(source)};`, 'capacity.ts', { globals: { capacity, ...helper } }).value;
    for (const value of ['1.5', '10people', '1e3', '10,5', '0x10', '', '  ']) assert.ok(!Number.isInteger(parse(value)), value);
    assert.equal(parse('50'), 50);
    assert.equal(parse(' 50 '), 50);
    assert.ok(!Number.isInteger(parse('9007199254740993')));
    const validity = variableInitializer(`${app}app/create-event.tsx`, 'hasValidCapacity');
    const valid = capacity => evaluate(`export const value = ${validity.node.getText(validity.source)};`, 'capacity-validation.ts', { globals: { capacityValue: parse(capacity), MAX_EVENT_CAPACITY: 10_000 } }).value;
    for (const value of ['0', '-1', '10001', '1.5']) assert.equal(valid(value), false);
    assert.equal(valid('10000'), true);
  });

  await check('06 Admin daily chart uses the same local date for labels and counts', () => {
    process.env.TZ = 'Europe/Oslo';
    const { buildRecentDailySeries } = functionsFrom(admin, ['buildRecentDailySeries', 'stringValue'], { Date: frozenDate('2026-09-11T00:30:00+02:00') });
    const rows = [{ created_at: '2026-09-11T08:00:00+02:00' }, { created_at: '2026-09-10T23:00:00+02:00' }];
    const series = buildRecentDailySeries(rows, 'created_at', 2);
    assert.equal(series[1].label, 'Sep 11');
    assert.equal(series[1].value, 1);
    assert.equal(series[0].value, 1);
    assert.doesNotThrow(() => buildRecentDailySeries([{ created_at: 'invalid' }], 'created_at', 2));
    process.env.TZ = 'America/New_York';
    const dst = functionsFrom(admin, ['buildRecentDailySeries', 'stringValue'], { Date: frozenDate('2026-11-02T00:30:00-05:00') });
    const fall = dst.buildRecentDailySeries([{ created_at: '2026-11-01T01:30:00-04:00' }, { created_at: '2026-11-01T01:30:00-05:00' }], 'created_at', 3);
    assert.equal(fall[1].value, 2);
  });

  await check('07 Admin ages do not shift birthdays across time zones', () => {
    process.env.TZ = 'America/Los_Angeles';
    const { calculateAge, countAges } = functionsFrom(admin, ['calculateAge', 'countAges', 'stringValue'], { Date: frozenDate('2026-09-11T12:00:00-07:00') });
    assert.equal(calculateAge('2000-09-12'), 25);
    assert.equal(calculateAge('2000-09-11'), 26);
    assert.equal(calculateAge('2000-02-30'), null);
    assert.equal(calculateAge('invalid'), null);
    assert.equal(countAges([{ birthday: '2010-09-11' }]).size, 0, 'A minor was counted as age 18-24');
  });

  await check('08 Admin revenue keeps different currencies separate', () => {
    const names = ['buildDashboardStats', 'buildRecentDailySeries', 'countBy', 'countAges', 'calculateAge', 'distributionFromCounts', 'topDistribution', 'getDistributionTone', 'formatCompactNumber', 'stringValue', 'numberValue'];
    const helpers = fs.existsSync(path.resolve(__dirname, '..', 'apps/web/lib/admin/revenue.ts')) ? loadSource('apps/web/lib/admin/revenue.ts') : {};
    const { buildDashboardStats } = functionsFrom(admin, names, { ADMIN_DASHBOARD_SAMPLE_LIMIT: 500, ...helpers });
    const stats = buildDashboardStats({ profiles: [], locations: [], photos: [], reports: [], exactProfiles: 0, exactSynthetic: 0, exactActive: 0, exactHidden: 0, errors: [], payments: [
      { status: 'succeeded', amount_cents: 1000, currency: 'USD' },
      { status: 'succeeded', amount_cents: 2000, currency: 'EUR' },
      { status: 'failed', amount_cents: 9000, currency: 'USD' },
    ] });
    const value = stats.summary.find(item => item.label === 'Payments').value;
    assert.ok(value.includes('USD') && value.includes('EUR'), `Incorrect cross-currency total: ${value}`);
    assert.ok(!value.includes('30'), value);
    assert.equal(helpers.formatSuccessfulRevenue([{ status: 'succeeded', amount_cents: 99, currency: 'nok' }]), '0.99 NOK');
    assert.equal(helpers.formatSuccessfulRevenue([{ status: 'succeeded', amount_cents: 99, currency: null }]), 'Amount unavailable');
    assert.equal(helpers.formatSuccessfulRevenue([]), '0');
  });

  await check('09 Data-image uploads go through image verification and sanitization', async () => {
    const urls = loadSource(`${app}lib/validation/urls.ts`, { globals: { URL } });
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xdb]);
    const calls = [];
    const fetches = [];
    const manipulator = require('./lib/image-manipulator-fixture.cjs').imageManipulatorFixture(async () => ({ uri: 'file:///sanitized.jpg', width: 10, height: 10 }));
    class FileReader {
      readAsDataURL(blob) { blob.arrayBuffer().then(bytes => { this.result = `data:${blob.type};base64,${Buffer.from(bytes).toString('base64')}`; this.onload(); }); }
    }
    const media = loadSource(`${app}lib/media/uploadMedia.ts`, {
      globals: { Blob, FileReader, fetch: async uri => { fetches.push(uri); return { ok: true, blob: async () => uri.includes('svg+xml') ? new Blob(['<svg/>'], { type: 'image/svg+xml' }) : uri === 'file:///sanitized.jpg' ? new Blob([jpeg], { type: 'image/jpeg' }) : new Blob([png], { type: 'image/png' }) }; } },
      imports: {
        '@/lib/validation/urls': urls,
        './releaseSanitizedImage': { releaseSanitizedImage() {} },
        '@/lib/api/client': { requestJson: async (_url, options) => { calls.push(JSON.parse(options.body)); return { media: { url: 'https://example.invalid/safe.jpg' } }; } },
        'expo-image-manipulator': manipulator.expo,
        './manipulateImage': manipulator.api,
      },
    });
    await media.uploadImageReference('data:image/png;base64,iVBORw0KGgo=');
    assert.ok(fetches.includes('file:///sanitized.jpg'), 'Data image bypassed the sanitizer');
    assert.ok(calls[0].dataUrl.startsWith('data:image/jpeg;base64,'));
    await assert.rejects(() => media.uploadImageReference('data:image/svg+xml;base64,PHN2Zy8+'), /supported image/);
    assert.equal(calls.length, 1, 'Rejected image reached the upload API');
    const previousFetches = fetches.length;
    await assert.rejects(() => media.uploadImageReference(`data:image/png;base64,${'A'.repeat(7 * 1024 * 1024)}`), /too large/);
    assert.equal(fetches.length, previousFetches, 'Oversized inline image should fail before decoding');
  });

  await check('10 Admin preference editors default to objects, not arrays', () => {
    const { defaultProfileEditValue } = functionsFrom(admin, ['defaultProfileEditValue']);
    for (const name of ['notification_preferences', 'privacy_preferences']) {
      assert.equal(Array.isArray(defaultProfileEditValue(name)), false, name);
      assert.equal(JSON.stringify(defaultProfileEditValue(name)), '{}');
    }
    assert.equal(Array.isArray(defaultProfileEditValue('music_preferences')), true);
    assert.equal(defaultProfileEditValue('verified_only'), false);
  });

  if (realTimezone === undefined) delete process.env.TZ; else process.env.TZ = realTimezone;
  console.log(JSON.stringify({ status: results.every(item => item.status === 'PASS') ? 'PASS' : 'FINDINGS', checks: results.length, results }, null, 2));
  if (results.some(item => item.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
