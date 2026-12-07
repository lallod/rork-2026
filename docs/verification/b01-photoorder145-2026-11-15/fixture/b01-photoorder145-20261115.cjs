const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
let source = fs.readFileSync(path.join(__dirname, 'b01-secondphoto145-20261115.cjs'), 'utf8');
const replace = (a, b) => { assert(source.includes(a), a); source = source.replaceAll(a, () => b); };
replace('b01-secondphoto145-2026-11-15', 'b01-photoorder145-2026-11-15');
replace('KurdLove-B01-Second145-20261115', 'KurdLove-B01-Order145-20261115');
replace('STAGING TEST A. B01 second-photo retry.', 'STAGING TEST A. B01 reordered retry.');
replace('Neutral second-photo acknowledgement test.', 'Neutral photo-order acknowledgement test.');
replace('suppress second new photo insertion acknowledgement and recovery reads', 'suppress first new photo insertion acknowledgement and recovery reads, then change the uncertain photo to primary before retry');
replace("for (const k of ['photos', 'assets', 'objects']) assert.equal(added[k].length, 2, k);", "for (const k of ['photos', 'assets', 'objects']) assert.equal(added[k].length, 1, k);");
replace('cut.photoRowsAtCut, 2', 'cut.photoRowsAtCut, 1');
replace('cut.objectRowsAtCut, 2', 'cut.objectRowsAtCut, 1');
replace("assert(q.read('interrupted-readback').passed);\n  assert.equal(await q.h.device", "assert(q.read('interrupted-readback').passed);\n  assert(q.read('reordered').passed);\n  assert.equal(await q.h.device");
replace("for (const k of ['photos', 'assets', 'objects']) assert.deepEqual(added[k].map(v => v.id).sort(), beforeRetry[k].map(v => v.id).sort(), k + ' identities must be reused');", `for (const k of ['photos', 'assets', 'objects']) {
    assert.equal(added[k].length, 2, k);
    assert.equal(added[k].filter(v => v.id === beforeRetry[k][0].id).length, 1, k + ' uncertain identity reused');
  }
  const ordered = (await q.photo.mediaState()).photos.filter(v => !v.deleted_at).sort((a,b) => a.sort_order-b.sort_order);
  assert.equal(ordered.length, 3);
  assert.equal(ordered[0].id, beforeRetry.photos[0].id);
  assert.equal(ordered[0].is_primary, true);
  assert.equal(ordered[1].id, q.read('before').media.photos.find(v => !v.deleted_at).id);
  assert.equal(ordered[1].is_primary, false);
  assert.equal(ordered[2].is_primary, false);
  assert.deepEqual(ordered.map(v => v.sort_order), [0,1,2]);
  q.save('order-readback', {at:new Date().toISOString(),passed:true,uncertainPhotoIsPrimary:true,previousPrimaryNowSecond:true,secondNewPhotoLast:true,orderedPhotoIds:ordered.map(v=>v.id)});`);
replace('bothPhotoIdentitiesReused: true', 'uncertainPhotoAssetAndObjectReused: true, onlySecondPhotoAdded: true, requestedOrderCommitted: true');
replace("['interrupted-readback', 'retry-readback', 'reopened', 'cleanup']", "['interrupted-readback', 'reordered', 'order-readback', 'retry-readback', 'reopened', 'cleanup']");
replace('NATIVE_SECOND_PHOTO_ACK_RETRY_OBSERVED_VISUAL_REVIEW_PENDING', 'NATIVE_CHANGED_PHOTO_ORDER_RETRY_OBSERVED_VISUAL_REVIEW_PENDING');
replace('Second of two new profile photo insertions committed before lost response and unavailable recovery. One explicit retry, stable photo/asset/object IDs, two text fields persisted, reopened, test data restored.', 'First new photo persisted before lost response and unavailable recovery. Its position is then changed to primary in the retained draft. One explicit retry reuses that photo/asset/object, uploads only the second photo, commits the requested order and both text fields, reopens and restores test data.');
replace("'interrupted-readback.json', 'relay-final.json'", "'interrupted-readback.json', 'reordered.json', 'order-readback.json', 'relay-final.json'");
replace('SECOND_PHOTO_NATIVE_CONTROLS_PASS', 'CHANGED_PHOTO_ORDER_NATIVE_CONTROLS_PASS');
const anchor = 'module.exports = { ...q, begin, open, interrupted, retry, finish };';
replace(anchor, `async function reorder() {
  assert(q.read('interrupted-readback').passed);
  assert.deepEqual(q.additions(await q.photo.mediaState()), q.read('interrupted-readback').added);
  const nodes = await q.h.ui();
  const target = nodes.find(n => n.id === 'edit-profile-primary-photo-1');
  assert.equal(target?.enabled, 'true');
  assert.equal(target.label, 'Make profile photo 2 primary');
  await q.h.tapNode(target);
  const after = await q.capture('07a-reordered-draft');
  assert.equal(q.photo.photos(after).length, 3);
  assert.equal(after.find(n => n.id === 'edit-profile-primary-photo-0')?.label, 'Profile photo 1, primary');
  assert.deepEqual(q.additions(await q.photo.mediaState()), q.read('interrupted-readback').added);
  q.save('reordered', {at:new Date().toISOString(),passed:true,target:'edit-profile-primary-photo-1',uncertainPersistedPhotoMovedFromIndex:1,toIndex:0,backendUnchangedUntilSave:true});
}
module.exports = { ...q, begin, open, interrupted, reorder, retry, finish };`);
replace('interrupted, retry, cleanup: q.cleanup', 'interrupted, reorder, retry, cleanup: q.cleanup');
module._compile(source, __filename);

