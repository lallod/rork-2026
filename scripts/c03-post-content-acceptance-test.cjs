const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { verifyAction, unchanged } = require('./c03-post-content-acceptance.cjs');
const dir = path.resolve(__dirname, '../docs/verification/c03-post-hide-read-2026-10-20/hosted');
const read = name => JSON.parse(fs.readFileSync(path.join(dir, name + '.json'), 'utf8'));
let passed = 0;
const results = [];
function check(name, work) { work(); passed++; results.push({ name, status: 'PASS' }); }
function rejected(name, mode, before, original, change) {
  check(name, () => { const after = structuredClone(original); change(after); assert.throws(() => verifyAction(mode, before, after)); });
}

for (const [mode, prior] of [['after-restore', 'after-cancel'], ['after-deactivate', 'after-restore'],
  ['after-target-hide', 'after-report-cancel'], ['after-reject', 'after-target-hide']]) {
  const before = read(prior), after = read(mode);
  check(mode + ': captured result passes', () => verifyAction(mode, before, after));
  rejected(mode + ': unrelated profile write rejected', mode, before, after, x => { x.tables['public.profiles'].sha256 = 'tampered'; });
  rejected(mode + ': another admin rejected', mode, before, after, x => { x.admins.push({ user_id: 'not-approved' }); });
  rejected(mode + ': changed policy rejected', mode, before, after, x => { x.policies.pop(); });
  rejected(mode + ': old audit mutation rejected', mode, before, after, x => { x.allAudit[0].action = 'tampered'; });
  rejected(mode + ': wrong receipt operation rejected', mode, before, after, x => { x.receipts.at(-1).receipt.operation = 'other'; });
  rejected(mode + ': wrong actor rejected', mode, before, after, x => { x.allAudit.at(-1).admin_id = 'other'; });
  rejected(mode + ': unclosed member session rejected', mode, before, after, x => { x.sessions = 1; });
}
for (const [after, before] of [['after-cancel', 'created'], ['after-report-cancel', 'after-deactivate']]) {
  check(after + ': all table fingerprints preserved', () => unchanged(read(before), read(after)));
}
const hidden = read('after-target-hide'), preHide = read('after-report-cancel');
rejected('Wrong post status rejected', 'after-target-hide', preHide, hidden, x => { x.post.status = 'approved'; });
rejected('Wrong post ID in receipt rejected', 'after-target-hide', preHide, hidden, x => { x.receipts.at(-1).receipt.result.moderatedTarget.targetId = 'other'; });
rejected('Missing post event rejected', 'after-target-hide', preHide, hidden, x => { x.allEvents = x.allEvents.filter(e => !(e.target_type === 'post' && e.target_id === x.ids.postId)); });
const clean = read('cleaned'), rejectedReport = read('after-reject');
check('Cleanup preserves all other data except normal member sign-in timestamps', () => unchanged(rejectedReport, clean, ['public.posts'], true));
check('Final QA state is private, soft-deleted, rejected and deactivated', () => {
  assert.equal(clean.post.visibility, 'private'); assert.ok(clean.post.deleted_at); assert.equal(clean.post.status, 'hidden');
  assert.equal(clean.report.status, 'rejected'); assert.ok(clean.hide.deleted_at); assert.equal(clean.eligible, false);
  assert.equal(clean.sessions, 0); assert.equal(clean.admins.length, 1); assert.equal(clean.allAudit.length, 29); assert.equal(clean.receipts.length, 12);
});
console.log(JSON.stringify({ scope: 'Local evidence validator checks; no network, new Auth or replayed moderation action', passed, failed: 0, results }, null, 2));
