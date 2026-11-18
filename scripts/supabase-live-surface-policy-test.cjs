const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const checkerPath = path.join(__dirname, 'supabase-live-surface-check.cjs');
const checker = fs.readFileSync(checkerPath, 'utf8');
const services = 'rork-2026-main/expo/lib/api/services.ts';
const removal = 'rork-2026-main/expo/lib/api/serviceRemoval.ts';
const membership = 'rork-2026-main/expo/lib/api/membership.ts';
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
function run(overrides = {}) {
  const errors = [];
  let status = 0;
  const exit = new Error('captured-check-exit');
  const fixtureFs = { readFileSync(file, encoding) {
    const relative = path.relative(root, file).replace(/\\/g, '/');
    return Object.hasOwn(overrides, relative) ? overrides[relative] : fs.readFileSync(file, encoding);
  } };
  try {
    vm.runInNewContext(checker, {
      require(name) {
        if (name === 'fs' || name === 'node:fs') return fixtureFs;
        if (name === 'path' || name === 'node:path') return path;
        if (name === 'typescript') return ts;
        throw new Error('Unexpected checker import: ' + name);
      },
      process: { cwd: () => root, exit(code) { status = code; throw exit; } },
      console: { log() {}, error(message) { errors.push(String(message)); } },
    }, { filename: checkerPath, timeout: 10000 });
  } catch (error) { if (error !== exit) throw error; }
  return { status, errors };
}
function change(file, functionName, before, after) {
  const source = read(file);
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const node = ast.statements.find(item => ts.isFunctionDeclaration(item) && item.name?.text === functionName);
  assert.ok(node?.body, functionName);
  const body = node.getText(ast);
  assert.ok(body.includes(before), functionName + ': mutation target');
  return { [file]: source.slice(0, node.getStart(ast)) + body.replace(before, after) + source.slice(node.end) };
}
const baseline = run();
assert.equal(baseline.status, 0, baseline.errors.join('\n'));
const mutations = [
  ['owned list requires account binding', services, 'fetchLiveOwnServiceProviders', 'withPublicationAccount(userId', 'unboundAccount(userId'],
  ['owned list requires owner filter', services, 'fetchLiveOwnServiceProviders', '.eq("owner_id", account.userId)', '.eq("other_id", account.userId)'],
  ['owned list requires current account', services, 'fetchLiveOwnServiceProviders', 'account.assertCurrent()', 'void 0'],
  ['owned list rejects foreign results', services, 'fetchLiveOwnServiceProviders', 'row.owner_id !== account.userId', 'false'],
  ['service deletion requires checked delegate', services, 'deleteLiveServiceProvider', 'removeSupabaseService(providerId, expectedUserId)', 'uncheckedRemoval(providerId)'],
  ['service deletion requires Supabase gate', services, 'deleteLiveServiceProvider', 'if (isSupabaseAuthEnabled())', 'if (true)'],
  ['removal delegate requires account binding', removal, 'removeSupabaseService', 'withPublicationAccount(expectedUserId', 'unboundAccount(expectedUserId'],
  ['removal delegate requires owner filter', removal, 'removeSupabaseService', '.eq("owner_id", account.userId)', '.eq("other_id", account.userId)'],
  ['removal confirms the owned row', removal, 'ownedRow', 'row.owner_id !== owner', 'false'],
  ['membership requires Supabase authentication', membership, 'checkoutLiveMembership', '!isSupabaseAuthEnabled()', 'false'],
  ['membership requires configured payment provider', membership, 'checkoutLiveMembership', '!hasConfiguredPaymentProvider()', 'false'],
  ['membership requires server confirmation', membership, 'checkoutLiveMembership', 'waitForServerMembership(userId, purchase.plan)', 'uncheckedMembership(purchase.plan)'],
];
for (const [name, file, functionName, before, after] of mutations) {
  const result = run(change(file, functionName, before, after));
  assert.equal(result.status, 1, name + ' must fail');
  assert.ok(result.errors.some(message => message.includes(file)), name + ': expected affected file');
}
console.log(JSON.stringify({ status: 'PASS', checks: mutations.length + 1, baseline: 'actual checked candidate', rejectedMutations: mutations.map(([name]) => name), boundary: 'Static checker regression only; app sources are overridden in memory, not edited or executed.' }));
