const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { evaluate, loadSource, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const { hash, normalize } = require('./lib/language-sql-sources.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const root = path.resolve(__dirname, '..'), app = 'rork-2026-main/expo/';
const evidence = 'docs/verification/c02-database-display-2026-10-09/';
const read = file => normalize(fs.readFileSync(path.join(root, file), 'utf8'));
function functionSource(file, name) {
  const tree = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX), matches = [];
  const visit = node => { if (ts.isFunctionDeclaration(node) && node.name?.text === name) matches.push(node); ts.forEachChild(node, visit); };
  visit(tree); assert.equal(matches.length, 1, name);
  return matches[0].getText(tree) + '\nmodule.exports = ' + name + ';';
}
function translator() {
  const legacy = loadSource(app + 'lib/i18n/soraniLegacy.generated.ts'), manual = loadSource(app + 'lib/i18n/soraniManual.ts');
  const dynamic = loadSource(app + 'lib/i18n/soraniDynamic.ts', { imports: { './soraniLegacy.generated': legacy, './soraniManual': manual } });
  const i18n = loadSource(app + 'lib/i18n/index.ts', { imports: {
    '@/lib/i18n/soraniLegacy.generated': legacy, '@/lib/i18n/soraniManual': manual, '@/lib/i18n/soraniDynamic': dynamic,
    '@/lib/i18n/formatters': {}, './appLanguagePacks': { appLanguagePacks: { lookup: () => undefined } },
  } });
  const localize = evaluate(functionSource(app + 'components/LocalizedText.tsx', 'localizeChildren'), 'localize.ts', { globals: {
    translateTextNode: i18n.translateTextNode, React: require(require.resolve('react', { paths: [path.join(root, app)] })),
  } });
  return { ...i18n, localize };
}

// Only the two retained public-system-content captures are replayed, never user data or a live client.
function capturedClient(tables, calls) {
  return { from(table) {
    assert.ok(Object.hasOwn(tables, table));
    const filters = [], orders = []; let columns;
    const query = {
      select(value) { columns = value.split(','); return query; },
      eq(key, value) { filters.push(row => row[key] === value); return query; },
      in(key, values) { filters.push(row => values.includes(row[key])); return query; },
      order(key, { ascending }) { orders.push({ key, ascending }); return query; },
      then(resolve, reject) {
        const selected = tables[table].filter(row => filters.every(filter => filter(row))).slice();
        selected.sort((a, b) => {
          for (const { key, ascending } of orders) {
            const cmp = typeof a[key] === 'number' ? a[key] - b[key] : String(a[key]).localeCompare(String(b[key]));
            if (cmp) return ascending ? cmp : -cmp;
          }
          return 0;
        });
        calls.push({ table, columns, rows: selected.length });
        return Promise.resolve({ data: selected.map(row => Object.fromEntries(columns.map(key => [key, row[key] ?? null]))), error: null }).then(resolve, reject);
      },
    };
    return query;
  } };
}

async function check() {
  const tests = [], fields = [], calls = [];
  const test = async (name, run) => { try { await run(); tests.push({ name, passed: true }); }
    catch (error) { tests.push({ name, passed: false, detail: error.message }); } };
  const profilesFile = evidence + 'inputs/profileChoices.json', contentFile = evidence + 'inputs/appContent.json';
  const profiles = JSON.parse(read(profilesFile)), content = JSON.parse(read(contentFile));
  const acceptance = JSON.parse(read('docs/verification/c02-database-source-live-2026-10-07/acceptance.json'));
  await test('Retained system-content captures exactly match the earlier staging evidence', () => {
    for (const file of [profilesFile, contentFile]) {
      const old = acceptance.artifacts.find(item => path.basename(item.file) === path.basename(file));
      assert.equal(hash(read(file)), old.sha256);
    }
    assert.equal(profiles.scope.project, 'jajzwkfwuoxkvisvznet');
    assert.equal(content.scope.project, profiles.scope.project);
    assert.equal(profiles.groups.length, 33); assert.equal(profiles.options.length, 357); assert.equal(content.blocks.length, 9);
  });
  const tables = { profile_option_groups: profiles.groups, profile_options: profiles.options, app_content_blocks: content.blocks };
  const before = JSON.stringify(tables), client = capturedClient(tables, calls);
  const imports = { '@/lib/supabase/client': { isSupabaseAuthEnabled: () => true, supabase: client },
    '@/lib/profile/profileOptions': { isProfileChoiceIconName: () => false } };
  const choices = loadSource(app + 'lib/api/profileOptions.ts', { imports });
  const blocksApi = loadSource(app + 'lib/api/content.ts', { imports });
  const groups = await choices.fetchLiveProfileOptionGroups();
  const blocks = [];
  for (const area of [...new Set(content.blocks.map(row => row.area))]) blocks.push(...await blocksApi.fetchLiveAppContentBlocks(area));
  const i18n = translator();
  const add = (kind, key, source) => {
    assert.deepEqual(i18n.localize(source, 'en'), [source]);
    const translated = i18n.localize(source, 'ckb')[0];
    fields.push({ kind, key, source, translated, resolved: translated !== source && /[\u0600-\u06ff]/.test(translated) });
  };
  for (const group of groups) {
    add('group-label', group.slug, group.label);
    for (const option of group.options) add('option-label', `${group.slug}:${option.value}`, option.label);
  }
  for (const block of blocks) for (const key of ['title', 'body', 'ctaLabel']) if (block[key]) add('content-' + key, block.slug, block[key]);
  await test('All active returned display labels and content texts resolve through the existing Sorani component path', () => {
    const missing = fields.filter(row => !row.resolved);
    assert.equal(missing.length, 0, JSON.stringify(missing.map(row => ({ kind: row.kind, source: row.source }))));
  });
  await test('The observed open-intent label is fully translated, not accepted after only a partial dynamic translation', () => {
    const choice = fields.find(row => row.kind === 'option-label' && row.key === 'looking_for:open');
    assert.ok(choice); assert.equal(choice.source, 'Open to possibilities');
    assert.equal(choice.translated, 'کراوەم بۆ ئەگەرە جیاوازەکان');
    assert.doesNotMatch(choice.translated, /[A-Za-z]/);
  });
  await test('English display and captured technical identifiers remain untouched', () => {
    assert.equal(JSON.stringify(tables), before);
    for (const group of groups) {
      const source = profiles.groups.find(row => row.slug === group.slug);
      assert.equal(group.label, source.label.trim());
      for (const option of group.options) {
        const original = profiles.options.find(row => row.group_slug === group.slug && row.value.trim() === option.value);
        assert.equal(option.label, original.label.trim());
        assert.deepEqual(Array.from(option.keywords), original.keywords);
      }
    }
  });
  await test('Inactive groups and choices stay excluded, while descriptions and aliases are not mistaken for displayed text', () => {
    assert.equal(groups.length, profiles.groups.filter(row => row.active).length);
    for (const group of groups) assert.equal(group.options.length,
      profiles.options.filter(row => row.active && row.group_slug === group.slug).length);
    assert.deepEqual(calls.filter(call => call.table === 'profile_option_groups').map(call => call.columns), [['slug', 'label']]);
    assert.ok(!fields.some(row => row.kind.includes('description') || row.kind.includes('keyword')));
  });
  await test('Both existing selection modes retain original stored values for every returned choice', () => {
    for (const group of groups) for (const mode of ['label', 'value']) {
      const options = choices.profileOptionsForGroup(groups, group.slug, [], mode);
      assert.equal(options.length, group.options.length);
      options.forEach((option, index) => {
        assert.equal(option.label, group.options[index].label);
        assert.equal(option.value, group.options[index][mode]);
      });
    }
  });
  await test('The actual choice search finds every translated label and keeps original aliases searchable', () => {
    const file = app + 'components/ProfileChoiceControls.tsx';
    const { node, source } = variableInitializer(file, 'visibleOptions');
    const find = (options, query) => evaluate('module.exports = ' + node.getText(source), file, { globals: {
      searchable: true, normalizedOptions: options, normalizedQuery: query.trim().toLowerCase(),
      t: value => i18n.translate(value, undefined, 'ckb'), showAll: true, initialVisibleCount: 16, selectedValues: [],
    } });
    for (const group of groups) for (const option of group.options) {
      for (const term of [i18n.translate(option.label, undefined, 'ckb'), option.value, ...(option.keywords || [])]) {
        if (!term.trim()) continue;
        assert.ok(find(group.options, term).some(result => result.value === option.value), `${group.slug}:${term}`);
      }
    }
  });
  await test('All five content buttons keep their original local destinations under Sorani', () => {
    const destinations = { 'Report a concern': 'help', 'Open Safety Center': 'safety-center',
      'Review privacy settings': 'safety', 'Contact support': 'help', 'Read safety guidance': 'guidelines' };
    const config = evaluate(functionSource(app + 'app/settings-detail.tsx', 'configWithLiveContentBlocks'), 'settings-config.ts');
    for (const block of blocks.filter(item => item.ctaLabel)) {
      const routes = [];
      const handle = evaluate(functionSource(app + 'app/settings-detail.tsx', 'handleAction'), 'settings-action.ts', { globals: {
        settingsAccount: { isCurrent: () => true }, pendingActionLabels: new Set(), router: { push: route => routes.push(route) },
      } });
      const result = config({ sections: [] }, [block]);
      assert.equal(result.sections[0].actionLabel, block.ctaLabel);
      handle(result.sections[0].actionLabel);
      assert.deepEqual(JSON.parse(JSON.stringify(routes)), [{ pathname: '/settings-detail', params: { section: destinations[block.ctaLabel] } }]);
    }
    assert.equal(blocks.filter(item => item.ctaLabel).length, 5);
  });
  await test('Welcome image classification still uses unchanged source identity', () => {
    const classify = evaluate(functionSource(app + 'app/welcome.tsx', 'getWelcomeVisualKey'), 'welcome-visual.ts');
    for (const block of blocks.filter(item => item.area === 'welcome')) assert.equal(classify(block), block.slug.replace('welcome-', ''));
  });
  await test('Retained database rows gain no release authority or automatic draft approval', () => {
    assert.match(read(app + 'lib/i18n/languagePackRelease.ts'), /= null/);
    assert.match(read('apps/web/app/admin/languageAdminDeployment.ts'), /= null/);
    for (const row of fields) assert.equal(typeof row.translated, 'string');
  });
  const inputs = [profilesFile, contentFile, app + 'lib/api/profileOptions.ts', app + 'lib/api/content.ts',
    app + 'components/ProfileChoiceControls.tsx', app + 'components/LocalizedText.tsx', app + 'app/welcome.tsx',
    app + 'app/settings-detail.tsx', app + 'lib/i18n/index.ts', app + 'lib/i18n/soraniManual.ts',
    app + 'lib/i18n/soraniLegacy.generated.ts', app + 'lib/i18n/soraniDynamic.ts'];
  return { schemaVersion: 1, task: 'C02', capturedAt: profiles.capturedAt,
    boundary: 'Only retained 7 October staging system-content captures, mocked database reads and existing local app source. All returned labels tested; individual screen reachability, live freshness, native rendering, human review, keyword/description translation and remote packs are not accepted here.',
    counts: { groups: groups.length, options: groups.reduce((sum, group) => sum + group.options.length, 0), blocks: blocks.length,
      displayFields: fields.length, unresolved: fields.filter(row => !row.resolved).length, uniqueUnresolved: new Set(fields.filter(row => !row.resolved).map(row => row.source)).size },
    tests, fields, inputs: inputs.map(file => ({ file, sha256: hash(read(file)) })), liveReads: 0, liveWrites: 0, activated: false, humanApproved: false };
}
async function main() {
  const out = process.argv.length > 2 ? outputPath(process.argv.slice(2)) : null;
  const result = await check();
  if (out) { fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, 'readback.json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' }); }
  const failures = result.tests.filter(test => !test.passed);
  console.log(JSON.stringify({ ...result.counts, checks: result.tests.length, passed: result.tests.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { check, capturedClient };
