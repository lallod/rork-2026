const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const contract = loadSource('packages/shared/src/integrationAssurance.ts', { globals: { Error, Date } });
const metadata = loadSource('apps/web/app/admin/providerMetadata.ts', { globals: { URL } });
const editorFile = 'apps/web/app/admin/integrationAssuranceEditor.ts';
const api = loadSource(editorFile, { globals: { Error, Date }, imports: {
  './providerMetadata': metadata, '../../../../packages/shared/src/integrationAssurance': contract,
} });
const plain = value => JSON.parse(JSON.stringify(value));
const id = '10000000-0000-4000-8000-000000000001';
const details = { ownerName: 'Test Owner', expiryState: 'date', expiresOn: '2027-01-01' };
const testDraft = { kind: 'connection', outcome: 'passed', testedAt: '2026-01-01T10:00', candidateHash: 'a'.repeat(64), evidencePath: 'docs/verification/fixture/result.json', evidenceHash: 'b'.repeat(64) };
const snapshot = (revision = 0, currentDetails = { ownerName: null, expiryState: 'unknown', expiresOn: null }) => ({ schemaVersion: 1,
  scope: { projectRef: 'jajzwkfwuoxkvisvznet', environment: 'staging' }, integrationId: 'supabase', revision,
  details: currentDetails, updatedAt: revision ? '2026-01-01T10:00:00.000Z' : null, history: [], nextBeforeRevision: null, evidenceVerification: 'operator_reference_only' });
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { resolve, reject, promise }; };
function fixture(canWrite = true) {
  let current = snapshot(); const writes = [], reads = [], updates = [];
  const adapter = { read: async (...args) => { reads.push(args); return current; }, record: async command => {
    writes.push(plain(command)); current = snapshot(command.expectedRevision + 1, command.action === 'set_details' ? command.data : current.details);
    return { revision: current.revision };
  }, close: () => { adapter.closed = true; } };
  const editor = api.createAssuranceEditor(adapter, canWrite, s => updates.push(s), () => id);
  return { editor, adapter, writes, reads, updates, setCurrent: value => { current = value; } };
}
const checks = [];
async function check(name, run) { await run(); checks.push({ name, status: 'PASS' }); console.log('PASS ' + name); }
async function main() {
  await check('Recognized URL binds environment, never the legacy production-labelled metadata row', () => {
    assert.equal(api.assuranceScopeForUrl('https://jajzwkfwuoxkvisvznet.supabase.co').environment, 'staging');
    assert.equal(api.assuranceScopeForUrl('https://eauapgyhgzzasibwfxpp.supabase.co').environment, 'production');
    for (const url of [undefined, 'https://abcdefghijklmnopqrst.supabase.co', 'https://jajzwkfwuoxkvisvznet.supabase.co?token=no', 'http://jajzwkfwuoxkvisvznet.supabase.co']) assert.equal(api.assuranceScopeForUrl(url), null);
  });
  await check('Missing installation keeps forms locked and does not infer success', async () => {
    const f = fixture(); f.adapter.read = async () => { throw new Error('C01_NOT_CONFIGURED'); };
    await f.editor.reload(); await f.editor.save('set_details');
    assert.equal(f.editor.getState().snapshot, null); assert.equal(f.writes.length, 0); assert.match(f.editor.getState().error, /not installed/);
  });
  await check('Read-only account can read but cannot edit or write', async () => {
    const f = fixture(false); await f.editor.reload(); f.editor.setDetails(details); await f.editor.save('set_details');
    assert.equal(f.reads.length, 1); assert.equal(f.writes.length, 0); assert.equal(f.editor.getState().details.ownerName, null);
  });
  await check('Details save uses loaded revision then refreshes from the server', async () => {
    const f = fixture(); await f.editor.reload(); f.editor.setDetails(details); await f.editor.save('set_details');
    assert.equal(f.writes.length, 1); assert.deepEqual(f.writes[0], { integrationId: 'supabase', expectedRevision: 0, operationId: id, action: 'set_details', data: details });
    assert.equal(f.editor.getState().snapshot.revision, 1); assert.equal(f.editor.getState().dirty, false); assert.match(f.editor.getState().message, /does not activate or verify/);
  });
  await check('Dirty drafts cannot be silently cleared by switching or refreshing', async () => {
    const f = fixture(); await f.editor.reload(); f.editor.setDetails(details); await f.editor.reload(false, 'apple');
    assert.equal(f.reads.length, 1); assert.equal(f.editor.getState().integrationId, 'supabase'); assert.equal(f.editor.getState().details.ownerName, 'Test Owner');
    await f.editor.reload(true, 'apple'); assert.equal(f.editor.getState().integrationId, 'apple'); assert.equal(f.editor.getState().dirty, false);
  });
  await check('Known save error retains draft, strips provider details and releases lock', async () => {
    const f = fixture(); await f.editor.reload(); f.editor.setDetails(details); f.adapter.record = async () => { throw new Error('C01_DENIED'); };
    await f.editor.save('set_details'); assert.equal(f.editor.getState().busy, false); assert.equal(f.editor.getState().dirty, true); assert.equal(f.editor.getState().details.ownerName, 'Test Owner');
    assert.equal(api.assuranceError(new Error('private internal diagnostic')), 'Integration records could not be read or confirmed safely. Check access and installation, then retry.');
  });
  await check('Conflicting revision cannot be overwritten without explicit discard and reload', async () => {
    const f = fixture(); await f.editor.reload(); f.editor.setDetails(details); let n = 0;
    f.adapter.record = async () => { n++; throw new Error('C01_REVISION_CONFLICT'); };
    await f.editor.save('set_details'); await f.editor.save('set_details'); assert.equal(n, 1); assert.equal(f.editor.getState().conflict, true); assert.equal(f.editor.getState().dirty, true);
    await f.editor.reload(true); assert.equal(f.editor.getState().conflict, false);
  });
  await check('Unconfirmed write locks edits, switching and reload; retry keeps exact command identity', async () => {
    const f = fixture(); await f.editor.reload(); f.editor.setDetails(details); const seen = [];
    f.adapter.record = async command => { seen.push(plain(command)); if (seen.length === 1) throw new Error('C01_UNCONFIRMED'); return { revision: 1 }; };
    await f.editor.save('set_details'); assert.equal(f.editor.getState().unconfirmed, true);
    f.editor.setDetails({ ...details, ownerName: 'Other Owner' }); await f.editor.reload(true, 'google'); await f.editor.save('set_details');
    assert.equal(f.reads.length, 1); assert.equal(seen.length, 1); assert.equal(f.editor.getState().details.ownerName, 'Test Owner');
    f.setCurrent(snapshot(1, details)); await f.editor.retry(); assert.deepEqual(seen[0], seen[1]); assert.equal(f.editor.getState().unconfirmed, false);
  });
  await check('Double clicks and pending form changes cannot submit another operation', async () => {
    const f = fixture(); await f.editor.reload(); f.editor.setDetails(details); const wait = deferred(); let count = 0;
    f.adapter.record = async () => { count++; return wait.promise; };
    const saving = f.editor.save('set_details'); await f.editor.save('set_details'); f.editor.setDetails({ ...details, ownerName: 'Other Owner' });
    assert.equal(count, 1); assert.equal(f.editor.getState().details.ownerName, 'Test Owner'); wait.resolve({ revision: 1 }); await saving;
  });
  await check('Confirmed save followed by failed read stays locked until successful reload', async () => {
    const f = fixture(); await f.editor.reload(); f.editor.setDetails(details);
    f.adapter.read = async () => { throw new Error('C01_UNAVAILABLE'); }; await f.editor.save('set_details');
    assert.equal(f.editor.getState().needsReload, true); assert.equal(f.editor.getState().unconfirmed, false); assert.match(f.editor.getState().message, /Save confirmed/);
    await f.editor.save('set_details'); assert.equal(f.writes.length, 1);
    f.adapter.read = async () => snapshot(1, details); await f.editor.reload(); assert.equal(f.editor.getState().needsReload, false);
  });
  await check('Test outcomes are explicit, dates UTC and future dates invalid', () => {
    assert.equal(api.assuranceTestFromDraft(testDraft).testedAt, '2026-01-01T10:00:00Z');
    for (const patch of [{ outcome: '' }, { testedAt: '2099-01-01T00:00' }, { candidateHash: '' }, { evidencePath: 'https://example.invalid/?token=x' }]) assert.throws(() => api.assuranceTestFromDraft({ ...testDraft, ...patch }));
  });
  await check('Invalid or secret-shaped owner draft never reaches the adapter', async () => {
    const f = fixture(); await f.editor.reload(); f.editor.setDetails({ ...details, ownerName: 'secret key' }); await f.editor.save('set_details'); assert.equal(f.writes.length, 0); assert.ok(f.editor.getState().error);
  });
  await check('Separate forms cannot accidentally discard each other', async () => {
    const f = fixture(); await f.editor.reload(); f.editor.setDetails(details); f.editor.setTest(testDraft);
    await f.editor.save('record_test'); await f.editor.save('set_details'); assert.equal(f.writes.length, 0); assert.equal(f.editor.getState().dirty, true);
  });
  await check('Test record persists only the bounded evidence contract', async () => {
    const f = fixture(); await f.editor.reload(); f.editor.setTest(testDraft); await f.editor.save('record_test');
    assert.equal(f.writes.length, 1); assert.equal(f.writes[0].action, 'record_test'); assert.equal(f.writes[0].data.testedAt, '2026-01-01T10:00:00Z'); assert.equal(f.editor.getState().test.outcome, '');
  });
  await check('History pages append without replacing owner draft or hiding prior failures', async () => {
    const f = fixture(), top = snapshot(21, details); top.history = [{ revision: 21, action: 'record_test', data: { outcome: 'failed' } }]; top.nextBeforeRevision = 2; f.setCurrent(top);
    await f.editor.reload(); f.editor.setDetails({ ...details, ownerName: 'Local Draft' });
    f.adapter.read = async () => ({ ...top, history: [{ revision: 1 }], nextBeforeRevision: null }); await f.editor.older();
    assert.equal(f.editor.getState().snapshot.history.length, 2); assert.equal(f.editor.getState().details.ownerName, 'Local Draft'); assert.equal(f.editor.getState().snapshot.history[0].data.outcome, 'failed');
  });
  await check('Concurrent history mutation demands reload instead of mixed snapshots', async () => {
    const f = fixture(); f.setCurrent({ ...snapshot(21), nextBeforeRevision: 2 }); await f.editor.reload();
    f.adapter.read = async () => snapshot(22); await f.editor.older(); assert.equal(f.editor.getState().conflict, true); assert.equal(f.editor.getState().snapshot.revision, 21);
  });
  await check('Closed session ignores late load and write callbacks', async () => {
    for (const writing of [false, true]) {
      const f = fixture(); const wait = deferred(); let work;
      if (writing) { await f.editor.reload(); f.editor.setDetails(details); f.adapter.record = () => wait.promise; work = f.editor.save('set_details'); }
      else { f.adapter.read = () => wait.promise; work = f.editor.reload(); }
      f.editor.close(); const count = f.updates.length; wait.resolve(writing ? { revision: 1 } : snapshot()); await work;
      assert.equal(f.updates.length, count); assert.equal(f.adapter.closed, true);
    }
  });
  await check('Account/role key, auth listener and bounded fields are wired in the actual admin tree', () => {
    const ui = fs.readFileSync('apps/web/app/admin/IntegrationAssurance.tsx', 'utf8');
    for (const term of ['props.adminUserId', 'props.adminRole', 'onAuthStateChange', 'SIGNED_OUT', 'editor.close()', 'data.subscription.unsubscribe()', 'beforeunload', 'type="datetime-local"', 'dir="auto"', 'Retry save confirmation', 'Operator reference, not automatically verified']) assert.ok(ui.includes(term), term);
    assert.ok(!/localStorage|sessionStorage|dangerouslySetInnerHTML/.test(ui));
    assert.ok(fs.readFileSync('apps/web/app/admin/ReleaseSettings.tsx', 'utf8').includes('adminUserId={adminUserId}'));
    assert.ok(fs.readFileSync('apps/web/app/admin/ProviderIntegrations.tsx', 'utf8').includes('<IntegrationAssurance client={client}'));
  });
  const sources = [editorFile, 'apps/web/app/admin/IntegrationAssurance.tsx', 'apps/web/app/admin/IntegrationOverview.module.css', 'apps/web/app/admin/integrationAssuranceClient.ts', 'packages/shared/src/integrationAssurance.ts'].map(file => ({ file, sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') }));
  const output = path.resolve('docs/verification/c01-integration-ui-2026-10-09/editor.json'); fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, JSON.stringify({ ok: true, checks, sources, scope: 'Isolated editor controller and source wiring; browser and hosted access are separate checks.' }, null, 2));
  console.log(`${checks.length} editor groups passed`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
