const assert = require('node:assert/strict');
const { fixture } = require('./chat-outbox-draft-recovery-check.cjs');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { callback } = require('./chat-image-account-safety-check.cjs');
const routes = loadSource('rork-2026-main/expo/lib/messages/chatDraftRoute.ts', { imports: {
  '@/lib/api/userIds': loadSource('rork-2026-main/expo/lib/api/userIds.ts'),
  '@/lib/routing/params': loadSource('rork-2026-main/expo/lib/routing/params.ts'),
} });
const scope = (parts, mode = 'local', owner = 'owner', recipient = 'peer') => JSON.stringify([mode, owner, recipient, JSON.stringify(parts), 'https://fixture.invalid']);
const plain = scope([null, 'peer', null, null, null, null, null]);
const shared = scope(['Original prompt', 'peer', null, null, null, null, 'post', 'intent-original']);
const key = s => 'kurdlove:chat-draft:v1:' + s;
async function save(f, target, text) { const draft = f.drafts.createChatDraft(target); await draft.start(); draft.setText(text); await draft.flush(); return draft; }
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (e) { results.push({ name, status: 'FAIL', detail: e.stack }); } }
function ui(overrides = {}) {
  const effects = [], state = { current: true };
  const globals = {
    draftScope: plain, isAttachmentCurrent: () => state.current, safetyAccount: { isCurrent: () => state.current },
    sendPending: { current: false }, imagePending: { current: false }, isVoiceUploading: false, isPreparingVoice: false,
    audioRecorderState: { isRecording: false }, recoveringLocalMessage: false, openingSavedDraft: false,
    Platform: { OS: 'web' }, chatDraftRoute: routes.chatDraftRoute,
    setOpeningSavedDraft: value => effects.push(['busy', value]),
    composerDraft: { beforeLeave: async () => { effects.push('flush'); return true; } },
    validateChatDraftResume: async () => effects.push('validate'), router: { replace: route => effects.push(['route', route]) },
    validateChatDraftRecoveryTarget: async () => effects.push('validate-recovery'),
    showChatNotice: text => effects.push(['notice', text]), otherDraftsQuery: { refetch: () => effects.push('reload') }, ...overrides,
  };
  return { state, effects, globals, open: callback('openSavedDraft', globals) };
}
async function main() {
  const backupKey = (s, id = 'copy') => 'kurdlove:chat-draft-backup:v1:' + JSON.stringify([s, id]);
  await test('Unreadable drafts expose a text-free exact address without modifying data', async () => {
    const f = fixture(); f.memory.set(key(shared), '{private broken text'); const before = [...f.memory];
    const result = await f.drafts.listOtherChatDrafts(plain);
    assert.deepEqual(JSON.parse(JSON.stringify(result.targets)), [{ scope: shared, key: key(shared), raw: '{private broken text', kind: 'unreadable' }]);
    assert.equal(result.drafts.length, 0); assert.equal(result.unreadable, true);
    await f.drafts.validateChatDraftRecoveryTarget(plain, result.targets[0]); assert.deepEqual([...f.memory], before);
  });
  for (const active of ['missing', 'empty', 'readable', 'unreadable']) await test(`Copies discover original route when active draft is ${active}`, async () => {
    const f = fixture(); f.memory.set(backupKey(shared), '{original private copy'); f.memory.set(backupKey(shared, 'second'), 'second');
    if (active === 'empty' || active === 'readable') await save(f, shared, active === 'empty' ? '' : 'saved');
    if (active === 'unreadable') f.memory.set(key(shared), '{broken');
    const before = [...f.memory], result = await f.drafts.listOtherChatDrafts(plain);
    assert.equal(result.targets.length, active === 'readable' ? 0 : 1);
    if (result.targets.length) {
      assert.equal(result.targets[0].kind, active === 'unreadable' ? 'unreadable' : 'copies');
      await f.drafts.validateChatDraftRecoveryTarget(plain, result.targets[0]);
    }
    assert.deepEqual([...f.memory], before);
  });
  for (const mode of ['local', 'live']) for (const kind of ['unreadable', 'copies']) await test(`Changed or removed ${mode} ${kind} target cannot open`, async () => {
    const f = fixture(), current = scope([null, 'peer', null, null, null, null, null], mode), other = scope(['saved', 'peer', null, null, null, null, 'post'], mode);
    const targetKey = kind === 'unreadable' ? key(other) : backupKey(other);
    f.memory.set(targetKey, '{broken'); const candidate = (await f.drafts.listOtherChatDrafts(current)).targets[0];
    f.memory.set(targetKey, '{changed'); await assert.rejects(f.drafts.validateChatDraftRecoveryTarget(current, candidate));
    f.memory.delete(targetKey); await assert.rejects(f.drafts.validateChatDraftRecoveryTarget(current, candidate));
  });
  for (const other of [scope(['x', 'peer', null, null, null, null, null], 'live'), scope(['x', 'peer', null, null, null, null, null], 'local', 'foreign'), scope(['x', 'foreign', null, null, null, null, null], 'local', 'owner', 'foreign'), plain]) await test(`Recovery discovery never reads excluded scope ${other}`, async () => {
    const f = fixture(); f.memory.set(backupKey(other), 'private'); f.memory.set(key(other), 'private');
    f.state.hook = (phase, name) => { if (phase === 'read' && [key(other), backupKey(other)].includes(name)) throw Error('Excluded data accessed'); };
    const result = await f.drafts.listOtherChatDrafts(plain); assert.equal(result.targets.length, 0); assert.equal(result.unreadable, false);
    await assert.rejects(f.drafts.validateChatDraftRecoveryTarget(plain, { scope: other, key: backupKey(other), raw: 'private', kind: 'copies' }));
  });
  for (const patch of [{ key: 'foreign' }, { kind: 'other' }, { raw: null }, { scope: plain }, { key: backupKey(shared), kind: 'unreadable' }, { key: key(shared), kind: 'copies' }, { key: backupKey(shared, '') }, { key: 'kurdlove:chat-draft-backup:v1:[bad' }]) await test(`Forged recovery target rejected ${JSON.stringify(patch)}`, async () => {
    const f = fixture(); const candidate = { scope: shared, key: backupKey(shared), raw: 'private', kind: 'copies', ...patch };
    f.memory.set(candidate.key, candidate.raw); const before = [...f.memory];
    await assert.rejects(f.drafts.validateChatDraftRecoveryTarget(plain, candidate)); assert.deepEqual([...f.memory], before);
  });
  await test('Read failure reports incomplete discovery without inventing an unreadable target', async () => {
    const f = fixture(); f.memory.set(key(shared), '{broken'); f.memory.set(backupKey(shared), 'copy');
    f.state.hook = (phase, name) => { if (phase === 'read' && [key(shared), backupKey(shared)].includes(name)) throw Error('disk'); };
    const result = await f.drafts.listOtherChatDrafts(plain); assert.equal(result.targets.length, 0); assert.equal(result.unreadable, true);
  });
  await test('Malformed and noncanonical backup addresses cannot authorize reads', async () => {
    const f = fixture(); for (const suffix of ['{bad', JSON.stringify([shared, '']), JSON.stringify([shared, 'copy']) + ' ', JSON.stringify([null, 'copy']), JSON.stringify([shared, 'copy', 'extra'])]) f.memory.set('kurdlove:chat-draft-backup:v1:' + suffix, 'private');
    f.state.hook = (phase, name) => { if (phase === 'read' && name.startsWith('kurdlove:chat-draft-backup:')) throw Error('Unsafe read'); };
    assert.equal((await f.drafts.listOtherChatDrafts(plain)).targets.length, 0);
  });
  await test('Account deletion during target validation prevents navigation authorization', async () => {
    const f = fixture(), current = scope([null, 'peer', null, null, null, null, null], 'live'), other = scope(['saved', 'peer', null, null, null, null, 'post'], 'live');
    const targetKey = backupKey(other); f.memory.set(targetKey, 'copy'); const target = (await f.drafts.listOtherChatDrafts(current)).targets[0];
    f.state.hook = (phase, name) => { if (phase === 'read' && name === targetKey) f.memory.set('kurdlove:chat-draft-deletion:v1:' + JSON.stringify(['live', 'owner', 'https://fixture.invalid']), JSON.stringify({ version: 1, accountDeleted: true })); };
    await assert.rejects(f.drafts.validateChatDraftRecoveryTarget(current, target));
  });
  await test('Actual recovery callback validates recovery address and preserves original route', async () => {
    const f = ui(); await f.open({ scope: shared, kind: 'unreadable' });
    assert.deepEqual(f.effects.slice(0, 4), [['busy', true], 'flush', 'validate-recovery', 'flush']);
    assert.match(f.effects[4][1], /shareIntentId=intent-original/);
  });
  for (const fail of ['storage', 'departure']) await test(`Recovery route ${fail} prevents navigation`, async () => {
    const f = ui(); f.globals.validateChatDraftRecoveryTarget = async () => { if (fail === 'storage') throw Error('disk'); f.state.current = false; };
    await callback('openSavedDraft', f.globals)({ scope: shared, kind: 'copies' });
    assert.ok(!f.effects.some(e => Array.isArray(e) && e[0] === 'route')); assert.equal(f.globals.sendPending.current, false);
  });
  await test('Lists other original draft addresses without copying or writing', async () => {
    const f = fixture(); await save(f, plain, 'Current'); await save(f, shared, 'Shared draft'); const before = [...f.memory];
    const result = await f.drafts.listOtherChatDrafts(plain);
    assert.equal(result.unreadable, false); assert.equal(result.drafts.length, 1); assert.equal(result.drafts[0].text, 'Shared draft');
    assert.equal(result.drafts[0].scope, shared); assert.deepEqual([...f.memory], before);
    assert.equal((await f.drafts.listOtherChatDrafts(shared)).drafts[0].text, 'Current');
  });
  for (const target of [scope([null, 'peer', null, null, null, null, null], 'live'), scope([null, 'peer', null, null, null, null, null], 'local', 'other'), scope([null, 'other', null, null, null, null, null], 'local', 'owner', 'other')]) {
    await test(`Does not read foreign owner/mode/recipient ${target}`, async () => {
      const f = fixture(); f.memory.set(key(target), 'private unreadable');
      f.state.hook = (phase, name) => { if (phase === 'read' && name === key(target)) throw Error('Foreign data accessed'); };
      const result = await f.drafts.listOtherChatDrafts(plain); assert.equal(result.drafts.length, 0); assert.equal(result.unreadable, false);
      await assert.rejects(f.drafts.validateChatDraftResume(plain, { scope: target, raw: 'private unreadable', text: 'private' }));
    });
  }
  await test('Empty and whitespace drafts do not create recovery noise', async () => {
    const f = fixture(); await save(f, shared, '   '); assert.equal((await f.drafts.listOtherChatDrafts(plain)).drafts.length, 0);
  });
  await test('Corrupt record does not conceal valid drafts or get overwritten', async () => {
    const f = fixture(); await save(f, shared, 'Keep'); const bad = scope(['bad', 'peer', null, null, null, null, null]);
    f.memory.set(key(bad), '{broken'); const result = await f.drafts.listOtherChatDrafts(plain);
    assert.equal(result.unreadable, true); assert.equal(result.drafts.length, 1); assert.equal(f.memory.get(key(bad)), '{broken');
  });
  await test('Discovery waits for pending same-runtime writes', async () => {
    const f = fixture(), draft = await save(f, shared, 'Old'); draft.setText('Latest');
    assert.equal((await f.drafts.listOtherChatDrafts(plain)).drafts[0].text, 'Latest');
  });
  await test('Resume validates original bytes without modifying either draft', async () => {
    const f = fixture(); await save(f, shared, 'Saved'); const candidate = (await f.drafts.listOtherChatDrafts(plain)).drafts[0];
    const before = [...f.memory]; await f.drafts.validateChatDraftResume(plain, candidate); assert.deepEqual([...f.memory], before);
    const reopened = f.drafts.createChatDraft(candidate.scope, 'Wrong seed'); await reopened.start(); assert.equal(reopened.getSnapshot().text, 'Saved');
  });
  for (const change of ['changed', 'deleted', 'corrupt', 'same-text-new-generation']) await test(`Stale selection rejected: ${change}`, async () => {
    const f = fixture(), draft = await save(f, shared, 'Saved'), candidate = (await f.drafts.listOtherChatDrafts(plain)).drafts[0];
    if (change === 'deleted') f.memory.delete(key(shared));
    else if (change === 'corrupt') f.memory.set(key(shared), '{broken');
    else { draft.setText('Changed'); await draft.flush(); if (change === 'same-text-new-generation') { draft.setText('Saved'); await draft.flush(); } }
    await assert.rejects(f.drafts.validateChatDraftResume(plain, candidate));
  });
  await test('Consumed shared context and draft generation survive reopening', async () => {
    const f = fixture(), draft = await save(f, shared, 'Keep after attachment');
    const binding = await draft.captureSend('', true).persist(); await f.drafts.finalizeChatDraft(binding);
    const candidate = (await f.drafts.listOtherChatDrafts(plain)).drafts[0]; assert.equal(candidate.contextConsumed, true);
    await f.drafts.validateChatDraftResume(plain, candidate); const reopened = f.drafts.createChatDraft(shared); await reopened.start();
    assert.equal(reopened.getSnapshot().contextConsumed, true); assert.equal(reopened.getSnapshot().text, 'Keep after attachment');
    assert.equal((await reopened.captureSend('Keep after attachment').persist()).generation, binding.generation);
  });
  await test('Deleted account cannot list or resume drafts', async () => {
    const f = fixture(), target = scope(['Original', 'peer', null, null, null, null, 'post'], 'live'), current = scope([null, 'peer', null, null, null, null, null], 'live');
    await save(f, target, 'Private'); const candidate = (await f.drafts.listOtherChatDrafts(current)).drafts[0];
    await f.drafts.captureChatDraftDeletion('owner')(); await assert.rejects(f.drafts.listOtherChatDrafts(current));
    await assert.rejects(f.drafts.validateChatDraftResume(current, candidate));
  });
  await test('Leaving waits for current draft persistence and refuses failed writes', async () => {
    const f = fixture(), draft = await save(f, plain, 'Old'); draft.setText('Latest'); await draft.beforeLeave();
    assert.equal(JSON.parse(f.memory.get(key(plain))).text, 'Latest');
    f.state.hook = phase => { if (phase === 'write') throw Error('disk'); }; draft.setText('Unsaved');
    await assert.rejects(draft.beforeLeave()); assert.equal(draft.getSnapshot().text, 'Unsaved');
  });
  await test('Leaving cannot bypass a corrupt current draft', async () => {
    const f = fixture(); f.memory.set(key(plain), '{broken'); const draft = f.drafts.createChatDraft(plain);
    await assert.rejects(draft.beforeLeave()); assert.equal(f.memory.get(key(plain)), '{broken');
  });
  for (const platform of ['web', 'ios', 'android']) for (const intent of [false, true]) await test(`Exact route context roundtrip ${platform}, intent=${intent}`, () => {
    const parts = ['Original & Sorani ئ', 'peer', null, 'service', 'event', 'profile', 'post']; if (intent) parts.push('original-intent');
    const route = routes.chatDraftRoute(scope(parts), platform), url = new URL(route, 'https://test.invalid');
    const keys = ['draftMessage', 'userId', 'providerId', 'sharedServiceId', 'sharedEventId', 'sharedProfileId', 'sharedPostId', 'shareIntentId'];
    const actual = keys.slice(0, parts.length).map(key => url.searchParams.get(key));
    assert.deepEqual(actual, parts); assert.equal(url.pathname, '/messages/chat');
  });
  for (const bad of ['bad', JSON.stringify(['local', 'owner', 'peer', '{}', 'https://fixture.invalid']), scope(['x', 'peer']), scope(['', 'peer', null, null, null, null, null]), scope([null, null, null, null, null, null, null]), scope([{}, 'peer', null, null, null, null, null])]) await test(`Unsupported routes are not invented: ${bad}`, () => assert.equal(routes.chatDraftRoute(bad, 'web'), null));
  await test('Actual open callback flushes, validates, then navigates to original intent', async () => {
    const f = ui(); await f.open({ scope: shared }); assert.deepEqual(f.effects.slice(0, 3), [['busy', true], 'flush', 'validate']);
    assert.equal(f.effects[3], 'flush'); assert.match(f.effects[4][1], /shareIntentId=intent-original/); assert.equal(f.globals.sendPending.current, false);
  });
  await test('Edits during target validation must finish saving before navigation', async () => {
    const storage = fixture(), draft = await save(storage, plain, 'Original');
    const f = ui({ composerDraft: { beforeLeave: async () => { await draft.beforeLeave(); return true; } },
      validateChatDraftResume: async () => {
        storage.state.hook = phase => { if (phase === 'write') throw Error('disk'); };
        draft.setText('Last keystroke during validation');
      },
    });
    await f.open({ scope: shared }); assert.equal(draft.getSnapshot().text, 'Last keystroke during validation');
    assert.ok(!f.effects.some(effect => Array.isArray(effect) && effect[0] === 'route'));
    assert.equal(f.globals.sendPending.current, false);
  });
  for (const guard of ['isVoiceUploading', 'isPreparingVoice', 'recoveringLocalMessage', 'openingSavedDraft', 'sendPending', 'imagePending', 'recording', 'stale']) await test(`Actual route switch guard: ${guard}`, async () => {
    const f = ui(); if (guard === 'stale') f.state.current = false;
    else if (guard === 'recording') f.globals.audioRecorderState.isRecording = true;
    else if (guard.endsWith('Pending')) f.globals[guard].current = true;
    else f.globals[guard] = true;
    await callback('openSavedDraft', f.globals)({ scope: shared }); assert.deepEqual(f.effects, []);
  });
  for (const phase of ['flush', 'validate']) await test(`No navigation after ${phase} failure or departure`, async () => {
    for (const failure of [true, false]) {
      const f = ui(); const action = async () => { if (failure) throw Error('disk'); f.state.current = false; return true; };
      if (phase === 'flush') f.globals.composerDraft.beforeLeave = action; else f.globals.validateChatDraftResume = action;
      await callback('openSavedDraft', f.globals)({ scope: shared }); assert.ok(!f.effects.some(e => Array.isArray(e) && e[0] === 'route')); assert.equal(f.globals.sendPending.current, false);
    }
  });
  const failures = results.filter(r => r.status === 'FAIL');
  console.log(JSON.stringify({ checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
