'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const deep = (open, close, n = 4000) => open.repeat(n) + 'a,b' + close.repeat(n);

function child(directory, scenario) {
  const braces = require(directory);
  if (scenario.startsWith('pattern:')) {
    const [, api, form, option] = scenario.split(':');
    const pattern = form === 'paren' ? deep('(', ')') : form === 'mixed' ? deep('({', '})', 2000) : deep('{', '}');
    const options = option === 'override' ? { maxDepth: 10000 } : {};
    return (api === 'default' ? braces : braces[api])(pattern, options);
  }
  const [, api, form] = scenario.split(':');
  let ast;
  if (form === 'parent-cycle') {
    const paren = { type: 'paren', nodes: [{ type: 'text', value: 'x' }] };
    paren.parent = paren;
    ast = { type: 'root', nodes: [paren] };
  } else if (form === 'child-cycle') {
    ast = { type: 'root', nodes: [] };
    ast.nodes.push(ast);
  } else {
    ast = { type: 'text', value: 'x' };
    for (let i = 0; i < 12000; i++) ast = { type: 'brace', nodes: [ast] };
    ast = { type: 'root', nodes: [ast] };
  }
  return braces[api](ast);
}

function bounded(directory, scenario, stack = 512) {
  const result = spawnSync(process.execPath, [`--stack-size=${stack}`, '--max-old-space-size=128',
    __filename, '--child', directory, scenario], { timeout: 5000, maxBuffer: 1024 * 1024,
    encoding: 'utf8', windowsHide: true });
  if (result.error) return { timeout: result.error.code === 'ETIMEDOUT', error: result.error.message };
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

function checks(directory, baseline = false) {
  const results = [];
  const test = (name, fn) => {
    try { const observed = fn(); results.push({ name, pass: true, ...(observed ? { observed } : {}) }); }
    catch (error) { results.push({ name, pass: false, error: error.message }); }
  };
  const braces = require(directory);
  for (const stack of [512, 984]) {
    for (const api of ['default', 'parse', 'compile', 'expand', 'stringify']) {
      for (const form of ['brace', 'paren', 'mixed']) {
        test(`${stack}KB: ${api} ${form} pattern`, () => {
          const result = bounded(directory, `pattern:${api}:${form}`, stack);
          if (baseline) {
            if (api === 'parse' || (stack === 984 && ['expand', 'stringify'].includes(api))) assert.equal(result.ok, true);
            else assert.match(result.message, /Maximum call stack size exceeded/);
          } else {
            assert.equal(result.name, 'SyntaxError');
            assert.match(result.message, /Input depth.*exceeds max depth/);
          }
          return result;
        });
      }
    }
  }
  if (!baseline) {
    for (const api of ['default', 'parse', 'compile', 'expand', 'stringify']) {
      test(`${api}: maxDepth cannot raise the safety cap`, () => {
        assert.match(bounded(directory, `pattern:${api}:brace:override`).message, /exceeds max depth/);
      });
    }
    for (const api of ['compile', 'expand', 'stringify']) {
      for (const form of ['deep', 'child-cycle']) {
        test(`${api}: bounded ${form} supplied AST`, () => {
          const result = bounded(directory, `ast:${api}:${form}`);
          assert.equal(result.name, 'RangeError');
          assert.match(result.message, /AST depth.*exceeds max depth/);
        });
      }
    }
    test('expand rejects supplied cyclic parent metadata', () => {
      assert.match(bounded(directory, 'ast:expand:parent-cycle').message, /parent chain contains a cycle/);
    });
    for (const api of ['parse', 'compile', 'expand', 'stringify']) {
      test(`${api}: exact 100-depth boundary`, () => {
        assert.doesNotThrow(() => braces[api](deep('{', '}', 100)));
        assert.throws(() => braces[api](deep('{', '}', 101)), /exceeds max depth/);
      });
    }
    test('lower depth limit is honored without counting escaped/quoted braces', () => {
      assert.throws(() => braces.parse('{{a,b}}', { maxDepth: 1 }), /exceeds max depth/);
      assert.doesNotThrow(() => braces.parse('"' + deep('{', '}') + '"', { maxDepth: 1 }));
      assert.doesNotThrow(() => braces.parse('\\{'.repeat(1000), { maxDepth: 1 }));
    });
    test('ordinary ranges and matching syntax are preserved', () => {
      assert.deepEqual(braces.expand('src/{app,lib}/{01..03}.js'), ['src/app/01.js', 'src/app/02.js', 'src/app/03.js', 'src/lib/01.js', 'src/lib/02.js', 'src/lib/03.js']);
      assert.deepEqual(braces('**/*.{js,jsx,ts,tsx}'), ['**/*.(js|jsx|ts|tsx)']);
      assert.throws(() => braces.expand('{1..1000000}'), /range limit/);
    });
  }
  return results;
}

function compare(original, candidate) {
  const left = require(original);
  const right = require(candidate);
  const atoms = ['a', 'ab*', '?', '[ab]', '{a,b}', '{1..3}', '{03..01}', '{z..x}', '{a,{b,c}}',
    '{}', '{a}', '{a,}', '${name}', '\\{a,b\\}', '"{a,b}"', '(', '}', '{a..}', '{a,b', '{x,(y,z)}'];
  let count = 0;
  function outcome(lib, api, input, options) {
    try { return { value: lib[api](input, options) }; }
    catch (error) { return { error: error.name, message: error.message }; }
  }
  for (const a of atoms) for (const b of atoms) {
    for (const pattern of [a + '/' + b, '{' + a + ',' + b + '}']) {
      for (const options of [{}, { escapeInvalid: true }, { keepEscaping: true }, { nodupes: true, noempty: true }]) {
        for (const api of ['compile', 'expand', 'stringify']) {
          assert.deepEqual(outcome(right, api, pattern, options), outcome(left, api, pattern, options), `${api}: ${pattern}`);
          count++;
        }
      }
    }
  }
  return count;
}

function installed() {
  const { verifyBracesRoot, verifyProject, HASHES } = require('../rork-2026-main/expo/build-support/verify-braces-patch.cjs');
  const active = path.join(root, 'rork-2026-main/expo');
  const pnpmStore = path.join(root, 'node_modules/.pnpm');
  const matchers = [path.join(active, 'node_modules/micromatch')];
  for (const entry of fs.readdirSync(pnpmStore)) {
    if (entry.startsWith('micromatch@')) matchers.push(path.join(pnpmStore, entry, 'node_modules/micromatch'));
  }
  assert(matchers.length >= 2, 'Both active npm and root pnpm consumers must be checked');
  const locations = new Set(verifyProject(active));
  let consumerChecks = 0;
  for (const directory of matchers) {
    const resolver = createRequire(path.join(directory, 'package.json'));
    locations.add(verifyBracesRoot(path.dirname(resolver.resolve('braces/package.json'))));
    const mm = require(directory);
    assert.deepEqual(mm(['app/auth.tsx', 'lib/auth.ts', 'photo.jpg', 'app/x.test.ts'], ['**/*.{ts,tsx}', '!**/*.test.ts']), ['app/auth.tsx', 'lib/auth.ts']);
    assert.deepEqual(mm.braceExpand('app/{auth,welcome}.tsx'), ['app/auth.tsx', 'app/welcome.tsx']);
    assert.deepEqual(mm.braces('**/*.{ts,tsx}'), ['**/*.(ts|tsx)']);
    assert.throws(() => mm.braces(deep('{', '}')), /Input depth.*exceeds max depth/);
    assert.throws(() => mm.braceExpand(deep('{', '}')), /Input depth.*exceeds max depth/);
    consumerChecks += 5;
  }
  const watcher = require(path.join(active, 'node_modules/metro-file-map/src/watchers/common.js'));
  assert.equal(watcher.includedByGlob('f', ['**/*.{ts,tsx}'], false, 'app/auth.tsx'), true);
  assert.equal(watcher.includedByGlob('f', ['**/*.{ts,tsx}'], false, 'assets/photo.jpg'), false);
  assert.equal(watcher.includedByGlob('f', ['**/*.{ts,tsx}'], false, '.cache/test.ts'), false);
  consumerChecks += 3;
  const results = [...locations].map(directory => ({ directory: path.relative(root, directory).replaceAll('\\', '/'), checks: checks(directory) }));
  assert(results.every(result => result.checks.every(item => item.pass)), JSON.stringify(results));
  const npmPatch = fs.readFileSync(path.join(active, 'patches/braces+3.0.3.patch'), 'utf8');
  assert.equal(npmPatch.replaceAll('node_modules/braces/', ''), fs.readFileSync(path.join(root, 'patches/braces@3.0.3.patch'), 'utf8'));
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'kurdlove-braces-guard-'));
  const original = [...locations][0];
  let integrityChecks = 1;
  fs.mkdirSync(path.join(fixture, 'lib'));
  try {
    fs.copyFileSync(path.join(original, 'package.json'), path.join(fixture, 'package.json'));
    for (const file of Object.keys(HASHES)) fs.copyFileSync(path.join(original, file), path.join(fixture, file));
    for (const file of Object.keys(HASHES)) {
      fs.appendFileSync(path.join(fixture, file), '\n// changed\n');
      assert.throws(() => verifyBracesRoot(fixture), /security patch is missing or changed/);
      fs.copyFileSync(path.join(original, file), path.join(fixture, file));
      integrityChecks++;
    }
    fs.writeFileSync(path.join(fixture, 'package.json'), JSON.stringify({ name: 'braces', version: '3.0.4' }));
    assert.throws(() => verifyBracesRoot(fixture), /Review the depth guard/);
    integrityChecks++;
  } finally {
    for (const file of [...Object.keys(HASHES), 'package.json']) fs.unlinkSync(path.join(fixture, file));
    fs.rmdirSync(path.join(fixture, 'lib'));
    fs.rmdirSync(fixture);
  }
  return { pass: true, consumerChecks, integrityChecks, packages: results,
    guardChecks: results.reduce((sum, result) => sum + result.checks.length, 0) };
}

module.exports = { checks, bounded, compare };
if (require.main === module) {
  const [mode, directory, scenario] = process.argv.slice(2);
  if (mode === '--child') {
    try { child(directory, scenario); console.log(JSON.stringify({ ok: true })); }
    catch (error) { console.log(JSON.stringify({ ok: false, name: error.name, message: error.message })); }
  } else if (mode === '--installed') {
    console.log(JSON.stringify(installed(), null, 2));
  } else if (mode === '--check' || mode === '--baseline') {
    const results = checks(path.resolve(directory), mode === '--baseline');
    console.log(JSON.stringify({ results, passed: results.filter(item => item.pass).length, failed: results.filter(item => !item.pass).length }, null, 2));
    process.exitCode = results.every(item => item.pass) ? 0 : 1;
  } else if (mode === '--compare') {
    console.log(JSON.stringify({ comparisons: compare(path.resolve(directory), path.resolve(scenario)), pass: true }));
  } else throw new Error('Use --check/--baseline <package> or --compare <baseline> <candidate>');
}
