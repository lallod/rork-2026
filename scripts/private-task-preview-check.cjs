const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const test = require('node:test');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'rork-2026-main/expo/plugins/withPrivateTaskPreview.cjs'), 'utf8');
const context = { module: { exports: {} }, require: name => {
  assert.equal(name, 'expo/config-plugins');
  return { withMainActivity: (config, mod) => mod(config) };
} };
vm.runInNewContext(source, context);
const apply = (contents, language = 'kt') => context.module.exports({ modResults: { contents, language } }).modResults.contents;

test('disables Android 33+ task screenshots without blocking ordinary screenshots', () => {
  const input = 'override fun onCreate(savedInstanceState: Bundle?) {\n  super.onCreate(null)\n}\n';
  const result = apply(input);
  assert.match(result, /super\.onCreate\(null\)[\s\S]*SDK_INT >= 33[\s\S]*setRecentsScreenshotEnabled\(false\)/);
  assert(!result.includes('FLAG_SECURE'));
  assert.equal(apply(result), result);
});
test('preserves CRLF source, other lifecycle code and savedInstanceState calls', () => {
  const input = 'class MainActivity {\r\n  override fun onCreate(savedInstanceState: Bundle?) {\r\n    super.onCreate(savedInstanceState)\r\n  }\r\n  override fun invokeDefaultOnBackPressed() = super.invokeDefaultOnBackPressed()\r\n}\r\n';
  const result = apply(input);
  assert.match(result, /setRecentsScreenshotEnabled\(false\)/);
  assert(result.includes('override fun invokeDefaultOnBackPressed() = super.invokeDefaultOnBackPressed()'));
});
test('rejects missing or ambiguous injection sites and unsupported native language', () => {
  assert.throws(() => apply('class MainActivity {}'), /Expected one/);
  assert.throws(() => apply('super.onCreate(null)\nsuper.onCreate(null)'), /Expected one/);
  assert.throws(() => apply('super.onCreate(null)', 'java'), /Kotlin/);
});
test('plugin is registered once without changing permissions or iOS policy', () => {
  const config = JSON.parse(fs.readFileSync(path.join(root, 'rork-2026-main/expo/app.json'), 'utf8')).expo;
  assert.equal(config.plugins.filter(p => p === './plugins/withPrivateTaskPreview.cjs').length, 1);
  assert(source.includes("withMainActivity(config"));
  assert(!/withAndroidManifest|withInfoPlist|permission/.test(source));
});
