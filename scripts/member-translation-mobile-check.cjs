const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { loadSource, variableInitializer } = require('./lib/isolated-source-test.cjs');
const base = 'rork-2026-main/expo/lib/translation/';
const globals = { AbortController, setTimeout, clearTimeout };
const sessionModule = loadSource(base + 'memberTranslationSession.ts', { globals });
const textModule = loadSource(base + 'memberTranslationText.ts', { globals, imports: { './memberTranslationSession': sessionModule } });
const serverFields = loadSource('supabase/candidates/b01-member-translation/contentFields.ts');
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const clone = value => JSON.parse(JSON.stringify(value));
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { resolve, reject, promise }; };
const results = [], cleanups = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
  finally { for (const cleanup of cleanups.splice(0)) cleanup(); }
}
function fixture(options = {}) {
  const scope = { project: 'https://synthetic-test.supabase.co', memberId: uid(1), sessionKey: 'test-session-1' };
  let current = true, allowed = true, responseMode = 'translated', decision = null;
  const calls = [], receipts = [];
  const policy = { version: 'synthetic-v1', provider: sessionModule.TRANSLATION_PROVIDER, model: sessionModule.TRANSLATION_MODEL,
    enabled: true, memberProcessingApproved: true, languageQualityApproved: true };
  const read = () => ({ policy: clone(policy), member: { id: scope.memberId, status: 'active', adultVerified: true }, consent: clone(decision) });
  const ports = {
    isCurrent: owner => current && owner.memberId === scope.memberId && owner.project === scope.project && owner.sessionKey === scope.sessionKey,
    async readStatus(owner, signal) { calls.push({ method: 'status', owner: clone(owner), signal }); return read(); },
    async decide(owner, version, granted, signal) {
      calls.push({ method: 'decide', version, granted, signal });
      decision = { id: uid(20 + receipts.length), memberId: owner.memberId, policyVersion: version,
        provider: policy.provider, granted, decidedAt: '2026-10-18T10:00:00.000Z', revokedAt: granted ? null : '2026-10-18T10:00:01.000Z' };
      receipts.push(clone(decision)); return clone(decision);
    },
  };
  const session = sessionModule.createMemberTranslationSession(ports, { enabled: true, ...options });
  session.setScope(scope); cleanups.push(() => session.dispose());
  const disclosure = { version: policy.version, provider: policy.provider, locale: 'en', paragraphs: ['Synthetic disclosure only. No real member data or provider request.'] };
  const input = { kind: 'post', id: uid(10), field: 'body', target: 'ckb', original: 'An exact original sentence, with its punctuation.', accessKey: 'post-revision-1' };
  const response = () => ({ status: responseMode, memberDisplayApproved: true, source: 'en', translation: 'دەقێکی تاقیکردنەوە', binding: {
    project: scope.project, memberId: scope.memberId, policyVersion: policy.version, consentId: decision?.id, kind: input.kind,
    id: input.id, field: input.field, target: input.target, original: input.original,
  } });
  const textPorts = { isAccessible: () => allowed,
    async translate(owner, reference, signal) { calls.push({ method: 'translate', owner: clone(owner), reference: clone(reference), signal }); return response(); } };
  const createText = (value = input, p = textPorts) => {
    const controller = textModule.createMemberTranslationText(session, value, p); cleanups.push(() => controller.dispose()); return controller;
  };
  const grant = async () => {
    assert.equal(await session.refresh(), true); assert.equal(session.beginReview(disclosure, 'en'), true);
    assert.equal(await session.grant(), true);
  };
  return { scope, policy, ports, session, disclosure, input, textPorts, createText, grant, read, response, calls, receipts,
    get decision() { return decision; }, set decision(value) { decision = value; },
    set current(value) { current = value; }, set allowed(value) { allowed = value; }, set responseMode(value) { responseMode = value; } };
}
async function main() {
  await test('Default-off session performs no status, consent or translation calls', async () => {
    const f = fixture({ enabled: false }); await f.session.refresh(); await f.session.grant(); await f.session.revoke();
    assert.equal(await f.createText().request(), false); assert.equal(f.calls.length, 0);
    assert.equal(variableInitializer('rork-2026-main/expo/app/settings-detail.tsx', 'COMMUNITY_LANGUAGE_TOOLS_AVAILABLE').node.getText(), 'false');
  });
  await test('Reading status or a legacy autoTranslate value never grants consent', async () => {
    const f = fixture(); f.policy.autoTranslate = true;
    await f.session.refresh(); assert.equal(f.session.getSnapshot().granted, false);
    assert.equal(await f.session.grant(), false); assert.equal(f.calls.filter(c => c.method === 'decide').length, 0);
  });
  await test('Explicit current localized review, receipt and readback are required before enabling display', async () => {
    const f = fixture(); await f.grant();
    assert.equal(f.session.getSnapshot().granted, true); assert.equal(f.receipts.length, 1);
    assert.deepEqual(f.calls.map(c => c.method), ['status', 'decide', 'status']);
    assert.equal(f.session.getSnapshot().review, null);
  });
  for (const kind of ['version', 'provider', 'locale', 'empty', 'long', 'many']) await test(`Invalid ${kind} disclosure cannot create consent`, async () => {
    const f = fixture(); await f.session.refresh(); const copy = clone(f.disclosure);
    if (kind === 'version') copy.version = 'old'; if (kind === 'provider') copy.provider = 'other'; if (kind === 'locale') copy.locale = 'ckb';
    if (kind === 'empty') copy.paragraphs = []; if (kind === 'long') copy.paragraphs = ['a'.repeat(1501)]; if (kind === 'many') copy.paragraphs = Array(9).fill('copy');
    assert.equal(f.session.beginReview(copy, 'en'), false); assert.equal(await f.session.grant(), false);
  });
  await test('Review is snapshotted; dismissing it or changing session invalidates approval', async () => {
    const f = fixture(); await f.session.refresh(); f.session.beginReview(f.disclosure, 'en');
    f.disclosure.paragraphs[0] = 'replaced'; assert.notEqual(f.session.getSnapshot().review.paragraphs[0], 'replaced');
    assert.ok(Object.isFrozen(f.session.getSnapshot().review.paragraphs));
    f.session.dismissReview(); assert.equal(await f.session.grant(), false);
    f.session.beginReview(f.disclosure, 'en'); f.session.setScope({ ...f.scope, sessionKey: 'new' }); assert.equal(await f.session.grant(), false);
  });
  await test('PostgreSQL UTC microseconds work without permissive native date parsing', async () => {
    const f = fixture(); await f.grant(); f.decision = { ...f.decision, decidedAt: '2026-10-18T10:00:00.123456Z' };
    await f.session.refresh(); assert.equal(f.session.getSnapshot().granted, true);
    for (const invalid of ['yesterday', '2026-02-31T10:00:00Z', '2026-10-18 10:00:00', '2026-10-18T10:00:00+02:00']) {
      f.decision = { ...f.decision, decidedAt: invalid }; await f.session.refresh(); assert.equal(f.session.getSnapshot().granted, false);
    }
  });
  for (const kind of ['disabled', 'privacy', 'quality', 'foreign', 'minor', 'receipt', 'stale', 'provider']) await test(`Server ${kind} status cannot authorize translation`, async () => {
    const f = fixture(); await f.grant(); const value = f.read();
    if (kind === 'disabled') value.policy.enabled = false; if (kind === 'privacy') value.policy.memberProcessingApproved = false;
    if (kind === 'quality') value.policy.languageQualityApproved = false; if (kind === 'foreign') value.member.id = uid(2);
    if (kind === 'minor') value.member.adultVerified = false; if (kind === 'receipt') value.consent.memberId = uid(2);
    if (kind === 'stale') value.policy.version = 'synthetic-v2'; if (kind === 'provider') value.policy.provider = 'other';
    f.ports.readStatus = async () => value; await f.session.refresh(); assert.equal(f.session.getSnapshot().granted, false);
    assert.equal(await f.createText().request(), false);
  });
  await test('Duplicate grant taps are single-flight; no optimistic enable while a write is pending', async () => {
    const f = fixture(); await f.session.refresh(); f.session.beginReview(f.disclosure, 'en');
    const delay = deferred(), original = f.ports.decide; f.ports.decide = async (...args) => { await delay.promise; return original(...args); };
    const first = f.session.grant(); assert.equal(f.session.getSnapshot().granted, false);
    assert.equal(await f.session.grant(), false); assert.equal(await f.session.revoke(), false);
    delay.resolve(); assert.equal(await first, true); assert.equal(f.receipts.length, 1);
  });
  await test('Unknown grant outcome remains disabled and does not retry automatically', async () => {
    const f = fixture(); await f.session.refresh(); f.session.beginReview(f.disclosure, 'en');
    const original = f.ports.decide; f.ports.decide = async (...args) => { await original(...args); throw new Error('lost response with private detail'); };
    assert.equal(await f.session.grant(), false); assert.equal(f.session.getSnapshot().granted, false);
    assert.doesNotMatch(JSON.stringify(f.session.getSnapshot()), /private detail/); assert.equal(f.receipts.length, 1);
    await f.session.refresh(); assert.equal(f.session.getSnapshot().granted, true);
  });
  await test('Withdrawal immediately clears displayed and pending text before server confirmation', async () => {
    const f = fixture(); await f.grant(); const text = f.createText(); await text.request();
    const delay = deferred(), original = f.ports.decide;
    f.ports.decide = async (...args) => { await delay.promise; return original(...args); };
    const task = f.session.revoke(); assert.equal(text.getSnapshot().text, f.input.original);
    assert.equal(text.getSnapshot().canTranslate, false); assert.equal(f.session.getSnapshot().revocationUnconfirmed, true);
    delay.resolve(); assert.equal(await task, true); assert.equal(f.session.getSnapshot().revocationUnconfirmed, false);
    assert.equal(f.session.getSnapshot().granted, false);
  });
  await test('Failed withdrawal remains blocked through status refresh and can be explicitly retried', async () => {
    const f = fixture(); await f.grant(); const original = f.ports.decide;
    f.ports.decide = async () => { throw new Error('offline'); }; assert.equal(await f.session.revoke(), false);
    await f.session.refresh(); assert.equal(f.session.getSnapshot().granted, false); assert.equal(f.session.getSnapshot().revocationUnconfirmed, true);
    f.ports.decide = original; assert.equal(await f.session.revoke(), true); assert.equal(f.session.getSnapshot().revocationUnconfirmed, false);
  });
  await test('Disabled processing still permits withdrawal of an existing receipt', async () => {
    const f = fixture(); await f.grant(); f.policy.enabled = false; await f.session.refresh();
    assert.equal(await f.session.revoke(), true); assert.equal(f.decision.granted, false);
  });
  await test('A concurrent newer grant is not reported as successful withdrawal or re-enabled', async () => {
    const f = fixture(); await f.grant(); const old = clone(f.decision), original = f.ports.decide;
    f.ports.decide = async (...args) => { const result = await original(...args); f.decision = { ...old, id: uid(99) }; return result; };
    assert.equal(await f.session.revoke(), false); assert.equal(f.session.getSnapshot().granted, false);
    assert.equal(f.session.getSnapshot().revocationUnconfirmed, true);
  });
  for (const operation of ['status', 'grant', 'revoke']) await test(`Account change during ${operation} cannot leak a late result`, async () => {
    const f = fixture(); if (operation === 'revoke') await f.grant(); else await f.session.refresh();
    if (operation === 'grant') f.session.beginReview(f.disclosure, 'en');
    const delay = deferred();
    if (operation === 'status') f.ports.readStatus = () => delay.promise; else f.ports.decide = () => delay.promise;
    const task = operation === 'status' ? f.session.refresh() : operation === 'grant' ? f.session.grant() : f.session.revoke();
    f.current = false; f.session.setScope(null); delay.resolve(f.read());
    assert.equal(await task, false); assert.equal(f.session.getSnapshot().scopeKey, null); assert.equal(f.session.getSnapshot().granted, false);
  });
  await test('A hanging port is bounded; background and disposal abort without resurrecting state', async () => {
    const f = fixture({ timeoutMs: 100 }); f.ports.readStatus = () => new Promise(() => {});
    assert.equal(await f.session.refresh(), false); assert.equal(f.session.getSnapshot().phase, 'error');
    const pending = f.session.refresh(); f.session.suspend(); assert.equal(await pending, false);
    f.session.dispose(); assert.equal(f.session.getSnapshot().scopeKey, null);
  });
  await test('Consent freshness expiry removes translations; it does not auto-send or cut off disclosure reading', async () => {
    const f = fixture({ freshnessMs: 100 }); await f.session.refresh(); f.session.beginReview(f.disclosure, 'en');
    await new Promise(resolve => setTimeout(resolve, 130)); assert.ok(f.session.getSnapshot().review);
    assert.equal(await f.session.grant(), true); const text = f.createText(); await text.request();
    await new Promise(resolve => setTimeout(resolve, 130)); assert.equal(text.getSnapshot().text, f.input.original);
    assert.equal(f.session.getSnapshot().granted, false); assert.equal(f.calls.filter(c => c.method === 'translate').length, 1);
  });
  await test('One selected reference is sent, with no original text, email, consent override or access key', async () => {
    const f = fixture(); await f.grant(); const text = f.createText();
    assert.equal(await text.request(), true); assert.equal(text.getSnapshot().phase, 'translated');
    assert.deepEqual(f.calls.find(c => c.method === 'translate').reference, { kind: 'post', id: f.input.id, field: 'body', target: 'ckb' });
    text.showOriginal(); assert.equal(text.getSnapshot().text, f.input.original);
    assert.equal(f.calls.filter(c => c.method === 'translate').length, 1);
  });
  for (const [kind, field] of [['post','body'],['comment','body'],['message','body'],['profile','bio'],['profile','about'],['event','title'],['event','description'],['service','title'],['service','description']]) {
    await test(`${kind}.${field}: mobile allowlist agrees with server; sibling fields never substituted`, async () => {
      assert.ok(serverFields.translationField(kind, field)); const f = fixture(); Object.assign(f.input, { kind, field });
      await f.grant(); assert.equal(await f.createText().request(), true);
    });
  }
  for (const [kind, field] of [['profile','display_name'],['profile','email'],['post','title'],['story','body'],['constructor','body']]) {
    await test(`Unconnected/private ${kind}.${field} makes no translation call`, async () => {
      const f = fixture(); await f.grant(); assert.equal(await f.createText({ ...f.input, kind, field }).request(), false);
      assert.equal(f.calls.filter(c => c.method === 'translate').length, 0);
    });
  }
  for (const defect of ['review-required','approval','project','member','version','receipt','kind','id','field','target','original','source','empty','long','control']) {
    await test(`Response with ${defect} mismatch keeps the exact original`, async () => {
      const f = fixture(); await f.grant(); const raw = f.response();
      if (defect === 'review-required') { raw.status = 'review-required'; raw.semanticAcceptance = false; }
      else if (defect === 'approval') raw.memberDisplayApproved = false;
      else if (defect === 'project') raw.binding.project = 'https://other.supabase.co';
      else if (defect === 'member') raw.binding.memberId = uid(2);
      else if (defect === 'version') raw.binding.policyVersion = 'old';
      else if (defect === 'receipt') raw.binding.consentId = uid(99);
      else if (['kind','id','field','target','original'].includes(defect)) raw.binding[defect] = 'wrong';
      else if (defect === 'source') raw.source = 'ckb'; else if (defect === 'empty') raw.translation = ' ';
      else if (defect === 'long') raw.translation = 'a'.repeat(6001); else if (defect === 'control') raw.translation = '\0private';
      f.textPorts.translate = async () => raw; const text = f.createText();
      assert.equal(await text.request(), false); assert.equal(text.getSnapshot().text, f.input.original);
      assert.equal(text.getSnapshot().phase, 'error');
    });
  }
  for (const change of ['account','session','background','access','revoke','cancel','dispose']) await test(`Late translation cannot survive ${change}`, async () => {
    const f = fixture(); await f.grant(); const delay = deferred(); f.textPorts.translate = () => delay.promise;
    const text = f.createText(), task = text.request(); await tick(); const response = f.response();
    if (change === 'account') f.current = false;
    if (change === 'session') f.session.setScope({ ...f.scope, sessionKey: 'new-session' });
    if (change === 'background') f.session.suspend(); if (change === 'access') f.allowed = false;
    if (change === 'revoke') await f.session.revoke(); if (change === 'cancel') text.showOriginal(); if (change === 'dispose') text.dispose();
    delay.resolve(response); assert.equal(await task, false); assert.notEqual(text.getSnapshot().phase, 'translated');
    if (['account','session','access','dispose'].includes(change)) assert.equal(text.getSnapshot().text, '');
  });
  await test('Duplicate translate taps make one call; cancellation does not imply a provider refund', async () => {
    const f = fixture(); await f.grant(); const delay = deferred(); f.textPorts.translate = async () => { f.calls.push({method:'translate'}); return delay.promise; };
    const text = f.createText(), task = text.request(); await tick(); assert.equal(await text.request(), false);
    text.showOriginal(); delay.resolve(f.response()); assert.equal(await task, false);
    assert.equal(f.calls.filter(c => c.method === 'translate').length, 1); assert.equal(text.getSnapshot().text, f.input.original);
  });
  await test('Cancellation before dispatch prevents even an abort-ignoring port from being invoked', async () => {
    const f = fixture(); await f.grant(); const text = f.createText();
    const pending = text.request(); text.showOriginal(); assert.equal(await pending, false);
    assert.equal(f.calls.filter(c => c.method === 'translate').length, 0);
  });
  await test('Input is immutable and component lifecycle cannot reuse a different text as the original', async () => {
    const f = fixture(); await f.grant(); const text = f.createText(); const before = f.input.original;
    f.input.original = 'Edited original'; assert.equal(await text.request(), false); assert.equal(text.getSnapshot().text, before);
    text.dispose(); const replacement = f.createText(); assert.equal(await replacement.request(), true);
  });
  const sources = [base + 'memberTranslationSession.ts', base + 'memberTranslationText.ts',
    'rork-2026-main/expo/components/translation/MemberTranslationControls.tsx', 'rork-2026-main/expo/lib/i18n/soraniManual.ts'];
  const receipt = { recordedAt: new Date().toISOString(), taskId: 'B01', status: results.every(r => r.status === 'PASS') ? 'LOCAL_MOBILE_FLOW_PASS' : 'FAIL',
    results, passedGroups: results.filter(r => r.status === 'PASS').length, totalGroups: results.length,
    sources: sources.map(path => ({ path, sha256: crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex') })),
    testSha256: crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex'),
    liveRequests: 0, realMemberData: false, activation: false, deployment: false,
    limits: ['Ports and identity are synthetic. No gateway, real session, consent RPC or provider was called.',
      'Components are not mounted in routes. Account, AppState, access invalidation and reviewed localized disclosure must be wired before activation.',
      'A future gateway must bind approved output to authenticated member, receipt, policy, field and original text. Pilot review-required output remains blocked.',
      'Withdrawal is confirmed only by a verified receipt/readback. A lost write response remains visibly unconfirmed; no cross-device atomicity is claimed.',
      'Consent/disclosure language and native accessibility require human review. No physical mobile or general Sorani acceptance.'] };
  if (process.argv.includes('--write-receipt')) fs.writeFileSync('docs/verification/b01-cloudflare-pilot-2026-10-16/local-mobile-consent-2026-10-18.json', JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify(receipt, null, 2));
  if (receipt.status === 'FAIL') process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { fixture, sessionModule, textModule };
