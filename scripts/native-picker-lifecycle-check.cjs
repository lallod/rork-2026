const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const app = path.resolve(__dirname, '../rork-2026-main/expo');
const { verifySource, verifyProject, relativeFile } = require('../rork-2026-main/expo/build-support/verify-expo-picker-lifecycle-patch.cjs');
const file = process.argv[2] ? path.resolve(process.argv[2]) : path.join(app, 'node_modules/expo-modules-core', relativeFile);
const source = fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
const results = [];
function test(name, run) { try { run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); } }
test('pinned source includes exact reviewed correction', () => verifySource(source));
test('new host is published before contracts are rebound', () => {
  const resume = source.split('internal fun onHostResume() {')[1].split('internal fun onHostPause()')[0];
  assert(resume.indexOf('activityResultsManager.onHostResume(activity)') < resume.indexOf('registry.registerActivityContracts()'));
  assert(resume.includes('hostWasDestroyed || activityChanged'));
  assert(resume.includes('lastResumedActivity?.let { it.get() !== activity } ?: false'));
  assert(resume.includes('val activity = currentActivity ?: return'));
});
test('activity tracking does not keep a destroyed screen alive', () => assert(source.includes('private var lastResumedActivity: WeakReference<AppCompatActivity>? = null')));
test('postinstall applies and verifies the persisted dependency patch', () => {
  const metadata = JSON.parse(fs.readFileSync(path.join(app, 'package.json')));
  assert(metadata.scripts.postinstall.includes('patch-package --error-on-fail'));
  assert(metadata.scripts.postinstall.includes('node build-support/verify-expo-picker-lifecycle-patch.cjs'));
  const patch = fs.readFileSync(path.join(app, 'patches/expo-modules-core+57.0.17.patch'), 'utf8');
  assert.equal((patch.match(/^diff --git /gm) || []).length, 1);
  assert(patch.includes('if (hostWasDestroyed || activityChanged)'));
  assert(!/permission|auth|storage|token|logcat/i.test(patch));
});
test('temporary picker diagnostic removed', () => assert(!/diagnosticStage|B01_PICKER_CHECK/.test(fs.readFileSync(path.join(app, 'lib/media/imagePicker.ts'), 'utf8'))));

// Model the ordering contract; the emulator test remains the native acceptance.
function lifecycle() {
  let previous, destroyed = false, current, registrations = 0;
  return {
    resume(activity) {
      if (!activity) return;
      const changed = previous !== undefined && previous.deref() !== activity;
      previous = { deref: () => activity };
      current = activity;
      if (destroyed || changed) { destroyed = false; registrations++; assert.equal(current, activity); }
    },
    destroy() { destroyed = true; },
    collect() { previous = { deref: () => undefined }; },
    count: () => registrations,
  };
}
test('first resume keeps initial registration', () => { const f = lifecycle(); f.resume({}); assert.equal(f.count(), 0); });
test('picker return and app foreground do not re-register', () => { const f = lifecycle(), a = {}; f.resume(a); f.resume(a); assert.equal(f.count(), 0); });
test('replacement before old host destruction re-registers', () => { const f = lifecycle(); f.resume({}); f.resume({}); assert.equal(f.count(), 1); });
test('normal destruction re-registers once', () => { const f = lifecycle(), a = {}, b = {}; f.resume(a); f.destroy(); f.resume(b); f.resume(b); assert.equal(f.count(), 1); });
test('collected old activity is still a replacement', () => { const f = lifecycle(); f.resume({}); f.collect(); f.resume({}); assert.equal(f.count(), 1); });
test('no current activity does not register', () => { const f = lifecycle(); f.resume(null); assert.equal(f.count(), 0); });
test('multiple font changes bind each new activity once', () => { const f = lifecycle(), a = {}, b = {}, c = {}; f.resume(a); f.resume(b); f.resume(b); f.resume(c); assert.equal(f.count(), 2); });
if (!process.argv[2]) test('installed dependency version and hash match', () => verifyProject(app));
console.log(JSON.stringify({ suite: 'native-picker-lifecycle', total: results.length, passed: results.filter(r => r.status === 'PASS').length, nativeAcceptance: false, results }, null, 2));
if (results.some(r => r.status !== 'PASS')) process.exitCode = 1;
