const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { inspectSource } = require('./network-integrity-check.cjs');
// The scanner is also invoked from isolated fixture directories by policy tests.
const readSource = file => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');

const clients = [
  ['apps/web/app/admin/languageAdminClient.ts', 'createLanguageAdminClient', 'current.token'],
  ['apps/web/app/admin/moderationClient.ts', 'createModerationClient', 'session.data.session.access_token'],
  ['rork-2026-main/expo/lib/supabase/client.ts', 'verifySupabaseAccessToken', 'controller.signal'],
  ['rork-2026-main/expo/lib/supabase/client.ts', 'createAccountSupabaseClient', 'accessToken: async () => accessToken'],
  ['apps/web/app/admin/dataEditClient.ts', 'createDataEditClient', 'session.data.session?.user.id !== actor'],
  ['rork-2026-main/expo/lib/auth/googleWebOAuth.web.ts', 'client', 'signal: controller.signal'],
  ['rork-2026-main/expo/lib/moderation/reportRecoveryPhotos.ts', 'readReportRecoveryPhoto', 'fetch(file.uri)'],
  ['rork-2026-main/expo/lib/translation/memberTranslationTransport.ts', 'createMemberTranslationTransport', 'redirect: "error"'],
];
for (const [file, name, sensitiveExpression] of clients) {
  const source = readSource(file);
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

const contexts = [
  ['apps/web/app/admin/dataEditClient.ts', '"admin-update-profile-data"', '"unreviewed-endpoint"'],
  ['rork-2026-main/expo/lib/auth/googleWebOAuth.web.ts', 'window.sessionStorage', 'window.localStorage'],
  ['rork-2026-main/expo/lib/moderation/reportRecoveryPhotos.ts', 'Paths.cache', 'Paths.document'],
  ['rork-2026-main/expo/lib/moderation/reportRecoveryPhotos.ts', 'if (!UUID.test(id))', 'if (false)'],
  ['rork-2026-main/expo/lib/supabase/client.ts', 'process.env.EXPO_PUBLIC_SUPABASE_URL?.trim()', '"https://unreviewed.invalid"'],
  ['rork-2026-main/expo/lib/translation/memberTranslationTransport.ts', 'return /^https:', 'return /^http:'],
];
for (const [file, before, after] of contexts) {
  test(`${file}: guard context ${before} cannot drift outside the reviewed body`, () => {
    const source = readSource(file);
    assert.ok(source.includes(before));
    assert.ok(inspectSource(file, source.replace(before, after)).some(value => value.reason?.includes('Reviewed transport')));
  });
}

test('Two Supabase transports are checked independently, not as a whole-file fetch allowance', () => {
  const file = 'rork-2026-main/expo/lib/supabase/client.ts', source = readSource(file);
  for (const name of ['createAccountSupabaseClient', 'verifySupabaseAccessToken']) {
    const changed = source.replace(`function ${name}`, `function unreviewed${name}`);
    assert.ok(inspectSource(file, changed).some(value => value.reason?.includes(`Reviewed transport ${name}`)));
  }
  const changed = source.replace('export const supabase =', "fetch('https://unreviewed.invalid');\nexport const supabase =");
  assert.ok(inspectSource(file, changed).some(value => !value.reason));
});

test('Authorization-only data edit transport never grants a fetch exception', () => {
  const file = 'apps/web/app/admin/dataEditClient.ts', source = readSource(file);
  const changed = source.replace('const session = await', "fetch('https://unreviewed.invalid'); const session = await");
  assert.ok(inspectSource(file, changed).some(value => !value.reason));
});
