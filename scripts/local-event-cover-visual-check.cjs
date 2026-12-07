const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { main } = require('./local-event-publication-visual-check.cjs');

main({
  output: 'local-event-cover',
  realModules: ['@/lib/media/uploadMedia'],
  mocks: {
    '@/lib/api/client': `export const requestJson=()=>{throw Error('Unexpected API request');};`,
    'expo-image': `import React from 'react';export const Image=({source})=><img alt="" data-testid="cover-preview-image" src={source.uri} style={{width:'100%',height:'100%',objectFit:'cover'}}/>;`,
  },
  entry: `import React from 'react';import {createRoot} from 'react-dom/client';import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
    import CreateEvent from '@/app/create-event';import {themes} from '@/constants/colors';import {prepareLocalEventCover} from '@/lib/events/localEventCover';
    const root=createRoot(document.getElementById('root'));let revision=0;
    window.__prepareCover=prepareLocalEventCover;
    window.__render=(config,reset=true)=>{window.__state=config;if(reset){window.__raw=null;window.__writes=[];window.__alerts=[];window.__navigations=[];window.__ids=0;}
      window.__failure=config.failure;window.__failRead=false;document.documentElement.dir=config.language==='ckb'?'rtl':'ltr';document.documentElement.lang=config.language;document.body.style.background=themes[config.theme].background;
      root.render(<React.StrictMode><QueryClientProvider client={new QueryClient()}><CreateEvent key={++revision}/></QueryClientProvider></React.StrictMode>);};`,
  async run({ page, output, errors, requests }) {
    const results = [];
    async function fill(config, uri) {
      await page.evaluate(config => window.__render(config), config);
      await page.getByTestId('create-event-title').fill('Community gathering');
      await page.getByTestId('create-event-description').fill('A cover that survives a temporary browser URL.');
      await page.getByTestId('create-event-city').fill('Erbil');
      await page.getByTestId('create-event-date').fill('2099-12-12');
      await page.getByTestId('create-event-time').fill('18:00');
      await page.getByTestId('create-event-cover').fill(uri);
    }
    async function blobUrl() {
      return page.evaluate(async () => {
        const canvas = document.createElement('canvas'); canvas.width = 160; canvas.height = 90;
        const ctx = canvas.getContext('2d'); ctx.fillStyle = '#e03040'; ctx.fillRect(0, 0, 80, 90); ctx.fillStyle = '#20b090'; ctx.fillRect(80, 0, 80, 90);
        return URL.createObjectURL(await new Promise(resolve => canvas.toBlob(resolve, 'image/png')));
      });
    }
    async function verifyPixels(uri) {
      const actual = await page.evaluate(async uri => {
        const image = new Image(); image.src = uri; await image.decode();
        const canvas = document.createElement('canvas'); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
        const ctx = canvas.getContext('2d'); ctx.drawImage(image, 0, 0);
        return { width: canvas.width, height: canvas.height, left: [...ctx.getImageData(20, 40, 1, 1).data], right: [...ctx.getImageData(140, 40, 1, 1).data] };
      }, uri);
      assert.equal(actual.width, 160); assert.equal(actual.height, 90);
      assert.ok(actual.left[0] > 200 && actual.left[1] < 80); assert.ok(actual.right[1] > 140 && actual.right[0] < 65);
    }
    for (const language of ['en', 'ckb']) {
      const config = { language, theme: language === 'en' ? 'kurdlove' : 'midnight', failure: 'after' };
      await page.setViewportSize({ width: language === 'en' ? 390 : 320, height: 844 });
      const uri = await blobUrl(); await fill(config, uri); await verifyPixels(uri);
      const clear = page.getByTestId('create-event-cover-clear');
      await clear.scrollIntoViewIfNeeded(); const clearBox = await clear.boundingBox(); assert.ok(clearBox.width >= 48 && clearBox.height >= 48);
      assert.ok(clearBox.x >= 0 && clearBox.x + clearBox.width <= page.viewportSize().width, JSON.stringify(clearBox));
      await clear.click(); await clear.waitFor({ state: 'detached' }); assert.equal(await page.getByTestId('cover-preview-image').count(), 0);
      await page.getByTestId('create-event-cover').fill(uri); await clear.waitFor();
      await page.getByTestId('create-event-submit').click(); await page.getByTestId('create-event-pending').waitFor();
      await page.waitForFunction(() => window.__alerts.length > 0);
      assert.equal(await clear.getAttribute('aria-disabled'), 'true');
      const saved = await page.evaluate(() => JSON.parse(window.__raw)[0]); assert.match(saved.cover, /^data:image\/jpeg;base64,/);
      assert.equal(await page.getByTestId('create-event-cover').inputValue(), '');
      assert.equal(await page.getByTestId('cover-preview-image').getAttribute('src'), saved.cover);
      const placeholder = await page.getByTestId('create-event-cover').getAttribute('placeholder');
      if (language === 'ckb') assert.doesNotMatch(placeholder, /[A-Za-z]/); else assert.equal(placeholder, 'Selected photo');
      await page.getByTestId('create-event-cover').scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(output, language + '-selected-photo-field.png') });
      await page.evaluate(uri => URL.revokeObjectURL(uri), uri); await verifyPixels(saved.cover);
      await page.getByTestId('cover-preview-image').scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(output, language + '-retained-cover.png') });
      await page.getByTestId('create-event-submit').click(); await page.waitForFunction(() => window.__navigations.length === 1);
      assert.equal(await page.evaluate(() => window.__writes.length), 1);
      assert.equal(await page.evaluate(() => window.__navigations[0].params.eventId), saved.id);
      await page.evaluate(config => window.__render(config, false), config); await page.getByTestId('create-event-title').waitFor();
      assert.equal(await page.evaluate(() => JSON.parse(window.__raw)[0].cover), saved.cover); await verifyPixels(saved.cover);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      results.push({ caseId: language + '-real-decoder-pixels-after-url-revocation-and-remount', status: 'PASS' });
    }
    // Probe an expired object URL without mounting a deliberately broken preview image.
    const expired = await blobUrl(); await page.evaluate(uri => URL.revokeObjectURL(uri), expired);
    const error = await page.evaluate(async uri => { try { await window.__prepareCover(uri); return null; } catch (error) { return error.message; } }, expired);
    assert.equal(error, 'Could not save cover');
    results.push({ caseId: 'expired-object-url-rejected-by-real-decoder', status: 'PASS' });
    const malformed = await page.evaluate(() => URL.createObjectURL(new Blob(['not an image'], { type: 'image/png' })));
    const malformedError = await page.evaluate(async uri => { try { await window.__prepareCover(uri); return null; } catch (error) { return error.message; } finally { URL.revokeObjectURL(uri); } }, malformed);
    assert.equal(malformedError, 'Could not save cover');
    results.push({ caseId: 'fake-image-bytes-rejected', status: 'PASS' });
    assert.deepEqual(errors, []); assert.deepEqual(requests, []);
    const summary = { status: 'PASS', scope: 'Real React screen, web image sanitizer, Expo web decoder, FileReader, object URLs and canvas pixels; isolated auth/storage/navigation. Not physical-device or real-account acceptance.', results, errors, requests };
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(summary, null, 2)); console.log(JSON.stringify(summary, null, 2));
  },
}).catch(error => { console.error(error); process.exitCode = 1; });
