const path = require("node:path");
const assert = require("node:assert/strict");
const { chromium } = require(require.resolve("@playwright/test", { paths: [path.resolve(__dirname, "../rork-2026-main/expo")] }));
const origin = process.env.UI_GALLERY_URL || "http://127.0.0.1:8201";
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(origin);
    assert.equal(await page.getByRole("heading", { level: 1 }).count(), 1);
    for (const edition of ["en-390", "ckb-360"]) {
      await page.goto(`${origin}/index-${edition}.html`);
      assert.equal(await page.locator("article").count(), 85);
      const missing = await page.locator("article img").evaluateAll(async images => {
        return (await Promise.all(images.map(async image => (await fetch(image.src, { method: "HEAD" })).ok ? null : image.src))).filter(Boolean);
      });
      assert.deepEqual(missing, []);
      await page.locator("#search").fill("events");
      const visible = await page.locator("article:visible").count();
      assert.ok(visible > 0 && visible < 85);
      await page.locator("#search").fill("/discover");
      await page.screenshot({ path: path.resolve(__dirname, `../tmp/ui-review-2026-09-12/gallery-${edition}.png`), fullPage: true });
    }
    assert.deepEqual(errors, []);
    console.log("Gallery passed: both editions, 170 comparisons, all 340 main images available, working search, no JavaScript errors.");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
