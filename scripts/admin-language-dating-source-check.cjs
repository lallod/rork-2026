const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const pg = require('libpg-query');
const { PGlite } = require('@electric-sql/pglite');
const { evaluate, loadSource, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const { hash, normalize } = require('./lib/language-sql-sources.cjs');
const root = path.resolve(__dirname, '..');
const migration = 'supabase/migrations/202607270001_dating_action_service_boundary.sql';
const app = 'rork-2026-main/expo/';
const swipeFile = app + 'app/(tabs)/swipe/index.tsx';
const edgeFile = 'supabase/functions/dating-action/index.ts';
const observationFile = 'docs/verification/c02-dating-source-2026-10-09/staging-observation.json';
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const source = file => ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true);
const declarations = (file, names) => {
  const tree = source(file);
  const nodes = tree.statements.filter(node => ts.isFunctionDeclaration(node) && names.includes(node.name?.text));
  assert.equal(nodes.length, names.length, 'Missing or ambiguous source function');
  return nodes.map(node => node.getText(tree)).join('\n');
};

function bundledTranslator() {
  const legacy = loadSource(app + 'lib/i18n/soraniLegacy.generated.ts');
  const manual = loadSource(app + 'lib/i18n/soraniManual.ts');
  const dynamic = loadSource(app + 'lib/i18n/soraniDynamic.ts', { imports: {
    './soraniLegacy.generated': legacy, './soraniManual': manual,
  } });
  const unusedFormatter = () => { throw Error('Date/number formatting is outside this check'); };
  const i18n = loadSource(app + 'lib/i18n/index.ts', { imports: {
    '@/lib/i18n/soraniLegacy.generated': legacy, '@/lib/i18n/soraniManual': manual,
    '@/lib/i18n/soraniDynamic': dynamic,
    '@/lib/i18n/formatters': { createAppDateFormatter: unusedFormatter, createAppNumberFormatter: unusedFormatter },
    './appLanguagePacks': { appLanguagePacks: { lookup: () => undefined } },
  } });
  const localize = evaluate(declarations(app + 'components/LocalizedText.tsx', ['localizeChildren'])
    + '\nmodule.exports = localizeChildren;', 'localize-children.ts', { globals: {
    translateTextNode: i18n.translateTextNode,
    React: require(require.resolve('react', { paths: [path.join(root, app)] })),
  } });
  return { i18n, localize };
}

async function noticeFromExistingPath(direction, failure, { local = false, depart = false } = {}) {
  let handler, current = true;
  const calls = { rpc: [], endpoint: [], notices: [], restores: [] };
  loadSource(edgeFile, { imports: {
    '../_shared/cors.ts': { jsonResponse: (data, init = {}) => ({ data, status: init.status || 200 }), optionsResponse: () => ({ status: 204 }) },
    '../_shared/supabase.ts': { getUserFromRequest: async () => ({ id: 'owner' }), createServiceClient: () => ({
      rpc: async (name, args) => { calls.rpc.push({ name, args }); return { data: null, error: { message: failure } }; },
    }) },
  }, globals: { Deno: { serve: callback => { handler = callback; } } } });
  const api = evaluate(declarations(app + 'lib/api/social.ts', ['saveLiveDatingAction']), 'save-dating-action.ts', { globals: {
    isSameLiveUserId: (a, b) => a === b,
    fetchSyntheticProfileEngagement: async () => new Map(),
    withMessageAccount: async (owner, isCurrent, run) => {
      assert.equal(owner, 'owner');
      return run({ assertCurrent() {}, client: { functions: { invoke: async (name, config) => {
        calls.endpoint.push({ name, action: config.body.action });
        const response = await handler({ method: 'POST', json: async () => config.body });
        assert.ok(response.status >= 400);
        if (depart) current = false;
        // The SDK may mask HTTP bodies; using the raw message is the stronger leak test.
        return { data: null, error: new Error(response.data.message) };
      } } } });
    },
  } });
  const { node, source: tree } = variableInitializer(swipeFile, 'syncSwipeAction');
  const globals = {
    useCallback: fn => fn, swipeAccount: { isCurrent: () => current }, isLiveMode: !local, liveCurrentUserId: 'owner',
    datingActionsQueryKey: ['actions', 'owner'], preferencesQueryKey: ['preferences', 'owner'],
    hidePassedProfile: async () => {}, saveLiveDatingAction: api.saveLiveDatingAction,
    saveLocalDatingAction: async () => { throw Error(failure); },
    queryClient: { invalidateQueries: async () => {}, setQueryData: () => { throw Error('Unexpected successful save'); } },
    restoreFailedSwipe: (profile, index) => calls.restores.push({ id: profile.id, index }),
    setActionNotice: text => calls.notices.push(text),
  };
  const run = evaluate('module.exports = ' + node.getText(tree), swipeFile, { globals });
  await run({ id: 'peer', isSynthetic: false }, direction, 2);
  if (!local) {
    assert.equal(calls.endpoint.length, 1);
    assert.equal(calls.endpoint[0].name, 'dating-action');
    assert.equal(calls.rpc.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(calls.rpc[0])), {
      name: 'service_perform_dating_action', args: { actor_user_id: 'owner', target_user_id: 'peer',
        action_value: { left: 'pass', right: 'like', up: 'superlike' }[direction] },
    });
  }
  assert.equal(calls.notices.length, depart ? 0 : 1);
  assert.equal(calls.restores.length, depart ? 0 : 1);
  return calls.notices[0];
}

async function check() {
  const tests = [], notices = [];
  const test = async (name, run) => { await run(); tests.push({ name, passed: true }); };
  await pg.loadModule();
  const text = normalize(read(migration)), bytes = Buffer.from(text);
  const routines = pg.parseSync(text).stmts.filter(row => row.stmt.CreateFunctionStmt?.funcname
    .map(part => part.String.sval).join('.') === 'public.service_perform_dating_action');
  assert.equal(routines.length, 1);
  const row = routines[0], routine = row.stmt.CreateFunctionStmt;
  const body = routine.options.find(option => option.DefElem.defname === 'as').DefElem.arg.List.items[0].String.sval;
  const statement = bytes.subarray(row.stmt_location, row.stmt_location + row.stmt_len).toString('utf8');
  assert.equal(pg.parseSync(statement).stmts.length, 1, 'Never execute the containing migration');
  const observed = JSON.parse(read(observationFile));
  await test('Current staging body matches the historical function exactly after newline normalization', () => {
    assert.equal(observed.projectRef, 'jajzwkfwuoxkvisvznet');
    assert.equal(hash(body), observed.bodySha256);
    assert.equal(Buffer.byteLength(body), observed.bodyUtf8Bytes);
    assert.deepEqual(observed.enum.values, ['like', 'pass', 'superlike', 'undo']);
  });
  await test('Reproduce the standalone parser limitation without a database catalog', () => {
    assert.throws(() => pg.parsePlPgSQLSync(statement), /record variable cannot be part of multiple-item INTO list/);
  });
  const db = new PGlite();
  let databaseVersion;
  try {
    await db.exec("create type public.dating_action_type as enum ('like','pass','superlike','undo');"
      + 'create table public.dating_actions (id uuid, actor_id uuid, target_id uuid, action public.dating_action_type, created_at timestamptz);');
    databaseVersion = (await db.query('select version()')).rows[0].version;
    await test('The unchanged function compiles with enum and row type present in isolated PostgreSQL', async () => {
      await db.exec(statement);
      const result = await db.query("select prosrc from pg_proc where proname = 'service_perform_dating_action'");
      assert.equal(result.rows.length, 1);
      assert.equal(result.rows[0].prosrc, body);
    });
    await test('The enum scalar accepts a multi-target INTO and returns both values', async () => {
      await db.exec("create function public.enum_probe() returns text language plpgsql as $$ declare a public.dating_action_type; d timestamptz; begin select 'like'::public.dating_action_type, '2026-10-09T00:00:00Z'::timestamptz into a,d; return a::text || ':' || extract(year from d)::text; end $$;");
      assert.equal((await db.query('select public.enum_probe() as value')).rows[0].value, 'like:2026');
    });
    await test('Negative control with an actual record reproduces the warning in PostgreSQL', async () => {
      await assert.rejects(db.exec("create function public.record_probe() returns void language plpgsql as $$ declare a record; d timestamptz; begin select 'like', now() into a,d; end $$;"), /record variable cannot be part of multiple-item INTO list/);
    });
    await test('Two early input guards execute in the isolated copy without live data', async () => {
      await assert.rejects(db.query('select public.service_perform_dating_action(null,null,$1)', ['like']), /requires two different profiles/);
      await assert.rejects(db.query('select public.service_perform_dating_action($1,$2,$3)',
        ['00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', 'invalid']), /Unsupported dating action/);
    });
  } finally { await db.close(); }
  await test('Swipe notice JSX uses the existing translating Text component without opt-out', () => {
    const tree = source(swipeFile);
    const imported = tree.statements.find(node => ts.isImportDeclaration(node) && node.moduleSpecifier.text === '@/components/LocalizedText');
    assert.ok(imported.importClause.namedBindings.elements.some(item => item.name.text === 'Text' && item.propertyName.text === 'LocalizedText'));
    const nodes = [];
    const visit = node => {
      if (ts.isJsxElement(node) && node.openingElement.tagName.getText(tree) === 'Text'
        && node.children.some(child => ts.isJsxExpression(child) && child.expression?.getText(tree) === 'actionNotice')) nodes.push(node);
      ts.forEachChild(node, visit);
    };
    visit(tree);
    assert.equal(nodes.length, 1);
    assert.equal(nodes[0].openingElement.attributes.properties.some(item => item.name?.text === 'translate'), false);
  });
  const { i18n, localize } = bundledTranslator();
  const failures = ['A dating action requires two different profiles.', 'Unsupported dating action.',
    'This profile is not available for dating actions.', 'Too many dating actions. Try again in a minute.',
    'Daily like limit reached.', 'Daily Super Like limit reached.'];
  for (const failure of failures) assert.ok(body.includes(failure), 'Guard no longer occurs in the checked body');
  const expected = { left: 'Could not save pass action. Try again.', right: 'Could not sync like. Try again.', up: 'Could not sync super like. Try again.' };
  for (const direction of ['left', 'right', 'up']) await test(`Existing ${direction} error path localizes all six SQL messages plus an unknown backend failure`, async () => {
    for (const failure of [...failures, 'Internal table private_example failed']) {
      const notice = await noticeFromExistingPath(direction, failure);
      assert.equal(notice, expected[direction]);
      assert.ok(!notice.includes(failure));
      assert.deepEqual(localize(notice, 'en'), [notice]);
      const sorani = localize(notice, 'ckb');
      assert.equal(sorani.length, 1);
      assert.match(sorani[0], /[\u0600-\u06ff]/);
      assert.doesNotMatch(sorani[0], /[A-Za-z]/);
      if (!notices.some(item => item.source === notice)) notices.push({ source: notice, sorani: sorani[0] });
    }
  });
  for (const direction of ['right', 'up']) await test(`Existing local ${direction} error also resolves in both bundled languages`, async () => {
    const notice = await noticeFromExistingPath(direction, 'Private local failure', { local: true });
    assert.equal(notice, `Could not save ${direction === 'up' ? 'super like' : 'like'}`);
    assert.deepEqual(localize(notice, 'en'), [notice]);
    const sorani = localize(notice, 'ckb')[0];
    assert.match(sorani, /[\u0600-\u06ff]/);
    assert.doesNotMatch(sorani, /[A-Za-z]/);
    notices.push({ source: notice, sorani });
  });
  await test('Account departure suppresses the late failure notice for all three actions', async () => {
    for (const direction of ['left', 'right', 'up']) await noticeFromExistingPath(direction, failures[2], { depart: true });
  });
  await test('The checked language metadata remains LTR English and RTL Sorani', () => {
    assert.equal(i18n.isRtlLanguage('en'), false);
    assert.equal(i18n.isRtlLanguage('ckb'), true);
  });
  const inputs = [migration, observationFile, edgeFile, app + 'lib/api/social.ts', swipeFile,
    app + 'components/LocalizedText.tsx', app + 'lib/i18n/index.ts', app + 'lib/i18n/soraniLegacy.generated.ts',
    app + 'lib/i18n/soraniManual.ts', app + 'lib/i18n/soraniDynamic.ts', 'scripts/admin-language-dating-source-check.cjs'];
  return { schemaVersion: 1, task: 'C02', bodySha256: hash(body), databaseVersion,
    resolution: 'Catalog-less PL/pgSQL parser limitation, not a reproduced function syntax defect. Current staging body is identical.',
    boundary: 'One read-only staging definition and enum observation; isolated compilation, two early guards, and mocked existing error-to-notice paths. No full dating action, real SDK transport, downloaded pack, native render, human translation or permission acceptance.',
    liveMutations: 0, productionChanges: 0, catalogEntriesAdded: 0,
    unchangedRuntimeUnlinkedCount: 1536, inputs: inputs.map(file => ({ file, sha256: hash(normalize(read(file))) })), tests, notices };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== '--out-dir' || !/^(tmp|docs\/verification)\/[A-Za-z0-9_/-]+$/.test(args[1])
    || args[1].split('/').some(part => !part || part === '..'))) throw Error('Use --out-dir with a new workspace directory, or no arguments');
  const result = await check();
  if (args.length) {
    const output = path.resolve(root, args[1]);
    if (!output.startsWith(root + path.sep) || fs.existsSync(output)) throw Error('Output must be a new workspace directory');
    let parent = path.dirname(output);
    while (!fs.existsSync(parent)) parent = path.dirname(parent);
    if (fs.realpathSync(parent) !== fs.realpathSync(root) && !fs.realpathSync(parent).startsWith(fs.realpathSync(root) + path.sep)) throw Error('Output leaves workspace');
    fs.mkdirSync(output, { recursive: true });
    fs.writeFileSync(path.join(output, 'readback.json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  }
  console.log(JSON.stringify({ checks: result.tests.length, passed: result.tests.filter(test => test.passed).length,
    bodySha256: result.bodySha256, notices: result.notices, boundary: result.boundary }, null, 2));
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { check };
