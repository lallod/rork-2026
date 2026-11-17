const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadSource, evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const { linkedActionOffsets } = require('./lib/jsx-link-action.cjs');
const file = 'rork-2026-main/expo/lib/legal/publicDocuments.ts';
const results = [];
function load(env = {}, openURL = async () => undefined) {
  return loadSource(file, { globals: { URL, process: { env } }, imports: { 'react-native': { Linking: { openURL } } } });
}
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
async function main() {
  await test('Button scan recognizes only a direct Expo Link asChild action', () => {
    const prefix = 'import { Link } from "expo-router";\n';
    const valid = prefix + 'const view = <Link href="https://example.com" asChild><TouchableOpacity /></Link>;';
    assert.deepEqual([...linkedActionOffsets(valid)], [valid.indexOf('<TouchableOpacity')]);
    const alias = valid.replace('{ Link }', '{ Link as ExternalLink }').replace(/<Link /g, '<ExternalLink ').replace('</Link>', '</ExternalLink>');
    assert.deepEqual([...linkedActionOffsets(alias)], [alias.indexOf('<TouchableOpacity')]);
    for (const invalid of [
      valid.replace('expo-router', 'unrelated-library'),
      valid.replace(' asChild', ''),
      valid.replace(' asChild', ' asChild={false}'),
      valid.replace('href="https://example.com"', ''),
      valid.replace('href="https://example.com"', 'href={undefined}'),
      valid.replace('href="https://example.com"', 'href=""'),
      valid.replace('<TouchableOpacity />', '<View><TouchableOpacity /></View>'),
      valid.replace('<TouchableOpacity />', '<TouchableOpacity /><TouchableOpacity />'),
    ]) {
      assert.equal(linkedActionOffsets(invalid).has(invalid.indexOf('<TouchableOpacity')), false);
    }
  });
  const api = load();
  for (const [id, target] of [['terms', '/terms'], ['privacy', '/privacy'], ['guidelines', '/community-guidelines'], ['support', '/support'], ['legal', '/legal'], ['account-deletion', '/account-deletion']]) {
    await test(`${id}: existing public document, no account parameters`, () => {
      assert.equal(api.getPublicDocumentUrl(id), 'https://kurdlove-public.pages.dev' + target);
      assert.equal(api.getPublicDocumentUrl(id, ' https://policies.example.com/ '), 'https://policies.example.com' + target);
      assert.equal(api.getPublicDocumentUrl(id, ''), 'https://kurdlove-public.pages.dev' + target);
    });
  }
  await test('Every settings document maps to a validated public destination even without configuration', () => {
    for (const [section, id] of Object.entries({ legal: 'legal', privacy: 'privacy', 'privacy-policy': 'privacy', terms: 'terms', guidelines: 'guidelines', help: 'support', 'delete-account': 'account-deletion' })) {
      assert.equal(api.getSettingsPublicDocument(section), id);
      assert.ok(api.getPublicDocumentUrl(api.getSettingsPublicDocument(section)).startsWith('https://kurdlove-public.pages.dev/'));
    }
    for (const section of ['__proto__', 'constructor', '../auth', 'https://evil.example', 'notifications']) assert.equal(api.getSettingsPublicDocument(section), null);
    assert.equal(api.PUBLIC_DOCUMENTS.length, 4, 'Additional settings destinations must not crowd the guest footer');
  });
  await test('Settings link child styles are flattened for the Expo Router slot', () => {
    const text = fs.readFileSync(path.resolve(__dirname, '..', 'rork-2026-main/expo/app/settings-detail.tsx'), 'utf8');
    const linkedChild = text.slice(text.indexOf('<Link href={publicPolicyUrl}'), text.indexOf('</Link>', text.indexOf('<Link href={publicPolicyUrl}')));
    assert.match(linkedChild, /style=\{StyleSheet\.flatten\(/);
    assert.doesNotMatch(linkedChild.slice(0, linkedChild.indexOf('activeOpacity')), /style=\{\[/);
  });
  for (const origin of ['http://example.com', 'javascript:alert(1)', '//example.com', 'not a url',
    'https://member:password@example.com', 'https://example.com?token=secret', 'https://example.com/#session',
    'https://example.com/policies', 'https://localhost', 'https://localhost.', 'https://app.local',
    'https://app.internal', 'https://127.0.0.1', 'https://[::1]', 'https://example.com:8443']) {
    await test(`Invalid configured origin is not silently replaced: ${origin}`, () => assert.equal(api.getPublicDocumentUrl('privacy', origin), null));
  }
  await test('Unknown document cannot introduce another route', () => {
    for (const id of ['admin', '../auth', 'https://evil.example', '__proto__', null]) assert.equal(api.getPublicDocumentUrl(id), null);
  });
  await test('Native browser opens one known public URL', async () => {
    const calls = [];
    await load({}, async url => calls.push(url)).openPublicDocument('terms');
    assert.deepEqual(calls, ['https://kurdlove-public.pages.dev/terms']);
  });
  await test('Native opening failure is propagated for visible feedback', async () => {
    await assert.rejects(load({}, async () => { throw Error('No browser'); }).openPublicDocument('terms'), /No browser/);
  });
  await test('Bad config does not open a browser', async () => {
    let calls = 0;
    await assert.rejects(load({ EXPO_PUBLIC_PUBLIC_SITE_URL: 'http://localhost' }, async () => calls++).openPublicDocument('terms'), /unavailable/);
    assert.equal(calls, 0);
  });
  for (const platform of ['web', 'ios', 'android']) {
    await test(`${platform}: settings document uses isolated browser navigation and surfaces native failures`, async () => {
      const settingsFile = 'rork-2026-main/expo/app/settings-detail.tsx';
      const { node, source } = variableInitializer(settingsFile, 'publicDocumentWebProps');
      const props = evaluate('module.exports = ' + node.getText(source), settingsFile, { globals: { Platform: { OS: platform } } });
      assert.deepEqual(JSON.parse(JSON.stringify(props)), platform === 'web' ? { hrefAttrs: { target: '_blank', rel: 'noopener noreferrer' } } : {});
      const handlers = [];
      function visit(node) {
        if (ts.isJsxOpeningElement(node) && node.tagName.getText(source) === 'Link') {
          const attr = node.attributes.properties.find(item => ts.isJsxAttribute(item) && item.name.getText(source) === 'onPress');
          if (attr?.initializer && ts.isJsxExpression(attr.initializer)) handlers.push(attr.initializer.expression);
        }
        ts.forEachChild(node, visit);
      }
      visit(source); assert.equal(handlers.length, 1);
      for (const fails of [false, true]) {
        const calls = [];
        const handler = evaluate('module.exports = ' + handlers[0].getText(source), settingsFile, { globals: {
          Platform: { OS: platform }, publicPolicyDocument: 'privacy',
          openPublicDocument: async id => { calls.push(id); if (fails) throw Error('No browser'); },
          setSaveNotice: () => calls.push('notice'),
        } });
        handler({ preventDefault: () => calls.push('prevent') }); await Promise.resolve(); await Promise.resolve();
        assert.deepEqual(calls, platform === 'web' ? [] : ['prevent', 'privacy', ...(fails ? ['notice'] : [])]);
      }
    });
    await test(`${platform}: public link attributes use the correct platform shape`, () => {
      const { node, source } = variableInitializer('rork-2026-main/expo/components/PublicDocumentLinks.tsx', 'publicDocumentWebProps');
      const props = evaluate('module.exports = ' + node.getText(source), 'link-props.ts', { globals: { Platform: { OS: platform } } });
      assert.deepEqual(JSON.parse(JSON.stringify(props)), platform === 'web'
        ? { hrefAttrs: { target: '_blank', rel: 'noopener noreferrer' } } : {});
    });
    for (const fails of [false, true]) {
      await test(`${platform}: shared document handler ${platform === 'web' ? 'preserves browser navigation' : fails ? 'handles opening failure' : 'opens once'}`, async () => {
        const welcomeFile = 'rork-2026-main/expo/components/PublicDocumentLinks.tsx';
        const text = fs.readFileSync(path.resolve(__dirname, '..', welcomeFile), 'utf8');
        const source = ts.createSourceFile(welcomeFile, text, ts.ScriptTarget.Latest, true);
        const handlers = [];
        function visit(node) {
          if (ts.isJsxOpeningElement(node) && node.tagName.getText(source) === 'Link') {
            const attribute = node.attributes.properties.find(item => ts.isJsxAttribute(item) && item.name.getText(source) === 'onPress');
            if (attribute?.initializer && ts.isJsxExpression(attribute.initializer)) handlers.push(attribute.initializer.expression);
          }
          ts.forEachChild(node, visit);
        }
        visit(source);
        assert.equal(handlers.length, 1);
        const opened = [], notices = [];
        let prevented = 0;
        const handler = evaluate('module.exports = ' + handlers[0].getText(source), welcomeFile, { globals: {
          Platform: { OS: platform }, document: { id: 'privacy' },
          openPublicDocument: async id => { opened.push(id); if (fails) throw Error('No browser'); },
          showDocumentError: () => notices.push('error'),
        } });
        handler({ preventDefault: () => prevented++ });
        await Promise.resolve(); await Promise.resolve();
        assert.equal(prevented, platform === 'web' ? 0 : 1);
        assert.deepEqual(opened, platform === 'web' ? [] : ['privacy']);
        assert.deepEqual(notices, platform !== 'web' && fails ? ['error'] : []);
      });
    }
  }
  await test('Public document navigation never records policy consent or requires a session', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
    assert.doesNotMatch(source, /supabase|AsyncStorage|access_token|record.*Consent|accept.*Policy/);
  });
  await test('Guest footer keeps touch targets and readable wrapping', () => {
    const { node, source } = variableInitializer('rork-2026-main/expo/components/PublicDocumentLinks.tsx', 'createStyles');
    const create = evaluate('module.exports = ' + node.getText(source), file, { globals: {
      StyleSheet: { create: value => value, absoluteFill: {} }, KurdLoveBrand: {},
    } });
    const styles = create({ primary: '#205C40' });
    assert.ok(styles.footerLink.minHeight >= 48 && styles.footerLink.minWidth >= 48);
    assert.equal(styles.footerLink.maxWidth, '100%');
    assert.equal(styles.footerLinks.flexWrap, 'wrap');
    assert.equal(styles.footerLinkText.textDecorationLine, 'underline');
  });
  console.log(JSON.stringify({ total: results.length, passed: results.filter(result => result.status === 'PASS').length, results }, null, 2));
  if (results.some(result => result.status === 'FAIL')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
