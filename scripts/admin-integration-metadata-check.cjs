const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadSource, evaluate, ts } = require('./lib/isolated-source-test.cjs');
const m = loadSource('apps/web/app/admin/providerMetadata.ts', { globals: { URL } });
const { integrationCatalog: catalog } = loadSource('apps/web/app/admin/integrationCatalog.ts');
const filename = 'apps/web/app/admin/ProviderIntegrations.tsx';
const sourceText = fs.readFileSync(path.resolve(filename), 'utf8');
const source = ts.createSourceFile(filename, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const results = [];
const row = () => ({ ...m.providerDefaults, environment: 'production', updated_at: '2026-10-04T12:00:00Z' });
const plain = value => JSON.parse(JSON.stringify(value));
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { resolve, reject, promise }; };
function functions(names, globals) {
  const found = [];
  function visit(node) {
    if (ts.isFunctionDeclaration(node) && names.includes(node.name?.text)) found.push(node.getText(source));
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.equal(found.length, names.length);
  return evaluate(`${found.join('\n')}\nexport {${names.join(',')}};`, filename, { globals });
}
function fixture({ role = true, response, validation = [], changed = true } = {}) {
  const saved = row(), draft = { ...saved, notes: 'New operator note' };
  const state = { saved, draft, saving: false, error: null, message: null, writes: [] };
  const generation = { current: 1 }, saveLock = { current: null };
  const globals = { canEdit: role, saved, draft, hasChanges: changed, generation, saveLock, validationErrors: validation,
    providerPayload: m.providerPayload, readProviderSettings: m.readProviderSettings, providerBuildValues: m.providerBuildValues,
    client: { rpc(_name, args) { state.writes.push(args); return response || Promise.resolve({ data: draft, error: null }); } },
    setIsSaving: value => { state.saving = value; }, setMessage: value => { state.message = value; }, setError: value => { state.error = value; },
    setSaved: value => { state.saved = value; }, setDraft: value => { state.draft = value; },
  };
  return { state, generation, saveLock, globals, save: functions(['save'], globals).save };
}
async function check(name, fn) {
  try { await fn(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
async function main() {
  await check('Existing complete metadata round-trips without adding server fields', () => assert.deepEqual(plain(m.readProviderSettings(row())), row()));
  await check('Read projection excludes unknown server values and audit columns', () => {
    const parsed = m.readProviderSettings({ ...row(), created_at: 'old', updated_by: 'actor', secret: 'never-render' });
    assert.equal(parsed.secret, undefined); assert.equal(parsed.created_at, undefined); assert.equal(parsed.updated_by, undefined);
    assert.equal(m.providerReadColumns.includes('*'), false); assert.equal(m.providerReadColumns.includes('updated_by'), false);
  });
  for (const bad of [null, [], {}, { ...row(), environment: 'staging' }, { ...row(), google_status: 'ready' }, { ...row(), store_products_configured: 'true' }]) {
    await check(`Reject invalid record ${results.length}`, () => assert.throws(() => m.readProviderSettings(bad)));
  }
  await check('Invalid timestamp is unknown, never invented', () => assert.equal(m.readProviderSettings({ ...row(), updated_at: 'nonsense' }).updated_at, ''));
  await check('Mutation contains only changed allowed fields, not response audit columns', () => {
    assert.deepEqual(plain(m.providerPayload({ ...row(), notes: 'Changed', updated_by: 'actor', environment: 'other', created_at: 'old' }, row())), { notes: 'Changed' });
  });
  for (const [field, value] of [
    ['notes', '-----BEGIN ' + 'PRIVATE KEY-----'], ['notes', 'sk_fixtureCredentialOnly'], ['notes', 'sb_secret_fixtureOnly'],
    ['notes', 'eyJmb28.eyJiYXI.signature'], ['google_web_client_id', 'good.apps.googleusercontent.com\nBAD=true'],
    ['revenuecat_ios_public_api_key', 'sk_fixtureOnly'], ['apple_services_id', '$(command)'], ['notes', 'x'.repeat(4001)],
  ]) await check(`Reject unsafe or oversized ${field}: ${results.length}`, () => {
    assert.ok(m.providerValidation({ ...row(), [field]: value }).length);
    assert.throws(() => m.providerPayload({ ...row(), [field]: value }));
    assert.throws(() => m.providerBuildValues({ ...row(), [field]: value }));
  });
  await check('Explicit operator verification cannot enable Apple or payments in export', () => {
    const text = m.providerBuildValues({ ...row(), google_status: 'verified', apple_status: 'verified', payment_status: 'verified',
      apple_services_id: 'com.fixture.signin', apple_supabase_provider_configured: true,
      revenuecat_ios_public_api_key: 'appl_fixtureOnly', revenuecat_android_public_api_key: 'goog_fixtureOnly',
      store_products_configured: true, receipt_lifecycle_verified: true, payment_webhook_secret_configured: true, notes: 'private operator note' });
    assert.match(text, /EXPO_PUBLIC_APPLE_SIGN_IN_ENABLED=false/); assert.match(text, /EXPO_PUBLIC_PAYMENTS_ENABLED=false/);
    assert.ok(!text.includes('=true')); assert.ok(!text.includes('private operator note')); assert.ok(!text.includes('WEBHOOK'));
  });
  await check('Build export cannot reinterpret legacy tier IDs as monthly or annual products', () => {
    const text = m.providerBuildValues({ ...row(), revenuecat_premium_product_id: 'old-premium', revenuecat_gold_product_id: 'old-gold' });
    assert.ok(!text.includes('old-premium')); assert.ok(!text.includes('old-gold'));
    for (const platform of ['IOS', 'ANDROID']) for (const period of ['MONTHLY', 'ANNUAL']) {
      assert.ok(text.split('\n').includes(`EXPO_PUBLIC_REVENUECAT_${platform}_PREMIUM_${period}_PRODUCT_ID=`));
    }
    assert.match(text, /EXPO_PUBLIC_PAYMENTS_ENABLED=false/);
  });
  await check('Project link follows staging without silently selecting production', () => {
    assert.equal(m.adminProjectTarget('https://jajzwkfwuoxkvisvznet.supabase.co').label, 'Staging');
    assert.equal(m.adminProjectTarget('https://eauapgyhgzzasibwfxpp.supabase.co').label, 'Production');
    assert.equal(m.adminProjectTarget('https://abcdefghijklmnopqrst.supabase.co').label, 'Unclassified project');
  });
  for (const url of ['javascript:alert(1)', 'https://x@jajzwkfwuoxkvisvznet.supabase.co', 'https://jajzwkfwuoxkvisvznet.supabase.co.evil.invalid', 'https://jajzwkfwuoxkvisvznet.supabase.co?token=hidden', undefined]) {
    await check(`Invalid project URL is not reflected ${results.length}`, () => assert.equal(m.adminProjectTarget(url).portal, 'https://supabase.com/dashboard'));
  }
  await check('Nine guides have existing plan IDs, safe portals, ownership, expiry and tests', () => {
    assert.equal(catalog.length, 9); assert.equal(new Set(catalog.map(item => item.id)).size, 9);
    const snapshot = require('../apps/web/app/admin/launch-status.generated.json');
    const ids = new Set(snapshot.tasks.map(item => item.id));
    for (const item of catalog) {
      for (const id of item.plan.split(' / ')) assert.ok(ids.has(id), id);
      assert.ok(item.owner && item.check && item.expiry && item.fields.length);
      assert.equal(new URL(item.docs).protocol, 'https:');
      if (item.portal !== 'supabase') assert.equal(new URL(item.portal).protocol, 'https:');
      for (const key of item.storedFields || []) assert.ok(Object.hasOwn(m.providerDefaults, key));
    }
  });
  await check('Account handover guidance covers all nine providers without new stored fields', () => {
    const hosts = new Set(['supabase.com', 'docs.cloud.google.com', 'developer.apple.com', 'www.revenuecat.com', 'docs.expo.dev', 'docs.sentry.io', 'developers.cloudflare.com']);
    for (const item of catalog) {
      assert.deepEqual(Object.keys(item.handover).sort(), ['identity', 'prepare', 'change', 'recovery', 'docs'].sort());
      for (const value of Object.values(item.handover)) assert.equal(typeof value, 'string');
      const url = new URL(item.handover.docs);
      assert.equal(url.protocol, 'https:'); assert.ok(hosts.has(url.hostname));
      assert.equal(url.username + url.password + url.search, '');
      assert.ok(item.handover.identity && item.handover.prepare && item.handover.change && item.handover.recovery);
    }
    assert.match(catalog.find(item => item.id === 'supabase').handover.change, /do not replace the project URL alone/);
    assert.match(catalog.find(item => item.id === 'apple').handover.prepare, /user migration/);
    assert.match(catalog.find(item => item.id === 'payments').handover.identity, /separate operations/);
    assert.match(catalog.find(item => item.id === 'monitoring').handover.recovery, /cannot mark them passed/);
  });
  await check('Readonly role and invalid drafts cannot write', async () => {
    for (const opts of [{ role: false }, { validation: ['invalid'] }, { changed: false }]) {
      const f = fixture(opts); await f.save(); assert.equal(f.state.writes.length, 0);
    }
  });
  await check('Concurrent submit is single-flight and sends a delta', async () => {
    const d = deferred(), f = fixture({ response: d.promise });
    const pending = f.save(); await f.save(); assert.equal(f.state.writes.length, 1);
    assert.deepEqual(plain(f.state.writes[0]), { payload: { notes: 'New operator note' } });
    d.resolve({ data: f.state.draft }); await pending;
    assert.equal(f.state.saving, false); assert.equal(f.saveLock.current, null); assert.match(f.state.message, /not a connection test/);
  });
  await check('Thrown and returned save failures retain drafts and release pending lock', async () => {
    for (const thrown of [false, true]) {
      const d = deferred(), f = fixture({ response: d.promise }); const before = f.state.draft;
      const pending = f.save();
      if (thrown) d.reject(new Error('secret-server-error-not-for-display')); else d.resolve({ error: { message: 'secret-server-error-not-for-display' } });
      await pending; assert.equal(f.state.draft, before); assert.equal(f.saveLock.current, null); assert.equal(f.state.saving, false);
      assert.match(f.state.error, /draft is retained/); assert.ok(!f.state.error.includes('secret-server-error'));
    }
  });
  await check('Old project response cannot replace current data or unlock its new save', async () => {
    const d = deferred(), f = fixture({ response: d.promise }); const before = f.state.saved;
    const pending = f.save(); f.generation.current = 2; f.saveLock.current = 2;
    d.resolve({ data: { ...row(), notes: 'Old response' } }); await pending;
    assert.equal(f.state.saved, before); assert.equal(f.saveLock.current, 2); assert.equal(f.state.message, null);
  });
  await check('Malformed successful response is not treated as saved', async () => {
    const f = fixture({ response: Promise.resolve({ data: { ...row(), secret: 'ignored', google_status: 'unknown' } }) });
    await f.save(); assert.ok(f.state.error); assert.equal(f.state.saved.notes, ''); assert.equal(f.state.draft.notes, 'New operator note');
  });
  await check('Clipboard failure is surfaced and unsaved drafts cannot export', async () => {
    const f = fixture(); let calls = 0;
    let handlers = functions(['copyDeploymentValues'], { ...f.globals, isSaving: false, navigator: { clipboard: { writeText() { calls++; return Promise.reject(new Error('Denied')); } } } });
    await handlers.copyDeploymentValues(); assert.equal(calls, 0);
    handlers = functions(['copyDeploymentValues'], { ...f.globals, hasChanges: false, isSaving: false, navigator: { clipboard: { writeText() { calls++; return Promise.reject(new Error('Denied')); } } } });
    await handlers.copyDeploymentValues(); assert.equal(calls, 1); assert.match(f.state.error, /Could not copy/);
  });
  await check('UI keeps manual status separate from real test evidence', () => {
    const ui = fs.readFileSync('apps/web/app/admin/IntegrationOverview.tsx', 'utf8');
    assert.ok(ui.includes('Value recorded') && ui.includes('Connection checked') && ui.includes('Complete flow passed'));
    assert.ok(ui.includes('No dated test result') && ui.includes('Named owner confirmation: H02'));
    assert.ok(sourceText.includes('select(providerReadColumns)'));
    assert.ok(!sourceText.includes('googleReady') && !sourceText.includes('paymentReady'));
    assert.ok(sourceText.includes('fieldset disabled={!canEdit || isSaving || isLoading || !saved}'));
  });
  console.log(JSON.stringify({ status: results.every(r => r.status === 'PASS') ? 'PASS' : 'FAIL', count: results.length, checks: results }, null, 2));
  if (results.some(r => r.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
