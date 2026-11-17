const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { options, block } = require('./admin-language-draft-concurrency-check.cjs');
const root = path.resolve(__dirname, '..');
const run = crypto.randomUUID();
const runDir = path.join(root, 'tmp/c02-language-draft-postgres', run);
const data = path.join(runDir, 'cluster');
const out = path.join(runDir, 'result.json');
const args = ['--port','56789','--data',data,'--run',run,'--out',out];
const savedPassword = process.env.C02_LOCAL_POSTGRES_PASSWORD;
let passed = 0;
function check(name, fn) { fn(); passed += 1; console.log('PASS ' + name); }
function changed(key, value) { const next = [...args]; next[next.indexOf(key) + 1] = value; return next; }
fs.mkdirSync(data, { recursive: true });
try {
  process.env.C02_LOCAL_POSTGRES_PASSWORD = crypto.randomBytes(32).toString('base64');
  check('Only the exact fresh workspace cluster is accepted', () => {
    const opt = options(args);
    assert.equal(opt.data, data); assert.equal(opt.port, 56789); assert.equal(opt.out, out);
  });
  check('Remote URL arguments are rejected', () => assert.throws(() => options(['--url','postgres://example.invalid',...args])));
  check('Duplicate arguments cannot bypass validation', () => assert.throws(() => options(['--port','56789','--port','56789','--run',run,'--out',out])));
  check('Privileged, invalid and out-of-range ports are rejected', () => {
    for (const port of ['1','1024','65536','-1','NaN','56789x']) assert.throws(() => options(changed('--port',port)));
  });
  check('A database directory outside the disposable root is rejected', () => assert.throws(() => options(changed('--data',root))));
  check('A mismatched run identity is rejected', () => assert.throws(() => options(changed('--run',crypto.randomUUID()))));
  check('Traversal and non-UUID identities are rejected', () => {
    for (const id of ['../other','existing','']) assert.throws(() => options(changed('--run',id)));
  });
  check('Existing evidence cannot be overwritten', () => assert.throws(() => options(changed('--out',__filename))));
  check('Evidence outside the workspace is rejected', () => assert.throws(() => options(changed('--out',path.resolve(root,'../outside.json')))));
  check('Missing or weak bootstrap credentials are rejected', () => {
    const password = process.env.C02_LOCAL_POSTGRES_PASSWORD;
    for (const value of ['', 'short']) { process.env.C02_LOCAL_POSTGRES_PASSWORD = value; assert.throws(() => options(args)); }
    delete process.env.C02_LOCAL_POSTGRES_PASSWORD; assert.throws(() => options(args));
    process.env.C02_LOCAL_POSTGRES_PASSWORD = password;
  });
  check('Actual repository dependency blocks are extracted with either newline format', () => {
    const initial = 'supabase/migrations/202606260001_initial_platform.sql';
    assert.match(block(initial, 'do $$', 'do $$\nbegin\n  create type public.moderation_status'), /create type public\.user_role/);
    assert.throws(() => block(initial, 'NOT PRESENT', 'ALSO NOT PRESENT'));
  });
  check('Bootstrap remains password-protected, loopback-only, hidden and cleanup-scoped', () => {
    const wrapper = fs.readFileSync(path.join(root,'scripts/admin-language-draft-concurrency-check.ps1'),'utf8');
    assert.ok(wrapper.includes('--auth=scram-sha-256'));
    assert.ok(wrapper.includes('-h 127.0.0.1'));
    assert.ok(wrapper.includes('-WindowStyle Hidden'));
    assert.ok(wrapper.includes('Cluster identity changed; refusing shutdown.'));
    assert.ok(wrapper.includes('Refusing cleanup outside the exact isolated cluster.'));
    assert.ok(wrapper.includes('Refusing to remove a linked cluster.'));
    assert.ok(!/--auth=trust|SUPABASE|PGPASSWORD|\.env/.test(wrapper));
  });
  check('Source and upgrade suites use the same isolated launcher; arbitrary test paths are not accepted', () => {
    const wrapper = fs.readFileSync(path.join(root,'scripts/admin-language-draft-concurrency-check.ps1'),'utf8');
    assert.ok(wrapper.includes("[ValidateSet('draft', 'source-catalog', 'delivery-upgrade', 'upgrade-executor', 'email-deduplication', 'integration-assurance', 'moderation-transactions', 'moderation-replay', 'moderation-schema')][string]$Suite = 'draft'"));
    assert.ok(wrapper.includes("'source-catalog' { 'database-source-catalog-native-check.cjs' }"));
    assert.ok(wrapper.includes("'delivery-upgrade' { 'admin-language-delivery-native-check.cjs' }"));
    assert.ok(wrapper.includes("'upgrade-executor' { 'admin-language-upgrade-native-check.cjs' }"));
    assert.ok(wrapper.includes("'email-deduplication' { 'provider-email-deduplication-check.cjs' }"));
    assert.ok(wrapper.includes("'integration-assurance' { 'integration-assurance-check.cjs' }"));
    assert.ok(wrapper.includes("'moderation-transactions' { 'admin-moderation-transaction-check.cjs' }"));
    assert.ok(wrapper.includes("'moderation-replay' { 'admin-moderation-replay-check.cjs' }"));
    assert.ok(wrapper.includes("'moderation-schema' { 'admin-moderation-schema-check.cjs' }"));
    assert.ok(wrapper.includes("default { 'admin-language-draft-concurrency-check.cjs' }"));
    assert.ok(wrapper.includes("if ($Suite -eq 'draft') { 'c02_test_owner' } else { 'postgres' }"));
  });
  console.log(JSON.stringify({ ok: true, checks: passed, scope: 'Argument/launcher safeguards only; no database connection' }));
} finally {
  if (savedPassword === undefined) delete process.env.C02_LOCAL_POSTGRES_PASSWORD;
  else process.env.C02_LOCAL_POSTGRES_PASSWORD = savedPassword;
  // These are empty directories created above; never recursively remove the shared test root.
  fs.rmdirSync(data); fs.rmdirSync(runDir);
}
