const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { loadSource, variableInitializer } = require('./lib/isolated-source-test.cjs');

const sourcePath = 'supabase/candidates/b01-member-translation/languages.ts';
const api = loadSource(sourcePath);
const canonical = api.canonicalMemberTranslationLanguage;
const resolve = api.resolveMemberTranslationTarget;
const encode = api.memberTranslationProviderCode;
const decode = api.memberTranslationLanguageFromProvider;

function check() {
  const results = [];
  const test = (name, run) => { run(); results.push({ name, status: 'PASS' }); };
  test('Canonical codes preserve both Kurdish variants without a generic ku fallback', () => {
    for (const language of ['en', 'ckb', 'kmr', 'nb', 'ar']) assert.equal(canonical(language), language);
    for (const language of ['ku', 'no', 'nn', 'zaz', 'diq', 'Mixed', 'ckb-Latn', 'ar-Latn', 'unknown']) {
      assert.equal(canonical(language), null);
    }
    assert.equal(canonical(' CKB-IQ '), 'ckb');
    assert.equal(canonical('en-GB'), 'en');
    assert.equal(canonical('kmr-TR'), 'kmr');
    assert.equal(canonical('ar-001'), 'ar');
  });
  test('Same-as-app does not silently change Sorani to the separately stored variant', () => {
    for (const kurdishVariant of ['Sorani', 'Kurmanji', 'Zazaki', 'Mixed', undefined]) {
      assert.equal(resolve({ contentLanguage: 'Same as app', appLanguage: 'ckb', kurdishVariant }), 'ckb');
      assert.equal(resolve({ contentLanguage: 'Same as app', appLanguage: 'en', kurdishVariant }), 'en');
    }
    assert.equal(resolve({ contentLanguage: 'Same as app', appLanguage: 'ku', kurdishVariant: 'Sorani' }), null);
    assert.equal(resolve({ contentLanguage: 'Same as app', appLanguage: undefined, kurdishVariant: 'Sorani' }), null);
  });
  test('Explicit content target is independent of interface language', () => {
    for (const appLanguage of ['en', 'ckb', undefined]) {
      for (const [contentLanguage, expected] of [['English', 'en'], ['Norwegian', 'nb'], ['Arabic', 'ar']]) {
        assert.equal(resolve({ contentLanguage, appLanguage, kurdishVariant: 'Mixed' }), expected);
      }
      assert.equal(resolve({ contentLanguage: 'Kurdish', appLanguage, kurdishVariant: 'Sorani' }), 'ckb');
      assert.equal(resolve({ contentLanguage: 'Kurdish', appLanguage, kurdishVariant: 'Kurmanji' }), 'kmr');
    }
  });
  test('Unsupported or missing Kurdish variants never become Sorani by default', () => {
    for (const kurdishVariant of ['Mixed', 'Zazaki', 'Badini', '', undefined, null, true, {}, []]) {
      assert.equal(resolve({ contentLanguage: 'Kurdish', appLanguage: 'ckb', kurdishVariant }), null);
    }
  });
  test('Azure and Google encode Sorani and Kurmanji differently and round-trip all supported codes', () => {
    const expected = {
      'azure-standard': { en: 'en', ckb: 'ku', kmr: 'kmr', nb: 'nb', ar: 'ar' },
      'google-nmt': { en: 'en', ckb: 'ckb', kmr: 'ku', nb: 'no', ar: 'ar' },
    };
    for (const [provider, codes] of Object.entries(expected)) {
      for (const [language, code] of Object.entries(codes)) {
        assert.equal(encode(provider, language), code);
        assert.equal(decode(provider, code), language);
        assert.equal(decode(provider, encode(provider, language)), language);
      }
    }
    assert.equal(decode('azure-standard', 'ku'), 'ckb');
    assert.equal(decode('google-nmt', 'ku'), 'kmr');
    assert.equal(encode('azure-standard', 'ku'), null);
    assert.equal(encode('google-nmt', 'ku'), null);
  });
  test('Cross-provider or unsupported response codes are rejected instead of passed through', () => {
    assert.equal(decode('azure-standard', 'ckb'), null);
    assert.equal(decode('google-nmt', 'kmr'), null);
    assert.equal(decode('azure-standard', 'no'), null);
    assert.equal(decode('google-nmt', 'nb'), null);
    for (const code of ['zz', 'ku-Latn', 'ku-Arab', 'ckb-IQ', 'constructor', '__proto__', '']) {
      assert.equal(decode('azure-standard', code), null);
      assert.equal(decode('google-nmt', code), null);
    }
  });
  test('Malformed input never coerces objects or chooses an unrecognized provider', () => {
    const coercionTrap = { toString() { throw new Error('Unexpected coercion'); } };
    for (const value of [undefined, null, false, 0, [], coercionTrap, 'x'.repeat(41)]) {
      assert.equal(canonical(value), null);
      assert.equal(encode('azure-standard', value), null);
      assert.equal(decode('azure-standard', value), null);
      assert.equal(resolve({ contentLanguage: value, appLanguage: 'en', kurdishVariant: 'Sorani' }), null);
    }
    for (const provider of ['azure', 'google', 'azure-standard ', '__proto__', 'constructor', null, coercionTrap]) {
      assert.equal(encode(provider, 'ckb'), null);
      assert.equal(decode(provider, 'ku'), null);
    }
  });
  test('Stored legacy autoTranslate values neither mutate settings nor activate the feature', () => {
    for (const autoTranslate of [true, false, undefined, 'true']) {
      const settings = Object.freeze({ contentLanguage: 'Kurdish', appLanguage: 'en', kurdishVariant: 'Sorani', autoTranslate });
      const before = JSON.stringify(settings);
      assert.equal(resolve(settings), 'ckb');
      assert.equal(JSON.stringify(settings), before);
    }
    const { node, source } = variableInitializer('rork-2026-main/expo/app/settings-detail.tsx', 'COMMUNITY_LANGUAGE_TOOLS_AVAILABLE');
    assert.equal(node.getText(source), 'false');
  });
  return {
    taskIds: ['A01', 'B01'], checkedAt: new Date().toISOString(),
    status: 'LOCAL_LANGUAGE_CONTRACT_ONLY',
    sourcePath,
    sourceSha256: crypto.createHash('sha256').update(fs.readFileSync(sourcePath)).digest('hex'),
    checks: results,
    providerSelected: false, memberContentTransferred: false,
    featureActivated: false, runtimeWired: false, translationQualityAccepted: false,
  };
}

if (require.main === module) {
  const result = check();
  if (process.argv[2]) {
    const out = path.resolve(process.argv[2]);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  }
  console.log(JSON.stringify(result, null, 2));
}
module.exports = { check };
