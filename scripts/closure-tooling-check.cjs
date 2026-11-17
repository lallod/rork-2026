const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const results = [];
function test(name, run) {
  try { run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
const packageSource = fs.readFileSync('scripts/package-script-integrity-check.cjs', 'utf8');
const collectionSource = packageSource.slice(0, packageSource.indexOf('const workspacePackages = collectWorkspacePackages();'));
assert.ok(collectionSource.length > 0);
const entry = (name, directory) => ({ name, isDirectory: () => directory });
function collect(unreadableWorkspace = false) {
  const visited = [];
  const fixtureFs = {
    readFileSync: () => '{"name":"fixture","scripts":{}}',
    readdirSync(directory) {
      const relative = path.relative('fixture', directory).replaceAll(path.sep, '/');
      visited.push(relative);
      if (relative === '') return [entry('package.json', false), entry('apps', true), entry('tmp', true), entry('.tmp', true), entry('node_modules', true)];
      if (relative === 'apps') return [entry('web', true), entry('mobile', true)];
      if (relative === 'apps/web' && unreadableWorkspace) throw new Error('EPERM workspace fixture');
      if (relative === 'apps/web' || relative === 'apps/mobile') return [entry('package.json', false)];
      throw new Error(`EPERM diagnostic fixture: ${relative}`);
    },
  };
  const files = vm.runInNewContext(collectionSource + '\ncollectPackageJsonFiles("fixture");', {
    require: name => name === 'node:fs' ? fixtureFs : require(name), process: { cwd: () => 'fixture' },
  });
  return { files: Array.from(files), visited };
}
test('Package collection excludes temporary downloads without dropping workspace packages', () => {
  const result = collect();
  assert.deepEqual(result.files, ['package.json', 'apps/web/package.json', 'apps/mobile/package.json'].map(file => path.join('fixture', file)));
  assert.deepEqual(result.visited, ['', 'apps', 'apps/web', 'apps/mobile']);
});
test('An unreadable real workspace still fails rather than hiding an error', () => {
  assert.throws(() => collect(true), /EPERM workspace fixture/);
});

const implementationSource = fs.readFileSync('scripts/implementation-integrity-check.cjs', 'utf8');
const socialPath = path.normalize('rork-2026-main/expo/lib/api/social.ts');
function checkImplementation(mutate) {
  const messages = [];
  const exit = { code: null };
  try {
    vm.runInNewContext(implementationSource, {
      require: name => name !== 'node:fs' ? require(name) : { ...fs, readFileSync(file, encoding) {
        const source = fs.readFileSync(file, encoding);
        return path.normalize(String(file)) === socialPath ? mutate(source) : source;
      } },
      console: { log() {}, error: message => messages.push(String(message)) },
      process: { exit(code) { exit.code = code; throw exit; } },
    });
  } catch (error) { if (error !== exit) throw error; }
  return { code: exit.code ?? 0, messages };
}
test('Delivered shared-reference code passes the implementation guard', () => {
  assert.equal(checkImplementation(source => source).code, 0);
});
for (const [label, before, after] of [
  ['normalization', 'const sharedId = shared ? rawSyntheticActivityId(shared.id)?.toLowerCase() : null;', 'const sharedId = shared?.id;'],
  ['UUID validation', 'if (shared && (!sharedId || !isUuid(sharedId)', 'if (shared && (!sharedId'],
  ['normalized persistence', 'const visibleShared = shared && sharedId ? { ...shared, id: sharedId } : null;', 'const visibleShared = shared;'],
]) {
  test(`Removing ${label} is still detected`, () => {
    const result = checkImplementation(source => { assert.ok(source.includes(before)); return source.replace(before, after); });
    assert.equal(result.code, 1);
    assert.ok(result.messages.some(message => message.includes('required implementation guard')));
  });
}
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify({ checkedAt: new Date().toISOString(), results }, null, 2) + '\n');
for (const result of results) console.log(`${result.status}: ${result.name}${result.detail ? `: ${result.detail}` : ''}`);
process.exitCode = results.some(result => result.status !== 'PASS') ? 1 : 0;
