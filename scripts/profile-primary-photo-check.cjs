const assert = require('node:assert/strict');
const fs = require('node:fs');
const { fixture } = require('./profile-form-image-ownership-check.cjs');
const { screenCallback } = require('./edit-profile-safety-check.cjs');
const { loadSource, variableInitializer, evaluate, ts } = require('./lib/isolated-source-test.cjs');
const file = 'rork-2026-main/expo/app/edit-profile.tsx';
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
function primary(f, photo) { return screenCallback('makePrimaryPhoto', f.globals)(photo); }
function control() {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let target;
  const visit = node => {
    if (ts.isJsxOpeningElement(node) && node.attributes.properties.some(p => ts.isJsxAttribute(p) && p.name.text === 'testID' && p.initializer?.getText(source).includes('edit-profile-primary-photo-'))) target = node;
    ts.forEachChild(node, visit);
  };
  visit(source); assert.ok(target, 'A directly operable primary-photo control is required');
  return (name, globals = {}) => {
    const attr = target.attributes.properties.find(p => p.name?.text === name);
    assert.ok(attr?.initializer, name);
    const expression = ts.isJsxExpression(attr.initializer) ? attr.initializer.expression : attr.initializer;
    return evaluate(`module.exports = ${expression.getText(source)}`, 'attribute.ts', { globals });
  };
}
async function main() {
  const photos = ['https://example.test/a.jpg', 'https://example.test/b.jpg', 'https://example.test/c.jpg'];
  await test('Select an existing image without deleting or uploading any image', () => {
    const f = fixture(false, { initial: photos }); primary(f, photos[1]); f.commit();
    assert.deepEqual(f.globals.photos, [photos[1], photos[0], photos[2]]);
    assert.deepEqual(f.calls, []); assert.deepEqual(f.released, []);
  });
  await test('Repeated selections preserve all images and relative order', () => {
    const f = fixture(false, { initial: photos }); primary(f, photos[2]); primary(f, photos[1]);
    assert.deepEqual(f.globals.photos, [photos[1], photos[2], photos[0]]);
  });
  for (const photo of [photos[0], 'https://example.test/missing.jpg']) await test(`Selecting ${photo.endsWith('a.jpg') ? 'the current primary' : 'an unknown photo'} keeps the same array`, () => {
    const f = fixture(false, { initial: photos }); let next;
    f.globals.setPhotos = fn => { next = fn(photos); }; primary(f, photo); assert.equal(next, photos);
  });
  for (const lock of ['busy', 'pending', 'stale']) await test(`Primary selection is inert when ${lock}`, () => {
    const f = fixture(false, { initial: photos });
    if (lock === 'busy') f.globals.isPhotoEditingDisabled = true;
    if (lock === 'pending') f.globals.pendingAction.current = true;
    if (lock === 'stale') f.stale();
    const count = f.writes.length; primary(f, photos[1]); assert.equal(f.writes.length, count); assert.deepEqual(f.globals.photos, photos);
  });
  await test('A deferred state updater ignores a departed account', () => {
    const f = fixture(false, { initial: photos }); let update;
    f.globals.setPhotos = fn => { update = fn; }; primary(f, photos[1]); f.stale(); assert.equal(update(photos), photos);
  });
  await test('Reordering a picked image retains its lease until the draft leaves', async () => {
    const f = fixture(false, { initial: photos }); await f.pick(); f.commit(); primary(f, 'blob:new-photo'); f.commit();
    assert.equal(f.globals.photos[0], 'blob:new-photo'); assert.deepEqual(f.released, []);
    f.stale(); assert.deepEqual(f.released, ['blob:new-photo']);
  });
  await test('Save sends the selected primary first and stores the same avatar', async () => {
    const f = fixture(false, { initial: photos }); let uploaded, saved;
    f.globals.replaceSupabaseProfilePhotos = async (id, refs) => { assert.equal(id, 'a'); uploaded = Array.from(refs); return refs; };
    f.globals.updateLiveCurrentUserProfile = async payload => { saved = payload; return { ...payload, id: 'a' }; };
    primary(f, photos[1]); await f.save();
    assert.deepEqual(uploaded, [photos[1], photos[0], photos[2]]); assert.equal(saved.avatar, photos[1]); assert.deepEqual(Array.from(saved.photos), uploaded);
  });
  await test('Actual control invokes selection for its own image', () => {
    const attr = control(); const calls = [];
    attr('onPress', { makePrimaryPhoto: photo => calls.push(photo), photo: photos[1] })(); assert.deepEqual(calls, [photos[1]]);
  });
  await test('Actual control exposes selection and disables during image work', () => {
    const attr = control(); assert.equal(attr('accessibilityRole'), 'button');
    for (const busy of [true, false]) for (const idx of [0, 1]) {
      const globals = { isPhotoEditingDisabled: busy, idx };
      assert.equal(attr('disabled', globals), busy);
      const state = attr('accessibilityState', globals);
      assert.equal(state.selected, idx === 0); assert.equal(state.disabled, busy); assert.equal(state.busy, busy);
    }
  });
  await test('The primary button has a 44-point target without covering the remove button', () => {
    const { node, source } = variableInitializer(file, 'styles');
    const styles = evaluate(`module.exports = ${node.arguments[0].getText(source)}`, 'styles.ts', { globals: { StyleSheet: { hairlineWidth: 1 } } });
    assert.ok(styles.photoPrimary.height >= 44); assert.ok(styles.photoPrimary.minWidth >= 44);
    assert.ok(styles.photoWrapper.height - styles.photoPrimary.bottom - styles.photoPrimary.height > styles.photoRemove.top + styles.photoRemove.height);
  });
  await test('Both accessible labels translate to Sorani for all six positions', () => {
    const base = 'rork-2026-main/expo/lib/i18n/';
    const i18n = loadSource(base + 'soraniDynamic.ts', { imports: {
      './soraniLegacy.generated': loadSource(base + 'soraniLegacy.generated.ts'),
      './soraniManual': loadSource(base + 'soraniManual.ts'),
    } });
    const attr = control();
    for (let idx = 0; idx < 6; idx++) {
      const label = attr('accessibilityLabel', { idx }); const translated = i18n.translateSoraniDynamic(label);
      assert.ok(translated && /[\u0600-\u06ff]/u.test(translated)); assert.equal(/[A-Za-z]/u.test(translated), false); assert.ok(translated.includes(String(idx + 1)));
    }
  });
  const result = { check: 'profile-primary-photo', total: results.length, passed: results.filter(r => r.status === 'PASS').length, results };
  console.log(JSON.stringify(result, null, 2)); if (result.total !== result.passed) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
