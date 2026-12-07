const assert = require('node:assert/strict');
const path = require('node:path');
const { loadSource } = require('./lib/isolated-source-test.cjs');

async function scenario({ sql = 'select 1 as probe', ca = false, connectionError = false, queryError = false } = {}) {
  const state = { config: null, queries: [], ended: false, output: [] };
  const env = { SUPABASE_TARGET_PROJECT_REF: 'abcdefghijklmnopqrst', SUPABASE_TARGET_DB_HOST: 'fixture.pooler.supabase.com' };
  if (ca) env.SUPABASE_TARGET_DB_CA_FILE = 'fixture-ca.pem';
  const { main } = loadSource('scripts/supabase-target-read-query.cjs', {
    globals: { process: { argv: ['node', 'script', '--file', 'fixture.sql'], env, cwd: () => process.cwd() }, console: { log: (value) => state.output.push(value) } },
    imports: {
      'node:path': path,
      'node:fs': { existsSync: () => false, readFileSync: (file) => file.endsWith('fixture-ca.pem') ? 'fixture-ca-content' : sql },
      '@napi-rs/keyring': { Entry: class { getPassword() { return 'in-memory-fixture'; } } },
      pg: { Client: class {
        constructor(config) { state.config = config; }
        async connect() { if (connectionError) throw new Error('Fixture certificate failure'); }
        async query(query) {
          state.queries.push(query);
          if (typeof query === 'object' && queryError) throw new Error('Fixture query rejection');
          return { rows: [{ probe: 1 }] };
        }
        async end() { state.ended = true; }
      } },
    },
  });
  if (connectionError || queryError) await assert.rejects(main, /Fixture/);
  else await main();
  return state;
}

async function main() {
  for (const ca of [false, true]) {
    const state = await scenario({ ca });
    assert.equal(state.config.ssl.rejectUnauthorized, true);
    assert.equal(state.config.ssl.ca, ca ? 'fixture-ca-content' : undefined);
    assert.equal(state.config.options, '-c default_transaction_read_only=on');
    assert.equal(state.queries[0], 'begin transaction read only');
    assert.equal(state.queries[1].queryMode, 'extended');
    assert.equal(state.queries[1].text, 'select 1 as probe');
    assert.equal(state.queries[2], 'rollback');
    assert.equal(state.ended, true);
    assert.ok(!state.output.join('').includes('in-memory-fixture'));
  }
  const connectionFailure = await scenario({ connectionError: true });
  assert.equal(connectionFailure.queries.length, 0);
  assert.equal(connectionFailure.ended, true);
  const queryFailure = await scenario({ queryError: true });
  assert.equal(queryFailure.ended, true);
  await assert.rejects(() => scenario({ sql: 'delete from fixture_table' }), /Only SELECT/);
  console.log('Database read guard tests passed: TLS verification required, optional explicit CA, read-only session and transaction, single-statement protocol, failure cleanup and no credential output.');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
