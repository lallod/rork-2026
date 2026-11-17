const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..'), app = path.join(root, 'rork-2026-main/expo');
const expoRequire = createRequire(path.join(app, 'package.json'));
const esbuild = require('esbuild');
const { chromium, webkit } = expoRequire('playwright');

async function main() {
  const output = path.join(root, '.tmp/event-final-draft'); fs.mkdirSync(output, { recursive: true });
  const bundle = await esbuild.build({
    stdin: { contents: `import React,{act,useEffect,useState} from 'react';
      import {createRoot} from 'react-dom/client';
      import Preview from '@/components/LocalEventCoverPreview';
      import {useLocalEventCoverDraft} from '@/lib/events/useLocalEventCoverDraft';
      globalThis.IS_REACT_ACT_ENVIRONMENT=true;
      window.claims=[];window.pending=[];window.callbacks=new Map();window.deferAcquire=false;window.failAcquire=false;
      window.newClaim=uri=>{const claim={uri,releases:0};window.claims.push(claim);return {uri,release:async()=>{claim.releases++;}};};
      let root,mounts=0;
      function Form(){
        const [uri,setUri]=useState(''),[scope,setScope]=useState({id:'a'});
        const draft=useLocalEventCoverDraft(uri,scope);
        useEffect(()=>{mounts++;},[]);
        useEffect(()=>{window.form={draft,uri,setUri,setScope};});
        return <main><h1>Event cover preview</h1>{uri?<Preview uri={uri} style={{width:300,height:180}} transition={120} blurRadius={2}/>:null}</main>;
      }
      window.mount=async()=>{root=createRoot(document.getElementById('root'));await act(()=>root.render(<React.StrictMode><Form/></React.StrictMode>));return mounts;};
      window.select=async uri=>{await act(()=>{window.form.draft.hold(window.newClaim(uri));window.form.setUri(uri);});};
      window.remove=async()=>{await act(()=>window.form.setUri(''));};
      window.showRemote=async uri=>{await act(()=>window.form.setUri(uri));};
      window.changeScope=async()=>{await act(()=>{window.form.setScope({id:'b'});window.form.setUri('');});};
      window.unmount=async()=>{await act(()=>root.unmount());};`, resolveDir: app, loader: 'tsx' },
    bundle: true, write: false, platform: 'browser', format: 'iife', alias: { '@': app },
    nodePaths: [path.join(app, 'node_modules')], define: { 'process.env.NODE_ENV': '"development"', __DEV__: 'true' },
    plugins: [{ name: 'native-preview-boundary', setup(build) {
      build.onResolve({ filter: /^(react-native|expo-image)$/ }, args => ({ path: args.path, namespace: 'fixture' }));
      build.onResolve({ filter: /localEventCoverOwnership$/ }, () => ({ path: 'ownership', namespace: 'fixture' }));
      build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ loader: 'jsx', resolveDir: app, contents:
        args.path === 'ownership' ? `export const isManagedLocalEventCover=uri=>uri.startsWith('file:///owned/');
          export const acquireLocalEventCover=uri=>{
            if(window.failAcquire)return Promise.reject(Error('storage unavailable'));
            const claim=window.newClaim(uri);
            return window.deferAcquire?new Promise(resolve=>window.pending.push(()=>resolve(claim))):Promise.resolve(claim);
          };` : args.path === 'react-native' ? `import React from 'react';export const View=({style})=><div data-placeholder="true" style={style}/>;`
          : `import React,{useLayoutEffect} from 'react';
            export function Image({source,style,onLoad,onError,contentFit,transition,blurRadius}){
              useLayoutEffect(()=>{window.callbacks.set(source.uri,{onLoad,onError});},[source.uri,onLoad,onError]);
              return <img alt="Selected cover" data-uri={source.uri} data-fit={contentFit} data-transition={transition} data-blur={blurRadius} src={window.previewImage} style={style}/>;
            }`
      }));
    } }],
  });
  const results = [];
  for (const [engine, driver] of Object.entries({ chromium, webkit })) {
    const browser = await driver.launch({ headless: true });
    const errors = [], requests = [];
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 700 } });
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/*', route => { requests.push(route.request().url()); return route.abort(); });
      await page.setContent('<!doctype html><html><body style="font:16px sans-serif"><div id="root"></div></body></html>');
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      const result = await page.evaluate(async () => {
        const check = (value, name) => { if (!value) throw Error(name); };
        const active = uri => window.claims.filter(claim => claim.uri === uri && !claim.releases).length;
        const flush = async () => { await Promise.resolve(); await new Promise(resolve => setTimeout(resolve, 0)); };
        const canvas = document.createElement('canvas'); canvas.width=300;canvas.height=180;
        const pen=canvas.getContext('2d');for(const [i,color] of ['#c84944','#e9c544','#278562'].entries()){pen.fillStyle=color;pen.fillRect(i*100,0,100,180);}
        window.previewImage=canvas.toDataURL('image/png');
        const strictModeMounts=await window.mount();check(strictModeMounts===2,'StrictMode replay missing');
        const first='file:///owned/first.jpg';await window.select(first);await flush();
        check(active(first)===2,'Draft and displayed reader must each hold one claim after replay');
        const firstImage=document.querySelector('img'),bounds=firstImage.getBoundingClientRect();
        check(bounds.width===300 && bounds.height===180 && firstImage.dataset.fit==='cover'
          && firstImage.dataset.transition==='120' && firstImage.dataset.blur==='2','Preview changed existing image presentation props');
        window.callbacks.get(first).onLoad();await window.remove();await flush();
        check(active(first)===0,'Completed preview not released after removal');

        const pending='file:///owned/pending.jpg';await window.select(pending);await flush();
        const callback=window.callbacks.get(pending);await window.remove();await flush();
        check(active(pending)===1,'Unfinished reader was released or draft was retained');
        callback.onError();await flush();check(active(pending)===0,'Late native completion did not release');

        const a='file:///owned/a.jpg',b='file:///owned/b.jpg';await window.select(a);await flush();
        const aCallback=window.callbacks.get(a),aImage=document.querySelector('img');await window.select(b);await flush();
        check(aImage!==document.querySelector('img'),'Replacement reused the previous native image instance');
        check(active(a)===1 && active(b)===2,'Replacement lost a reader or retained obsolete draft');
        aCallback.onLoad();await flush();check(active(a)===0 && active(b)===2,'Late old callback changed replacement');
        window.callbacks.get(b).onLoad();await window.changeScope();await flush();check(active(b)===0,'Scope change did not close preview/draft');

        const delayed='file:///owned/delayed.jpg';window.deferAcquire=true;await window.select(delayed);await window.remove();
        for(const resolve of window.pending.splice(0))resolve();await flush();window.deferAcquire=false;
        check(active(delayed)===0,'Late acquire retained a never-displayed reader');
        check(!window.callbacks.has(delayed),'Image displayed before its reader was acquired');

        const blocked='file:///owned/blocked.jpg';window.failAcquire=true;await window.select(blocked);await flush();
        check(document.querySelector('[data-placeholder]') && !document.querySelector('img'),'Failed acquisition displayed an unprotected image');
        await window.remove();await flush();window.failAcquire=false;check(active(blocked)===0,'Failed acquisition retained draft');

        const remote='https://example.invalid/cover.jpg';const before=window.claims.length;
        await window.showRemote(remote);await flush();
        check(document.querySelector('img')?.dataset.uri===remote && window.claims.length===before,'Remote image acquired a file claim');
        await window.remove();
        const final='file:///owned/final.jpg';await window.select(final);await flush();
        const image=document.querySelector('img');await image.decode();pen.drawImage(image,0,0);
        check(pen.getImageData(5,5,1,1).data[0]>150,'Preview bitmap was blank');
        window.callbacks.get(final).onLoad();window.finalUri=final;
        check(window.claims.every(claim=>claim.releases<=1),'A reader or draft was released twice');
        return {strictModeMounts, replacement:'PASS', lateCompletion:'PASS', accountChange:'PASS', lateAcquire:'PASS', failedAcquire:'PASS', remoteImage:'PASS', previewPixels:'PASS', presentationProps:'PASS'};
      });
      await page.screenshot({ path: path.join(output, `${engine}-preview.png`), fullPage: true });
      const final = await page.evaluate(async () => {
        await window.unmount();await new Promise(resolve=>setTimeout(resolve,0));
        return { outstanding: window.claims.filter(claim=>!claim.releases).length, duplicateReleases: window.claims.filter(claim=>claim.releases>1).length };
      });
      assert.deepEqual(final,{outstanding:0,duplicateReleases:0});assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
      results.push({engine,...result,...final,pageErrors:errors,externalRequests:requests});
    } finally { await browser.close(); }
  }
  fs.writeFileSync(path.join(output,'results.json'),JSON.stringify({results},null,2));
  console.log(JSON.stringify({status:'PASS',boundary:'Actual React component/hook; simulated native file lease and decoder callbacks',results,output},null,2));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
