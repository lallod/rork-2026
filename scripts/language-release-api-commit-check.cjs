const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');
const { PGlite } = require('@electric-sql/pglite');
const { pgcrypto } = require('@electric-sql/pglite/contrib/pgcrypto');
const { fixture, load, sha, id } = require('./admin-language-workflow-fixture.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const { prepareLanguageReleaseCommand } = load('supabase/candidates/c02-language-release/apiPreparation.ts');
const { createPostgresLanguageRepository } = load('supabase/candidates/c02-language-release/repository.ts');
const { loadSavedLanguageDraft } = load('apps/web/app/admin/languageSavedDraft.ts');
const file = 'supabase/candidates/c02-language-release/apiCommit.ts';
const compiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file,
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const loaded = { exports: {} };
new Function('require', 'module', 'exports', compiled)(name => {
  if (name === 'node:crypto') return crypto;
  assert.ok(name.startsWith('.')); return load(path.resolve(path.dirname(file), name));
}, loaded, loaded.exports);
const { createLanguageReleaseApiCommit } = loaded.exports;
const checks = [], copy = value => JSON.parse(JSON.stringify(value));
let serial = 9000;
async function main() {
  const out = outputPath(process.argv.slice(2));
  fs.mkdirSync(out, { recursive: true });
  assert.ok(!fs.existsSync(path.join(out, 'checks.json')), 'Preserve prior attempts');
  const f = await fixture({ db: new PGlite({ extensions: { pgcrypto } }) }), client = f.create(), build = f.config.build;
  const key = crypto.randomBytes(32), keyId = id(8000);
  const actor = { subject: f.actor, role: 'authenticated', aal: 'aal1', expiresAt: Math.floor(Date.now() / 1000) + 3600 };
  const claims = { sub: actor.subject, role: actor.role, aal: actor.aal, exp: actor.expiresAt };
  const pool = { acquire: async () => {
    await f.db.exec('set role language_release_executor');
    return { query: (text, values) => f.db.query(text, values), release: async discard => {
      if (discard) await f.db.exec('rollback'); await f.db.exec('reset role');
    } };
  } };
  const adapter = createPostgresLanguageRepository(build, { pool, authenticate: async () => actor, sha256: async value => sha(value) });
  const prepare = cmd => adapter.repository.transact(build.scope, tx => prepareLanguageReleaseCommand(build, JSON.stringify(cmd), actor, tx));
  const command = (operation, extra = {}) => ({ format: 'kurdlove.language-release-command.v1', requestId: id(serial++),
    scope: build.scope, expectedSequence: 0, reason: 'Isolated C02 atomic API acceptance', operation, ...extra });
  const sign = (preparation, patch = {}, signingKey = key, prefix = 'KurdLove/C02/commit/v1\n') => {
    const issuedAt = Math.floor(Date.now() / 1000);
    const payload = JSON.stringify({ format: 'kurdlove.language-release-commit.v1', keyId, issuedAt,
      expiresAt: issuedAt + 60, preparation, ...patch });
    return { payload, proof: crypto.createHmac('sha256', signingKey).update(prefix).update(payload).digest('hex') };
  };
  const rpc = async ({ payload, proof }, identity = claims, role = 'authenticated') => {
    assert.ok(['authenticated', 'anon', 'service_role'].includes(role));
    try {
      await f.db.exec('begin');
      await f.sql("select set_config('request.jwt.claims',$1,true)", [JSON.stringify(identity)]);
      await f.db.exec(`set local role ${role}`);
      const rows = await f.sql('select public.admin_language_release_commit($1,$2) value', [payload, proof]);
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
  const denied = async (packet, code, identity, role) => {
    const before = await snapshot();
    await assert.rejects(() => rpc(packet, identity, role), error => {
      if (code) assert.equal(error.code, code, `Expected ${code}; received ${error.code}: ${error.message}`);
      return true;
    });
    assert.deepEqual(await snapshot(), before, 'Rejected command changed persistent rows');
  };
  const check = async (name, run) => {
    try { await run(); checks.push({ name, status: 'PASS' }); }
    catch (error) { checks.push({ name, status: 'FAIL', code: error.code, detail: error.message }); throw error; }
  };
  const approved = async label => {
    let saved;
    const refresh = async result => { saved = await loadSavedLanguageDraft(client, result.draftId, () => true); };
    const change = (operation, extra = {}) => client.write({ operation, draftId: saved.draft.draftId,
      expectedRevision: saved.draft.revision, ...extra });
    await refresh(await client.write({ operation: 'create', base: f.config.base, changes: [
      { id: f.proposal.changes[0].id, field: 'translation', value: label },
      { id: f.proposal.changes[0].id, field: 'comment', value: 'PRIVATE C02 COMMENT' },
    ] }));
    await refresh(await change('submit'));
    const evidence = new TextEncoder().encode('PRIVATE C02 SYNTHETIC REVIEW ' + label);
    await client.upload({ draftId: saved.draft.draftId, reviewedRevision: saved.draft.revision,
      snapshotHash: saved.draft.snapshotHash, sha256: sha(evidence) }, evidence);
    await refresh(await change('record-review', { snapshotHash: saved.draft.snapshotHash, review: {
      kind: 'self-review', reviewer: 'Isolated local reviewer', evidenceHash: sha(evidence), reviewedAt: new Date().toISOString(),
      confirmations: { linguistic: true, context: true, critical: true },
    } }));
    await refresh(await change('approve', { reviewEvidenceId: saved.revision.reviewEvidenceId }));
    return saved;
  };
  const persisted = async (cmd, preparation) => {
    assert.deepEqual((await f.sql('select value from language_release_private.heads where scope=$1', [build.scope]))[0].value,
      preparation.writes.head);
    assert.deepEqual((await f.sql('select event from language_release_private.audit where request_id=$1', [cmd.requestId]))[0].event,
      preparation.writes.audit);
    assert.deepEqual((await f.sql('select receipt from language_release_private.receipts where request_id=$1', [cmd.requestId]))[0].receipt,
      preparation.writes.receipt);
    if (preparation.writes.artifact) assert.deepEqual((await f.sql('select artifact from language_release_private.artifacts where sha256=$1',
      [preparation.writes.artifact.pin.sha256]))[0].artifact, preparation.writes.artifact);
  };
  let completed = false;
  try {
    await f.db.exec('create schema extensions; create extension pgcrypto with schema extensions;');
    await f.db.exec(fs.readFileSync('supabase/candidates/c02-language-release/apiCommit.sql', 'utf8'));
    await check('Additive SQL creates no producer keys and no LOGIN or bypass role', async () => {
      assert.equal((await f.sql('select count(*)::int n from language_release_api_private.producer_keys'))[0].n, 0);
      const r = (await f.sql("select rolcanlogin,rolsuper,rolcreaterole,rolcreatedb,rolreplication,rolbypassrls from pg_roles where rolname='language_release_api_owner'"))[0];
      assert.ok(Object.values(r).every(value => value === false));
      assert.equal((await f.sql("select prosecdef from pg_proc where oid='public.admin_language_release_commit(text,text)'::regprocedure"))[0].prosecdef, true);
    });
    const first = await approved('First atomic API translation');
    const firstCmd = command('activate', { draftId: first.draft.draftId, revision: first.draft.revision });
    const firstPreparation = await prepare(firstCmd), firstPacket = sign(firstPreparation);
    await f.sql('insert into language_release_api_private.producer_keys(scope,key_id,secret) values($1,$2,$3)', [build.scope, keyId, key]);
    await check('A provisioned key is disabled by default and cannot authorize a command', async () => {
      await denied(firstPacket, 'PT403');
    });
    await f.db.exec('update language_release_api_private.producer_keys set enabled=true');
    await check('Anonymous and service roles cannot invoke the fixed RPC', async () => {
      for (const role of ['anon', 'service_role']) await denied(firstPacket, '42501', {}, role);
    });
    await check('Ordinary users cannot read the key, invoke private helpers or write release tables', async () => {
      for (const statement of ["select secret from language_release_api_private.producer_keys",
        "select language_release_api_private.check_source('x','{}')", "update language_release_private.heads set value='{}'"]) {
        await f.db.exec('set role authenticated');
        try { await assert.rejects(() => f.db.exec(statement), { code: '42501' }); }
        finally { await f.db.exec('reset role'); }
      }
      await f.db.exec('set role language_release_executor');
      try { await assert.rejects(() => f.db.exec('select secret from language_release_api_private.producer_keys'), { code: '42501' }); }
      finally { await f.db.exec('reset role'); }
    });
    await check('The NOLOGIN verifier can lock a key but RLS refuses changing it', async () => {
      await f.sql("select set_config('kurdlove.language_release_scope',$1,false)", [build.scope]);
      await f.db.exec('set role language_release_api_owner');
      try {
        assert.equal((await f.sql('select key_id from language_release_api_private.producer_keys for share')).length, 1);
        await assert.rejects(() => f.db.exec('update language_release_api_private.producer_keys set enabled=false'), { code: '42501' });
        assert.equal((await f.sql('select enabled from language_release_api_private.producer_keys'))[0].enabled, true);
      } finally { await f.db.exec('reset role'); }
      const membership = await f.sql("select pg_has_role('authenticated','language_release_api_owner','MEMBER') member");
      assert.equal(membership[0].member, false);
    });
    await check('Expired, absent and foreign identities fail without any write', async () => {
      await denied(firstPacket, 'PT401', { ...claims, exp: 0 });
      await denied(firstPacket, 'PT401', { ...claims, exp: undefined });
      await denied(firstPacket, 'PT403', { ...claims, sub: id(999) });
    });
    await check('Current admin role and scope enablement are rechecked after preparation', async () => {
      await f.db.exec("update public.profiles set role='user'");
      try { await denied(firstPacket, 'PT403'); } finally { await f.db.exec("update public.profiles set role='super_admin'"); }
      await f.db.exec('update language_release_private.scopes set enabled=false');
      try { await denied(firstPacket, 'PT503'); } finally { await f.db.exec('update language_release_private.scopes set enabled=true'); }
    });
    await check('Wrong key, wrong purpose, modified payload and malformed proof are refused', async () => {
      await denied(sign(firstPreparation, {}, crypto.randomBytes(32)), 'PT403');
      await denied(sign(firstPreparation, {}, key, 'another-purpose\n'), 'PT403');
      await denied({ ...firstPacket, payload: firstPacket.payload.replace('First atomic', 'Tampered atomic') }, 'PT403');
      for (const proof of ['', '0'.repeat(63), 'A'.repeat(64)]) await denied({ ...firstPacket, proof }, 'PT400');
    });
    await check('Expired, future, excessive and foreign-actor producer envelopes are refused', async () => {
      const now = Math.floor(Date.now() / 1000);
      for (const patch of [{ issuedAt: now - 61, expiresAt: now - 1 }, { issuedAt: now + 1, expiresAt: now + 61 },
        { issuedAt: now, expiresAt: now + 61 }, { preparation: { ...firstPreparation,
          observations: { ...firstPreparation.observations, actorId: id(99) } } }]) await denied(sign(firstPreparation, patch), 'PT403');
    });
    await check('Invalid JSON and excessive payloads fail before persistence', async () => {
      await denied({ ...firstPacket, payload: 'not json' }, 'PT400');
      await denied({ ...firstPacket, payload: 'x'.repeat(16 * 1024 * 1024 + 1) }, 'PT400');
    });
    await check('Signed source, approval, build and evidence mutations are rejected under current reads', async () => {
      let index = 0;
      for (const mutate of [p => { p.observations.build.fontId = 'other'; },
        p => { p.observations.sources[0].saved.cells[0].value = 'changed'; },
        p => { p.observations.sources[0].saved.revision.reviewEvidence.review.reviewer = 'changed'; },
        p => { p.observations.sources[0].catalog.current = false; },
        p => { p.observations.sources[0].snapshotDigest = 'c'.repeat(64); },
        p => { p.observations.sources[0].evidence.bytes++; },
        p => { p.observations.sources[0].evidence.sha256 = 'c'.repeat(64); }]) {
        const modified = copy(firstPreparation); mutate(modified); await denied(sign(modified), index++ === 0 ? 'PT400' : 'PT409');
      }
    });
    await check('A valid signature cannot replace approved translation bytes or smuggle audit/receipt changes', async () => {
      for (const mutate of [p => { p.writes.audit.reason = 'changed'; }, p => { p.writes.receipt.intent = '{}'; },
        p => { p.writes.head.sequence++; }, p => { p.writes.artifact.provenance.evidenceHash = 'c'.repeat(64); },
        p => { const b = JSON.parse(p.writes.artifact.body); b.messages[0].value = 'Unapproved';
          p.writes.artifact.body = JSON.stringify(b); p.writes.artifact.pin.sha256 = sha(p.writes.artifact.body);
          p.writes.artifact.pin.bytes = Buffer.byteLength(p.writes.artifact.body); }]) {
        const modified = copy(firstPreparation); mutate(modified); await denied(sign(modified), 'PT409');
      }
    });
    await check('First activation atomically persists the exact real-producer artifact, audit, head and receipt', async () => {
      const result = await rpc(sign(firstPreparation));
      assert.deepEqual(result, firstPreparation.proposed); await persisted(firstCmd, firstPreparation);
      assert.deepEqual(Object.keys(result).sort(), ['head', 'replayed', 'result']);
      for (const forbidden of ['PRIVATE', 'observations', 'secret', first.draft.draftId]) assert.ok(!JSON.stringify(result).includes(forbidden));
    });
    await check('Retry after an uncertain response returns the original receipt without another write', async () => {
      const before = await snapshot();
      assert.deepEqual(await rpc(sign(firstPreparation)), { ...firstPreparation.proposed, replayed: true });
      assert.deepEqual(await snapshot(), before);
    });
    await check('Reusing a request ID for a changed intent is rejected', async () => {
      const p = copy(firstPreparation); p.command.reason = 'Different intent'; p.intent = JSON.stringify(p.command);
      await denied(sign(p), 'PT409');
    });
    await check('Revoked key, revoked admin and disabled scope also block receipt replay', async () => {
      await f.db.exec('update language_release_api_private.producer_keys set enabled=false');
      try { await denied(sign(firstPreparation), 'PT403'); } finally { await f.db.exec('update language_release_api_private.producer_keys set enabled=true'); }
      await f.db.exec("update public.profiles set status='suspended'");
      try { await denied(sign(firstPreparation), 'PT403'); } finally { await f.db.exec("update public.profiles set status='active'"); }
    });
    const second = await approved('Second atomic API translation');
    const secondCmd = command('activate', { expectedSequence: 1, draftId: second.draft.draftId, revision: second.draft.revision });
    const secondPreparation = await prepare(secondCmd);
    await check('Failure at each write stage rolls back artifact, audit, head and receipt together', async () => {
      await f.db.exec("create function public.c02_test_fail() returns trigger language plpgsql as $$ begin raise exception 'PRIVATE_FAULT_DETAIL'; end $$;");
      for (const [table, event] of [['artifacts', 'insert'], ['audit', 'insert'], ['heads', 'update'], ['receipts', 'insert']]) {
        await f.db.exec(`create trigger c02_test_fault after ${event} on language_release_private.${table} for each row execute function public.c02_test_fail()`);
        try { await denied(sign(secondPreparation), 'PT503'); }
        finally { await f.db.exec(`drop trigger c02_test_fault on language_release_private.${table}`); }
      }
      await f.db.exec('create constraint trigger c02_test_fault after insert on language_release_private.receipts deferrable initially deferred for each row execute function public.c02_test_fail()');
      try { await denied(sign(secondPreparation), 'P0001'); }
      finally { await f.db.exec('drop trigger c02_test_fault on language_release_private.receipts'); }
      await f.db.exec('drop function public.c02_test_fail()');
    });
    await check('Proof expiry during persistence rolls back the entire transaction', async () => {
      await f.db.exec("create function public.c02_test_wait() returns trigger language plpgsql as $$ begin perform pg_sleep(1.1); return new; end $$;");
      await f.db.exec('create trigger c02_test_wait after insert on language_release_private.audit for each row execute function public.c02_test_wait()');
      try {
        const issuedAt = Math.floor(Date.now() / 1000);
        await denied(sign(secondPreparation, { issuedAt, expiresAt: issuedAt + 1 }), 'PT401');
      } finally {
        await f.db.exec('drop trigger c02_test_wait on language_release_private.audit');
        await f.db.exec('drop function public.c02_test_wait()');
      }
    });
    await check('Missing retained evidence binding is detected again at commit, not trusted from preparation', async () => {
      const proof = second.revision.reviewEvidence;
      const rows = await f.sql('select * from language_release_private.evidence_bindings where draft_id=$1', [second.draft.draftId]);
      assert.equal(rows.length, 1); assert.equal(rows[0].sha256, proof.review.evidenceHash);
      // Isolated owner fault injection only. Runtime roles have no delete permission.
      await f.db.exec('alter table language_release_private.evidence_bindings disable trigger immutable_row');
      try { await f.sql('delete from language_release_private.evidence_bindings where draft_id=$1', [second.draft.draftId]); }
      finally { await f.db.exec('alter table language_release_private.evidence_bindings enable trigger immutable_row'); }
      try { await denied(sign(secondPreparation), 'PT409'); }
      finally {
        await f.sql('insert into language_release_private.evidence_bindings select * from jsonb_populate_recordset(null::language_release_private.evidence_bindings,$1::jsonb)',
          [JSON.stringify(rows)]);
      }
    });
    await check('Registry changes between preparation and commit invalidate the observation', async () => {
      await f.db.exec('update language_private.registry set draft_enabled=false');
      try { await denied(sign(secondPreparation), 'PT409'); }
      finally { await f.db.exec('update language_private.registry set draft_enabled=true'); }
    });
    await check('Second activation validates both new and fallback sources before committing', async () => {
      assert.equal(secondPreparation.observations.sources.length, 2);
      assert.deepEqual(await rpc(sign(secondPreparation)), secondPreparation.proposed);
      await persisted(secondCmd, secondPreparation);
    });
    await check('A stale new request cannot overwrite a newer head', async () => {
      const p = copy(secondPreparation); p.command.requestId = id(serial++); p.intent = JSON.stringify(p.command);
      await denied(sign(p), 'PT409');
    });
    await check('Old receipt replay reports its original result and the current newer head separately', async () => {
      const value = await rpc(sign(firstPreparation));
      assert.equal(value.result.sequence, 1); assert.equal(value.head.sequence, 2); assert.equal(value.replayed, true);
    });
    const rollbackCmd = command('rollback', { expectedSequence: 2, targetSha256: firstPreparation.writes.artifact.pin.sha256 });
    const rollbackPreparation = await prepare(rollbackCmd);
    await check('Rollback accepts only the recorded approved fallback and clears fallback afterwards', async () => {
      const invalid = copy(rollbackPreparation); invalid.command.targetSha256 = 'f'.repeat(64); invalid.intent = JSON.stringify(invalid.command);
      await denied(sign(invalid), 'PT409');
      assert.deepEqual(await rpc(sign(rollbackPreparation)), rollbackPreparation.proposed);
      await persisted(rollbackCmd, rollbackPreparation); assert.equal(rollbackPreparation.writes.head.release.fallback, null);
    });
    const bundledCmd = command('bundled', { expectedSequence: 3 }), bundledPreparation = await prepare(bundledCmd);
    await check('Bundled fallback uses the same atomic audit/head/receipt path without an artifact', async () => {
      assert.equal(bundledPreparation.writes.artifact, null);
      assert.deepEqual(await rpc(sign(bundledPreparation)), bundledPreparation.proposed);
      await persisted(bundledCmd, bundledPreparation);
    });
    const revoked = await approved('Revoked after preparation');
    const revokedCmd = command('activate', { expectedSequence: 4, draftId: revoked.draft.draftId, revision: revoked.draft.revision });
    const revokedPreparation = await prepare(revokedCmd);
    await check('A real archive transition after preparation cancels the previously approved activation', async () => {
      await client.write({ operation: 'archive', draftId: revoked.draft.draftId, expectedRevision: revoked.draft.revision,
        reason: 'Isolated revocation acceptance' });
      await denied(sign(revokedPreparation), 'PT409');
    });
    await check('Private server wrapper is disabled by default and never signs an arbitrary proposal', async () => {
      let calls = 0;
      const disabled = createLanguageReleaseApiCommit(build, {}, async () => { calls++; });
      await assert.rejects(() => disabled.execute(JSON.stringify(firstCmd), actor, {})); assert.equal(calls, 0); disabled.dispose();
      const enabled = createLanguageReleaseApiCommit(build, { enabled: true, keyId, key }, async () => { calls++; });
      await assert.rejects(() => enabled.execute(JSON.stringify(firstPreparation), actor, {})); assert.equal(calls, 0); enabled.dispose();
    });
    // Read ports use the existing repository only to gather a detached snapshot. That transaction
    // ends before the new wrapper sends its single RPC; this is not an API-read implementation.
    const capturedReads = async cmd => {
      const captured = [];
      await adapter.repository.transact(build.scope, async tx => {
        const reads = {};
        for (const name of ['authorize', 'readRelease', 'readReceipt', 'readArtifact', 'loadDraft', 'loadCatalog', 'snapshotDigest', 'readEvidence', 'sha256'])
          reads[name] = async (...args) => { const result = await tx[name](...args); captured.push({ name, args, result }); return result; };
        await prepareLanguageReleaseCommand(build, JSON.stringify(cmd), actor, reads);
      });
      let offset = 0; const reads = {};
      for (const name of ['authorize', 'readRelease', 'readReceipt', 'readArtifact', 'loadDraft', 'loadCatalog', 'snapshotDigest', 'readEvidence', 'sha256'])
        reads[name] = async (...args) => { const row = captured[offset++]; assert.equal(row.name, name); assert.deepEqual(args, row.args);
          return row.result instanceof Uint8Array ? new Uint8Array(row.result) : copy(row.result); };
      return reads;
    };
    await check('Actual producer wrapper signs once, calls one fixed command and projects a minimal replay', async () => {
      let calls = 0;
      const api = createLanguageReleaseApiCommit(build, { enabled: true, keyId, key }, async (packet, verified) => {
        calls++; assert.deepEqual(verified, actor); return { ...await rpc(packet), secret: 'must not escape' };
      });
      try {
        const result = await api.execute(JSON.stringify(firstCmd), actor, await capturedReads(firstCmd));
        assert.equal(result.replayed, true); assert.equal(result.head.sequence, 4); assert.equal(calls, 1);
        assert.ok(!JSON.stringify(result).includes('secret'));
      } finally { api.dispose(); }
      await assert.rejects(() => api.execute(JSON.stringify(firstCmd), actor, {})); assert.equal(calls, 1);
    });
    await check('Actual server wrapper prepares approved source bytes, signs and commits one new activation', async () => {
      const saved = await approved('End-to-end local producer and atomic command');
      const cmd = command('activate', { expectedSequence: 4, draftId: saved.draft.draftId, revision: saved.draft.revision });
      const expected = await prepare(cmd), reads = await capturedReads(cmd);
      let calls = 0;
      const api = createLanguageReleaseApiCommit(build, { enabled: true, keyId, key }, async packet => { calls++; return rpc(packet); });
      try {
        const result = await api.execute(JSON.stringify(cmd), actor, reads);
        assert.deepEqual(result, expected.proposed); assert.equal(calls, 1); await persisted(cmd, expected);
      } finally { api.dispose(); }
    });
    await check('Uncertain transport failure never automatically repeats the command', async () => {
      let calls = 0;
      const api = createLanguageReleaseApiCommit(build, { enabled: true, keyId, key }, async () => { calls++; throw new Error('Lost response'); });
      const reads = await capturedReads(firstCmd);
      try { await assert.rejects(() => api.execute(JSON.stringify(firstCmd), actor, reads)); }
      finally { api.dispose(); }
      assert.equal(calls, 1);
    });
    completed = true;
  } finally {
    key.fill(0); await f.close();
    const sources = [file, 'supabase/candidates/c02-language-release/apiCommit.sql',
      'supabase/candidates/c02-language-release/apiPreparation.ts', 'scripts/admin-language-workflow-fixture.cjs',
      'scripts/language-release-api-commit-check.cjs'];
    fs.writeFileSync(path.join(out, 'checks.json'), JSON.stringify({ format: 'kurdlove.c02-api-commit-check.v1',
      completed, passed: checks.filter(c => c.status === 'PASS').length, checks,
      sourceBindings: sources.map(file => ({ path: file, sha256: sha(fs.readFileSync(file)) })),
      boundaries: { isolatedPGlite: true, actualProducerAndCommitSql: true, syntheticDataAndKeyOnly: true,
        realPostgREST: false, multipleConnections: false, deployed: false, fixedReadAdapter: false, evidenceUploadApi: false },
    }, null, 2) + '\n');
  }
  console.log(JSON.stringify({ completed, passed: checks.length, evidence: path.relative(process.cwd(), out) }));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
