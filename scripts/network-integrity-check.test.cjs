const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { inspectSource } = require('./network-integrity-check.cjs');

const clients = [
  ['apps/web/app/admin/languageAdminClient.ts', 'createLanguageAdminClient', 'current.token'],
  ['apps/web/app/admin/moderationClient.ts', 'createModerationClient', 'session.data.session.access_token'],
  ['rork-2026-main/expo/lib/supabase/client.ts', 'verifySupabaseAccessToken', 'controller.signal'],
];
for (const [file, name, sensitiveExpression] of clients) {
  const source = fs.readFileSync(file, 'utf8');
  test(`${name}: exact reviewed transport and CRLF/LF copies pass`, () => {
    assert.deepEqual(inspectSource(file, source), []);
    assert.deepEqual(inspectSource(file, source.replace(/\r\n/g, '\n')), []);
    assert.deepEqual(inspectSource(file, source.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n')), []);
  });
  test(`${name}: a changed credential or cancellation expression fails closed`, () => {
    assert.ok(source.includes(sensitiveExpression));
    const failures = inspectSource(file, source.replaceAll(sensitiveExpression, 'unreviewedValue'));
    assert.ok(failures.some(value => value.reason?.includes('Reviewed transport')));
  });
  test(`${name}: renamed, missing, duplicated or syntactically invalid transport fails`, () => {
    for (const changed of [source.replace(`function ${name}`, `function changed${name}`), '',
      `${source}\nfunction ${name}() {}`, `${source}\nconst broken = ;`]) {
      assert.ok(inspectSource(file, changed).some(value => value.reason?.includes('Reviewed transport')));
    }
  });
  test(`${name}: new calls and credential headers outside the reviewed body fail`, () => {
    assert.ok(inspectSource(file, `${source}\nfetch('https://unreviewed.invalid');`).length);
    assert.ok(inspectSource(file, `${source}\nconst headers = { Authorization: 'private' };`).length);
    assert.ok(inspectSource(file, `${source}\nconst token = \`Bearer \${other.token}\`;`).length);
  });
  test(`${name}: body cannot move to an unapproved file or quoted lookalike`, () => {
    assert.ok(inspectSource('apps/web/app/unapproved.ts', source).length);
    assert.ok(inspectSource(file, `const fake = ${JSON.stringify(source)};`)
      .some(value => value.reason?.includes('Reviewed transport')));
  });
}
test('Unapproved files still reject direct fetch and both credential forms', () => {
  for (const source of ["fetch('/api')", "const Authorization = 'token'", 'const value = `Bearer ${token}`']) {
    assert.ok(inspectSource('rork-2026-main/expo/app/example.tsx', source).length);
  }
  assert.deepEqual(inspectSource('rork-2026-main/expo/app/example.tsx', 'export const label = "Hello";'), []);
});
test('Existing upload exception remains limited to the local URI call', () => {
  const file = 'rork-2026-main/expo/lib/media/uploadMedia.ts';
  assert.deepEqual(inspectSource(file, 'fetch(uri)'), []);
  assert.ok(inspectSource(file, "fetch('https://unreviewed.invalid')").length);
  assert.ok(inspectSource(file, 'fetch(uri); fetch(otherUri)').length);
  assert.ok(inspectSource(file, "const Authorization = 'token'; fetch(uri)").length);
});
