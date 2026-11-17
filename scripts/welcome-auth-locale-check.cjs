const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { evaluate, loadSource, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');

const app = 'rork-2026-main/expo/';
const files = { welcome: app + 'app/welcome.tsx', auth: app + 'app/auth.tsx' };

function catalogue(lookup = () => undefined) {
  const legacy = loadSource(app + 'lib/i18n/soraniLegacy.generated.ts');
  const manual = loadSource(app + 'lib/i18n/soraniManual.ts');
  const dynamic = loadSource(app + 'lib/i18n/soraniDynamic.ts', { imports: {
    './soraniLegacy.generated': legacy, './soraniManual': manual,
  } });
  return loadSource(app + 'lib/i18n/index.ts', { imports: {
    '@/lib/i18n/soraniLegacy.generated': legacy,
    '@/lib/i18n/soraniManual': manual,
    '@/lib/i18n/soraniDynamic': dynamic,
    '@/lib/i18n/formatters': {},
    './appLanguagePacks': { appLanguagePacks: { lookup } },
  } });
}

function labelExpression(screen, style) {
  const file = files[screen];
  const source = ts.createSourceFile(file, fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8'), ts.ScriptTarget.Latest, true);
  const matches = [];
  function visit(node) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const attributes = node.attributes.properties.filter(ts.isJsxAttribute);
      const styleAttribute = attributes.find(item => item.name.getText(source) === 'style');
      if (styleAttribute?.initializer?.getText(source) === `{styles.${style}}`) {
        const label = attributes.find(item => item.name.getText(source) === 'accessibilityLabel')?.initializer;
        assert.ok(label, `Missing label on ${screen}/${style}`);
        matches.push({ expression: ts.isJsxExpression(label) ? label.expression.getText(source) : label.getText(source), tag: node.tagName.getText(source) });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.equal(matches.length, 1, `${screen}/${style} must identify one real component`);
  return matches[0];
}

function renderedLabel(screen, style, language, globals = {}, translations = catalogue()) {
  const { expression, tag } = labelExpression(screen, style);
  const t = source => translations.translate(source, undefined, language);
  const label = evaluate('module.exports = ' + expression, files[screen], { globals: { t, ...globals } });
  // Buttons use the existing LocalizedTouchableOpacity; expo-image receives its prop directly.
  return tag === 'TouchableOpacity' ? t(label) : label;
}

function scenes() {
  return ['REGISTER_STEPS', 'LOGIN_SCENE'].flatMap(name => {
    const { source, node } = variableInitializer(files.auth, name);
    const imports = {};
    function collectAssets(child) {
      if (ts.isCallExpression(child) && child.expression.getText(source) === 'require') {
        imports[child.arguments[0].text] = child.arguments[0].text;
      }
      ts.forEachChild(child, collectAssets);
    }
    collectAssets(node);
    return evaluate('module.exports = ' + node.getText(source), files.auth, {
      imports, globals: { HAS_SOCIAL_SIGN_IN: false },
    });
  });
}

function assertHeroActionLayout(file = files.welcome) {
  const action = variableInitializer(file, 'actionWidthStyle');
  const factory = variableInitializer(file, 'createStyles');
  const styles = evaluate('module.exports = ' + factory.node.getText(factory.source), file, {
    globals: { StyleSheet: { create: value => value, absoluteFill: {} }, KurdLoveBrand: {} },
  })({});
  assert.equal(styles.actions.flexWrap, 'wrap');
  assert.equal(styles.modalActions.flexWrap, 'wrap');
  const actions = new Map();
  let readsSystemScale = false;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name)
      && node.initializer?.getText(action.source) === 'useWindowDimensions()') {
      readsSystemScale ||= node.name.elements.some(item => item.name.getText(action.source) === 'fontScale');
    }
    if (ts.isJsxOpeningElement(node)) {
      const attributes = node.attributes.properties.filter(ts.isJsxAttribute);
      const id = attributes.find(item => item.name.getText(action.source) === 'testID')?.initializer?.text;
      if (['welcome-create-account', 'welcome-login', 'welcome-feature-close', 'welcome-feature-start'].includes(id)) actions.set(id, attributes);
    }
    ts.forEachChild(node, visit);
  }
  visit(action.source);
  assert.equal(readsSystemScale, true, 'Layout must react to the native system font scale');
  for (const [id, style, handler] of [
    ['welcome-create-account', 'primaryButton', '{() => router.push("/auth")}'],
    ['welcome-login', 'secondaryButton', '{() => router.push("/auth?mode=login")}'],
    ['welcome-feature-close', 'modalCloseButton', '{() => setSelectedFunction(null)}'],
    ['welcome-feature-start', 'modalPrimaryButton', '{openAuthFromModal}'],
  ]) {
    const attributes = actions.get(id);
    assert.ok(attributes, id);
    assert.equal(attributes.find(item => item.name.text === 'style')?.initializer?.getText(action.source), `{[styles.${style}, actionWidthStyle]}`);
    assert.equal(attributes.find(item => item.name.text === 'onPress')?.initializer?.getText(action.source), handler);
    assert.equal(styles[style].maxWidth, '100%', 'Large text must not widen a button beyond its parent');
    assert.equal(styles[style].flexGrow, 1);
    assert.ok(styles[style].minHeight >= 48);
  }
  const preferred = fontScale => evaluate('module.exports = ' + action.node.getText(action.source), file, { globals: { fontScale } }).flexBasis;
  assert.equal(preferred(1), 120, 'Default appearance is preserved');
  assert.equal(preferred(0.85), 120, 'Smaller system text must not shrink the touch target');
  assert.equal(preferred(2), 240);
  // Check the wrap decision for compact through large phones; native pixels are tested separately.
  for (const width of [320, 360, 390, 411, 430]) {
    const available = width - 2 * styles.content.paddingHorizontal - 2 * styles.heroBottom.marginHorizontal - 2 * styles.heroCard.borderWidth;
    assert.ok(2 * preferred(1) + styles.actions.gap <= available, `Default buttons remain side by side at ${width}`);
    assert.ok(2 * preferred(2) + styles.actions.gap > available, `Largest text must wrap to full rows at ${width}`);
  }
  assert.ok(!/allowFontScaling=\{false\}|maxFontSizeMultiplier=/.test(action.source.text), 'Do not fix wrapping by disabling or capping system text');
}

function main() {
  const translations = catalogue();
  const results = [];
  function test(name, run) {
    try { run(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
  }
  const hero = 'Kurdish couple overlooking a mountain landscape';
  test('Welcome actions adapt to system font size without changing routes or default layout', assertHeroActionLayout);
  for (const language of ['en', 'ckb']) {
    const t = value => translations.translate(value, undefined, language);
    test(`${language}: welcome hero uses the current language`, () => {
      assert.equal(renderedLabel('welcome', 'heroImage', language, {}, translations), t(hero));
      if (language === 'ckb') assert.notEqual(t(hero), hero);
    });
    for (const title of ['Dating', 'Services', 'Events', 'Safety']) {
      test(`${language}: ${title} card, image and open details agree`, () => {
        const globals = { item: { title }, selectedFunction: { title } };
        assert.equal(renderedLabel('welcome', 'functionCard', language, globals, translations), language === 'en'
          ? `Read more about ${title}` : `زیاتر دەربارەی ${t(title)} بخوێنەوە`);
        const expected = language === 'en' ? `${title} in KurdLove` : `${t(title)} لە KurdLove`;
        for (const style of ['functionImage', 'modalImage']) {
          assert.equal(renderedLabel('welcome', style, language, globals, translations), expected);
        }
        if (language === 'ckb') assert.notEqual(t(title), title);
      });
    }
    for (const currentScene of scenes()) {
      test(`${language}: auth ${currentScene.label} image title is localized`, () => {
        assert.equal(renderedLabel('auth', 'cinematicImage', language, { currentScene }, translations), t(currentScene.title));
        if (language === 'ckb') assert.notEqual(t(currentScene.title), currentScene.title);
      });
    }
  }
  test('Unknown custom welcome titles are preserved rather than replaced', () => {
    const title = 'Dilan Community';
    const globals = { item: { title }, selectedFunction: { title } };
    assert.equal(renderedLabel('welcome', 'functionCard', 'ckb', globals, translations), `زیاتر دەربارەی ${title} بخوێنەوە`);
    assert.equal(renderedLabel('welcome', 'functionImage', 'ckb', globals, translations), `${title} لە KurdLove`);
  });
  test('Admin language-pack titles reach both image and button labels', () => {
    const title = 'Community studio';
    const translated = 'ستۆدیۆی کۆمەڵگە';
    const packed = catalogue((locale, source) => locale === 'ckb-IQ' && source === title ? translated : undefined);
    const globals = { item: { title }, selectedFunction: { title } };
    assert.equal(renderedLabel('welcome', 'functionCard', 'ckb', globals, packed), `زیاتر دەربارەی ${translated} بخوێنەوە`);
    for (const style of ['functionImage', 'modalImage']) {
      assert.equal(renderedLabel('welcome', style, 'ckb', globals, packed), `${translated} لە KurdLove`);
    }
  });
  test('Switching back to English does not retain translated labels', () => {
    const globals = { item: { title: 'Dating' }, selectedFunction: { title: 'Dating' } };
    for (const language of ['ckb', 'en', 'ckb', 'en']) {
      assert.equal(renderedLabel('welcome', 'functionImage', language, globals, translations), language === 'en'
        ? 'Dating in KurdLove' : `${translations.translate('Dating', undefined, 'ckb')} لە KurdLove`);
    }
  });
  console.log(JSON.stringify({ total: results.length, passed: results.filter(item => item.status === 'PASS').length, results }, null, 2));
  if (results.some(item => item.status === 'FAIL')) process.exitCode = 1;
}

module.exports = { catalogue, labelExpression, renderedLabel, scenes, files, assertHeroActionLayout };
if (require.main === module) main();
