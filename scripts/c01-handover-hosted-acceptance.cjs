const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');
const ts = require('typescript');
const { connection } = require('./integration-assurance-stage.cjs');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs/verification/c01-handover-guides-2026-10-20');
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const save = (name, value) => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, name + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
};
const read = name => JSON.parse(fs.readFileSync(path.join(OUT, name + '.json'), 'utf8'));
const normalize = text => text.replace(/\s+/g, ' ').trim();

async function snapshot() {
  const db = connection();
  try {
    await db.connect();
    await db.query('begin isolation level repeatable read read only');
    await db.query("set local statement_timeout='8s'");
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: 'jajzwkfwuoxkvisvznet', environment: 'staging' }]);
    const tables = {};
    for (const table of ['c01_integration_assurance.integrations', 'c01_integration_assurance.events',
      'public.release_settings', 'public.release_provider_settings', 'public.feature_flags', 'public.admin_actions',
      'public.profiles']) {
      tables[table] = (await db.query(`select count(*)::int count,
        encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),''),'UTF8')),'hex') sha256
        from ${table} t`)).rows[0];
    }
    await db.query('rollback');
    return tables;
  } finally { await db.end(); }
}

function verifyObservation(observed) {
  const source = fs.readFileSync(path.join(ROOT, 'apps/web/app/admin/integrationCatalog.ts'), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const sandbox = { exports: {} };
  vm.runInNewContext(compiled, sandbox, { timeout: 1000 });
  const catalog = sandbox.exports.integrationCatalog;
  assert.equal(catalog.length, 9);
  assert.equal(observed.length, catalog.length);
  const rows = catalog.map(item => {
    const matches = observed.filter(row => row.id === item.id);
    assert.equal(matches.length, 1);
    const row = matches[0];
    assert.equal(row.open, true);
    assert.equal(row.title, item.title);
    for (const key of ['identity', 'prepare', 'change', 'recovery']) {
      assert.equal(normalize(row[key]), normalize(item.handover[key]), `${item.id}: ${key}`);
    }
    assert.equal(row.href, item.handover.docs);
    assert.ok(row.notice.includes('Keep provider MFA enabled.'));
    assert.ok(row.notice.includes('No account transfer, credential change or activation happens here.'));
    assert.ok(row.footer.includes('passwords and private keys never belong in these records.'));
    assert.equal(row.inputs, 0);
    assert.equal(row.forms, 0);
    return { id: item.id, fieldsMatched: 4, sourceMatched: true, guidanceHref: row.href,
      privateCredentialInputs: 0, transferForms: 0 };
  });
  return { catalogSha256: sha(source), rows };
}

async function main() {
  assert.equal(process.argv.length, 3);
  if (process.argv[2] === 'self-test') {
    const valid = read('browser-observation').guides;
    verifyObservation(valid);
    const mutations = [
      rows => rows.pop(),
      rows => { rows[1] = structuredClone(rows[0]); },
      rows => { rows[0].open = false; },
      rows => { rows[0].title = 'Wrong provider'; },
      rows => { rows[0].identity = 'Wrong project'; },
      rows => { rows[0].prepare = 'Skip preparation'; },
      rows => { rows[0].change = 'Change locally'; },
      rows => { rows[0].recovery = 'No recovery'; },
      rows => { rows[0].href = 'https://example.invalid/'; },
      rows => { rows[0].notice = 'No restrictions'; },
      rows => { rows[0].footer = 'Store secrets here'; },
      rows => { rows[0].inputs = 1; },
      rows => { rows[0].forms = 1; },
    ];
    for (const mutate of mutations) {
      const rows = structuredClone(valid);
      mutate(rows);
      assert.throws(() => verifyObservation(rows), assert.AssertionError);
    }
    console.log(JSON.stringify({ status: 'PASS', checks: mutations.length + 1, network: false }));
    return;
  }
  if (process.argv[2] === 'before') {
    save('before', { taskId: 'C01', at: new Date().toISOString(), tables: await snapshot() });
    console.log('C01 bounded read-only baseline saved');
    return;
  }
  assert.equal(process.argv[2], 'finish');
  const observed = read('browser-observation');
  const verification = verifyObservation(observed.guides);
  assert.deepEqual(observed.searchResults, { query: 'SMTP', count: 1, titles: ['Email and recovery links'],
    noMatchCount: 0, restoredCount: 9 });
  const after = await snapshot();
  assert.deepEqual(after, read('before').tables, 'Reading guides changed protected configuration');
  save('completion', { taskId: 'C01', at: new Date().toISOString(),
    status: 'PASS_NINE_HOSTED_ACCOUNT_GUIDES', origin: observed.origin,
    verification, searchResults: observed.searchResults, unchangedTables: after,
    sources: ['apps/web/app/admin/IntegrationOverview.tsx', 'apps/web/app/admin/integrationCatalog.ts']
      .map(file => ({ file, sha256: sha(fs.readFileSync(path.join(ROOT, file))) })),
    limits: [
      'Authenticated staging UI guide expansion, content, search, empty state and official-link targets only.',
      'Official external documentation was not opened or revalidated; this is not a provider transfer or credential rotation.',
      'No owner names, expiry dates or provider test results were invented or saved.',
      'No production, account, role, MFA, private credential, feature activation or deployment change.',
    ] });
  console.log(JSON.stringify({ status: 'PASS_NINE_HOSTED_ACCOUNT_GUIDES', guides: verification.rows.length,
    exactGuidanceFields: 36, unchangedTables: Object.keys(after).length, writes: 0 }));
}

module.exports = { verifyObservation };
if (require.main === module) main().catch(error => {
  console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : `C01_GUIDES_${error.code || 'FAILED'}`);
  process.exitCode = 1;
});
