const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { evaluate, loadSource, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const { hash, normalize } = require('./lib/language-sql-sources.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const root = path.resolve(__dirname, '..'), app = 'rork-2026-main/expo/';
const own = app + 'app/(tabs)/profile/index.tsx', visitor = app + 'app/user-profile.tsx';
const displayFile = app + 'lib/profile/profileDisplay.ts';
const read = file => normalize(fs.readFileSync(path.join(root, file), 'utf8'));
const plain = value => JSON.parse(JSON.stringify(value));
function initializer(file, name, globals = {}) {
  const { node, source } = variableInitializer(file, name);
  return evaluate('module.exports = ' + node.getText(source), file, { globals });
}
function translator() {
  const legacy = loadSource(app + 'lib/i18n/soraniLegacy.generated.ts');
  const manual = loadSource(app + 'lib/i18n/soraniManual.ts');
  const dynamic = loadSource(app + 'lib/i18n/soraniDynamic.ts', { imports: { './soraniLegacy.generated': legacy, './soraniManual': manual } });
  const api = loadSource(app + 'lib/i18n/index.ts', { imports: {
    '@/lib/i18n/soraniLegacy.generated': legacy, '@/lib/i18n/soraniManual': manual, '@/lib/i18n/soraniDynamic': dynamic,
    '@/lib/i18n/formatters': {}, './appLanguagePacks': { appLanguagePacks: { lookup: () => undefined } },
  } });
  const file = app + 'components/LocalizedText.tsx';
  const tree = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const fn = tree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'localizeChildren');
  assert.ok(fn);
  const localize = evaluate(fn.getText(tree) + '\nmodule.exports = localizeChildren;', 'localize.ts', { globals: {
    React: require(require.resolve('react', { paths: [path.join(root, app)] })), translateTextNode: api.translateTextNode,
  } });
  return { api, visible: (source, language) => localize(source, language).join('') };
}
// Evaluate actual JSX value expressions without mounting screens or requesting account data.
function choiceExpressions(file) {
  const tree = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX), found = [];
  const visit = node => {
    if (ts.isJsxExpression(node) && node.expression) {
      const text = node.expression.getText(tree);
      const isValue = ts.isJsxAttribute(node.parent) && node.parent.name.getText(tree) === 'value';
      const isTextChild = ts.isJsxElement(node.parent) && node.parent.openingElement.tagName.getText(tree) === 'Text';
      if ((isValue || isTextChild) && /(?:currentUser|profile)\.(?:occupation|kurdishCulture\.dialect)|culture\.dialect/.test(text)) {
        found.push({ text, line: tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1 });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree); return found;
}
function check() {
  const tests = [], examples = [];
  const test = (name, run) => { try { run(); tests.push({ name, passed: true }); }
    catch (error) { tests.push({ name, passed: false, detail: error.message }); } };
  const { api, visible } = translator();
  const display = fs.existsSync(path.join(root, displayFile)) ? loadSource(displayFile) : {};
  const mapNames = ['LOOKING_FOR_LABELS', 'RELIGIOUS_LABELS', 'CHILDREN_LABELS', 'TONGUE_LABELS'];
  const maps = Object.fromEntries(mapNames.map(name => [name, display[name] || initializer(visitor, name)]));
  const profile = {
    age: 29, location: 'Oslo, Norway', hometown: 'Erbil / Hewler', region: 'bashur', name: 'Student',
    bio: 'Engineer, storyteller', aboutMe: 'My own words, not a choice list.', occupation: 'Engineer, Student', education: 'University',
    interests: ['Reading'], kurdishCulture: { dialect: 'Sorani, Kurmanji', tribe: '', traditionalDance: ['Halparke'],
      favoriteKurdishMusic: ['Folk'], motherTongueLevel: 'native', otherLanguages: ['English'], connectionToHomeland: '' },
    dating: { lookingFor: 'serious', relationshipStatus: 'single', height: '', bodyType: '', religion: '',
      religiousLevel: 'very_religious', wantsChildren: 'have_and_want_more', familyOriented: true,
      loveLanguage: 'Quality Time, Acts of Service', idealDate: 'Coffee, followed by a walk.' },
  };
  const untouched = JSON.stringify(profile);
  const globals = (language, current = profile) => ({
    currentUser: current, profile: current, culture: current.kurdishCulture, currentLocationText: current.location,
    originText: [current.hometown, current.region].filter(Boolean).join(', '),
    listText: value => value?.filter(Boolean).join(', ') ?? '',
    t: value => api.translate(value, undefined, language), ...display, ...maps,
  });
  const rows = (name, language, current = profile) => Object.fromEntries(plain(initializer(own, name, globals(language, current))));
  const expectedList = (source, language) => source.split(',').map(item => api.translate(item.trim(), undefined, language)).join(', ');
  test('Own profile translates each occupation and dialect before composing the visible rows', () => {
    for (const [group, label, source] of [['aboutRows', 'Occupation', profile.occupation], ['kurdishRows', 'Dialects', profile.kurdishCulture.dialect]]) {
      const actual = visible(rows(group, 'ckb')[label], 'ckb');
      examples.push({ surface: 'own-profile-' + label, source, actual, expected: expectedList(source, 'ckb') });
      assert.equal(actual, expectedList(source, 'ckb'));
    }
  });
  test('Both hero texts and visitor detail fields use the same translated choice lists', () => {
    assert.equal(choiceExpressions(own).length, 1);
    assert.equal(choiceExpressions(visitor).length, 3);
    for (const file of [own, visitor]) for (const expression of choiceExpressions(file)) {
      const result = evaluate('module.exports = ' + expression.text, file, { globals: globals('ckb') });
      const source = expression.text.includes('dialect') ? profile.kurdishCulture.dialect : profile.occupation;
      examples.push({ surface: file, line: expression.line, source, actual: visible(result, 'ckb'), expected: expectedList(source, 'ckb') });
      assert.equal(visible(result, 'ckb'), expectedList(source, 'ckb'));
    }
  });
  test('All 19 existing coded choices have the same readable labels on the own and visitor profiles', () => {
    const bindings = [
      ['dating', 'lookingFor', 'datingRows', 'Looking for', 'LOOKING_FOR_LABELS'],
      ['dating', 'religiousLevel', 'datingRows', 'Religious level', 'RELIGIOUS_LABELS'],
      ['dating', 'wantsChildren', 'datingRows', 'Wants children', 'CHILDREN_LABELS'],
      ['kurdishCulture', 'motherTongueLevel', 'kurdishRows', 'Mother tongue', 'TONGUE_LABELS'],
    ];
    let count = 0;
    for (const [section, field, group, label, map] of bindings) for (const [code, text] of Object.entries(maps[map])) {
      const current = plain(profile); current[section][field] = code; count++;
      for (const language of ['en', 'ckb']) assert.equal(visible(rows(group, language, current)[label], language), visible(text, language), `${map}:${code}:${language}`);
    }
    assert.equal(count, 19);
  });
  test('Existing single-label translations are reused, with no new or silently approved translations', () => {
    for (const text of ['Engineer', 'Student', 'Sorani', 'Kurmanji', ...Object.values(maps).flatMap(Object.values)]) {
      const translated = api.translate(text, undefined, 'ckb');
      assert.notEqual(translated, text, text); assert.match(translated, /[\u0600-\u06ff]/);
    }
  });
  test('English choice lists and all saved profile data remain unchanged', () => {
    assert.equal(rows('aboutRows', 'en').Occupation, profile.occupation);
    assert.equal(rows('kurdishRows', 'en').Dialects, profile.kurdishCulture.dialect);
    for (const file of [own, visitor]) for (const expression of choiceExpressions(file)) {
      const source = expression.text.includes('dialect') ? profile.kurdishCulture.dialect : profile.occupation;
      assert.equal(evaluate('module.exports = ' + expression.text, file, { globals: globals('en') }), source);
    }
    assert.equal(JSON.stringify(profile), untouched);
  });
  test('Only the structured choice-list fields are formatted; free text and location keep their values', () => {
    for (const language of ['ckb', 'en']) {
      const about = rows('aboutRows', language), dating = rows('datingRows', language);
      assert.equal(about['Short bio'], profile.bio); assert.equal(about['About me'], profile.aboutMe);
      assert.equal(about['Lives in'], profile.location); assert.equal(dating['Ideal date'], profile.dating.idealDate);
    }
    for (const file of [own, visitor]) {
      const tree = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const visit = node => {
        if (ts.isCallExpression(node) && node.expression.getText(tree) === 'formatProfileChoiceList') {
          assert.match(node.arguments[0].getText(tree), /^(?:currentUser|profile)\.occupation$|^currentUser\.kurdishCulture\.dialect$|^culture\.dialect$/);
        }
        ts.forEachChild(node, visit);
      }; visit(tree);
    }
  });
  test('Empty, unknown, partially translated and already translated lists are safe', () => {
    assert.equal(typeof display.formatProfileChoiceList, 'function');
    const t = text => api.translate(text, undefined, 'ckb'), format = display.formatProfileChoiceList;
    for (const text of ['', '  ', 'Custom vocation ZX9, custom label', 'ئارام', ', ,']) assert.equal(format(text, t), text);
    assert.equal(format('Engineer, custom label', t), t('Engineer') + ', custom label');
    assert.equal(format(' Engineer,  Student ', value => value), ' Engineer,  Student ');
    assert.equal(format('Engineer', t), t('Engineer'));
    const value = format(profile.occupation, t); assert.equal(format(value, t), value);
    const current = plain(profile); current.dating.wantsChildren = 'future_custom_value';
    assert.equal(rows('datingRows', 'ckb', current)['Wants children'], 'future_custom_value');
  });
  test('No released language pack or admin deployment is activated by a display correction', () => {
    assert.match(read(app + 'lib/i18n/languagePackRelease.ts'), /= null/);
    assert.match(read('apps/web/app/admin/languageAdminDeployment.ts'), /= null/);
  });
  test('The shared label maps exactly preserve the pre-correction visitor-profile labels', () => {
    const before = JSON.parse(read('docs/verification/c02-profile-display-2026-10-09/before/readback.json'));
    assert.deepEqual(plain(maps), before.maps);
    for (const name of mapNames) assert.match(read(visitor), new RegExp(name + '\\['));
    assert.match(read(visitor), /renderAboutTab\(profile, colors, t\)/);
    assert.match(read(visitor), /renderCultureTab\(profile, colors, t\)/);
  });
  const inputs = [own, visitor, app + 'components/LocalizedText.tsx', app + 'lib/i18n/index.ts',
    app + 'lib/i18n/soraniManual.ts', app + 'lib/i18n/soraniLegacy.generated.ts', app + 'lib/i18n/soraniDynamic.ts',
    app + 'lib/api/profiles.ts', app + 'lib/api/profileOptions.ts', app + 'app/edit-profile.tsx', app + 'app/onboarding-profile.tsx'];
  if (fs.existsSync(path.join(root, displayFile))) inputs.push(displayFile);
  return { schemaVersion: 1, task: 'C02', boundary: 'Local display expressions and actual translation/Text-child functions with synthetic profile data. No live user data, mounted native layout, human language approval, remote packs or publication.',
    tests, examples, maps: plain(maps), inputs: inputs.map(file => ({ file, sha256: hash(read(file)) })), liveReads: 0, liveWrites: 0, activated: false };
}
if (require.main === module) {
  const out = process.argv.length > 2 ? outputPath(process.argv.slice(2)) : null;
  const result = check();
  if (out) { fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, 'readback.json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' }); }
  const failures = result.tests.filter(test => !test.passed);
  console.log(JSON.stringify({ checks: result.tests.length, passed: result.tests.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
module.exports = { check, translator };
