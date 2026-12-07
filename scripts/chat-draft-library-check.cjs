const assert = require('node:assert/strict');
const { fixture } = require('./chat-outbox-draft-recovery-check.cjs');
const { loadSource, variableInitializer, evaluate } = require('./lib/isolated-source-test.cjs');
const routes = loadSource('rork-2026-main/expo/lib/messages/chatDraftRoute.ts', { imports: {
  '@/lib/api/userIds': loadSource('rork-2026-main/expo/lib/api/userIds.ts'),
  '@/lib/routing/params': loadSource('rork-2026-main/expo/lib/routing/params.ts'),
} });
const scope = (recipient = 'peer', context = [null, recipient, null, null, null, null, null], mode = 'local', owner = 'owner') => JSON.stringify([mode, owner, recipient, typeof context === 'string' ? context : JSON.stringify(context), 'https://fixture.invalid']);
const key = s => 'kurdlove:chat-draft:v1:' + s;
const backup = (s, id = 'copy') => 'kurdlove:chat-draft-backup:v1:' + JSON.stringify([s, id]);
async function save(f, s, text) { const draft = f.drafts.createChatDraft(s); await draft.start(); draft.setText(text); await draft.flush(); }
function callback(name, globals) {
  const { node } = variableInitializer('rork-2026-main/expo/components/ChatDraftLibrary.tsx', name);
  return evaluate('module.exports = ' + node.getText(), 'draft-library-callback.ts', { globals });
}
function ui(overrides = {}) {
  const state = { current: true, allowed: true }, effects = [];
  const globals = {
    current: () => state.current, pending: { current: false }, mode: 'local', ownerId: 'owner',
    setVisible: value => effects.push(['visible', value]), setBusy: value => effects.push(['busy', value]),
    setFailed: value => effects.push(['failed', value]), setInventory: value => effects.push(['inventory', value]),
    setReview: value => effects.push(['review', value]),
    setSelectedCopy: value => effects.push(['selected', value]), setDeleteState: value => effects.push(['deleteState', value]),
    Platform: { OS: 'web' }, chatDraftNavigation: routes.chatDraftNavigation,
    policy: { current: () => state.allowed }, router: { push: route => effects.push(['route', route]) },
    validateAccountChatDraft: async () => effects.push(['validate']),
    listAccountChatDrafts: async () => ({ drafts: [], targets: [], unreadable: false }), ...overrides,
  };
  return { state, globals, effects, open: callback('open', globals), load: callback('load', globals) };
}
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (e) { results.push({ name, status: 'FAIL', detail: e.stack }); } }
async function main() {
  await test('Account inventory spans recipients and preserves all storage bytes', async () => {
    const f = fixture(); await save(f, scope(), 'First'); await save(f, scope('other'), 'Second'); const before = [...f.memory];
    const result = await f.drafts.listAccountChatDrafts('local', 'owner'); assert.equal(result.drafts.length, 2);
    for (const entry of result.drafts) await f.drafts.validateAccountChatDraft('local', 'owner', entry);
    assert.deepEqual([...f.memory], before);
  });
  for (const kind of ['draft', 'unreadable', 'copies']) await test(`Foreign modes and accounts are never read: ${kind}`, async () => {
    const f = fixture();
    for (const s of [scope('peer', undefined, 'live'), scope('peer', undefined, 'local', 'foreign')]) f.memory.set(kind === 'copies' ? backup(s) : key(s), 'foreign private');
    f.state.hook = (phase, name) => { if (phase === 'read' && f.memory.has(name)) throw Error('Foreign read'); };
    const result = await f.drafts.listAccountChatDrafts('local', 'owner'); assert.equal(result.drafts.length + result.targets.length, 0); assert.equal(result.unreadable, false);
  });
  await test('Unknown context remains in inventory, unreadable data have no text preview', async () => {
    const f = fixture(), s = scope('peer', 'unknown-context'); f.memory.set(key(s), '{private'); f.memory.set(backup(s), 'copy');
    const result = await f.drafts.listAccountChatDrafts('local', 'owner'); assert.equal(result.targets.length, 1);
    assert.equal(result.targets[0].kind, 'unreadable'); assert.equal(result.targets[0].text, undefined);
    assert.equal(routes.chatDraftNavigation(s, 'web'), null); assert.equal(f.memory.get(key(s)), '{private');
  });
  await test('Copy-only scopes are deduplicated and empty drafts omitted', async () => {
    const f = fixture(), s = scope(); await save(f, s, ''); f.memory.set(backup(s), 'bad-copy'); f.memory.set(backup(s, 'second'), 'second');
    await save(f, scope('empty'), ''); const result = await f.drafts.listAccountChatDrafts('local', 'owner');
    assert.equal(result.drafts.length, 0); assert.equal(result.targets.length, 1);
    await f.drafts.validateAccountChatDraft('local', 'owner', result.targets[0]);
  });
  for (const args of [['other', 'owner'], ['local', ''], ['local', ' owner'], ['live', 'x'.repeat(257)]]) await test(`Invalid account rejected: ${JSON.stringify(args)}`, async () => {
    const f = fixture(); await assert.rejects(f.drafts.listAccountChatDrafts(...args));
    await assert.rejects(f.drafts.validateAccountChatDraft(...args, { scope: scope(), raw: '{}' }));
  });
  for (const kind of ['draft', 'unreadable', 'copies']) for (const change of ['changed', 'missing']) await test(`Account validation rejects ${change} ${kind}`, async () => {
    const f = fixture(), s = scope(); if (kind === 'draft') await save(f, s, 'Text'); else f.memory.set(kind === 'copies' ? backup(s) : key(s), '{bad');
    const result = await f.drafts.listAccountChatDrafts('local', 'owner'), candidate = [...result.drafts, ...result.targets][0];
    const sourceKey = candidate.key ?? key(s); if (change === 'missing') f.memory.delete(sourceKey); else f.memory.set(sourceKey, 'changed');
    await assert.rejects(f.drafts.validateAccountChatDraft('local', 'owner', candidate));
  });
  await test('Validation refuses forged foreign scope or storage address', async () => {
    const f = fixture(), foreign = scope('peer', undefined, 'local', 'foreign'); f.memory.set(key(foreign), '{private');
    const before = [...f.memory];
    for (const entry of [{ scope: foreign, raw: '{private', text: 'text' }, { scope: scope(), kind: 'unreadable', key: key(foreign), raw: '{private' }]) await assert.rejects(f.drafts.validateAccountChatDraft('local', 'owner', entry));
    assert.deepEqual([...f.memory], before);
  });
  await test('Deleted account cannot list or validate library entries', async () => {
    const f = fixture(), s = scope('peer', undefined, 'live'); await save(f, s, 'Private'); const candidate = (await f.drafts.listAccountChatDrafts('live', 'owner')).drafts[0];
    await f.drafts.captureChatDraftDeletion('owner')(); await assert.rejects(f.drafts.listAccountChatDrafts('live', 'owner'));
    await assert.rejects(f.drafts.validateAccountChatDraft('live', 'owner', candidate));
  });
  await test('Read failures are visible without deleting valid records', async () => {
    const f = fixture(); await save(f, scope(), 'Keep'); f.state.hook = phase => { if (phase === 'read') throw Error('disk'); };
    await assert.rejects(f.drafts.listAccountChatDrafts('local', 'owner')); assert.ok(f.memory.has(key(scope())));
  });
  for (const platform of ['web', 'ios', 'android']) await test(`Navigation binds normalized recipient and service owner: ${platform}`, () => {
    const numeric = scope('u3', [null, '2', null, null, null, null, null]);
    assert.equal(routes.chatDraftNavigation(numeric, platform).recipientId, 'u3');
    const service = scope('service:provider:u3', [null, '2', 'provider', null, null, null, null]);
    assert.equal(routes.chatDraftNavigation(service, platform).recipientId, 'u3');
    assert.equal(routes.chatDraftNavigation(scope('wrong', [null, '2', null, null, null, null, null]), platform), null);
    assert.equal(routes.chatDraftNavigation(scope('service:other:u3', [null, '2', 'provider', null, null, null, null]), platform), null);
    assert.equal(routes.chatDraftNavigation(scope('service:provider:u3', [null, null, 'provider', null, null, null, null]), platform), null);
  });
  await test('Actual open callback validates before navigating without send or write', async () => {
    const f = ui(); await f.open({ scope: scope() });
    assert.ok(f.effects.findIndex(e => e[0] === 'validate') < f.effects.findIndex(e => e[0] === 'route'));
    assert.match(f.effects.find(e => e[0] === 'route')[1], /^\/messages\/chat\?/); assert.equal(f.globals.pending.current, false);
  });
  for (const reason of ['stale', 'blocked', 'busy', 'unknown']) await test(`Opening is refused: ${reason}`, async () => {
    const f = ui(); if (reason === 'stale') f.state.current = false; if (reason === 'blocked') f.state.allowed = false; if (reason === 'busy') f.globals.pending.current = true;
    await f.open({ scope: reason === 'unknown' ? scope('peer', 'unknown') : scope() }); assert.equal(f.effects.length, 0);
  });
  for (const reason of ['account', 'blocked', 'failure']) await test(`Opening rechecks after validation: ${reason}`, async () => {
    const f = ui(); f.globals.validateAccountChatDraft = async () => { if (reason === 'account') f.state.current = false; if (reason === 'blocked') f.state.allowed = false; if (reason === 'failure') throw Error('disk'); };
    await callback('open', f.globals)({ scope: scope() }); assert.ok(!f.effects.some(e => e[0] === 'route'));
    if (reason === 'failure') assert.ok(f.effects.some(e => e[0] === 'failed' && e[1]));
  });
  await test('Late account inventory cannot expose old account results', async () => {
    const f = ui(); f.globals.listAccountChatDrafts = async () => { f.state.current = false; return { drafts: ['private'] }; };
    await callback('load', f.globals)(); assert.ok(!f.effects.some(e => e[0] === 'inventory' && e[1] !== null));
  });
  await test('Library read failures clear stale inventory and allow retry', async () => {
    const f = ui({ listAccountChatDrafts: async () => { throw Error('disk'); } }); await f.load();
    assert.ok(f.effects.some(e => e[0] === 'inventory' && e[1] === null)); assert.ok(f.effects.some(e => e[0] === 'failed' && e[1])); assert.equal(f.globals.pending.current, false);
  });
  const failures = results.filter(r => r.status === 'FAIL'); console.log(JSON.stringify({ checks: results.length, passed: results.length - failures.length, failures }, null, 2)); if (failures.length) process.exitCode = 1;
}
main().catch(e => { console.error(e); process.exitCode = 1; });
