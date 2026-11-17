const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { evaluate, loadSource, ts } = require('./lib/isolated-source-test.cjs');
const { capturedClient } = require('./admin-language-database-display-check.cjs');
const { translator } = require('./admin-language-profile-display-check.cjs');
const { hash, normalize } = require('./lib/language-sql-sources.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const root = path.resolve(__dirname, '..'), app = 'rork-2026-main/expo/';
const sourceFile = 'docs/verification/c02-database-display-2026-10-09/inputs/profileChoices.json';
const controlsFile = app + 'components/ProfileChoiceControls.tsx';
const read = file => normalize(fs.readFileSync(path.join(root, file), 'utf8'));
const plain = value => JSON.parse(JSON.stringify(value));
const React = require(require.resolve('react', { paths: [path.join(root, app)] }));

function elements(tree, predicate) {
  const result = [];
  function visit(node) {
    if (!React.isValidElement(node)) return;
    if (predicate(node)) result.push(node);
    React.Children.forEach(node.props.children, visit);
  }
  visit(tree); return result;
}

function choiceHarness(i18n) {
  let state = [], cursor = 0, language = 'en';
  const source = ts.createSourceFile(controlsFile, read(controlsFile), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const icons = source.statements.find(node => ts.isImportDeclaration(node) && node.moduleSpecifier.text === 'lucide-react-native');
  const imports = {
    react: { ...React, useMemo: fn => fn(), useState(initial) {
      const slot = cursor++;
      if (!(slot in state)) state[slot] = initial;
      return [state[slot], value => { state[slot] = typeof value === 'function' ? value(state[slot]) : value; }];
    } },
    'react-native': { View: 'View', StyleSheet: { create: value => value } },
    'lucide-react-native': Object.fromEntries(icons.importClause.namedBindings.elements.map(node => [node.name.text, node.name.text])),
    '@/components/LocalizedText': { LocalizedText: 'Text', LocalizedTouchableOpacity: 'Button', LocalizedTextInput: 'Input' },
    '@/contexts/ThemeContext': { useTheme: () => ({ colors: new Proxy({}, { get: () => '#123456' }) }) },
    '@/contexts/LanguageContext': { useLanguage: () => ({ t: source => i18n.api.translate(source, undefined, language) }) },
    '@/lib/ui/webInput': { WEB_TEXT_INPUT_RESET: {} },
  };
  const code = ts.transpileModule(source.text, { fileName: controlsFile, compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true,
  } }).outputText;
  const components = evaluate(code, 'choice-controls.js', { imports });
  function visible(node) {
    if (typeof node === 'string') return i18n.visible(node, language);
    if (typeof node === 'number') return String(node);
    if (!React.isValidElement(node)) return '';
    return React.Children.toArray(node.props.children).map(visible).join('');
  }
  return {
    render(name, props, locale, query = '', open = true) {
      language = locale; state = name === 'ChoiceGrid' ? [query, true] : [open, query]; cursor = 0;
      const tree = components[name](props);
      const choices = elements(tree, node => node.type === 'Button' && ['radio', 'checkbox', 'menuitem'].includes(node.props.accessibilityRole));
      return { tree, choices, labels: choices.map(visible), allText: visible(tree),
        accessibleText: elements(tree, node => typeof node.props.accessibilityLabel === 'string').map(node => i18n.visible(node.props.accessibilityLabel, locale)) };
    },
  };
}

async function check() {
  const tests = [], searches = [], calls = [];
  const test = async (name, fn) => { try { await fn(); tests.push({ name, passed: true }); }
    catch (error) { tests.push({ name, passed: false, detail: error.message }); } };
  const source = JSON.parse(read(sourceFile)), original = JSON.stringify(source);
  const rules = loadSource('packages/shared/src/languageTemplateRules.ts');
  const review = loadSource('packages/shared/src/profileChoiceReview.ts', { globals: { Object, TextEncoder, crypto: crypto.webcrypto },
    imports: { './languageTemplateRules': rules } });
  const catalog = plain(await review.createProfileChoiceCatalog(source, 'ckb-IQ'));
  const client = capturedClient({ profile_option_groups: source.groups, profile_options: source.options }, calls);
  const choicesApi = loadSource(app + 'lib/api/profileOptions.ts', { imports: {
    '@/lib/supabase/client': { isSupabaseAuthEnabled: () => true, supabase: client },
    '@/lib/profile/profileOptions': { isProfileChoiceIconName: () => false },
  } });
  const groups = plain(await choicesApi.fetchLiveProfileOptionGroups());
  const i18n = translator(), harness = choiceHarness(i18n);
  const fields = catalog.rows.map(row => ({ ...row, classification: row.column === 'description' ? 'description-not-fetched'
    : row.column === 'keywords' ? row.active ? 'active-search-alias' : 'inactive-search-alias'
    : row.active ? 'active-label-previously-verified' : 'inactive-label',
    translationApproval: 'not-granted-by-this-check' }));
  const counts = Object.fromEntries([...new Set(fields.map(row => row.classification))]
    .map(kind => [kind, fields.filter(row => row.classification === kind).length]));
  await test('Retained capture matches its prior staging identity, without a fresh database request', () => {
    const receipt = JSON.parse(read('docs/verification/c02-database-source-live-2026-10-07/acceptance.json'));
    assert.equal(hash(read(sourceFile)), receipt.artifacts.find(item => path.basename(item.file) === 'profileChoices.json').sha256);
    assert.equal(source.scope.environment, 'staging'); assert.equal(source.groups.length, 33); assert.equal(source.options.length, 357);
  });
  await test('All 499 remaining fields are classified once, preserving the 287 previously checked profile labels', async () => {
    assert.equal(fields.length, 786); assert.equal(new Set(fields.map(row => row.id)).size, 786);
    assert.deepEqual(counts, { 'active-label-previously-verified': 287, 'description-not-fetched': 14,
      'inactive-label': 103, 'active-search-alias': 365, 'inactive-search-alias': 17 });
    const english = plain(await review.createProfileChoiceCatalog(source, 'en-US'));
    assert.deepEqual(catalog.rows, english.rows);
    assert.equal(fields.filter(row => row.classification !== 'active-label-previously-verified').length, 499);
  });
  await test('All descriptions stay outside the app projection; original text and source identity are retained', () => {
    assert.deepEqual(calls.map(call => call.columns), [['slug', 'label'], ['group_slug', 'value', 'label', 'keywords', 'metadata']]);
    for (const group of groups) assert.deepEqual(Object.keys(group).sort(), ['label', 'options', 'slug']);
    for (const field of fields.filter(row => row.column === 'description')) {
      assert.equal(field.source, source.groups.find(group => group.id === field.recordId).description);
      assert.equal(field.delivery, 'review-only');
    }
  });
  await test('Inactive groups and choices never enter the active choice controls, but all review rows remain', () => {
    const activeGroups = source.groups.filter(group => group.active);
    const activeOptions = source.options.filter(option => option.active && activeGroups.some(group => group.slug === option.group_slug));
    assert.equal(groups.length, 25); assert.equal(groups.reduce((n, group) => n + group.options.length, 0), 262);
    assert.deepEqual(groups.flatMap(group => group.options.map(option => [group.slug, option.value])).sort(),
      activeOptions.map(option => [option.group_slug, option.value]).sort());
    assert.equal(fields.filter(row => ['inactive-label', 'inactive-search-alias'].includes(row.classification)).length, 120);
    assert.equal(catalog.approval, 'not-granted'); assert.equal(catalog.activation, 'not-requested');
  });
  await test('All 365 active aliases preserve source spelling and match the actual grid and dropdown search in both languages', () => {
    for (const group of groups) for (const option of group.options) for (const alias of option.keywords || []) {
      const originalOption = source.options.find(row => row.group_slug === group.slug && row.value.trim() === option.value);
      assert.ok(originalOption.keywords.includes(alias));
      for (const locale of ['en', 'ckb']) for (const name of ['ChoiceGrid', 'DropdownChoicePicker']) {
        const props = { label: group.label, options: group.options, value: option.value, searchable: true,
          placeholder: 'Choose', testIDPrefix: 'choice-usage', onChange() {} };
        const actual = harness.render(name, props, locale, ` ${alias.toUpperCase()} `);
        const query = alias.trim().toLowerCase();
        let expected = group.options.filter(item => [item.label, i18n.api.translate(item.label, undefined, locale), item.value, ...(item.keywords || [])].join(' ').toLowerCase().includes(query));
        if (name === 'DropdownChoicePicker') expected = expected.slice(0, 24);
        assert.deepEqual(actual.labels, expected.map(item => i18n.visible(item.label, locale)));
        searches.push({ group: group.slug, value: option.value, alias, locale, component: name, matches: actual.choices.length });
      }
    }
    assert.equal(searches.length, 365 * 4);
  });
  await test('Translated labels are searchable without changing original alias/value fields or result limits', () => {
    for (const group of groups) for (const option of group.options) {
      const props = { label: group.label, options: [option], value: option.value, searchable: true,
        placeholder: 'Choose', testIDPrefix: 'translated-choice', onChange() {} };
      for (const name of ['ChoiceGrid', 'DropdownChoicePicker']) {
        const label = i18n.api.translate(option.label, undefined, 'ckb');
        assert.deepEqual(harness.render(name, props, 'ckb', label).labels, [label]);
      }
    }
    const options = Array.from({length: 30}, (_, index) => ({ label: 'Item ' + index, value: 'item-' + index, keywords: ['shared-alias'] }));
    assert.equal(harness.render('DropdownChoicePicker', {label:'Test',options,searchable:true,testIDPrefix:'limit'},'en','shared-alias').choices.length,24);
  });
  await test('Aliases can select an option but never become visible text or accessibility text', () => {
    const alias = 'private-search-sentinel-not-a-label';
    const option = { label: 'Engineer', value: 'engineer-code', keywords: [alias] };
    for (const locale of ['en', 'ckb']) for (const name of ['ChoiceGrid', 'DropdownChoicePicker']) {
      const actual = harness.render(name, {label:'Occupation',options:[option],value:option.value,searchable:true,testIDPrefix:'hidden-alias'},locale,alias);
      assert.equal(actual.choices.length,1); assert.ok(!actual.allText.includes(alias));
      assert.ok(actual.accessibleText.every(text => !text.includes(alias)));
      assert.deepEqual(actual.labels,[i18n.api.translate('Engineer',undefined,locale)]);
    }
  });
  await test('Selecting translated matches emits original values in both existing storage modes', () => {
    for (const mode of ['label', 'value']) for (const group of groups) for (const option of group.options) {
      const choices = choicesApi.profileOptionsForGroup([group], group.slug, [], mode);
      const selected = choices.find(item => item.label === option.label && item.value === option[mode]);
      assert.ok(selected);
      for (const name of ['ChoiceGrid', 'DropdownChoicePicker']) {
        const calls = [], props = {label:group.label,options:[selected],value:'',searchable:true,testIDPrefix:'stored-value',onChange:value=>calls.push(value)};
        const actual = harness.render(name,props,'ckb'); actual.choices[0].props.onPress();
        assert.deepEqual(calls,[option[mode]]);
      }
      const toggles = [];
      const multiple = harness.render('ChoiceGrid',{label:group.label,options:[selected],values:[],testIDPrefix:'multi',onToggle:value=>toggles.push(value)},'ckb');
      multiple.choices[0].props.onPress(); assert.deepEqual(toggles,[option[mode]]);
    }
  });
  await test('Classification does not edit source rows, invent translations, activate resources or open app/admin bindings', () => {
    assert.equal(JSON.stringify(source), original);
    assert.ok(fields.every(row => row.translationApproval === 'not-granted-by-this-check'));
    assert.match(read(app + 'lib/i18n/languagePackRelease.ts'), /PINNED_LANGUAGE_RELEASE:[^;]+ = null;/);
    assert.match(read('apps/web/app/admin/languageAdminDeployment.ts'), /APPROVED_LANGUAGE_ADMIN_DEPLOYMENT:[^;]+ = null;/);
  });
  const inputs = [sourceFile, 'packages/shared/src/profileChoiceReview.ts', 'packages/shared/src/languageTemplateRules.ts',
    app + 'lib/api/profileOptions.ts', controlsFile, app + 'app/edit-profile.tsx', app + 'app/onboarding-profile.tsx',
    app + 'components/LocalizedText.tsx', app + 'lib/i18n/index.ts', app + 'lib/i18n/soraniManual.ts',
    app + 'lib/i18n/soraniLegacy.generated.ts', app + 'lib/i18n/soraniDynamic.ts'];
  return {schemaVersion:1,task:'C02',capturedAt:source.capturedAt,tests,counts,remainingFieldCount:499,fields,
    searches,inputs:inputs.map(file=>({file,sha256:hash(read(file))})),
    boundary:'Retained public system-data snapshot through actual local catalog/API/choice-component JSX and translation functions, with native primitives/hooks mocked. Classification and alias behavior only: not new translations, live freshness, native layout, human approval, admin display, future locales or release activation.',
    liveReads:0,liveWrites:0,published:false};
}
async function main() {
  const out = process.argv.length > 2 ? outputPath(process.argv.slice(2)) : null, result = await check();
  if (out) { fs.mkdirSync(out,{recursive:true}); fs.writeFileSync(path.join(out,'readback.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'}); }
  const failures=result.tests.filter(test=>!test.passed);
  console.log(JSON.stringify({counts:result.counts,checks:result.tests.length,passed:result.tests.length-failures.length,searches:result.searches.length,failures},null,2));
  if(failures.length)process.exitCode=1;
}
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
module.exports={check};
