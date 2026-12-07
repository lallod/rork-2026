const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const root = path.resolve(__dirname, '..');
const base = 'supabase/candidates/b01-member-translation/';
const dependency = path.join(root, base, 'node_modules/@echogarden/fasttext-wasm');
const examples = {
  en: 'I enjoy spending time with my family and meeting new people. I would like to share a quiet walk and an honest conversation with someone who is kind.',
  nb: 'Jeg ønsker å bli kjent med deg før vi avtaler å møtes.',
  ckb: 'من حەز دەکەم کات لەگەڵ خێزانەکەم بەسەر ببەم و کەسانی نوێ بناسم. دەمەوێت لەگەڵ کەسێکی میهرەباندا پیاسەیەکی ئارام بکەم و گفتوگۆیەکی ڕاستگۆیانە بکەین.',
};
function resources() {
  return { model: fs.readFileSync(path.join(dependency, 'lid.176.ftz')), wasm: fs.readFileSync(path.join(dependency, 'fasttext_wasm.wasm')) };
}
function loadDetector() {
  return loadSource(`${base}localSource.ts`, { imports: {
    '@echogarden/fasttext-wasm/fasttext_wasm.cjs': { default: require(path.join(dependency, 'fasttext_wasm.cjs')) },
    './contentFields.ts': loadSource(`${base}contentFields.ts`),
  }, globals: { crypto: crypto.webcrypto, Uint8Array, Intl } });
}
function document(text, kind = 'post', field = 'body') {
  return Object.freeze({ id: '00000000-0000-4000-8000-000000000001', kind, field, text, fields: Object.freeze({ [field]: text }) });
}
async function main() {
  const detector = loadDetector(), results = [], samples = [];
  const test = async (name, run) => { try { await run(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FAIL', detail: String(error.stack || error) }); } };
  const originalFetch = global.fetch;
  let networkCalls = 0, closed = false;
  global.fetch = () => { networkCalls++; throw new Error('No detector network permitted'); };
  let local;
  try {
    await test('Pinned model/WASM reject wrong sizes and changed bytes before initialization', async () => {
      for (const bad of [{}, { model: new Uint8Array(1), wasm: new Uint8Array(1) },
        (() => { const r = resources(); r.model[0] ^= 1; return r; })(),
        (() => { const r = resources(); r.wasm[0] ^= 1; return r; })()]) {
        await assert.rejects(detector.createLocalTranslationSource(bad), /SOURCE_MODEL_UNAVAILABLE/);
      }
    });
    await test('Actual pinned fastText WASM/model initialize without network access', async () => {
      local = await detector.createLocalTranslationSource(resources());
      assert.equal(typeof local.resolve, 'function'); assert.equal(networkCalls, 0);
    });
    for (const [language, text] of Object.entries(examples)) await test(`Natural synthetic ${language} text is classified locally`, () => {
      const result = local.resolve(document(text)); samples.push({ language, text, detected: result?.source ?? null });
      assert.equal(result?.source, language);
    });
    await test('Short, empty, non-language, oversized and control-bearing text remain original', () => {
      for (const text of ['', 'Hello', 'Jeg elsker deg', 'بەیانی باش', '12345 !?!', '🙂'.repeat(50),
        'x'.repeat(2001), `${examples.en}\u202e`]) assert.equal(local.resolve(document(text)), null);
    });
    await test('Unsupported German, Arabic, Persian, Danish and Kurmanji are not forced into a supported language', () => {
      for (const text of [
        'Ich verbringe gerne Zeit mit meiner Familie und lerne neue Menschen kennen. Ich möchte mit jemandem spazieren gehen und ein ehrliches Gespräch führen.',
        'أنا أحب قضاء الوقت مع عائلتي والتعرف على أشخاص جدد. أريد أن أتمشى بهدوء وأجري محادثة صادقة مع شخص لطيف.',
        'من دوست دارم با خانواده خود وقت بگذرانم و با افراد جدید آشنا شوم. می خواهم با یک فرد مهربان صحبت کنم و به پیاده روی بروم.',
        'Jeg kan godt lide at tilbringe tid med min familie og møde nye mennesker. Jeg vil gerne gå en rolig tur og have en ærlig samtale med en venlig person.',
        'Ez dixwazim bi malbata xwe re dem derbas bikim û bi kesên nû re nas bibim. Ez dixwazim bi kesekî dilovan re biaxivim.',
      ]) assert.equal(local.resolve(document(text)), null);
    });
    await test('A low-scoring Norwegian/Danish ambiguity is withheld rather than relabelled with the UI locale', () => {
      for (const text of [
        'Jeg liker å tilbringe tid med familien og møte nye mennesker. Jeg ønsker å dele en rolig tur og en ærlig samtale med noen som er omsorgsfull.',
        'Jeg ønsker å bli kjent med deg før vi avtaler å møtes. Jeg bor i Norge og liker å gå på tur i fjellet når været er fint.',
      ]) assert.equal(local.resolve({ ...document(text), uiLanguage: 'nb' }), null);
    });
    await test('Mixed scripts and identifiable mixed-language sentences are withheld', () => {
      assert.equal(local.resolve(document(`${examples.en} ${examples.ckb}`)), null);
      assert.equal(local.resolve(document(`${examples.en} Je souhaite rencontrer des personnes gentilles et passer du temps avec ma famille.`)), null);
    });
    await test('Only an allowlisted selected field is accepted; missing or additional field data is rejected', () => {
      for (const value of [null, { ...document(examples.en), field: 'email' }, { ...document(examples.en), kind: '__proto__' },
        { ...document(examples.en), fields: {} }, { ...document(examples.en), fields: { body: 'different' } },
        { ...document(examples.en), fields: { body: examples.en, email: 'private@example.invalid' } }]) assert.equal(local.resolve(value), null);
      assert.equal(local.resolve(document(examples.en, 'event', 'description')).source, 'en');
    });
    await test('Known names, URLs, email, handles, hashtags and numerical literals stay exact and are not used to guess language', () => {
      const text = `${examples.en} Ari https://example.invalid/meet/12 hello@example.invalid @Ari #Newroz 12:30 ١٢`;
      const result = local.resolve(document(text), ['Ari']);
      assert.equal(result?.source, 'en');
      for (const literal of ['Ari', 'https://example.invalid/meet/12', 'hello@example.invalid', '@Ari', '#Newroz', '12:30', '١٢']) assert.ok(result.preserve.includes(literal));
      assert.ok(Object.isFrozen(result)); assert.ok(Object.isFrozen(result.preserve));
      assert.equal(document(text).text, text);
    });
    await test('Invalid, missing or excessive protected literals reject rather than silently dropping protection', () => {
      for (const known of [null, ['not in text'], [''], [42], ['x'.repeat(257)], Array(33).fill('I')]) assert.equal(local.resolve(document(examples.en), known), null);
      const many = Array.from({ length: 33 }, (_, i) => `@person${i}`).join(' ');
      assert.equal(local.resolve(document(`${examples.en} ${many}`)), null);
    });
    await test('Server-bound document names reach the detector and merge with host literals without changing the selected text', () => {
      const text = `${examples.en} Ari Rojin`;
      const value = Object.freeze({ ...document(text), knownLiterals: Object.freeze(['Rojin']) });
      const result = local.resolve(value, ['Ari']);
      assert.equal(result?.source, 'en');
      assert.deepEqual([...result.preserve].sort(), ['Ari', 'Rojin']);
      assert.equal(value.text, text);
      for (const knownLiterals of [null, 'Rojin', [42], ['not in text'], Array(33).fill('Rojin')]) {
        assert.equal(local.resolve({ ...document(text), knownLiterals }), null);
      }
    });
    await test('Newlines are classified as one bounded text, not only the first model line', () => {
      assert.equal(local.resolve(document(examples.en.replace('. ', '.\n\n')))?.source, 'en');
      assert.equal(local.resolve(document(`${examples.en}\n${examples.ckb}`)), null);
    });
    await test('Repeated requests and changed caller resource bytes cannot replace the already loaded model', async () => {
      for (let i = 0; i < 30; i++) assert.equal(local.resolve(document(examples.ckb))?.source, 'ckb');
      const r = resources(); const other = await detector.createLocalTranslationSource(r);
      try { r.model.fill(0); r.wasm.fill(0); assert.equal(other.resolve(document(examples.en))?.source, 'en'); }
      finally { other.dispose(); }
      assert.equal(local.resolve(document(examples.ckb))?.source, 'ckb');
    });
  } finally {
    if (local) { local.dispose(); local.dispose(); closed = local.resolve(document(examples.en)) === null; }
    global.fetch = originalFetch;
  }
  await test('The model is disposed and no detector network request occurred', () => {
    assert.equal(networkCalls, 0); assert.equal(closed, true);
  });
  const hash = (file) => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex');
  const receipt = { recordedAt: new Date().toISOString(), taskId: 'B01', version: detector.LOCAL_SOURCE_VERSION,
    status: results.every((r) => r.status === 'PASS') ? 'LOCAL_SOURCE_PASS' : 'LOCAL_SOURCE_FAIL',
    results, passedGroups: results.filter((r) => r.status === 'PASS').length, totalGroups: results.length, samples,
    sources: ['localSource.ts', 'fasttext.d.ts', 'contentFields.ts', 'supabaseAccess.ts', 'memberBoundary.ts', 'package.json', 'package-lock.json', 'NOTICE.txt']
      .map((name) => ({ path: base + name, sha256: hash(base + name) })), testSha256: hash('scripts/member-translation-source-check.cjs'),
    resources: ['lid.176.ftz', 'fasttext_wasm.wasm', 'fasttext_wasm.cjs'].map((name) => ({ name, sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(dependency, name))).digest('hex') })),
    modelMatchesPreviouslyVerifiedUpstreamSha256: true, networkCalls, disposed: closed, providerCalls: 0, realMemberData: false, activation: false, deployment: false,
    limits: [
      'Synthetic local fixtures are regression evidence, not measured language accuracy or native/hosted acceptance. Thresholds do not prove semantic correctness.',
      'Short, uncertain, unsupported and detected mixed text stays original. Subtle code-switching and very short foreign fragments are not fully detectable.',
      'Conservative thresholds also withhold ordinary valid Norwegian samples because the model confuses Norwegian and Danish. This is a usability/coverage limitation, not a reason to assume the UI language.',
      'Names require server-owned protected literals where known; this is not a named-entity recognition system. No names or metadata may be supplied by the translation requester.',
      'The host must bundle the pinned model/WASM, retain model attribution, bound startup, and wire the resolver after authorized reading. No production runtime or app UI is wired.',
      'Consent UI, remaining content kinds, full-schema/staging Auth, provider v2 tests, Sorani/privacy acceptance and deployment remain open.',
    ], documentation: ['https://fasttext.cc/docs/en/language-identification.html', 'https://github.com/wooorm/franc'],
    rejectedAlternative: { package: 'franc@6.2.0', observation: 'The tested Sorani sentence was ranked as Urdu; the packaged ckb trigram model used Latin-script data. Not selected, retained as a dependency or activated.' },
  };
  if (process.argv.includes('--write-receipt')) fs.writeFileSync(path.join(root, 'docs/verification/b01-cloudflare-pilot-2026-10-16/local-field-source-2026-10-17.json'), JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify({ passedGroups: receipt.passedGroups, totalGroups: results.length, networkCalls, disposed: closed, samples, failures: results.filter((r) => r.status !== 'PASS') }));
  if (receipt.status !== 'LOCAL_SOURCE_PASS') process.exitCode = 1;
}
module.exports = { loadDetector, resources, examples };
if (require.main === module) main().catch((error) => { console.error(error); process.exitCode = 1; });
