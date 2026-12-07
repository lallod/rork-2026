const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..'), app = path.join(root, 'rork-2026-main/expo');
const expoRequire = createRequire(path.join(app, 'package.json'));
const esbuild = require('esbuild');
const { chromium, webkit } = expoRequire('playwright');

async function main() {
  const output = path.join(root, '.tmp/image-render-resources');
  fs.mkdirSync(output, { recursive: true });
  const bundle = await esbuild.build({
    stdin: { contents: `import {manipulateImageAsync} from '@/lib/media/manipulateImage';
      import {releaseSanitizedImage} from '@/lib/media/releaseSanitizedImage';
      window.convertImage=manipulateImageAsync;window.releaseImage=releaseSanitizedImage;`, resolveDir: app, loader: 'ts' },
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
      await page.setContent('<!doctype html><html><body style="font:16px sans-serif"><h1 style="font-size:20px">Image resource check</h1><div id="images"></div></body></html>');
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      const result = await page.evaluate(async () => {
        const check = (valid, message) => { if (!valid) throw Error(message); };
        const live = new Set(), created = [], revoked = [];
        const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
        URL.createObjectURL = blob => { const uri = create(blob); live.add(uri); created.push(uri); return uri; };
        URL.revokeObjectURL = uri => { live.delete(uri); revoked.push(uri); revoke(uri); };
        const sourceCanvas = document.createElement('canvas'); sourceCanvas.width = 1200; sourceCanvas.height = 800;
        const pen = sourceCanvas.getContext('2d');
        pen.fillStyle = '#c84944'; pen.fillRect(0, 0, 400, 800);
        pen.fillStyle = '#e9c544'; pen.fillRect(400, 0, 400, 800);
        pen.fillStyle = '#278562'; pen.fillRect(800, 0, 400, 800);
        const source = URL.createObjectURL(await new Promise(resolve => sourceCanvas.toBlob(resolve, 'image/png')));
        const decode = async uri => { const image = new Image(); image.src = uri;
          try { await image.decode(); } catch (error) { throw Error('Decode failed: ' + uri + ', retained=' + live.has(uri) + ', revoked=' + revoked.includes(uri)); }
          return image; };
        const originals = await decode(source); originals.style.width = '100%'; document.getElementById('images').append(originals);
        const saved = [];
        for (const width of [600, 300, 150]) {
          const before = created.length;
          const result = await window.convertImage(source, [{ resize: { width } }], { compress: 0.78, format: 'jpeg' });
          const image = await decode(result.uri);
          check(image.naturalWidth === width && image.naturalHeight === width * 2 / 3, 'Output dimensions changed');
          check(created.length === before + 2, 'Expected separate render and output blobs');
          check(revoked.includes(created[before]) && live.has(result.uri) && live.has(source), 'Wrong blob lifetime');
          const pixels = document.createElement('canvas'); pixels.width = width; pixels.height = image.naturalHeight;
          const painter = pixels.getContext('2d'); painter.drawImage(image, 0, 0);
          check(painter.getImageData(10, 10, 1, 1).data[0] > 150, 'Rendered image is blank or corrupted');
          image.style.width = '100%'; document.getElementById('images').append(image); saved.push(result.uri);
        }
        const beforeFailure = new Set(live);
        const toBlob = HTMLCanvasElement.prototype.toBlob;
        let calls = 0, failed = false;
        HTMLCanvasElement.prototype.toBlob = function(callback, ...options) {
          if (++calls === 2) { callback(null); return; }
          return toBlob.call(this, callback, ...options);
        };
        try { await window.convertImage(source, [], { format: 'jpeg' }); }
        catch (error) { failed = /Unable to save image/.test(error.message); }
        finally { HTMLCanvasElement.prototype.toBlob = toBlob; }
        check(failed && calls === 2, 'Save failure was not exercised');
        check([...live].every(uri => beforeFailure.has(uri)) && live.size === beforeFailure.size, 'Failed save leaked a render blob');
        for (const uri of [source, ...saved]) await decode(uri);
        window.__renderFixture = { source, saved, live, created, revoked };
        return { conversions: saved.length, saveFailure: 'PASS', retainedImages: live.size, revokedIntermediates: revoked.length };
      });
      await page.screenshot({ path: path.join(output, `${engine}-retained-images.png`), fullPage: true });
      const final = await page.evaluate(async () => {
        const { source, saved, live } = window.__renderFixture;
        for (const uri of saved) window.releaseImage(uri, source);
        const remaining = [...live];
        URL.revokeObjectURL(source);
        return { onlySourceRetained: remaining.length === 1 && remaining[0] === source, finalLive: live.size };
      });
      assert.equal(final.onlySourceRetained, true); assert.equal(final.finalLive, 0);
      assert.equal(result.retainedImages, 4); assert.equal(result.revokedIntermediates, 4);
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
