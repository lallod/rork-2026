const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { main } = require('./local-event-publication-visual-check.cjs');

main({
  output: 'local-event-recovery',
  realModules: ['@/components/LocalEventRecoveryGate', '@/lib/events/localEventRecovery'],
  mocks: {
    'expo-router': `export const Stack={Screen:()=>null};export const router={replace:value=>window.__navigations.push(value),push:value=>window.__navigations.push(value)};`,
    'expo-crypto': `export const randomUUID=()=>String(++window.__ids);export const CryptoDigestAlgorithm={SHA256:'sha256'};
      export const digestStringAsync=async(_,value)=>encodeURIComponent(value);export const AESEncryptionKey={};export const AESSealedData={};export const aesDecryptAsync=()=>{throw Error('Unexpected native crypto')};export const aesEncryptAsync=aesDecryptAsync;`,
    'expo-secure-store': `export const AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY='device-only';export const isAvailableAsync=async()=>false;export const getItemAsync=()=>{throw Error('Unexpected native storage')};export const setItemAsync=getItemAsync;export const deleteItemAsync=getItemAsync;`,
    '@/lib/ui/alerts': `export const showAppAlert=(...args)=>window.__alerts.push(args);export const confirmAppAction=(...args)=>window.__confirmations.push(args);`,
    '@/lib/routing/navigation': `export const goBackOrReplace=(...args)=>window.__back.push(args);`,
    '@react-native-async-storage/async-storage': `export default {
      getItem:async key=>{if(key.startsWith('kurdlove.event-recovery.')&&window.__recoveryReadError)throw Error('private storage error');
        if(key.startsWith('kurdlove.event-recovery.')&&window.__holdRead)await new Promise(resolve=>{window.__resolveRead=resolve});
        if(key==='kurdlove_local_events'&&window.__failRead){window.__failRead=false;throw Error('read unavailable');}return window.__disk[key]??null;},
      setItem:async(key,value)=>{if(key.startsWith('kurdlove.event-recovery.')&&window.__holdCleanup&&JSON.parse(value).removed)await new Promise(resolve=>{window.__resolveCleanup=resolve});
        window.__writes.push({key,value});if(key==='kurdlove_local_events'&&window.__failure==='before')throw Error('disk full');window.__disk[key]=value;
        if(key==='kurdlove_local_events'&&window.__failure==='after'){window.__failRead=true;throw Error('lost acknowledgement');}}
    };`,
  },
  entry: `import React from 'react';import {createRoot} from 'react-dom/client';import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
    import CreateEvent from '@/app/create-event';import {themes} from '@/constants/colors';
    const root=createRoot(document.getElementById('root'));let revision=0;
    window.__leave=()=>root.render(null);window.__back=[];
    window.__render=(config,reset=true)=>{window.__state=config;if(reset){window.__disk={};window.__writes=[];window.__ids=0;window.__alerts=[];window.__navigations=[];window.__confirmations=[];window.__back=[];}
      window.__failure=config.failure;window.__failRead=false;document.documentElement.dir=config.language==='ckb'?'rtl':'ltr';document.documentElement.lang=config.language;document.body.style.background=themes[config.theme].background;
      root.render(<React.StrictMode><QueryClientProvider client={new QueryClient()}><CreateEvent key={++revision}/></QueryClientProvider></React.StrictMode>);};`,
  async run({ page, output, errors, requests }) {
    const results = [];
    const submit = page.getByTestId('create-event-submit');
    const resume = page.getByTestId('event-recovery-resume');
    const discard = page.getByTestId('event-recovery-discard');
    const eventWrites = () => page.evaluate(() => window.__writes.filter(row => row.key === 'kurdlove_local_events').length);
    async function prepare(config) {
      await page.evaluate(config => window.__render(config), config);
      await page.getByTestId('create-event-title').fill('Community gathering');
      await page.getByTestId('create-event-description').fill('A submitted draft retained after restart.');
      await page.getByTestId('create-event-city').fill('Erbil');
      await page.getByTestId('create-event-date').fill('2099-12-12');
      await page.getByTestId('create-event-time').fill('18:00');
      await submit.click(); await page.getByTestId('create-event-pending').waitFor();
      await page.waitForFunction(() => window.__alerts.length > 0);
      assert.equal(await eventWrites(), 1);
      await page.evaluate(config => window.__render(config, false), config);
      await resume.waitFor(); assert.equal(await eventWrites(), 1);
    }
    async function recovered() {
      await resume.click(); await page.getByTestId('create-event-pending').waitFor();
      for (const field of ['title', 'description', 'city', 'date', 'time', 'capacity', 'cover']) assert.equal(await page.getByTestId('create-event-' + field).isDisabled(), true);
      assert.equal(await page.getByTestId('create-event-description').inputValue(), 'A submitted draft retained after restart.');
    }
    for (const width of [320, 390]) for (const language of ['en', 'ckb']) for (const theme of ['kurdlove', 'midnight']) {
      const caseId = `${language}-${theme}-${width}`, config = { language, theme, failure: 'after' };
      await page.setViewportSize({ width, height: 844 }); await prepare(config);
      for (const button of [resume, discard]) {
        const box = await button.boundingBox(); assert.ok(box.height >= 48 && box.x >= 0 && box.x + box.width <= width);
        if (language === 'ckb') assert.doesNotMatch(await button.textContent(), /[A-Za-z]/);
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await page.evaluate(() => document.fonts.ready); await page.screenshot({ path: path.join(output, caseId + '-choice.png') });
      if (caseId === 'ckb-midnight-320') {
        await page.setViewportSize({ width, height: 320 }); await discard.scrollIntoViewIfNeeded();
        const box = await discard.boundingBox(); assert.ok(box.y >= 0 && box.y + box.height <= 320 && box.height >= 48);
        await page.screenshot({ path: path.join(output, caseId + '-short-screen.png') });
        results.push({ caseId: 'short-screen-actions-scroll-into-view', status: 'PASS' });
        await page.setViewportSize({ width, height: 844 });
      }
      const originalId = await page.evaluate(() => JSON.parse(window.__disk.kurdlove_local_events)[0].id);
      await recovered(); await submit.click(); await page.waitForFunction(() => window.__navigations.length === 1);
      assert.equal(await eventWrites(), 1); assert.equal(await page.evaluate(() => window.__navigations[0].params.eventId), originalId);
      assert.ok(await page.evaluate(() => Object.entries(window.__disk).some(([key,value]) => key.startsWith('kurdlove.event-recovery.') && JSON.parse(value).removed === true)));
      results.push({ caseId, status: 'PASS' });
    }
    const config = { language: 'en', theme: 'kurdlove', failure: 'before' };
    await prepare(config); const attemptedId = await page.evaluate(() => JSON.parse(window.__writes.find(row => row.key === 'kurdlove_local_events').value)[0].id);
    await recovered(); await submit.click(); await page.waitForFunction(() => !document.querySelector('[data-testid="create-event-title"]').disabled);
    assert.equal(await eventWrites(), 1); await page.getByTestId('create-event-description').fill('Reviewed draft');
    await page.evaluate(() => { window.__failure = null; }); await submit.click(); await page.waitForFunction(() => window.__navigations.length === 1);
    assert.equal(await page.evaluate(() => JSON.parse(window.__disk.kurdlove_local_events)[0].id), attemptedId);
    assert.equal(await page.evaluate(() => JSON.parse(window.__disk.kurdlove_local_events).length), 1);
    results.push({ caseId: 'absent-after-restart-explicit-resubmit-same-id', status: 'PASS' });

    await prepare({ ...config, failure: 'after' }); await discard.click(); assert.equal(await discard.count(), 1);
    const before = await page.evaluate(() => JSON.stringify(window.__disk));
    await page.evaluate(() => window.__confirmations.pop());
    assert.equal(await page.evaluate(() => JSON.stringify(window.__disk)), before);
    await discard.click();
    await page.evaluate(() => window.__confirmations.pop()[3]()); await page.getByTestId('create-event-title').waitFor();
    assert.equal(await page.getByTestId('create-event-title').inputValue(), '');
    assert.equal(await page.evaluate(() => JSON.parse(window.__disk.kurdlove_local_events).length), 1);
    results.push({ caseId: 'discard-confirmation-preserves-created-event', status: 'PASS' });

    await prepare({ ...config, failure: 'after' }); await discard.click(); await recovered();
    const pendingDisk = await page.evaluate(() => JSON.stringify(window.__disk));
    await page.evaluate(() => window.__confirmations.pop()[3]());
    assert.equal(await page.evaluate(() => JSON.stringify(window.__disk)), pendingDisk);
    results.push({ caseId: 'stale-discard-confirmation-after-resume-ignored', status: 'PASS' });

    await prepare({ ...config, failure: 'after' }); await page.evaluate(() => { window.__holdCleanup = true; });
    await discard.click(); await page.evaluate(() => window.__confirmations.pop()[3]());
    await page.waitForFunction(() => Boolean(window.__resolveCleanup));
    await page.waitForFunction(() => document.querySelector('[data-testid="event-recovery-discard"]').getAttribute('aria-disabled') === 'true');
    for (const id of ['back', 'resume', 'discard']) assert.equal(await page.getByTestId('event-recovery-' + id).getAttribute('aria-disabled'), 'true');
    await page.evaluate(() => { window.__holdCleanup = false; window.__resolveCleanup(); }); await page.getByTestId('create-event-title').waitFor();
    results.push({ caseId: 'pending-cleanup-exposes-disabled-controls', status: 'PASS' });

    await page.evaluate(config => { window.__holdRead=true;window.__render(config); }, config);
    await page.waitForFunction(() => Boolean(window.__resolveRead));
    await page.getByTestId('event-recovery-back').click(); assert.equal(await page.evaluate(() => window.__back.length), 1);
    await page.evaluate(() => window.__leave()); await page.getByTestId('event-recovery-gate').waitFor({ state: 'detached' });
    await page.evaluate(() => { window.__holdRead=false;window.__resolveRead(); });
    assert.equal(await page.getByTestId('create-event-title').count(), 0);
    results.push({ caseId: 'back-during-loading-and-late-read-after-leaving', status: 'PASS' });

    await prepare(config);
    await page.evaluate(config => { const key=Object.keys(window.__disk).find(key=>key.startsWith('kurdlove.event-recovery.'));window.__disk[key]='{broken';window.__render(config,false); }, config);
    await page.getByText('Saved event draft needs attention', { exact: true }).waitFor(); await resume.click();
    await page.getByText('Saved event draft needs attention', { exact: true }).waitFor();
    assert.equal(await page.getByTestId('create-event-title').count(), 0);
    assert.equal(await page.evaluate(() => Object.values(window.__disk).includes('{broken')), true);
    results.push({ caseId: 'corrupt-recovery-never-opens-empty-form-or-replaces-bytes', status: 'PASS' });
    const help = page.getByTestId('event-recovery-help');
    const corruptDisk = await page.evaluate(() => JSON.stringify(window.__disk));
    for (const width of [320, 390]) for (const language of ['en', 'ckb']) for (const theme of ['kurdlove', 'midnight']) {
      await page.evaluate(() => window.__leave());
      await page.getByTestId('event-recovery-gate').waitFor({ state: 'detached' });
      await page.setViewportSize({ width, height: 640 });
      await page.evaluate(config => window.__render(config, false), { ...config, language, theme });
      await help.waitFor();
      assert.equal(await discard.count(), 0); assert.equal(await page.getByTestId('create-event-title').count(), 0);
      for (const button of [resume, help]) {
        await button.scrollIntoViewIfNeeded(); const box = await button.boundingBox();
        assert.ok(box.height >= 48 && box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= 640);
      }
      const copy = await page.getByTestId('event-recovery-gate').textContent();
      assert.doesNotMatch(copy, /private storage error|fixture-owner|project\.test|\{broken/);
      if (language === 'ckb') assert.doesNotMatch(copy, /[A-Za-z]/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await page.screenshot({ path: path.join(output, `${language}-${theme}-${width}-help.png`) });
      await help.click();
      assert.deepEqual(await page.evaluate(() => window.__navigations.at(-1)), { pathname: '/settings-detail', params: { section: 'help' } });
      assert.equal(await page.evaluate(() => JSON.stringify(window.__disk)), corruptDisk);
      results.push({ caseId: `${language}-${theme}-${width}-help`, status: 'PASS' });
    }
    await page.evaluate(config => { window.__recoveryReadError = true; window.__render(config, false); }, config);
    await page.getByText('Could not restore event draft', { exact: true }).waitFor(); assert.equal(await help.count(), 0);
    await page.evaluate(() => { window.__recoveryReadError = false; }); await resume.click(); await help.waitFor();
    assert.equal(await page.evaluate(() => JSON.stringify(window.__disk)), corruptDisk);
    results.push({ caseId: 'temporary-storage-failure-distinct-from-malformed-record', status: 'PASS' });
    assert.deepEqual(errors, []); assert.deepEqual(requests, []);
    const summary = { status: 'PASS', scope: 'Real screen, recovery gate, web journal and event store; isolated providers and storage; simulated process remount, not native device acceptance', results, errors, requests };
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(summary, null, 2)); console.log(JSON.stringify(summary, null, 2));
  },
}).catch(error => { console.error(error); process.exitCode = 1; });
