const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');
const { PGlite } = require('@electric-sql/pglite');
const { pgcrypto } = require('@electric-sql/pglite/contrib/pgcrypto');
const { fixture, load, sha, id } = require('./admin-language-workflow-fixture.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const root = path.resolve(__dirname, '..'), cache = new Map(), dir = 'supabase/candidates/c02-language-release/';
const nodeFiles = ['apiAccess.ts', 'apiTransport.ts', 'apiServer.ts', 'apiCommit.ts'];
function nodeLoad(file) {
  file = path.resolve(root, file);
  if (!nodeFiles.some(name => file === path.resolve(root, dir, name))) return load(file);
  if (cache.has(file)) return cache.get(file);
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  new Function('require', 'module', 'exports', code)(name => {
    if (['node:crypto', 'node:util', 'node:async_hooks'].includes(name)) return require(name);
    assert.ok(name.startsWith('.')); return nodeLoad(path.resolve(path.dirname(file), name));
  }, module, module.exports);
  cache.set(file, module.exports); return module.exports;
}
const { createNodeLanguageReleaseApiServer } = nodeLoad(dir + 'apiServer.ts');
const { createLanguageReleaseApiAccess } = nodeLoad(dir + 'apiAccess.ts');
const { createLanguageReleaseRpc } = nodeLoad(dir + 'apiTransport.ts');
const { loadSavedLanguageDraft } = load('apps/web/app/admin/languageSavedDraft.ts');
const checks = [], copy = value => JSON.parse(JSON.stringify(value));
let serial = 12000;
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
async function main() {
  const out = outputPath(process.argv.slice(2)); fs.mkdirSync(out, { recursive: true });
  assert.ok(!fs.existsSync(path.join(out, 'checks.json')), 'Preserve prior attempts');
  const f = await fixture({ db: new PGlite({ extensions: { pgcrypto } }) }), build = f.config.build;
  const key = crypto.randomBytes(32), keyId = id(11000), origin = 'https://fixture.invalid';
  const actor = { subject: f.actor, role: 'authenticated', aal: 'aal1', expiresAt: Math.floor(Date.now() / 1000) + 3600 };
  const claims = { sub: actor.subject, role: actor.role, aal: actor.aal, exp: actor.expiresAt,
    iss: origin + '/auth/v1', aud: 'authenticated' };
  const jwt = body => Buffer.from('{}').toString('base64url') + '.' + Buffer.from(JSON.stringify(body)).toString('base64url') + '.fixture';
  const token = jwt(claims), publicKey = 'sb_publishable_isolated_test_only';
  const config = { enabled: true, build, adminOrigin: origin, basePath: '/release', authOrigin: origin, publicKey, producer: { keyId, key } };
  const names = ['admin_language_release_read', 'admin_language_release_evidence', 'admin_language_release_commit'];
  const sign = (purpose, request, patch = {}, signingKey = key, domain = purpose) => {
    const issuedAt = Math.floor(Date.now() / 1000);
    const payload = JSON.stringify({ format: `kurdlove.language-release-${purpose}.v1`, keyId, issuedAt, expiresAt: issuedAt + 60,
      actorId: actor.subject, actorExpiresAt: actor.expiresAt, request, ...patch });
    return { payload, proof: crypto.createHmac('sha256', signingKey).update(`KurdLove/C02/${domain}/v1\n`).update(payload).digest('hex') };
  };
  const rpc = async (name, packet, identity = claims, role = 'authenticated') => {
    assert.ok(names.includes(name) && ['authenticated', 'anon', 'service_role'].includes(role));
    try {
      await f.db.exec('begin'); await f.sql("select set_config('request.jwt.claims',$1,true)", [JSON.stringify(identity)]);
      await f.db.exec(`set local role ${role}`);
      const rows = await f.sql(`select public.${name}($1,$2) value`, [packet.payload, packet.proof]);
      await f.db.exec('commit'); return rows[0].value;
    } catch (error) { await f.db.exec('rollback'); throw error; }
  };
  const snapshot = async () => {
    const tables = await f.sql("select schemaname,tablename from pg_tables where schemaname like 'language_%' order by 1,2");
    const values = {};
    for (const { schemaname, tablename } of tables) {
      assert.match(schemaname + '.' + tablename, /^[a-z_.]+$/);
      values[schemaname + '.' + tablename] = sha(JSON.stringify(await f.sql(
        `select to_jsonb(t) row from ${schemaname}.${tablename} t order by to_jsonb(t)::text collate "C"`)));
    }
    return values;
  };
  const denied = async (name, packet, code, identity, role) => {
    const before = await snapshot();
    await assert.rejects(() => rpc(name, packet, identity, role), error => { assert.equal(error.code, code, error.message); return true; });
    assert.deepEqual(await snapshot(), before, 'Rejected request changed persistent language rows');
  };
  const check = async (name, run) => {
    try { await run(); checks.push({ name, status: 'PASS' }); }
    catch (error) { checks.push({ name, status: 'FAIL', code: error.code, detail: error.message }); throw error; }
  };
  let queue = Promise.resolve(), hook, responseHook, authHook, lostMethod;
  const requests = [], responses = [];
  const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
  const fetcher = async (url, init) => {
    assert.equal(new URL(url).origin, origin, 'No external endpoint permitted in fixture');
    const headers = new Headers(init.headers), authorization = headers.get('Authorization');
    const identity = JSON.parse(Buffer.from(authorization.slice(7).split('.')[1], 'base64url'));
    assert.equal(init.redirect, 'error'); assert.equal(init.credentials, 'omit'); assert.equal(init.cache, 'no-store');
    assert.equal(headers.get('apikey'), publicKey);
    if (new URL(url).pathname === '/auth/v1/user') {
      assert.equal(init.method, 'GET'); if (authHook) await authHook(identity, init.signal);
      return json({ id: identity.sub });
    }
    assert.equal(init.method, 'POST'); assert.equal(headers.get('Content-Profile'), 'public');
    const name = new URL(url).pathname.slice('/rest/v1/rpc/'.length); assert.ok(names.includes(name));
    const packet = JSON.parse(init.body), envelope = JSON.parse(packet.payload);
    assert.equal(envelope.preparation?.observations.actorId ?? envelope.actorId, identity.sub);
    assert.equal(envelope.preparation?.observations.actorExpiresAt ?? envelope.actorExpiresAt, identity.exp);
    requests.push({ name, operation: envelope.request?.operation, requestId: envelope.request?.requestId, actor: identity.sub });
    const work = queue.then(async () => {
      try {
        if (hook) await hook(name, packet, identity);
        let result = await rpc(name, packet, identity);
        if (responseHook) result = await responseHook(name, result);
        if (lostMethod === name) { lostMethod = undefined; throw new TypeError('Synthetic private transport failure'); }
        return json(result);
      } catch (error) {
        if (error instanceof TypeError) throw error;
        return json({ code: error.code, message: error.message, details: 'PRIVATE database detail', hint: 'PRIVATE SQL hint' },
          /^PT\d{3}$/.test(error.code) ? Number(error.code.slice(2)) : 503);
      }
    });
    queue = work.catch(() => {}); return work;
  };
  const server = createNodeLanguageReleaseApiServer(config, fetcher);
  const call = async (route, body, opts = {}) => {
    const headers = { Authorization: 'Bearer ' + (opts.token ?? token), Origin: origin,
      'Content-Type': route === 'evidence' ? 'application/octet-stream' : 'application/json', ...opts.headers };
    const response = await server.handle(new Request(origin + '/release/' + route, { method: 'POST', headers,
      body: route === 'evidence' ? body : JSON.stringify(body), signal: opts.signal }));
    const value = await response.json(); responses.push(value); return { status: response.status, value };
  };
  const client = f.create({ session: async () => ({ actorId: f.actor, token }), fetch: async (url, init) => {
    if (new URL(url).pathname.startsWith('/release/')) return server.handle(new Request(url, init));
    const headers = new Headers(init.headers); headers.set('Authorization', 'Bearer ' + f.token);
    return f.dispatch(url, { ...init, headers });
  } });
  const savedDraft = async (label, submit = true) => {
    let saved = await loadSavedLanguageDraft(client, (await client.write({ operation: 'create', base: f.config.base, changes: [
      { id: f.proposal.changes[0].id, field: 'translation', value: label },
      { id: f.proposal.changes[0].id, field: 'comment', value: 'PRIVATE read boundary comment' },
    ] })).draftId, () => true);
    if (submit) {
      await client.write({ operation: 'submit', draftId: saved.draft.draftId, expectedRevision: saved.draft.revision });
      saved = await loadSavedLanguageDraft(client, saved.draft.draftId, () => true);
    }
    return saved;
  };
  const evidenceRequest = (saved, body, patch = {}) => ({ scope: build.scope, requestId: id(serial++), draftId: saved.draft.draftId,
    reviewedRevision: saved.draft.revision, snapshotHash: saved.draft.snapshotHash, sha256: sha(body), bodyBase64: Buffer.from(body).toString('base64'), ...patch });
  const approve = async (saved, body) => {
    await client.upload({ draftId: saved.draft.draftId, reviewedRevision: saved.draft.revision,
      snapshotHash: saved.draft.snapshotHash, sha256: sha(body) }, body);
    await client.write({ operation: 'record-review', draftId: saved.draft.draftId, expectedRevision: saved.draft.revision,
      snapshotHash: saved.draft.snapshotHash, review: { kind: 'self-review', reviewer: 'Isolated local reviewer',
        evidenceHash: sha(body), reviewedAt: new Date().toISOString(), confirmations: { linguistic: true, context: true, critical: true } } });
    saved = await loadSavedLanguageDraft(client, saved.draft.draftId, () => true);
    await client.write({ operation: 'approve', draftId: saved.draft.draftId, expectedRevision: saved.draft.revision,
      reviewEvidenceId: saved.revision.reviewEvidenceId });
    return loadSavedLanguageDraft(client, saved.draft.draftId, () => true);
  };
  const command = (operation, patch = {}) => ({ format: 'kurdlove.language-release-command.v1', scope: build.scope,
    requestId: id(serial++), expectedSequence: 0, reason: 'Local fixed API acceptance only', operation, ...patch });
  const stateQuery = { format: 'kurdlove.language-release-state.v1', scope: build.scope };
  const readQuery = { operation: 'state', scope: build.scope };
  const disposable = [];
  let completed = false;
  try {
    await f.db.exec('create schema extensions; create extension pgcrypto with schema extensions;');
    for (const file of ['apiCommit.sql', 'apiAccess.sql']) await f.db.exec(fs.readFileSync(dir + file, 'utf8'));
    await check('Read/upload roles are NOLOGIN, nonprivileged, separate from the writer and create no key', async () => {
      const rows = await f.sql("select rolname,rolcanlogin,rolinherit,rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls from pg_roles where rolname in ('language_release_api_reader','language_release_api_evidence')");
      assert.equal(rows.length, 2); for (const row of rows) assert.ok(Object.entries(row).every(([k, v]) => k === 'rolname' || v === false));
      for (const role of rows.map(r => r.rolname)) {
        assert.equal((await f.sql("select pg_has_role($1,'language_release_executor','MEMBER') v", [role]))[0].v, false);
        assert.equal((await f.sql("select pg_has_role('authenticated',$1,'MEMBER') v", [role]))[0].v, false);
      }
      assert.equal((await f.sql('select count(*)::int n from language_release_api_private.producer_keys'))[0].n, 0);
    });
    await f.sql('insert into language_release_api_private.producer_keys(scope,key_id,secret) values($1,$2,$3)', [build.scope, keyId, key]);
    await check('Disabled key blocks reads, and disabled server performs no Auth or RPC calls', async () => {
      await denied(names[0], sign('read', readQuery), 'PT403');
      let calls = 0; const disabled = createNodeLanguageReleaseApiServer({ ...config, enabled: undefined }, async () => { calls++; });
      const response = await disabled.handle(new Request(origin + '/release/state', { method: 'POST' }));
      assert.equal(response.status, 503); assert.equal(calls, 0); disabled.close();
    });
    await f.db.exec('update language_release_api_private.producer_keys set enabled=true');
    await check('Anonymous/service callers, missing/expired sessions and foreign user are refused without writes', async () => {
      for (const name of names.slice(0, 2)) {
        const packet = sign(name === names[0] ? 'read' : 'evidence', readQuery);
        for (const role of ['anon', 'service_role']) await denied(name, packet, '42501', {}, role);
        await denied(name, packet, 'PT401', { ...claims, exp: undefined });
        await denied(name, packet, 'PT401', { ...claims, exp: 0 });
        await denied(name, packet, 'PT403', { ...claims, sub: id(2) });
      }
    });
    await check('Readers and evidence uploaders cannot read keys, approve drafts, write releases or escalate role', async () => {
      for (const role of ['authenticated', 'language_release_api_reader', 'language_release_api_evidence']) {
        await f.sql("select set_config('request.jwt.claims',$1,false)", [JSON.stringify(claims)]);
        await f.sql("select set_config('kurdlove.language_release_scope',$1,false)", [build.scope]);
        await f.db.exec('set role ' + role);
        try {
          for (const sql of ['select secret from language_release_api_private.producer_keys',
            "update language_private.drafts set revision=revision+1", "update language_release_private.heads set value=jsonb_set(value,'{sequence}','1')",
            "delete from language_release_private.evidence", "insert into language_release_private.audit(scope) values('x')"])
            await assert.rejects(() => f.db.exec(sql), { code: '42501' });
        } finally { await f.db.exec('reset role'); }
      }
    });
    await check('Read proofs bind purpose, key, bytes, actor, scope and a short unexpired window', async () => {
      await denied(names[0], sign('read', readQuery, {}, crypto.randomBytes(32)), 'PT403');
      await denied(names[0], sign('read', readQuery, {}, key, 'commit'), 'PT403');
      for (const patch of [{ keyId: id(3) }, { actorId: id(3) }, { actorExpiresAt: actor.expiresAt + 1 },
        { issuedAt: Math.floor(Date.now() / 1000) + 20 }, { expiresAt: Math.floor(Date.now() / 1000) - 1 },
        { expiresAt: Math.floor(Date.now() / 1000) + 100 }]) await denied(names[0], sign('read', readQuery, patch), 'PT403');
      await denied(names[0], sign('read', { ...readQuery, scope: 'b'.repeat(64) }), 'PT503');
      const packet = sign('read', readQuery);
      await denied(names[0], { ...packet, payload: packet.payload + ' ' }, 'PT403');
      await denied(names[0], { ...packet, proof: 'A'.repeat(64) }, 'PT400');
    });
    await check('Only exact named read operations are available; no query, table, null UUID or malformed JSON', async () => {
      for (const query of [{ ...readQuery, table: 'profiles' }, { operation: 'sql', scope: build.scope },
        { operation: 'context', scope: build.scope, requestId: null },
        { operation: 'source', scope: build.scope, draftId: id(4), revision: 1.5 },
        { operation: 'artifact', scope: build.scope, sha256: 'x' }]) await denied(names[0], sign('read', query), 'PT400');
      await denied(names[0], { payload: '{', proof: 'a'.repeat(64) }, 'PT400');
      await denied(names[0], { payload: 'x'.repeat(4097), proof: 'a'.repeat(64) }, 'PT400');
    });
    await check('State and consistent head/actor/request context perform no persistent write', async () => {
      const before = await snapshot(), head = { sequence: 0, release: { scope: build.scope, active: null, fallback: null } };
      assert.deepEqual(await rpc(names[0], sign('read', readQuery)), head);
      const context = await rpc(names[0], sign('read', { ...readQuery, operation: 'context', requestId: id(serial++) }));
      assert.deepEqual(context, { build, actorId: actor.subject, actorExpiresAt: actor.expiresAt, head, receipt: null });
      assert.equal(await rpc(names[0], sign('read', { ...readQuery, operation: 'artifact', sha256: 'c'.repeat(64) })), null);
      assert.deepEqual(await snapshot(), before);
      assert.deepEqual(await client.state(), head);
    });
    let first = await savedDraft('Actual API translation one');
    const body = Buffer.from('PRIVATE synthetic review bytes one');
    const upload = evidenceRequest(first, body);
    await check('Exact submitted source is read with digest and no fabricated evidence', async () => {
      const before = await snapshot();
      const source = await rpc(names[0], sign('read', { operation: 'source', scope: build.scope, draftId: first.draft.draftId, revision: 2 }));
      assert.deepEqual(source.saved, { draft: first.draft, revision: { ...first.revision, reviewEvidence: null, reviewEvidenceId: null }, cells: first.items });
      assert.equal(source.snapshotDigest, first.draft.snapshotHash); assert.equal(source.evidence, null);
      assert.deepEqual(await snapshot(), before);
    });
    await check('Evidence rejects altered hash, snapshot, revision, malformed metadata and noncanonical base64', async () => {
      for (const [patch, code] of [[{ sha256: 'b'.repeat(64) }, 'PT409'], [{ snapshotHash: 'b'.repeat(64) }, 'PT409'],
        [{ reviewedRevision: 1 }, 'PT409'], [{ requestId: null }, 'PT400'], [{ draftId: null }, 'PT400'],
        [{ bodyBase64: upload.bodyBase64 + '\n' }, 'PT400'], [{ bodyBase64: '' }, 'PT400'], [{ extra: true }, 'PT400']])
        await denied(names[1], sign('evidence', { ...upload, ...patch }), code);
      await denied(names[1], sign('evidence', upload, {}, key, 'read'), 'PT403');
    });
    await check('Evidence bytes and exact revision binding commit atomically; same request replays without writes', async () => {
      const result = await rpc(names[1], sign('evidence', upload));
      assert.deepEqual(result, { sha256: sha(body), bytes: body.length, replayed: false });
      const after = await snapshot();
      assert.deepEqual(await rpc(names[1], sign('evidence', upload)), { ...result, replayed: true });
      assert.deepEqual(await snapshot(), after);
      await denied(names[1], sign('evidence', { ...upload, snapshotHash: 'c'.repeat(64) }), 'PT409');
      const stored = await f.sql('select e.body,b.draft_id,b.reviewed_revision,b.snapshot_hash,b.actor_id from language_release_private.evidence e join language_release_private.evidence_bindings b using(scope,sha256)');
      assert.equal(stored.length, 1); assert.deepEqual(Buffer.from(stored[0].body), body);
      assert.equal(stored[0].draft_id, first.draft.draftId); assert.equal(stored[0].snapshot_hash, first.draft.snapshotHash);
      assert.equal(stored[0].actor_id, actor.subject);
    });
    await check('Evidence failure after each insert and at deferred commit rolls back both rows', async () => {
      for (const [table, deferredCommit] of [['evidence', false], ['evidence_bindings', false], ['evidence_bindings', true]]) {
        await f.db.exec("create function public.c02_evidence_fault() returns trigger language plpgsql as $$ begin raise exception 'PRIVATE injected fault'; end $$;");
        await f.db.exec(`create ${deferredCommit ? 'constraint ' : ''}trigger c02_evidence_fault after insert on language_release_private.${table}
          ${deferredCommit ? 'deferrable initially deferred' : ''} for each row execute function public.c02_evidence_fault()`);
        try { await denied(names[1], sign('evidence', evidenceRequest(first, Buffer.from('Fault ' + table + deferredCommit))), deferredCommit ? 'P0001' : 'PT503'); }
        finally { await f.db.exec(`drop trigger c02_evidence_fault on language_release_private.${table}; drop function public.c02_evidence_fault();`); }
      }
    });
    await check('Signed proof expiring during evidence insertion rolls back bytes and binding', async () => {
      await f.db.exec("create function public.c02_evidence_delay() returns trigger language plpgsql as $$ begin perform pg_sleep(1.2); return new; end $$;");
      await f.db.exec('create trigger c02_evidence_delay after insert on language_release_private.evidence for each row execute function public.c02_evidence_delay()');
      try {
        const now = Date.now() / 1000;
        await denied(names[1], sign('evidence', evidenceRequest(first, Buffer.from('Delayed expiry bytes')),
          { issuedAt: Math.floor(now), expiresAt: now + 0.9 }), 'PT401');
      } finally { await f.db.exec('drop trigger c02_evidence_delay on language_release_private.evidence; drop function public.c02_evidence_delay()'); }
    });
    await check('The upload boundary accepts exactly ten MiB and rejects one additional byte without writes', async () => {
      const boundary = await savedDraft('Evidence length boundary');
      const maximum = Buffer.alloc(10 * 1024 * 1024, 65), request = evidenceRequest(boundary, maximum);
      assert.deepEqual(await rpc(names[1], sign('evidence', request)), { sha256: sha(maximum), bytes: maximum.length, replayed: false });
      await denied(names[1], sign('evidence', evidenceRequest(boundary, Buffer.alloc(maximum.length + 1, 65))), 'PT400');
      const before = await snapshot();
      const access = createLanguageReleaseApiAccess(build, actor, { enabled: true, keyId, key }, async (name, packet) => rpc(name, packet));
      try { await assert.rejects(() => access.retainEvidence({ requestId: id(serial++), draftId: boundary.draft.draftId,
        reviewedRevision: 2, snapshotHash: boundary.draft.snapshotHash, body: Buffer.alloc(maximum.length + 1) }), { code: 'INVALID_REQUEST' }); }
      finally { access.dispose(); }
      assert.deepEqual(await snapshot(), before); maximum.fill(0);
    });
    await check('Disabled registry, revoked admin or key deny new uploads and replay as appropriate', async () => {
      await f.db.exec('update language_private.registry set draft_enabled=false');
      try { await denied(names[1], sign('evidence', evidenceRequest(first, body)), 'PT409'); }
      finally { await f.db.exec('update language_private.registry set draft_enabled=true'); }
      for (const [off, on] of [["update public.profiles set status='suspended'", "update public.profiles set status='active'"],
        ['update language_release_api_private.producer_keys set enabled=false', 'update language_release_api_private.producer_keys set enabled=true']]) {
        await f.db.exec(off);
        try { await denied(names[1], sign('evidence', upload), 'PT403'); await denied(names[0], sign('read', readQuery), 'PT403'); }
        finally { await f.db.exec(on); }
      }
    });
    await check('Unconfirmed evidence response is reconciled through the real admin client journal, without duplicate binding', async () => {
      const retryBody = Buffer.from('PRIVATE client uncertain evidence'); lostMethod = names[1];
      const beforeCount = (await f.sql('select count(*)::int n from language_release_private.evidence_bindings'))[0].n;
      await assert.rejects(() => client.upload({ draftId: first.draft.draftId, reviewedRevision: first.draft.revision,
        snapshotHash: first.draft.snapshotHash, sha256: sha(retryBody) }, retryBody));
      assert.equal((await f.sql('select count(*)::int n from language_release_private.evidence_bindings'))[0].n, beforeCount + 1);
      const result = await client.retry(retryBody); assert.equal(result.replayed, true);
      assert.equal((await f.sql('select count(*)::int n from language_release_private.evidence_bindings'))[0].n, beforeCount + 1);
    });
    first = await approve(first, Buffer.from('PRIVATE approved source one'));
    const firstCommand = command('activate', { draftId: first.draft.draftId, revision: first.draft.revision });
    await check('Actual online verifier, fixed reads, producer and atomic commit activate only the approved source', async () => {
      const start = requests.length;
      const result = await call('command', firstCommand); assert.equal(result.status, 200);
      assert.equal(result.value.head.sequence, 1); assert.equal(result.value.replayed, false);
      assert.deepEqual(requests.slice(start).map(r => r.name + ':' + (r.operation ?? 'commit')),
        [names[0] + ':context', names[0] + ':source', names[2] + ':commit']);
      assert.equal((await f.sql('select count(*)::int n from language_release_private.audit'))[0].n, 1);
      const artifact = (await f.sql('select artifact from language_release_private.artifacts'))[0].artifact;
      assert.equal(JSON.parse(artifact.body).messages[0].value, 'Actual API translation one');
      assert.deepEqual(Object.keys(result.value).sort(), ['head', 'replayed', 'requestId', 'result', 'scope']);
      assert.ok(!JSON.stringify(result.value).includes('PRIVATE'));
    });
    await check('Replay uses fixed actor/request context plus one commit confirmation, not cached authorization', async () => {
      const before = await snapshot(), start = requests.length;
      const result = await call('command', firstCommand); assert.equal(result.status, 200); assert.equal(result.value.replayed, true);
      assert.deepEqual(requests.slice(start).map(r => r.name), [names[0], names[2]]); assert.deepEqual(await snapshot(), before);
      hook = async name => { if (name === names[2]) await f.db.exec('update language_release_api_private.producer_keys set enabled=false'); };
      try { assert.equal((await call('command', firstCommand)).status, 403); }
      finally { hook = undefined; await f.db.exec('update language_release_api_private.producer_keys set enabled=true'); }
      assert.deepEqual(await snapshot(), before);
    });
    const second = await approve(await savedDraft('Actual API translation two'), Buffer.from('PRIVATE approved source two'));
    const secondCommand = command('activate', { expectedSequence: 1, draftId: second.draft.draftId, revision: second.draft.revision });
    await check('A review hash without the retained revision/actor binding cannot produce a package', async () => {
      // Owner-only local fault injection; ordinary roles cannot delete immutable bindings.
      const rows = await f.sql('select * from language_release_private.evidence_bindings where draft_id=$1 and sha256=$2',
        [second.draft.draftId, second.revision.reviewEvidence.review.evidenceHash]);
      assert.equal(rows.length, 1);
      await f.db.exec('alter table language_release_private.evidence_bindings disable trigger immutable_row');
      await f.sql('delete from language_release_private.evidence_bindings where draft_id=$1 and sha256=$2',
        [second.draft.draftId, rows[0].sha256]);
      await f.db.exec('alter table language_release_private.evidence_bindings enable trigger immutable_row');
      const before = await snapshot(), start = requests.length;
      try {
        const response = await call('command', secondCommand); assert.equal(response.status, 409);
        assert.equal(response.value.error, 'EVIDENCE_UNAVAILABLE'); assert.deepEqual(await snapshot(), before);
        assert.equal(requests.slice(start).filter(r => r.name === names[2]).length, 0);
      } finally {
        const r = rows[0];
        await f.sql('insert into language_release_private.evidence_bindings(scope,sha256,draft_id,reviewed_revision,snapshot_hash,actor_id,request_id,created_at) values($1,$2,$3,$4,$5,$6,$7,$8)',
          [r.scope, r.sha256, r.draft_id, r.reviewed_revision, r.snapshot_hash, r.actor_id, r.request_id, r.created_at]);
      }
    });
    await check('Tampered source digest, evidence bytes, actor or build never reach the commit', async () => {
      for (const mutate of [r => { r.snapshotDigest = 'c'.repeat(64); }, r => { r.evidence.bodyBase64 = Buffer.from('PRIVATE corrupt').toString('base64'); }]) {
        const before = await snapshot(), start = requests.length;
        responseHook = async (name, value) => { if (name === names[0] && value?.saved) mutate(value); return value; };
        try { assert.notEqual((await call('command', secondCommand)).status, 200); }
        finally { responseHook = undefined; }
        assert.equal(requests.slice(start).filter(r => r.name === names[2]).length, 0); assert.deepEqual(await snapshot(), before);
      }
      for (const mutate of [r => { r.actorId = id(2); }, r => { r.build.fontId = 'foreign'; }]) {
        const start = requests.length;
        responseHook = async (name, value) => { if (name === names[0] && value?.build) mutate(value); return value; };
        try { assert.equal((await call('command', secondCommand)).status, 503); }
        finally { responseHook = undefined; }
        assert.equal(requests.slice(start).filter(r => r.name === names[2]).length, 0);
      }
    });
    await check('Changed source availability between HTTP reads and commit is rejected by the actual database', async () => {
      const before = await snapshot();
      hook = async name => { if (name === names[2]) await f.db.exec('update language_private.registry set draft_enabled=false'); };
      try { const result = await call('command', secondCommand); assert.equal(result.status, 409); }
      finally { hook = undefined; await f.db.exec('update language_private.registry set draft_enabled=true'); }
      assert.deepEqual(await snapshot(), before);
    });
    await check('Replacement, recorded fallback rollback and bundled recovery use the same fixed API chain', async () => {
      let result = await call('command', secondCommand); assert.equal(result.status, 200); assert.equal(result.value.head.sequence, 2);
      const firstHash = result.value.head.release.fallback.sha256;
      result = await call('command', command('rollback', { expectedSequence: 2, targetSha256: firstHash }));
      assert.equal(result.status, 200); assert.equal(result.value.head.sequence, 3); assert.equal(result.value.head.release.fallback, null);
      const clientResult = await client.release({ operation: 'bundled', expectedSequence: 3, reason: 'Local bundled recovery' });
      assert.equal(clientResult.kind, 'release'); assert.equal((await client.state()).sequence, 4);
    });
    await check('Lost commit response makes one attempt; saved admin request reconciles without a second activation', async () => {
      const start = requests.length; lostMethod = names[2];
      await assert.rejects(() => client.release({ operation: 'activate', expectedSequence: 4, draftId: second.draft.draftId,
        revision: second.draft.revision, reason: 'Local uncertain commit' }));
      assert.equal(requests.slice(start).filter(r => r.name === names[2]).length, 1);
      assert.equal((await client.state()).sequence, 5);
      assert.equal((await client.retry()).replayed, true); assert.equal((await client.state()).sequence, 5);
      assert.equal((await f.sql('select count(*)::int n from language_release_private.audit'))[0].n, 5);
    });
    await check('Two interleaved requests keep their own verified bearer and actor; ordinary member remains denied', async () => {
      await f.sql("insert into public.profiles values($1,'user','active',null,false)", [id(2)]);
      const entered = deferred(), release = deferred();
      authHook = async identity => { if (identity.sub === f.actor) { entered.resolve(); await release.promise; } };
      const admin = call('state', stateQuery); await entered.promise;
      const member = await call('state', stateQuery, { token: jwt({ ...claims, sub: id(2) }) });
      release.resolve(); const adminResult = await admin; authHook = undefined;
      assert.equal(member.status, 403); assert.equal(adminResult.status, 200); assert.equal(adminResult.value.head.sequence, 5);
    });
    await check('One shared gateway enforces its eight-request bound even before Auth completes', async () => {
      const release = deferred(), entered = deferred(); let n = 0;
      authHook = async () => { if (++n === 8) entered.resolve(); await release.promise; };
      const pending = Array.from({ length: 8 }, () => call('state', stateQuery));
      await entered.promise;
      const overflow = await call('state', stateQuery); assert.equal(overflow.status, 429);
      release.resolve(); const result = await Promise.all(pending); authHook = undefined;
      assert.ok(result.every(r => r.status === 200));
    });
    await check('Transport is fixed-origin/fixed-method and refuses service keys, wrong bearer bindings and SQL names', async () => {
      const base = { authOrigin: origin, publicKey, authorization: 'Bearer ' + token, signal: new AbortController().signal };
      assert.throws(() => createLanguageReleaseRpc({ ...base, publicKey: jwt({ role: 'service_role' }) }, actor));
      assert.throws(() => createLanguageReleaseRpc({ ...base, authOrigin: 'http://fixture.invalid' }, actor));
      assert.throws(() => createLanguageReleaseRpc(base, { ...actor, subject: id(2) }));
      let n = 0; const transport = createLanguageReleaseRpc(base, actor, async () => { n++; });
      await assert.rejects(() => transport('exec_sql', sign('read', readQuery))); assert.equal(n, 0);
    });
    await check('Unexpected upstream content, oversized responses and private error details are safely masked', async () => {
      const base = { authOrigin: origin, publicKey, authorization: 'Bearer ' + token, signal: new AbortController().signal };
      for (const response of [new Response('PRIVATE HTML', { headers: { 'Content-Type': 'text/html' } }),
        new Response('PRIVATE', { headers: { 'Content-Type': 'application/json', 'Content-Length': String(53 * 1024 * 1024) } }),
        new Response('{}', { headers: { 'Content-Type': 'application/json', 'Content-Length': '3' } }),
        new Response(Uint8Array.of(0xff), { headers: { 'Content-Type': 'application/json' } }),
        json({ code: 'XX000', message: 'PRIVATE SQL secret', details: 'PRIVATE' }, 503),
        json({ code: 'PT409', message: 'PRIVATE SQL secret' }, 409), json({ invalid: true }, 201)]) {
        const transport = createLanguageReleaseRpc(base, actor, async () => response);
        await assert.rejects(() => transport(names[0], sign('read', readQuery)), e => { assert.equal(e.message, 'RELEASE_UNAVAILABLE'); return true; });
      }
    });
    await check('Cancelled fetch is not retried and disposed access cannot read, upload or commit', async () => {
      const controller = new AbortController(); let n = 0;
      const transport = createLanguageReleaseRpc({ authOrigin: origin, publicKey, authorization: 'Bearer ' + token,
        signal: controller.signal }, actor, async (_, init) => { n++; return new Promise((resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(new Error('PRIVATE interrupted')), { once: true }); controller.abort();
        }); });
      await assert.rejects(() => transport(names[0], sign('read', readQuery)), { code: 'REQUEST_CANCELLED' }); assert.equal(n, 1);
      const access = createLanguageReleaseApiAccess(build, actor, { enabled: true, keyId, key }, async () => { n++; });
      access.dispose(); await assert.rejects(() => access.readState()); await assert.rejects(() => access.execute(JSON.stringify(firstCommand)));
      await assert.rejects(() => access.retainEvidence({})); assert.equal(n, 1);
    });
    await check('Auth expiry and close deny later work without invoking the RPC', async () => {
      const start = requests.length;
      assert.equal((await call('state', stateQuery, { token: jwt({ ...claims, exp: 1 }) })).status, 401);
      assert.equal(requests.length, start);
      const local = createNodeLanguageReleaseApiServer(config, fetcher); disposable.push(local); local.close();
      assert.equal((await local.handle(new Request(origin + '/release/state', { method: 'POST' }))).status, 503);
      assert.equal(requests.length, start);
    });
    await check('Caller mutation cannot replace the copied producer key or verified actor', async () => {
      const callerKey = Buffer.from(key), callerActor = { ...actor };
      const access = createLanguageReleaseApiAccess(build, callerActor, { enabled: true, keyId, key: callerKey },
        (name, packet) => rpc(name, packet));
      callerKey.fill(0); callerActor.subject = id(2); callerActor.expiresAt = 1;
      try { assert.equal((await access.readState()).sequence, 5); }
      finally { access.dispose(); }
    });
    await check('A ten-MiB evidence upload and source download traverse the real client/adapter/producer chain', async () => {
      const large = Buffer.alloc(10 * 1024 * 1024, 66), start = requests.length;
      try {
        const saved = await approve(await savedDraft('Full evidence boundary translation'), large);
        const result = await client.release({ operation: 'activate', expectedSequence: 5, draftId: saved.draft.draftId,
          revision: saved.draft.revision, reason: 'Bounded private evidence round trip' });
        assert.equal(result.kind, 'release'); assert.equal((await client.state()).sequence, 6);
        assert.equal(requests.slice(start).filter(r => r.name === names[1]).length, 1);
        assert.equal(requests.slice(start).filter(r => r.name === names[2]).length, 1);
      } finally { large.fill(0); }
    });
    await check('Public route exposes no source/SQL endpoint or private observation content', async () => {
      const before = requests.length;
      assert.equal((await call('source', {})).status, 404);
      assert.equal((await call('state', { ...stateQuery, sql: 'select * from profiles' })).status, 400);
      assert.equal(requests.length, before);
      for (const value of responses) for (const forbidden of ['PRIVATE', 'bodyBase64', 'snapshotDigest', 'producer_keys', 'observations'])
        assert.ok(!JSON.stringify(value).includes(forbidden), forbidden);
    });
    completed = true;
  } finally {
    server.close(); disposable.forEach(item => item.close()); client.close(); key.fill(0); await f.close();
    const sources = [...nodeFiles.map(file => dir + file), dir + 'apiAccess.sql', dir + 'apiCommit.sql', dir + 'apiPreparation.ts',
      'scripts/language-release-api-access-check.cjs', 'scripts/admin-language-workflow-fixture.cjs'];
    fs.writeFileSync(path.join(out, 'checks.json'), JSON.stringify({ format: 'kurdlove.c02-api-access-check.v1', completed,
      passed: checks.filter(c => c.status === 'PASS').length, checks,
      sourceBindings: sources.map(file => ({ path: file, sha256: sha(fs.readFileSync(file)) })),
      boundaries: { isolatedPGlite: true, actualAdminClientAndGateway: true, actualOnlineVerifierWithSyntheticAuthResponse: true,
        fixedReadAndEvidenceRpc: true, actualProducerAndCommitSql: true, syntheticDataAndKeyOnly: true,
        realPostgREST: false, multipleDatabaseConnections: false, externalNetwork: false, deployed: false },
    }, null, 2) + '\n');
  }
  console.log(JSON.stringify({ completed, passed: checks.length, evidence: path.relative(process.cwd(), out) }));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
