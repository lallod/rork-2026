const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..'), app = path.join(root, 'rork-2026-main/expo');
const expoRequire = createRequire(path.join(app, 'package.json'));
const esbuild = require('esbuild');
const { chromium, webkit } = expoRequire('playwright');

async function main() {
  const output = path.join(root, '.tmp/form-image-ownership'); fs.mkdirSync(output, { recursive: true });
  const bundle = await esbuild.build({
    stdin: { contents: `import React, {act,useState,useEffect} from 'react';
      import {createRoot} from 'react-dom/client';
      import {usePickedImageDraft} from '@/lib/media/usePickedImageDraft';
      import {createPickedImageLease} from '@/lib/media/pickedImageLease';
      globalThis.IS_REACT_ACT_ENVIRONMENT=true;
      let root;let mounts=0;
      function Form(){
        const [uris,setUris]=useState([]),[scope,setScope]=useState({account:'a'});
        const draft=usePickedImageDraft(uris,scope);
        useEffect(()=>{mounts++;},[]);
        useEffect(()=>{window.fixture={draft,uris,setUris,setScope};});
        return <main><h1>Form image ownership</h1><p>{uris.length} active previews</p>
          {uris.map(uri=><img key={uri} src={uri} alt="Selected test image" style={{width:240,height:160,display:'block',marginBottom:12}}/>)}</main>;
      }
      window.mountForm=async()=>{root=createRoot(document.getElementById('root'));await act(()=>root.render(<React.StrictMode><Form/></React.StrictMode>));return mounts;};
      window.selectImages=async(uris,limit=uris.length)=>{await act(()=>{
        const lease=createPickedImageLease();lease.adopt(uris,[window.original]);
        if(window.fixture.draft.hold(lease,uris))window.fixture.setUris(uris.slice(0,limit));lease.release();
      });};
      window.removeImages=async(uris)=>{await act(()=>window.fixture.setUris(uris));};
      window.changeScope=async()=>{await act(()=>{window.fixture.setScope({account:'b'});window.fixture.setUris([]);});};
      window.unmountForm=async()=>{await act(()=>root.unmount());await Promise.resolve();};
      window.createImageLease=createPickedImageLease;`, resolveDir: app, loader: 'tsx' },
    bundle: true, write: false, platform: 'browser', format: 'iife',
    alias: { '@': app }, nodePaths: [path.join(app, 'node_modules')],
    resolveExtensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.js', '.json'],
    define: { 'process.env.NODE_ENV': '"development"', __DEV__: 'true' },
  });
  const results = [];
  for (const [engine, driver] of Object.entries({ chromium, webkit })) {
    const browser = await driver.launch({ headless: true }), errors = [], requests = [];
    try {
      const context = await browser.newContext({ viewport: { width: 390, height: 700 } });
      await context.route('**/*', route => {
        if (route.request().url().startsWith('blob:')) return route.continue();
        requests.push(route.request().url()); return route.abort();
      });
      const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
      await page.setContent('<!doctype html><html><body style="font:16px sans-serif"><div id="root"></div></body></html>');
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      const result = await page.evaluate(async () => {
        const check = (condition, label) => { if (!condition) throw Error(label); };
        const live = new Set(), revoked = [];
        const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
        URL.createObjectURL = value => { const uri = create(value); live.add(uri); return uri; };
        URL.revokeObjectURL = uri => { revoked.push(uri); live.delete(uri); revoke(uri); };
        const canvas = document.createElement('canvas'); canvas.width = 240; canvas.height = 160;
        const pen = canvas.getContext('2d');
        for (const [index, color] of ['#c84944', '#e9c544', '#278562'].entries()) { pen.fillStyle = color; pen.fillRect(index * 80, 0, 80, 160); }
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        const make = () => URL.createObjectURL(blob);
        window.original = make();
        const decode = async uri => { const img = new Image(); img.src = uri; await img.decode(); return img; };
        const mounts = await window.mountForm(); check(mounts === 2, 'StrictMode effect replay was not exercised');
        const first = make(); await window.selectImages([first]); await decode(first);
        const reader = window.fixture.draft.retain([first]);
        const second = make(); await window.selectImages([second]); await decode(first); await decode(second);
        check(live.has(first), 'Replacing preview deleted an active upload source');
        reader.release(); check(!live.has(first), 'Last replaced-image reader did not release');
        await window.removeImages([]); check(!live.has(second), 'Removing a preview did not release');
        const group = [make(), make(), make()]; await window.selectImages(group, 2);
        check(!live.has(group[2]), 'Over-limit picker result remained');
        await window.removeImages([group[1]]); check(!live.has(group[0]), 'Removed group image remained');
        const oldDraft = window.fixture.draft, uploading = oldDraft.retain([group[1]]);
        await window.changeScope(); check(live.has(group[1]), 'Account replacement interrupted upload reading');
        const late = make(), lateLease = window.createImageLease(); lateLease.adopt([late], [window.original]);
        check(oldDraft.hold(lateLease, [late]) === false, 'Inactive form accepted a late result'); lateLease.release();
        check(!live.has(late) && window.fixture.uris.length === 0, 'Late handoff affected the replacement account');
        uploading.release(); check(!live.has(group[1]), 'Last departed-account reader did not release');
        const durable = make(), unused = make(); await window.selectImages([durable, unused]);
        const writer = window.fixture.draft.retain([durable, unused]);
        await window.changeScope();
        writer.preserve([durable]); writer.release(); writer.release();
        await decode(durable);
        check(live.has(durable) && !live.has(unused), 'Durable handoff did not preserve exactly the saved reference');
        window.durable = durable;
        const retained = make(); await window.selectImages([retained]);
        const image = await decode(retained), pixels = document.createElement('canvas'); pixels.width = 240; pixels.height = 160;
        const painter = pixels.getContext('2d'); painter.drawImage(image, 0, 0);
        check(painter.getImageData(5, 5, 1, 1).data[0] > 150, 'Preview pixels are blank');
        await decode(window.original);
        window.finalReader = window.fixture.draft.retain([retained]);
        window.resultFixture = { retained, live, revoked, decode };
        return { strictModeMounts: mounts, replaceAndRemove: 'PASS', selectionLimit: 'PASS', accountChange: 'PASS', lateHandoff: 'PASS', durableHandoffAfterDeparture: 'PASS', previewPixels: 'PASS' };
      });
      await page.screenshot({ path: path.join(output, `${engine}-active-preview.png`), fullPage: true });
      const final = await page.evaluate(async () => {
        const { retained, live, revoked, decode } = window.resultFixture;
        await window.unmountForm(); await decode(retained);
        const readerSurvivedUnmount = live.has(retained);
        window.finalReader.release(); window.finalReader.release();
        const releasedOnce = !live.has(retained) && revoked.filter(uri => uri === retained).length === 1;
        const originalIntact = live.size === 2 && live.has(window.original) && live.has(window.durable);
        await decode(window.original); await decode(window.durable);
        URL.revokeObjectURL(window.durable);
        URL.revokeObjectURL(window.original);
        return { readerSurvivedUnmount, releasedOnce, originalIntact, finalLive: live.size };
      });
      assert.equal(final.readerSurvivedUnmount, true); assert.equal(final.releasedOnce, true);
      assert.equal(final.originalIntact, true); assert.equal(final.finalLive, 0);
      assert.deepEqual(errors, []); assert.deepEqual(requests, []);
      results.push({ engine, ...result, ...final, pageErrors: errors, externalRequests: requests });
    } catch (error) {
      throw Error(JSON.stringify({ engine, errors, requests, detail: error.message }));
    } finally { await browser.close(); }
  }
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ results }, null, 2));
  console.log(JSON.stringify({ status: 'PASS', results, output }, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
