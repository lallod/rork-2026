const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const vm = require("node:vm");
const crypto = require("node:crypto");
const ts = require("typescript");
const root = path.resolve(__dirname, "..");
const app = path.join(root, "rork-2026-main/expo");
const { chromium, webkit, devices } = require(require.resolve("@playwright/test", { paths: [app] }));
const phase = process.argv[2] || "before";
if (!["before", "after"].includes(phase)) throw new Error("Use before or after");
const language = process.env.UI_AUDIT_LANGUAGE || "en";
const width = Number(process.env.UI_AUDIT_WIDTH || 390);
const height = Number(process.env.UI_AUDIT_HEIGHT || 844);
const theme = process.env.UI_AUDIT_THEME || "light";
const deviceName = process.env.UI_AUDIT_DEVICE || "";
const textScale = Number(process.env.UI_AUDIT_TEXT_SCALE || 1);
if (!Number.isFinite(textScale) || textScale < 1 || textScale > 2) throw new Error("Text stress scale must be between 1 and 2");
if (deviceName && !devices[deviceName]) throw new Error(`Unknown device: ${deviceName}`);
const device = deviceName ? devices[deviceName] : null;
const browserType = device?.defaultBrowserType === "webkit" ? webkit : chromium;
const variant = `${language}-${width}${theme === "dark" ? "-dark" : ""}${deviceName ? "-" + deviceName.toLowerCase().replace(/\s+/g, "-") : ""}${textScale !== 1 ? `-text-${textScale}` : ""}`;
const output = path.resolve(root, process.env.UI_AUDIT_OUTPUT || "tmp/ui-review-2026-09-12");
const imageDir = path.join(output, phase, variant);
fs.mkdirSync(imageDir, { recursive: true });
fs.mkdirSync(path.join(output, "image-cache"), { recursive: true });

function sourceNode(file, predicate) {
  const source = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  let result;
  function visit(node) {
    if (predicate(node)) result = node.getText(source);
    ts.forEachChild(node, visit);
  }
  visit(source);
  if (!result) throw new Error(`Missing fixture declaration in ${file}`);
  return result;
}
// Reuse the maintained route inventory and fixtures without running the interaction suite.
const routesText = sourceNode(path.join(app, "scripts/web-route-smoke.cjs"), node => ts.isVariableDeclaration(node) && node.name.getText() === "routes");
const routes = vm.runInNewContext(`const ${routesText}; routes`);
const extraStates = {
  "/settings-detail?section=data": [],
  "/__ui-review-not-found": [],
  "/#comments": ["comments-p1"],
  "/edit-profile#about": ["edit-profile-section-about"],
  "/edit-profile#kurdish": ["edit-profile-section-kurdish"],
  "/edit-profile#dating": ["edit-profile-section-dating"],
  "/edit-profile#interests": ["edit-profile-section-interests"],
  "/edit-profile#account": ["edit-profile-section-account"],
  "/profile#saved": ["profile-tab-saved"],
  "/profile#liked": ["profile-tab-liked"],
  "/user-profile?userId=1#culture": ["user-profile-tab-culture"],
  "/user-profile?userId=1#photos": ["user-profile-tab-photos"],
  "/auth#login": ["auth-open-login"],
  "/auth#recovery": ["auth-open-login", "auth-forgot-password"],
};
routes.push(...Object.keys(extraStates));
const routeFilter = process.env.UI_AUDIT_ROUTES?.split("||").filter(Boolean);
if (routeFilter) {
  const unknown = routeFilter.filter(route => !routes.includes(route));
  if (unknown.length) throw new Error(`Unknown visual audit routes: ${unknown.join(", ")}`);
}
const seedText = sourceNode(path.join(app, "scripts/web-interaction-smoke.cjs"), node => ts.isFunctionDeclaration(node) && node.name?.text === "seedSmokeSession");
const localMessageProject = process.env.RORK_INTERACTION_SMOKE_MESSAGE_PROJECT || "https://jajzwkfwuoxkvisvznet.supabase.co";
const seed = vm.runInNewContext(`${seedText}; seedSmokeSession`, {
  interactionSmokeAccessMode: "local", interactionSmokeLanguage: language, runLiveManagementErrorChecks: false,
  localMessageKeys: { project: localMessageProject,
    threads: "kurdlove:local-message-threads:v2:" + JSON.stringify([localMessageProject]),
    requests: "kurdlove:local-message-requests:v2:" + JSON.stringify([localMessageProject]) },
});
const types = { ".js": "text/javascript", ".html": "text/html", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".ttf": "font/ttf", ".svg": "image/svg+xml" };
const dist = path.join(app, "dist");
const server = http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  let file = path.resolve(dist, "." + pathname);
  if (file !== dist && !file.startsWith(dist + path.sep)) { res.writeHead(403); res.end(); return; }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, "index.html");
  res.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});

async function addReviewFixtures(page) {
  await seed(page);
  await page.addInitScript(() => {
    if (window !== window.top) return;
    const profiles = JSON.parse(localStorage.getItem("kurdlove_local_profiles") || "[]");
    const avatar = profiles[0]?.avatar || "";
    const createdAt = new Date().toISOString();
    localStorage.setItem("kurdlove_local_post_comments", JSON.stringify([
      { id: "c1", postId: "p1", userId: "1", userName: "Dara Hawrami", userAvatar: avatar, text: "That evening light is beautiful.", timeAgo: "1h", likes: 2, liked: false, replies: [], createdAt },
      { id: "local-comment-visual-own", postId: "p1", userId: "me", userName: "Shilan Amedi", userAvatar: avatar, text: "A favourite place to visit with family.", timeAgo: "30m", likes: 0, liked: false, replies: [], createdAt },
    ]));
    localStorage.setItem("kurdlove_local_questions", JSON.stringify([
      { id: "q1", authorId: "1", title: "Where do you celebrate Newroz in Oslo?", body: "I would love to find a welcoming community gathering this year.", category: "Community", city: "Oslo", country: "Norway", language: "English", answersCount: 0, createdAt, status: "published", author: profiles[0] },
    ]));
    localStorage.setItem("kurdlove_local_notifications", JSON.stringify([
      { id: "n1", type: "comment", userId: "1", userName: "Dara Hawrami", userAvatar: avatar, message: "commented on your post", timeAgo: "5m", createdAt, read: false, entityType: "post", entityId: "p1" },
      { id: "n2", type: "follow", userId: "2", userName: "Lana Barwari", userAvatar: avatar, message: "started following you", timeAgo: "1h", createdAt, read: true, entityType: "profile", entityId: "2" },
    ]));
  });
}

(async () => {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await browserType.launch({ headless: true });
  const results = [];
  try {
    for (let index = 0; index < routes.length; index++) {
      const route = routes[index];
      if (routeFilter && !routeFilter.includes(route)) continue;
      const context = await browser.newContext({ ...device, viewport: { width, height }, deviceScaleFactor: device?.deviceScaleFactor || 1, reducedMotion: "reduce" });
      const page = await context.newPage();
      const pageErrors = [];
      const consoleErrors = [];
      const blockedRequests = [];
      page.on("pageerror", error => pageErrors.push(error.message));
      page.on("console", message => { if (message.type() === "error") consoleErrors.push(message.text().slice(0, 1600)); });
      await context.route("**/*", async request => {
        const url = new URL(request.request().url());
        if (url.origin === origin || ["data:", "blob:"].includes(url.protocol)) return request.continue();
        if (url.hostname === "images.unsplash.com") {
          const file = path.join(output, "image-cache", crypto.createHash("sha256").update(url.href).digest("hex") + ".jpg");
          try {
            if (!fs.existsSync(file)) {
              const response = await request.fetch({ timeout: 20000 });
              if (!response.ok()) throw new Error(`Image ${response.status()}`);
              fs.writeFileSync(file, await response.body());
            }
            return request.fulfill({ path: file, contentType: "image/jpeg" });
          } catch { return request.abort(); }
        }
        blockedRequests.push(url.origin);
        return request.abort();
      });
      if (["/welcome", "/auth"].includes(route.split("#")[0])) {
        await page.addInitScript(language => localStorage.setItem("app_language", language), language);
      } else await addReviewFixtures(page);
      await page.addInitScript(theme => { if (window === window.top) localStorage.setItem("app_theme", theme === "dark" ? "midnight" : "kurdlove"); }, theme);
      const id = String(index + 1).padStart(2, "0") + "-" + (route === "/" ? "home" : route.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, ""));
      let error;
      try {
        await page.goto(origin + route.split("#")[0], { waitUntil: "domcontentloaded", timeout: 30000 });
        await page.waitForFunction(() => document.body.innerText.trim().length > 30, undefined, { timeout: 20000 });
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(650);
        for (const testId of extraStates[route] || []) {
          const control = page.getByTestId(testId);
          await control.evaluate(node => node.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" }));
          await page.waitForTimeout(300);
          if (device?.hasTouch) await control.tap({ timeout: 10000 });
          else await control.click({ timeout: 10000 });
          await page.waitForTimeout(250);
        }
        if (route === "/#comments") {
          await page.getByTestId("comments-inline").waitFor({ state: "visible", timeout: 10000 });
          await page.getByTestId("comments-inline").scrollIntoViewIfNeeded();
        }
        if (textScale !== 1) {
          // Browser-only stress test, not native Dynamic Type/font-scale acceptance.
          await page.evaluate(scale => {
            const text = [...document.querySelectorAll('[dir],input,textarea')].filter(el => el.matches('input,textarea')
              || [...el.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim()));
            const sizes = text.map(el => ({ el, size: parseFloat(getComputedStyle(el).fontSize), line: parseFloat(getComputedStyle(el).lineHeight) }));
            for (const { el, size, line } of sizes) {
              el.style.fontSize = `${size * scale}px`;
              if (Number.isFinite(line)) el.style.lineHeight = `${line * scale}px`;
            }
          }, textScale);
          await page.waitForTimeout(200);
        }
        // React Native scroll views have internal scrolling; a viewport capture alone misses content.
        await page.screenshot({ path: path.join(imageDir, id + ".png"), animations: "disabled", scale: "css" });
        const metrics = await page.evaluate(() => ({
          path: location.pathname + location.search,
          text: document.body.innerText,
          overflow: document.documentElement.scrollWidth > innerWidth + 2,
          direction: document.documentElement.dir,
          textClipping: [...document.querySelectorAll('[dir],input,textarea')].flatMap(el => {
            const rect = el.getBoundingClientRect(), css = getComputedStyle(el);
            if (rect.width <= 0 || rect.height <= 0 || rect.bottom <= 0 || rect.top >= innerHeight || css.visibility === 'hidden' || css.display === 'none') return [];
            const vertical = el.scrollHeight > el.clientHeight + 2 && css.overflowY !== 'visible';
            const horizontal = el.scrollWidth > el.clientWidth + 2 && css.overflowX !== 'visible';
            if (!vertical && !horizontal) return [];
            return [{ text: (el.innerText || el.value || el.placeholder || '').slice(0, 160), id: el.dataset.testid, vertical, horizontal, x: rect.x, y: rect.y, width: rect.width, height: rect.height }];
          }),
          touchTargets: [...document.querySelectorAll('button,a[href],input,textarea,select,[role="button"],[role="switch"],[role="tab"]')].flatMap(el => {
            const rect = el.getBoundingClientRect();
            const css = getComputedStyle(el);
            if (rect.width <= 0 || rect.height <= 0 || rect.bottom <= 0 || rect.top >= innerHeight || css.visibility === "hidden" || css.display === "none") return [];
            return [{ id: el.getAttribute("data-testid"), role: el.getAttribute("role") || el.tagName.toLowerCase(), label: (el.getAttribute("aria-label") || el.innerText || el.getAttribute("placeholder") || "").slice(0, 120), x: rect.x, y: rect.y, width: rect.width, height: rect.height, fontSize: css.fontSize, disabled: el.matches(':disabled,[aria-disabled="true"]') }];
          }),
          images: [...document.images].flatMap(el => {
            const rect = el.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0 || rect.bottom <= 0 || rect.top >= innerHeight) return [];
            return [{ alt: el.alt, loaded: el.complete && el.naturalWidth > 0, x: rect.x, y: rect.y, width: rect.width, height: rect.height, naturalWidth: el.naturalWidth, naturalHeight: el.naturalHeight, fit: getComputedStyle(el).objectFit }];
          }),
          controls: [...document.querySelectorAll('[data-testid]')].filter(el => /^(feed-(feed-tab|services-tab|search-button)|services-(feed-tab|services-tab)|swipe-action-|swipe-card-view-profile|event-(rsvp|share|save|report)|chat-message-input|profile-edit-button|bottom-nav-)/.test(el.dataset.testid)).map(el => {
            const rect = el.getBoundingClientRect();
            return { id: el.dataset.testid, x: rect.x, y: rect.y, width: rect.width, height: rect.height, right: rect.right, bottom: rect.bottom };
          }),
          scrollAreas: [...document.querySelectorAll("div")].filter(el => el.clientHeight > 100 && el.scrollHeight > el.clientHeight + 24 && /auto|scroll/.test(getComputedStyle(el).overflowY)).map(el => ({ height: el.clientHeight, contentHeight: el.scrollHeight })),
        }));
        const panels = await page.evaluate(() => {
          const areas = [...document.querySelectorAll("div")].filter(el => el.clientHeight > 150 && el.scrollHeight > el.clientHeight + 100 && /auto|scroll/.test(getComputedStyle(el).overflowY));
          areas.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight);
          if (!areas[0]) return 0;
          areas[0].dataset.visualAuditScroll = "main";
          return Math.min(8, Math.ceil(areas[0].scrollHeight / (areas[0].clientHeight - 80)));
        });
        for (let panel = 1; panel < panels; panel++) {
          await page.locator('[data-visual-audit-scroll="main"]').evaluate((el, panel) => { el.scrollTop = panel * (el.clientHeight - 80); }, panel);
          await page.screenshot({ path: path.join(imageDir, `${id}-scroll-${panel}.png`), animations: "disabled", scale: "css" });
        }
        results.push({ id, route, ...metrics, panels, pageErrors, blockedRequests: [...new Set(blockedRequests)] });
      } catch (caught) {
        error = caught.message;
        await page.screenshot({ path: path.join(imageDir, `${id}-error.png`), animations: "disabled", scale: "css" }).catch(() => undefined);
        const diagnostic = await page.locator('[data-testid^="comments-"]').evaluateAll(nodes => nodes.map(node => ({ id: node.dataset.testid, label: node.getAttribute('aria-label'), visible: node.getBoundingClientRect().height > 0 }))).catch(() => []);
        results.push({ id, route, error, diagnostic, pageErrors, consoleErrors });
      }
      console.log(`${phase} ${language} ${index + 1}/${routes.length} ${route}${error ? " ERROR " + error : " captured"}`);
      await context.close();
    }
    const manifest = path.join(output, `${phase}-${variant}.json`);
    const previous = process.env.UI_AUDIT_ROUTES && fs.existsSync(manifest) ? JSON.parse(fs.readFileSync(manifest, "utf8")).results : [];
    const merged = new Map(previous.map(item => [item.id, item]));
    results.forEach(item => merged.set(item.id, item));
    fs.writeFileSync(manifest, JSON.stringify({ phase, language, width, height, theme, deviceName, textScale, engine: browserType.name(), nativeDeviceTest: false, results: [...merged.values()].sort((a, b) => a.id.localeCompare(b.id)) }, null, 2));
    if (results.some(item => item.error || item.overflow || item.pageErrors.length)) process.exitCode = 1;
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
