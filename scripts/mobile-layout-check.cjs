const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const app = path.resolve(__dirname, "../rork-2026-main/expo");
const exportsObject = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(app, "lib/ui/mobileLayout.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, { exports: exportsObject });
const { bottomNavigationHeight, swipeCardHeight } = exportsObject;
let checked = 0;
for (const [name, height, top, bottom] of [
  ["iPhone SE", 568, 20, 0], ["iPhone compact", 667, 20, 0],
  ["iPhone notch", 844, 47, 34], ["iPhone large", 932, 59, 34],
  ["Android compact", 640, 24, 24], ["Android gesture", 800, 32, 24],
  ["Android navigation buttons", 800, 24, 48],
]) {
  for (const header of [52, 84, 120]) {
    const navHeight = bottomNavigationHeight(bottom);
    assert.equal(navHeight - bottom, 74, name);
    assert.equal(bottomNavigationHeight(bottom, true), 0, name);
    const stageHeight = height - top - header - navHeight - 68;
    for (const notice of [0, 42, 76]) {
      const cardHeight = swipeCardHeight(stageHeight, notice);
      assert.ok(cardHeight >= 0 && cardHeight + notice <= stageHeight, `${name}: card escapes available space`);
      checked++;
    }
  }
}
assert.equal(swipeCardHeight(0), 0);
assert.equal(swipeCardHeight(100, 200), 0);
for (const bottom of [0, 24, 34, 48]) {
  for (const scale of [1, 1.3, 1.5, 2, 3]) {
    assert.equal(bottomNavigationHeight(bottom, false, scale), 74 + bottom + Math.ceil(32 * (Math.min(2, scale) - 1)));
    assert.equal(bottomNavigationHeight(bottom, true, scale), 0);
    checked++;
  }
}
for (const scale of [NaN, Infinity, -1, 0]) assert.equal(bottomNavigationHeight(0, false, scale), 74);
const read = file => fs.readFileSync(path.join(app, file), "utf8");
assert.match(read("components/AppBottomNav.tsx"), /if \(keyboardVisible\) return null/);
assert.match(read("components/AppBottomNav.tsx"), /height: bottomNavHeight, paddingBottom: bottomInset/);
assert.match(read("contexts/MobileLayoutContext.tsx"), /bottomNavigationHeight\(bottomInset, keyboardVisible, fontScale\)/);
assert.doesNotMatch(read("components/SwipeCard.tsx"), /Math\.max\(NATIVE_MIN_CARD_HEIGHT/);
assert.doesNotMatch(read("app/(tabs)/swipe/index.tsx"), /Math\.max\(minWebCardHeight/);
assert.match(read("components/SwipeCard.tsx"), /const compactDetails = cardHeight < 440 \|\| fontScale > 1\.3/);
assert.doesNotMatch(read("app/(tabs)/messages/chat.tsx"), /keyboardVerticalOffset=\{100\}/);
assert.doesNotMatch(read("app/create-post.tsx"), /keyboardVerticalOffset=\{100\}/);
assert.match(read("components/KeyboardAvoidingFrame.tsx"), /collapsable=\{false\}/);
assert.doesNotMatch(read("app/onboarding-profile.tsx"), /automaticallyAdjustKeyboardInsets/);
assert.equal(JSON.parse(read("app.json")).expo.android.softwareKeyboardLayoutMode, "resize");
console.log(`PASS ${checked} native layout geometry cases, keyboard/safe-area source contracts (not a device test).`);
