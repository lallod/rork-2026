const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..'), app = path.join(root, 'rork-2026-main/expo');
const expoRequire = createRequire(path.join(app, 'package.json'));
const esbuild = require('esbuild');
const { chromium, webkit } = expoRequire('playwright');

async function main() {
  const output = path.join(root, '.tmp/picked-image-ownership');
  fs.mkdirSync(output, { recursive: true });
  const bundle = await esbuild.build({
    stdin: { contents: `import {manipulateImageAsync} from '@/lib/media/manipulateImage';
      import {createPickedImageLease} from '@/lib/media/pickedImageLease';
      window.convertImage=manipulateImageAsync;window.createImageLease=createPickedImageLease;`, resolveDir: app, loader: 'ts' },
    bundle: true, write: false, platform: 'browser', format: 'iife', minify: true,
    alias: { '@': app, 'react-native': 'react-native-web' }, nodePaths: [path.join(app, 'node_modules')],
    resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.js', '.json'],
    define: { 'process.env.NODE_ENV': '"production"', __DEV__: 'false' },
  });
  const results = [];
  for (const [engine, driver] of Object.entries({ chromium, webkit })) {
    const browser = await driver.launch({ headless: true });
    const requests = [], errors = [];
    try {
      const context = await browser.newContext({ viewport: { width: 390, height: 700 } });
      await context.route('**/*', route => {
        const url = route.request().url();
        if (url.startsWith('blob:')) return route.continue();
        requests.push(url); return route.abort();
      });
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      await page.setContent('<!doctype html><html><body style="font:16px sans-serif"><h1 style="font-size:20px">Shared image ownership check</h1><div id="images"></div></body></html>');
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      const result = await page.evaluate(async () => {
        const check = (valid, message) => { if (!valid) throw Error(message); };
        const live = new Set(), revoked = [];
        const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
        URL.createObjectURL = blob => { const uri = create(blob); live.add(uri); return uri; };
        URL.revokeObjectURL = uri => { live.delete(uri); revoked.push(uri); revoke(uri); };
        const canvas = document.createElement('canvas'); canvas.width = 480; canvas.height = 320;
        const pen = canvas.getContext('2d');
        for (const [index, color] of ['#c84944', '#e9c544', '#278562'].entries()) {
          pen.fillStyle = color; pen.fillRect(index * 160, 0, 160, 320);
        }
        const source = URL.createObjectURL(await new Promise(resolve => canvas.toBlob(resolve, 'image/png')));
        const decode = async uri => { const image = new Image(); image.src = uri; await image.decode(); return image; };
        const show = async (uri, title) => {
          const image = await decode(uri); image.alt = title; image.style.width = '100%';
          const heading = document.createElement('h2'); heading.textContent = title; heading.style.fontSize = '16px';
          document.getElementById('images').append(heading, image);
          return image;
        };
        const convert = async () => (await window.convertImage(source, [{ resize: { width: 240 } }], { format: 'jpeg' })).uri;
        const shared = await convert(), owner = window.createImageLease();
        owner.adopt([shared], [source]); const reader = owner.retain([shared]); owner.release();
        check(live.has(shared) && !revoked.includes(shared), 'The active reader lost its image');
        await Promise.resolve();
        const image = await show(shared, 'Still readable after original owner leaves');
        check(image.naturalWidth === 240 && image.naturalHeight === 160, 'Shared output dimensions changed');
        const pixels = document.createElement('canvas'); pixels.width = 240; pixels.height = 160;
        const painter = pixels.getContext('2d'); painter.drawImage(image, 0, 0);
        check(painter.getImageData(5, 5, 1, 1).data[0] > 150, 'Shared image pixels are blank');
        const retained = await convert(), local = window.createImageLease();
        local.adopt([retained], [source]); const localReader = local.retain();
        local.preserve(retained); local.release(); localReader.release();
        check(live.has(retained) && !revoked.includes(retained), 'Possibly committed image was deleted');
        await show(retained, 'Possibly committed local history remains readable');
        const cancelled = await convert(), closed = window.createImageLease(); closed.release();
        check(closed.adopt([cancelled], [source]) === false && !live.has(cancelled), 'Late handoff leaked an unused image');
        const originalOwner = window.createImageLease(); originalOwner.adopt([source], [source]); originalOwner.release();
        await show(source, 'Original remains intact');
        window.__leaseFixture = { source, shared, retained, reader, live, revoked };
        return { sharedReadable: true, preservedReadable: true, originalReadable: true, lateHandoffReleased: true, pixelCheck: 'PASS' };
      });
      await page.screenshot({ path: path.join(output, `${engine}-retained-images.png`), fullPage: true });
      const final = await page.evaluate(async () => {
        const { source, shared, retained, reader, live, revoked } = window.__leaseFixture;
        reader.release(); reader.release();
        const lastReaderReleased = !live.has(shared) && revoked.filter(uri => uri === shared).length === 1;
        let releasedCannotDecode = false;
        try { const image = new Image(); image.src = shared; await image.decode(); } catch { releasedCannotDecode = true; }
        const onlyOriginalAndHistoryRemain = live.size === 2 && live.has(source) && live.has(retained);
        URL.revokeObjectURL(source); URL.revokeObjectURL(retained);
        return { lastReaderReleased, releasedCannotDecode, onlyOriginalAndHistoryRemain, finalLive: live.size };
      });
      assert.equal(final.lastReaderReleased, true); assert.equal(final.releasedCannotDecode, true);
      assert.equal(final.onlyOriginalAndHistoryRemain, true); assert.equal(final.finalLive, 0);
      assert.deepEqual(errors, []); assert.deepEqual(requests, []);
      results.push({ engine, ...result, ...final, pageErrors: errors, externalRequests: requests });
    } catch (error) {
      throw new Error(JSON.stringify({ engine, requests, errors, detail: error.message }));
    } finally { await browser.close(); }
  }
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ results }, null, 2));
  console.log(JSON.stringify({ status: 'PASS', results, output }, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
