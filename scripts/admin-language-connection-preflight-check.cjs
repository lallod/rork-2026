const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { buildBundle } = require('./admin-language-delivery-bundle.cjs');
const { localDb } = require('./admin-language-upgrade-stage-check.cjs');
const stage = require('./admin-language-upgrade-stage.cjs');
const connections = require('./admin-language-connection-preflight.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');

async function main() {
  const out = outputPath(process.argv.slice(2)), checks = [];
  const candidate = await stage.candidateFromBundle(await buildBundle()), db = await localDb();
  const check = async (name, run) => {
    try { await run(); checks.push({ name, passed: true }); console.log('PASS ' + name); }
    catch (error) { checks.push({ name, passed: false, message: error.message }); throw error; }
  };
  const rollback = async run => {
    await db.query('begin');
    try { await run(); } finally { await db.query('rollback'); }
  };
  let failure;
  try {
    const before = await stage.readOnlyState(db);
    await db.query('begin'); await db.query(candidate.sql);
    await db.query('insert into supabase_migrations.schema_migrations values($1,$2,$3)',
      [stage.VERSION, stage.NAME, stage.ledgerStatements(candidate)]);
    const after = await stage.readState(db); stage.validateAfter(before, after, candidate);
    await db.query('commit');
    const evidence = { status: 'VALIDATED_NOT_YET_COMMITTED', before, after, identity: candidate.identity };
    await check('Exact disabled installed fixture has no unintended application or network access', async () => {
      const result = await connections.preflight(db, candidate, evidence);
      assert.equal(result.connectionReady, true); assert.deepEqual(result.blockers, []);
      assert.equal(result.installation, false); assert.equal(result.activation, false);
      assert.equal(result.readiness.relations.length, 7);
      assert.equal(result.readiness.definers.length, 5);
      stage.same(await stage.readOnlyState(db), after);
    });
    await check('Preflight uses only a read-only transaction and rolls it back without provisioning', async () => {
      const queries = [];
      await connections.preflight({ query: (sql, values) => { queries.push(sql); return db.query(sql, values); } }, candidate, evidence);
      assert.equal(queries[0], 'begin isolation level repeatable read read only');
      assert.equal(queries.at(-1), 'rollback');
      assert.ok(queries.every(sql => /^(select|with|begin isolation level repeatable read read only|set local search_path|rollback)\b/i
        .test(sql.replace(/^(?:\s*--[^\r\n]*(?:\r?\n|$))*/, '').trim())));
      assert.ok(!queries.some(sql => /create role|alter role|password|set role/i.test(sql)));
    });
    await check('Wrong installed identity is rejected before the first database query', async () => {
      let calls = 0;
      await assert.rejects(() => connections.preflight({ query() { calls++; } }, candidate, { ...evidence, identity: {} }));
      assert.equal(calls, 0);
    });
    await check('Read errors still close the read-only transaction', async () => {
      let rolledBack = false;
      const broken = { query: (sql, values) => {
        if (sql === connections.READINESS_SQL) throw Error('fixture read error');
        if (sql === 'rollback') rolledBack = true;
        return db.query(sql, values);
      } };
      await assert.rejects(() => connections.preflight(broken, candidate, evidence), /fixture read error/);
      assert.equal(rolledBack, true); stage.same(await stage.readOnlyState(db), after);
    });
    await check('PUBLIC network grants are detected without reading queue rows or making requests', () => rollback(async () => {
      await db.query(`create schema net; grant usage on schema net to public;
        create table net.http_request_queue(id bigint); create table net._http_response(id bigint);
        grant all on all tables in schema net to public;
        create function net.http_get(url text) returns int language sql as 'select 1';`);
      const state = await connections.inspectReadiness(db), result = connections.assessReadiness(state);
      assert.equal(result.connectionReady, false);
      assert.deepEqual(result.blockers.map(row => row.code), ['UNEXPECTED_RELATION_ACCESS','PUBLIC_NETWORK_ACCESS']);
      assert.equal(result.blockers[0].objects.length, 4); assert.equal(state.networkFunctions.length, 2);
      assert.throws(() => connections.requireConnectionReady(state), /C02_CONNECTION_PRIVILEGES_NOT_READY/);
    }));
    await check('NOINHERIT and per-role REVOKE do not hide privileges still granted to PUBLIC', () => rollback(async () => {
      await db.query(`create schema net; grant usage on schema net to public;
        create table net.http_request_queue(id bigint); grant select,insert on net.http_request_queue to public;
        revoke all on net.http_request_queue from language_delivery_reader,language_release_executor;
        revoke usage on schema net from language_delivery_reader,language_release_executor;`);
      const state = await connections.inspectReadiness(db);
      assert.equal(state.relations.filter(row => row.name === 'net.http_request_queue' && row.schemaUsage).length, 2);
      assert.equal(connections.assessReadiness(state).connectionReady, false);
    }));
    await check('Unavailable schema grants are distinguished from usable table access', () => rollback(async () => {
      await db.query(`create schema net; create table net.http_request_queue(id bigint);
        grant all on net.http_request_queue to public;
        create function net.http_get(url text) returns int language sql as 'select 1';`);
      const state = await connections.inspectReadiness(db);
      assert.equal(state.relations.filter(row => row.name === 'net.http_request_queue').length, 2);
      assert.equal(connections.assessReadiness(state).connectionReady, true);
      assert.deepEqual(state.networkFunctions, []);
    }));
    await check('Column-only access to unrelated app data also blocks approval', () => rollback(async () => {
      await db.query('grant select(value) on public.profile_options to public');
      const state = await connections.inspectReadiness(db);
      const rows = state.relations.filter(row => row.name === 'public.profile_options');
      assert.equal(rows.length, 2);
      assert.ok(rows.every(row => !row.privileges.includes('SELECT') && row.columnPrivileges.includes('SELECT')));
      assert.equal(connections.assessReadiness(state).connectionReady, false);
    }));
    await check('Unexpected schema creation and unrelated security-definer access block approval', () => rollback(async () => {
      await db.query(`grant create on schema public to public;
        create function public.connection_probe() returns int language sql security definer as 'select 1';`);
      const result = connections.assessReadiness(await connections.inspectReadiness(db));
      assert.ok(result.blockers.some(row => row.code === 'UNEXPECTED_SCHEMA_CREATION'));
      assert.ok(result.blockers.some(row => row.code === 'UNREVIEWED_DEFINER_ACCESS'));
    }));
    await check('Existing technical connections are never considered replaceable', () => rollback(async () => {
      await db.query('create role language_delivery_connection nologin noinherit');
      const result = connections.assessReadiness(await connections.inspectReadiness(db));
      assert.ok(result.blockers.some(row => row.code === 'CONNECTION_ALREADY_EXISTS'));
    }));
    await check('Spatial metadata exceptions require actual extension membership and SELECT only', async () => {
      const state = await connections.inspectReadiness(db);
      const row = { role: 'language_delivery_reader', name: 'public.spatial_ref_sys', schemaUsage: true,
        extension: 'postgis', privileges: ['SELECT'], columnPrivileges: ['SELECT'] };
      assert.equal(connections.assessReadiness({ ...state, relations: [...state.relations, row] }).connectionReady, true);
      for (const change of [{ extension: null }, { privileges: ['INSERT','SELECT'] }, { columnPrivileges: ['UPDATE'] }]) {
        assert.equal(connections.assessReadiness({ ...state, relations: [...state.relations, { ...row, ...change }] }).connectionReady, false);
      }
    });
    await check('Known private object names do not excuse excessive permissions or altered function signatures', async () => {
      const state = await connections.inspectReadiness(db);
      for (const mutate of [s => { s.relations[0].privileges.push('DELETE'); },
        s => { s.relations[0].columnPrivileges.push('UPDATE'); }, s => { s.relations[0].rls = false; },
        s => { s.definers[0].arguments = 'unexpected text'; }, s => { s.definers[0].owner = 'another_owner'; }]) {
        const altered = structuredClone(state); mutate(altered);
        assert.equal(connections.assessReadiness(altered).connectionReady, false);
      }
    });
    await check('All local experiments preserve the original installed fixture', async () => {
      stage.same(await stage.readOnlyState(db), after);
    });
  } catch (error) { failure = { message: error.message, code: error.code }; }
  finally { await db.engine.close(); }
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify({ ok: !failure, task: 'C02', checks, failure,
    liveDatabase: false, credentialsCreated: false, installation: false, activation: false }, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ ok: !failure, checks: checks.length, failure }));
  if (failure) process.exitCode = 1;
}
if (require.main === module) main().catch(() => { console.error('C02_CONNECTION_PREFLIGHT_CHECK_FAILED'); process.exitCode = 1; });
