const assert = require('node:assert/strict');
const { connectionOptions, readAs, readIds, compareIds, auditProfileAccess } = require('./profile-access-read-audit.cjs');

async function main() {
  const options = connectionOptions({ SUPABASE_TARGET_PROJECT_REF: 'abcdefghijklmnopqrst', SUPABASE_TARGET_DB_HOST: 'fixture.pooler.supabase.com' });
  assert.equal(options.ssl.rejectUnauthorized, true);
  assert.equal(options.options, '-c default_transaction_read_only=on');
  assert.ok(options.statement_timeout > 0 && options.statement_timeout <= 20_000);
  for (const host of ['example.invalid', 'pooler.supabase.com.evil.test', 'user@fixture.pooler.supabase.com']) {
    assert.throws(() => connectionOptions({ SUPABASE_TARGET_PROJECT_REF: 'abcdefghijklmnopqrst', SUPABASE_TARGET_DB_HOST: host }));
  }
  assert.throws(() => connectionOptions({}));
  for (const fail of [false, true]) {
    const queries = [];
    const client = { query: async (query) => { queries.push(query); return { rows: [] }; } };
    const task = readAs(client, 'authenticated', 'fixture-id', async () => {
      if (fail) throw new Error('fixture');
      return 'complete';
    });
    if (fail) await assert.rejects(task, /fixture/);
    else assert.equal(await task, 'complete');
    assert.equal(queries[0], 'savepoint audit_identity');
    assert.equal(queries[1].queryMode, 'extended');
    assert.equal(queries[1].values[0], 'fixture-id');
    assert.equal(queries[2], 'set local role authenticated');
    assert.deepEqual(queries.slice(-2), ['rollback to savepoint audit_identity', 'release savepoint audit_identity']);
  }
  await assert.rejects(() => readAs({}, 'postgres', null, () => {}), /Unsupported/);
  for (const code of [null, '42501', 'XX000']) {
    const queries = [];
    const client = { query: async (query) => {
      queries.push(query);
      if (typeof query === 'object' && code) throw Object.assign(new Error('fixture'), { code });
      return { rows: [{ user_id: 'fixture-id' }] };
    } };
    if (code === 'XX000') await assert.rejects(() => readIds(client, 'select user_id from fixture'), /fixture/);
    else assert.deepEqual(await readIds(client, 'select user_id from fixture'), { ids: code ? [] : ['fixture-id'], denied: Boolean(code) });
    assert.equal(queries.at(-1), 'release savepoint audit_query');
    if (code) assert.equal(queries.at(-2), 'rollback to savepoint audit_query');
  }
  assert.equal(compareIds({ ids: ['a'], denied: false }, ['a']), true);
  assert.equal(compareIds({ ids: ['a', 'a'], denied: false }, ['a']), false);
  assert.equal(compareIds({ ids: ['b'], denied: false }, ['a']), false);
  assert.equal(compareIds({ ids: [], denied: true }, []), false);
  assert.equal(compareIds({ ids: [], denied: true }, [], true), true);
  assert.equal(compareIds({ ids: [], denied: true }, ['a'], true), false);

  for (const rows of [[], Array.from({ length: 101 }, () => ({}))]) {
    const queries = [];
    await assert.rejects(() => auditProfileAccess({ query: async (query) => { queries.push(query); return { rows }; } }), /1-100/);
    assert.equal(queries[0], 'begin isolation level repeatable read read only');
    assert.equal(queries.at(-1), 'rollback');
  }
  // These fixtures test the auditor's failure detection, not PostgreSQL policies.
  for (const mutation of ['none', 'private_field_grant', 'hidden_row_leak', 'private_rpc_leak', 'wrong_claims', 'member_permission_denied']) {
    let role = 'postgres';
    let userId = null;
    const profiles = [
      { user_id: 'owner', admin_role: false, public_eligible: false, internal_test: false, hidden: true },
      { user_id: 'public', admin_role: false, public_eligible: true, internal_test: false, hidden: false },
      { user_id: 'internal', admin_role: false, public_eligible: false, internal_test: true, hidden: true },
    ];
    const client = { query: async (query) => {
      if (typeof query === 'string') {
        if (query.startsWith('set local role ')) role = query.slice(15);
        if (query === 'rollback to savepoint audit_identity') role = 'postgres';
        return { rows: [] };
      }
      const { text, values } = query;
      if (text.startsWith('select set_config')) { userId = values[0] || null; return { rows: [] }; }
      if (text.startsWith('select current_user')) return { rows: [{ role, user_id: mutation === 'wrong_claims' ? 'wrong' : userId, read_only: 'on' }] };
      if (text.includes('as public_eligible')) return { rows: profiles };
      if (text.includes('as profiles_rls')) return { rows: [{ profiles_rls: true, member_email_private: mutation !== 'private_field_grant' }] };
      if (text.startsWith('select blocker_id')) return { rows: [{ blocker_id: 'owner', blocked_id: 'public' }] };
      if (text.includes('where user_id = any')) return { rows: profiles.map(({ user_id }) => ({ user_id })) };
      if (text === 'select public.is_admin() as admin') return { rows: [{ admin: false }] };
      if (role === 'anon' || mutation === 'member_permission_denied') throw Object.assign(new Error('fixture denial'), { code: '42501' });
      const publicIds = userId === 'owner' ? [] : ['public'];
      let ids;
      if (text === 'select user_id from public.profiles') ids = [...new Set([userId, ...publicIds, ...(mutation === 'hidden_row_leak' ? ['internal'] : [])])];
      else if (text.includes('get_my_private_profile()')) ids = mutation === 'private_rpc_leak' ? ['owner', 'internal'] : [userId];
      else if (text === 'select user_id from public.user_locations') ids = [userId];
      else if (text.includes('public_profile_ages(') || text.includes('public_profile_locations(')) ids = publicIds;
      else throw new Error('Unrecognized fixture query');
      return { rows: ids.map((user_id) => ({ user_id })) };
    } };
    const result = await auditProfileAccess(client);
    assert.equal(result.ok, mutation === 'none', mutation);
    assert.equal(result.activeBlockPairs, 1);
    assert.equal(Object.hasOwn(result, 'rows'), false);
    assert.ok(!JSON.stringify(result).includes('"owner"'));
  }
  console.log('Profile read audit guards passed, including six whole-auditor fixtures that reject private-field grants, hidden-row/private-RPC leakage, incorrect claims and permission failures. TLS, read-only transactions and cleanup verified with mocks. No live database used.');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
