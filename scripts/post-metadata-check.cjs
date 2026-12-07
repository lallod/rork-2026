const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { evaluate, loadSource, ts } = require('./lib/isolated-source-test.cjs');
const root = path.resolve(__dirname, '..');
const base = 'rork-2026-main/expo/';

function functions(file, names, globals = {}) {
  const full = path.join(root, base, file);
  const source = ts.createSourceFile(full, fs.readFileSync(full, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const declarations = names.map(name => {
    const nodes = source.statements.filter(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
    assert.equal(nodes.length, 1, name);
    return nodes[0].getText(source).replace(/^export /, '');
  });
  return evaluate(declarations.join('\n') + '\nexport { ' + names.join(',') + ' };', full, { globals });
}

async function runMetadataChecks(test) {
  const api = functions('lib/api/social.ts', ['mapSupabasePostToLivePost']);
  const row = { id: 'post', author_id: 'owner', body: 'Neutral text #Culture', hashtags: ['Kurdistan'], mood: 'Happy', location_label: 'Berlin, Germany', created_at: '2026-11-04T10:00:00Z' };
  const live = api.mapSupabasePostToLivePost(row, { display_name: 'Tester' });
  await test('Database post metadata reaches the live contract without changing the member caption', () => {
    assert.equal(live.caption, row.body);
    assert.deepEqual(Array.from(live.hashtags), ['Kurdistan']);
    assert.equal(live.mood, 'Happy'); assert.equal(live.locationLabel, 'Berlin, Germany');
  });
  await test('Older posts without optional metadata remain empty instead of inferring the author location', () => {
    const old = api.mapSupabasePostToLivePost({ id: 'old', author_id: 'owner', body: '', created_at: row.created_at }, { display_name: 'Tester', city: 'Private city' });
    assert.equal(old.mood, null); assert.equal(old.locationLabel, null); assert.equal(old.hashtags.length, 0);
  });
  for (const file of ['app/(tabs)/(feed)/index.tsx', 'app/post-detail.tsx']) await test(`${file}: selected and inline tags, mood and location survive the card adapter`, () => {
    const adapter = functions(file, ['extractHashtags', 'stripHashtags', 'formatLivePostTime', 'liveFeedPostToPost']);
    const post = adapter.liveFeedPostToPost(live);
    assert.deepEqual(Array.from(post.hashtags), ['Kurdistan', 'Culture']);
    assert.equal(post.mood, 'Happy'); assert.equal(post.locationLabel, 'Berlin, Germany');
    assert.equal(post.translationBody, row.body);
  });
  const search = functions('app/search.tsx', ['extractHashtags', 'getPostHashtags', 'stripHashtags', 'postPreview', 'livePostToResult'], { router: { push() {} } });
  await test('Search includes independently selected hashtags and location, not just inline caption tags', () => {
    const result = search.livePostToResult(live);
    assert(result.searchableText.includes('Kurdistan')); assert(result.searchableText.includes('Berlin, Germany'));
    assert(result.subtitle.includes('#Kurdistan')); assert(result.subtitle.includes('#Culture'));
    assert.equal(result.translation.original, row.body);
  });
  await test('Selected and inline Unicode hashtags are deduplicated without altering their display spelling', () => {
    const tags = search.getPostHashtags({ content: '#kurdistan #\u06a9\u0648\u0631\u062f\u0633\u062a\u0627\u0646', hashtags: ['Kurdistan', '#\u06a9\u0648\u0631\u062f\u0633\u062a\u0627\u0646', '', '  '] });
    assert.deepEqual(Array.from(tags), ['Kurdistan', '\u06a9\u0648\u0631\u062f\u0633\u062a\u0627\u0646']);
  });
  await test('Feed and single-post reads request metadata, and hashtag suggestions use the same search metadata', () => {
    const source = fs.readFileSync(path.join(root, base, 'lib/api/social.ts'), 'utf8');
    assert.equal((source.match(/\.select\("id, author_id, body, hashtags, mood, location_label, visibility, created_at"\)/g) ?? []).length, 2);
    const searchSource = fs.readFileSync(path.join(root, base, 'app/search.tsx'), 'utf8');
    assert(searchSource.includes('.flatMap((post) => getPostHashtags({ content: post.caption, hashtags: post.hashtags ?? [] }))'));
  });
  await test('Card metadata uses small wrapping text and never dictionary-translates member location names', () => {
    const file = path.join(root, base, 'components/PostCard.tsx');
    const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const matches = [];
    function visit(node) {
      if (ts.isJsxExpression(node) && node.expression?.getText(source).startsWith('(post.mood || post.locationLabel) &&')) matches.push(node.expression);
      ts.forEachChild(node, visit);
    }
    visit(source); assert.equal(matches.length, 1);
    const style = source.statements.find(node => ts.isVariableStatement(node) && node.declarationList.declarations.some(d => d.name.getText(source) === 'styles'));
    const code = style.getText(source) + '\nexports.render = (post) => ' + matches[0].getText(source) + ';';
    const compiled = ts.transpileModule(code, { fileName: file, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React } }).outputText;
    const exports = {};
    vm.runInNewContext(compiled, { exports, React: { createElement: (type, props, ...children) => ({ type, props, children }) }, StyleSheet: { create: v => v, hairlineWidth: 1 }, View: 'View', Text: 'Text', MapPin: 'MapPin', Smile: 'Smile', colors: { mutedForeground: '#333' } });
    const nodes = node => !node ? [] : Array.isArray(node) ? node.flatMap(nodes) : typeof node === 'object' ? [node, ...nodes(node.children)] : [];
    const rendered = exports.render({ id: 'test', mood: 'Happy', locationLabel: 'Settings <literal>' });
    const all = nodes(rendered), location = all.find(n => n.props?.testID === 'post-location-test');
    assert.equal(location.props.translate, false); assert.equal(location.children[0], 'Settings <literal>');
    assert.equal(location.props.style[0].fontSize, 12); assert.equal(location.props.style[0].flexShrink, 1);
    assert.equal(rendered.props.style.flexWrap, 'wrap');
    assert.equal(exports.render({ id: 'empty' }), undefined);
    assert(all.some(n => n.props?.testID === 'post-mood-test'));
    const translations = loadSource(base + 'lib/i18n/soraniManual.ts').soraniManualTranslations;
    assert.match(translations.Happy, /[\u0600-\u06ff]/);
  });
}

module.exports = { runMetadataChecks };
