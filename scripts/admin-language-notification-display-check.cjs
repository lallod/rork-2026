const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { evaluate, ts } = require('./lib/isolated-source-test.cjs');
const { translator } = require('./admin-language-profile-display-check.cjs');
const { hash, normalize } = require('./lib/language-sql-sources.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const root = path.resolve(__dirname, '..'), app = 'rork-2026-main/expo/';
const component = app + 'components/NotificationItem.tsx', apiFile = app + 'lib/api/notifications.ts';
const read = file => normalize(fs.readFileSync(path.join(root, file), 'utf8'));
const React = require(require.resolve('react', { paths: [path.join(root, app)] }));
const plain = value => JSON.parse(JSON.stringify(value));
function extractFunction(name) {
  const tree = ts.createSourceFile(component, read(component), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const fn = tree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
  assert.ok(fn, name); return evaluate(fn.getText(tree) + '\nmodule.exports = ' + name + ';', 'notification-function.ts');
}
function conversionApi() {
  const noNetwork = () => { throw new Error('Live notification access is forbidden'); };
  const now = Date.parse('2026-10-09T10:00:00Z');
  class FixedDate extends Date { constructor(value = now) { super(value); } static now() { return now; } }
  return evaluate(read(apiFile) + '\nexport { toLiveNotification, toAppNotification };', apiFile, { globals: { Date: FixedDate }, imports: {
    '@/lib/api/client': { requestJson: noNetwork, withApiQuery: noNetwork },
    '@/lib/api/push': { capturePushApiAccount: noNetwork },
    '@/lib/supabase/client': { isSupabaseAuthEnabled: () => false, supabase: {} },
  } });
}
function notificationComponent() {
  // Real component JSX, mocked native primitives/hooks only. No animation or native layout claim.
  const code = ts.transpileModule(read(component), { fileName: component, compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true,
  } }).outputText;
  const react = { ...React, memo: fn => fn, useRef: value => ({ current: value }), useEffect: () => undefined };
  return evaluate(code, 'notification-component.js', { imports: {
    react,
    'react-native': { View: 'View', StyleSheet: { create: value => value }, Platform: { OS: 'web' },
      Animated: { Value: class { constructor(value) { this.value = value; } }, View: 'AnimatedView' } },
    '@/components/LocalizedText': { LocalizedText: 'LocalizedText', LocalizedTouchableOpacity: 'LocalizedTouchableOpacity' },
    'lucide-react-native': Object.fromEntries(['Heart', 'MessageCircle', 'UserPlus', 'Star', 'Calendar', 'Sparkles', 'Store'].map(name => [name, name])),
    '@/contexts/ThemeContext': { useTheme: () => ({ colors: new Proxy({}, { get: () => '#123456' }) }) },
    '@/components/Avatar': { default: 'Avatar', __esModule: true },
    '@/contexts/MotionPreferenceContext': { useReducedMotion: () => true },
  } }).default;
}
function nodes(tree, predicate) {
  const found = [];
  const visit = node => {
    if (!React.isValidElement(node)) return;
    if (predicate(node)) found.push(node);
    React.Children.forEach(node.props.children, visit);
  }; visit(tree); return found;
}
function check() {
  const tests = [], samples = [];
  const test = (name, run) => { try { run(); tests.push({ name, passed: true }); }
    catch (error) { tests.push({ name, passed: false, detail: error.message }); } };
  const { api: i18n, visible } = translator(), api = conversionApi(), Component = notificationComponent();
  const messageText = extractFunction('getNotificationMessageText');
  const t = (source, language) => i18n.translate(source, undefined, language);
  function text(node, language, translate = true) {
    if (typeof node === 'string') return translate ? visible(node, language) : node;
    if (typeof node === 'number') return String(node);
    if (!node || typeof node === 'boolean') return '';
    if (Array.isArray(node)) return node.map(child => text(child, language, translate)).join('');
    if (!React.isValidElement(node)) return '';
    const enabled = node.type === 'LocalizedText' ? node.props.translate !== false : translate;
    return React.Children.toArray(node.props.children).map(child => text(child, language, enabled)).join('');
  }
  function render(notification, language, props = {}) {
    const tree = Component({ notification, onPress: () => undefined, ...props });
    const messages = nodes(tree, node => node.type === 'LocalizedText' && node.props.numberOfLines === 2);
    const buttons = nodes(tree, node => node.type === 'LocalizedTouchableOpacity');
    assert.equal(messages.length, 1); assert.equal(buttons.length, 1);
    return { message: text(messages[0], language), label: visible(buttons[0].props.accessibilityLabel, language), tree, button: buttons[0] };
  }
  const row = (type, body, name = 'Rojin', entityType = 'profile') => ({
    id: 'fixture-notification', user_id: 'fixture-recipient', type, title: type === 'match' ? 'New match' : 'Activity', body,
    data: { entityType, entityId: 'fixture-entity', entityTitle: name, actorId: 'fixture-actor' },
    read_at: null, created_at: '2026-10-09T09:30:00Z',
  });
  const convert = source => api.toAppNotification(api.toLiveNotification(source));
  test('Known match notifications display the actor exactly once and translate the system phrase', () => {
    for (const type of ['match', 'connect']) for (const name of ['Rojin', 'New message', 'Laila Aziz', 'ئارام', 'Dara: Alan']) {
      const input = row(type, `You matched with ${name}.`, name), original = JSON.stringify(input), notification = convert(input);
      for (const language of ['en', 'ckb']) {
        const output = render(notification, language), expected = `${t('You matched with', language)} ${name}.`;
        samples.push({ type, name, language, actual: output.message, expected });
        assert.equal(output.message, expected); assert.equal(JSON.stringify(input), original);
      }
    }
  });
  test('Ten existing actor-first system phrases reach the component in Sorani and English', () => {
    const cases = [
      ['follow', 'followed you'], ['connect', 'connected with you'], ['comment', 'commented on your post'],
      ['like', 'liked your post'], ['like', 'liked your comment'], ['like', 'liked your story'],
      ['message', 'sent you a message'], ['answer', 'answered your question'],
      ['event', 'RSVP\u2019d to your event'], ['service', 'reviewed your service'],
    ];
    for (const [type, phrase] of cases) {
      const notification = convert(row(type, 'Rojin ' + phrase + '.'));
      for (const language of ['ckb', 'en']) {
        const output = render(notification, language), translated = visible(phrase + '.', language);
        assert.equal(output.message, `Rojin ${translated}`);
        if (language === 'ckb') { assert.notEqual(translated, phrase + '.'); assert.doesNotMatch(output.message, /followed|liked|sent you|reviewed|RSVP/); }
      }
    }
  });
  test('Names are never translated even when identical to an existing system translation', () => {
    for (const name of ['New message', 'Student', 'Engineer', 'ئارام', 'Mary Jane']) {
      const notification = { ...convert(row('follow', name + ' followed you.', name)), userName: name };
      const output = render(notification, 'ckb');
      assert.equal(output.message, name + ' ' + visible('followed you.', 'ckb'));
      const names = nodes(output.tree, node => node.type === 'LocalizedText' && node.props.translate === false);
      assert.equal(names.length, 1); assert.equal(text(names[0], 'ckb'), name);
    }
  });
  test('A partial name match cannot cut letters from the original message', () => {
    const notification = { ...convert(row('like', 'Annette liked your post.', 'Ann')), userName: 'Ann' };
    assert.equal(messageText(notification), notification.message);
    assert.equal(messageText({ ...notification, message: 'Ann liked your post.' }), 'liked your post.');
    assert.equal(messageText({ ...notification, message: 'ANN liked your post.' }), 'liked your post.');
    assert.equal(messageText({ ...notification, userName: '', message: '  Original message  ' }), 'Original message');
  });
  test('Match formatting only applies to the exact existing system phrase and matching actor', () => {
    const notification = convert(row('match', 'You matched with Rojin.', 'Rojin'));
    assert.equal(render({ ...notification, message: 'You matched with Rojin' }, 'en').message, 'You matched with Rojin');
    for (const message of ['You matched with Someone else.', 'You matched with Rojin. Custom words', 'My own message, not a template.']) {
      assert.ok(render({ ...notification, message }, 'en').message.includes(message));
    }
    const ordinary = { ...notification, type: 'message', message: 'You matched with Rojin.' };
    assert.equal(messageText(ordinary), ordinary.message);
  });
  test('Accessible match labels reuse the existing localized New match phrase without a duplicated body', () => {
    const notification = convert(row('match', 'You matched with Rojin.', 'Rojin'));
    for (const language of ['en', 'ckb']) {
      const output = render(notification, language);
      assert.equal(output.label, visible('Open notification from Rojin: New match', language));
      assert.equal(output.label.split('Rojin').length - 1, 1);
      if (language === 'ckb') assert.doesNotMatch(output.label, /New match|You matched with|Open notification/);
    }
  });
  test('Source data, destination identity, unread state and the original press callback stay unchanged', () => {
    const notification = convert(row('match', 'You matched with Rojin.', 'Rojin'));
    const before = plain(notification); let presses = 0; const onPress = () => presses++;
    const output = render(notification, 'ckb', { onPress, disabled: true, busy: true });
    assert.equal(output.button.props.onPress, onPress); assert.equal(presses, 0);
    assert.deepEqual(plain(output.button.props.accessibilityState), { selected: true, disabled: true, busy: true });
    assert.equal(output.button.props.testID, 'notification-fixture-notification');
    assert.deepEqual(plain(notification), before);
    output.button.props.onPress(); assert.equal(presses, 1);
    assert.equal(notification.entityId, 'fixture-entity'); assert.equal(notification.userId, 'fixture-actor');
  });
  test('Language changes rerender only system text and preserve source strings and relative time', () => {
    const notification = convert(row('match', 'You matched with Student.', 'Student')), before = plain(notification);
    assert.equal(render(notification, 'en').message, 'You matched with Student.');
    assert.equal(render(notification, 'ckb').message, `${t('You matched with', 'ckb')} Student.`);
    assert.equal(render(notification, 'en').message, 'You matched with Student.');
    assert.equal(notification.timeAgo, '30m ago'); assert.notEqual(visible(notification.timeAgo, 'ckb'), notification.timeAgo);
    assert.deepEqual(plain(notification), before);
  });
  const inputs = [component, apiFile, app + 'components/LocalizedText.tsx', app + 'lib/i18n/index.ts',
    app + 'lib/i18n/soraniManual.ts', app + 'lib/i18n/soraniLegacy.generated.ts', app + 'lib/i18n/soraniDynamic.ts',
    app + 'lib/notifications/navigation.ts', app + 'lib/notifications/pushPresentation.ts',
    'supabase/functions/send-push-notification/index.ts', 'supabase/migrations/202607100001_real_activity_notifications.sql',
    'supabase/migrations/202607100002_precise_notification_types.sql'];
  return { schemaVersion: 1, task: 'C02', boundary: 'Actual local API conversion, component JSX and Text-child translations, with synthetic notification rows and mocked native primitives/hooks. No live database freshness, native layout, human review, outbound push/email or remote-pack activation.',
    tests, samples, inputs: inputs.map(file => ({ file, sha256: hash(read(file)) })), liveReads: 0, liveWrites: 0, published: false };
}
if (require.main === module) {
  const out = process.argv.length > 2 ? outputPath(process.argv.slice(2)) : null, result = check();
  if (out) { fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, 'readback.json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' }); }
  const failures = result.tests.filter(test => !test.passed);
  console.log(JSON.stringify({ checks: result.tests.length, passed: result.tests.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
module.exports = { check };
