const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');
const { PGlite } = require('@electric-sql/pglite');
const { outputPath } = require('./admin-language-draft-package.cjs');
const file = 'packages/shared/src/languageTemplateRules.ts';
const source = fs.readFileSync(file, 'utf8');
const loaded = { exports: {} };
new Function('module', 'exports', ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText)(loaded, loaded.exports);
const { languageTemplateParameters: parameters, languageTemplateIssue: issue } = loaded.exports;
const catalog = require('../apps/web/app/admin/language-catalog.generated.json');
const checks = [];
async function check(name, fn) {
  try { await fn(); checks.push({ name, status: 'PASS' }); }
  catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); }
}
const invalid = ['{', '}', '{{name}', '{name}}', '{{{name}}}', '{{name}}}', '{{name}} {',
  '{{name}} }', '{{name}} {user.name}', '{{name}} {{other name}}',
  '{count, plural, one {item} other {items}}', '{{name}} {n, plural, other {#}}',
  '{count, number}', '{user.name}', '{{ name }}', '{name:format}'];
async function main() {
  const out = outputPath(process.argv.slice(2));
  await check('Strict TypeScript checks the shared rule module', () => {
    const program = ts.createProgram([file], { strict: true, noEmit: true, skipLibCheck: true,
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS });
    assert.deepEqual(ts.getPreEmitDiagnostics(program).filter(row => row.category === ts.DiagnosticCategory.Error)
      .map(row => ts.flattenDiagnosticMessageText(row.messageText, '\n')), []);
  });
  await check('Reproduced former substring acceptance is now rejected', () => {
    const former = text => [...text.matchAll(/\{\{?[A-Za-z0-9_]+\}?\}/g)].map(row => row[0]).sort().join('\n');
    for (const value of ['{{{name}}}', '{{name}} {', '{{name}} }', '{{name}} {user.name}']) {
      assert.equal(former(value), former('{{name}}'));
      assert.notEqual(issue('{{name}}', value), null);
    }
    assert.notEqual(issue('Plain text', '{count, plural, one {item} other {items}}'), null);
  });
  await check('Names, brace dialect, occurrences and case must all match', () => {
    for (const value of ['{name}', '{{Name}}', 'No parameter', '{{name}} {{name}}', '{{other}}']) {
      assert.notEqual(issue('{{name}}', value), null);
    }
    assert.equal(issue('{name} {{name}} {2}', '{2} {name} {{name}}'), null);
    assert.equal(issue('{name} {name}', '{name} + {name}'), null);
  });
  await check('Malformed, nested and unsupported template syntax fails closed', () => {
    for (const value of invalid) {
      assert.equal(parameters(value), null, value);
      assert.notEqual(issue('Hello', value), null, value);
      assert.notEqual(issue(value, value), null, `Invalid source: ${value}`);
    }
  });
  await check('Plain text and formula/HTML-shaped literal text are not executed', () => {
    for (const value of ['Hello', '=SUM(1,2)', '<script>text only</script>', '20% $10 @name']) {
      assert.deepEqual(parameters(value), []); assert.equal(issue('Source', value), null);
    }
  });
  await check('Sorani shaping, punctuation and parameter reordering are preserved', () => {
    const value = '\u0626\u06ce\u0645\u06d5\u200c {name}\n{{count}} \u06cc\u064e\ud83d\udc9a';
    assert.equal(issue('{{count}} {name}', value), null);
    assert.deepEqual(parameters(value), ['{name}', '{{count}}']);
  });
  await check('UTF-16 storage bounds are explicit, not a visual or plural approval', () => {
    assert.deepEqual(parameters('x'.repeat(32767)), []);
    assert.equal(parameters('x'.repeat(32768)), null);
    assert.deepEqual(parameters('\ud83d\udc9a'.repeat(16383) + 'x'), []);
    assert.equal(parameters('\ud83d\udc9a'.repeat(16384)), null);
    for (const value of ['\ud800', '\udc00', 'x\u0000', '\uffff']) assert.equal(parameters(value), null);
  });
  await check('Every existing English/Sorani dictionary value passes without rewriting text', () => {
    const failures = catalog.rows.filter(row => issue(row.source, row.translation) !== null).map(row => row.id);
    assert.deepEqual(failures, []);
    assert.equal(catalog.rows.length, 4340);
    assert.equal(catalog.rows.filter(row => parameters(row.source).length > 0).length, 86);
  });
  await check('The known legacy step placeholder is overridden without changing its stable text identity', () => {
    const row = catalog.rows.find(row => row.source === 'Please complete all steps before submitting.');
    assert.equal(row.id, 'runtime.fa9934935a85888e1e01f06705b9e1a4b0a39d88ec8b664cbddb49d9b43e0ff1');
    assert.equal(row.origin, 'manual'); assert.deepEqual(parameters(row.translation), []);
    assert.ok(!row.translation.includes('step'));
  });
  await check('Supported tokens match the actual bundled app interpolator', () => {
    const runtime = fs.readFileSync('rork-2026-main/expo/lib/i18n/index.ts', 'utf8');
    const start = runtime.indexOf('function interpolate('), end = runtime.indexOf('\nexport function translate(', start);
    assert.ok(start >= 0 && end > start);
    const compiled = ts.transpileModule(runtime.slice(start, end), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const interpolate = new Function(`${compiled}; return interpolate;`)();
    for (const row of catalog.rows.filter(row => parameters(row.source).length > 0)) {
      const values = Object.fromEntries(row.parameters.map(name => [name, 'VALUE']));
      for (const text of [row.source, row.translation]) {
        assert.equal(interpolate(text, values), text.replace(/\{\{[A-Za-z0-9_]+\}\}|\{[A-Za-z0-9_]+\}/g, 'VALUE'));
      }
    }
  });
  await check('Browser and SQL parameter parsing agree on real templates and adversarial combinations', async () => {
    const sql = fs.readFileSync('supabase/candidates/c02-language-drafts/schema.sql', 'utf8');
    const block = name => {
      const start = sql.indexOf(`create function language_private.${name}(`), end = sql.indexOf('\n$$;', start);
      assert.ok(start >= 0 && end > start); return sql.slice(start, end + 4);
    };
    const db = new PGlite();
    try {
      await db.exec(`create schema language_private;\n${block('text_ok')}\n${block('parameters')}`);
      const cases = new Set([...invalid, ...catalog.rows.filter(row => /[{}]/.test(row.source)).flatMap(row => [row.source, row.translation]),
        '', 'plain', '\u0626\u06ce\u0645\u06d5\u200c', 'x'.repeat(32767), 'x'.repeat(32768), '\ud83d\udc9a'.repeat(16384)]);
      for (const prefix of ['', '{', '}', '{{', '{{name}} ', '{name} ']) {
        for (const token of ['{name}', '{{name}}', '{2}', '{{NAME}}', '{x.y}', '{n, plural, other {#}}']) {
          for (const suffix of ['', '{', '}', '}}', ' {{name}}']) cases.add(prefix + token + suffix);
        }
      }
      const rows = [...cases];
      const result = await db.query('select value, language_private.parameters(value) tokens from jsonb_array_elements_text($1::jsonb) as value', [JSON.stringify(rows)]);
      for (const row of result.rows) assert.deepEqual(row.tokens, parameters(row.value), row.value.slice(0, 100));
      assert.ok(result.rows.length >= 300);
    } finally { await db.close(); }
  });
  const sources = [file, 'apps/web/app/admin/languageImport.ts', 'apps/web/app/admin/languageWorkbook.ts',
    'supabase/candidates/c02-language-drafts/schema.sql'].map(file => ({ file,
    sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') }));
  const report = { checkedAt: new Date().toISOString(), scope: 'Local template validation only; no activation, human review or real Excel-client acceptance.',
    ok: checks.every(row => row.status === 'PASS'), checks, sources,
    catalogRows: catalog.rows.length, parameterizedRows: catalog.rows.filter(row => parameters(row.source)?.length).length };
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'template-results.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
