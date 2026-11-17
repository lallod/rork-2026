const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const output = path.resolve(__dirname, "../tmp/ui-review-2026-09-12");
let checked = 0;
for (const name of fs.readdirSync(output).filter(name => /^after-(en|ckb)-\d+(-dark)?\.json$/.test(name))) {
  const report = JSON.parse(fs.readFileSync(path.join(output, name), "utf8"));
  for (const page of report.results) {
    assert.ok(!page.error, `${name} ${page.route}: capture failed`);
    assert.ok(!page.overflow, `${name} ${page.route}: document overflow`);
    const controls = page.controls || [];
    const navTop = Math.min(...controls.filter(item => /^bottom-nav-(feed|dating|chat|alerts|profile)$/.test(item.id) && item.height > 0).map(item => item.y));
    for (const control of controls.filter(item => /^(feed-|services-)/.test(item.id) || /^swipe-action-(like|nope|superlike|boost|rewind)$/.test(item.id) || item.id === "chat-message-input")) {
      assert.ok(control.x >= -1 && control.right <= report.width + 1, `${name} ${page.route}: ${control.id} outside horizontal bounds`);
      assert.ok(control.bottom <= navTop + 1, `${name} ${page.route}: ${control.id} overlaps bottom navigation`);
      if (control.id !== "chat-message-input") assert.ok(control.height >= 43, `${name} ${page.route}: ${control.id} is too short`);
      checked++;
    }
  }
}
assert.ok(checked > 20, "Missing measured UI controls; run the current visual audit first");
console.log(`UI polish geometry passed: ${checked} measured controls; no document overflow in captured pages.`);
