const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { main } = require('./local-event-publication-visual-check.cjs');
const { hash } = require('./lib/language-sql-sources.cjs');
const before = process.argv.includes('--before');
assert.ok(process.argv.slice(2).every(arg => arg === '--before'));
const capture = require('../docs/verification/c02-database-display-2026-10-09/inputs/profileChoices.json');
const option = capture.options.find(row => row.group_slug === 'looking_for' && row.value === 'open');
assert.equal(option.label, 'Open to possibilities');
const months = require('../rork-2026-main/expo/lib/i18n/format-data/ckb-date.json').data.month.short;
const englishMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const name = `profile-locale-${before ? 'before' : 'after'}-20261012`;
assert.ok(!fs.existsSync(path.resolve('.tmp', name, 'results.json')), 'Preserve existing evidence');

main({ output: name,
  mocks: {
    './appLanguagePacks': 'export const appLanguagePacks={lookup:()=>undefined};',
    '@/contexts/MotionPreferenceContext': 'export const useReducedMotion=()=>true;',
    'react-native-safe-area-context': 'export const useSafeAreaInsets=()=>({top:window.__state.top,bottom:window.__state.bottom,left:0,right:0});',
  },
  entry: `import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {View} from 'react-native';
    import BirthdaySelector from '@/components/BirthdaySelector';import {ChoiceGrid} from '@/components/ProfileChoiceControls';
    import {LocalizedText as Text} from '@/components/LocalizedText';import {themes} from '@/constants/colors';
    const root=createRoot(document.getElementById('root'));
    function Fixture(){const [date,setDate]=useState(window.__state.date),[choice,setChoice]=useState('');
      const change=value=>{window.__changes.push(value);setDate(value)};
      return <View style={{width:'100%',padding:16,gap:24}}><BirthdaySelector value={date} onChange={change} disabled={window.__state.disabled} testIDPrefix="locale-birthday"/>
        <ChoiceGrid label="Looking for" options={[${JSON.stringify({label:option.label,value:option.value,keywords:option.keywords})}]} value={choice}
          onChange={value=>{window.__choices.push(value);setChoice(value)}} testIDPrefix="locale-intent"/>
        <Text translate={false} testID="stored-date">{date}</Text></View>}
    window.__render=config=>{window.__state=config;window.__changes=[];window.__choices=[];
      document.documentElement.dir=config.language==='ckb'?'rtl':'ltr';document.documentElement.lang=config.language;
      document.body.style.background=themes[config.theme].background;root.render(<Fixture key={config.caseId}/>)};`,
  run: async ({ page, output, errors, requests }) => {
    const results = [], failures = [];
    const check = (label, run) => { try { run(); } catch(error) { failures.push({label,detail:error.message}); } };
    const noLatin = (text, name) => { assert.match(text, /[\u0600-\u06ff]/, name); assert.doesNotMatch(text, /[A-Za-z]/, name); };
    async function screenshot(name) { await page.evaluate(() => document.fonts.ready); await page.screenshot({path:path.join(output,name)}); }
    async function fit(name, scope) {
      const overflow = await scope.evaluate(el => [...el.querySelectorAll('[dir="auto"]')].filter(e => e.clientWidth && e.scrollWidth > e.clientWidth + 2).map(e => e.textContent));
      assert.deepEqual(overflow, [], name);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, name);
    }
    for (const [width,height] of (before ? [[390,844]] : [[320,568],[390,844],[412,915],[844,390]])) {
      for (const language of (before ? ['ckb'] : ['en','ckb'])) for (const theme of (before ? ['kurdlove'] : ['kurdlove','midnight'])) {
        const caseId = `${width}x${height}-${language}-${theme}`;
        await page.setViewportSize({width,height});
        await page.evaluate(config=>window.__render(config),{caseId,language,theme,top:height<500?0:47,bottom:height<500?21:34,date:'1996-01-14'});
        const birthday = part => page.getByTestId('locale-birthday-'+part);
        await birthday('month').waitFor();
        const labels = {};
        for (const part of ['day','month','year']) {
          labels[part] = await birthday(part).getAttribute('aria-label');
          if(!before && language==='ckb') check(caseId+' '+part+' accessibility',()=>noLatin(labels[part],part));
          const box=await birthday(part).boundingBox(); assert.ok(box.height>=44 && box.width>=44);
        }
        const choice = page.getByTestId('locale-intent-open');
        const choiceText=await choice.innerText(), monthText=await birthday('month').innerText();
        if(!before) {
          check(caseId+' month',()=>assert.equal(monthText,language==='ckb'?months[0]:'Jan'));
          if(language==='ckb') check(caseId+' intent',()=>noLatin(choiceText,'intent'));
        }
        await choice.click(); assert.deepEqual(await page.evaluate(()=>window.__choices),['open']);
        await fit(caseId,page.locator('#root')); await screenshot(caseId+'-fields.png');
        const selected=[];
        for (const item of (before ? [1] : Array.from({length:12},(_,i)=>i+1))) {
          await birthday('month').click(); const picker=page.getByTestId('locale-birthday-picker'); await picker.waitFor();
          await fit(caseId+' picker',picker);
          const expected=language==='ckb'?months[item-1]:englishMonths[item-1];
          const target=page.getByTestId('locale-birthday-month-option-'+item);
          if(!before) check(caseId+' option '+item,()=>assert.equal(selected.length,item-1));
          const text=await target.innerText();
          if(!before) check(caseId+' month text '+item,()=>assert.equal(text,expected));
          if(item===1) await screenshot(caseId+'-months.png');
          await target.click(); await picker.waitFor({state:'hidden'});
          const date=`1996-${String(item).padStart(2,'0')}-14`;
          assert.equal(await page.getByTestId('stored-date').innerText(),date);
          selected.push({month:item,label:text,date});
        }
        for (const part of ['day','year']) {
          await birthday(part).click(); const picker=page.getByTestId('locale-birthday-picker'); await picker.waitFor();
          const text=await picker.innerText();
          if(!before && language==='ckb') check(caseId+' '+part+' title',()=>noLatin(text,part));
          await picker.getByRole('button',{name:language==='ckb'?'هەڵبژێری ڕۆژی لەدایکبوون دابخە':'Close birthday picker'}).click();
          await picker.waitFor({state:'hidden'});
        }
        results.push({caseId,labels,monthText,choiceText,selected});
      }
    }
    await page.evaluate(()=>window.__render({caseId:'disabled',language:'ckb',theme:'kurdlove',top:47,bottom:34,date:'1996-01-14',disabled:true}));
    const disabled=page.getByTestId('locale-birthday-month'); await disabled.waitFor(); assert.equal(await disabled.getAttribute('aria-disabled'),'true');
    assert.deepEqual(await page.evaluate(()=>window.__changes),[]);
    assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
    const screenshots=fs.readdirSync(output).filter(f=>f.endsWith('.png')).map(file=>({file,sha256:hash(fs.readFileSync(path.join(output,file)))}));
    const report={mode:before?'before-observation':'regression',ok:!failures.length,cases:results.length,results,failures,screenshots,
      boundary:'Actual birthday and choice components, localized wrappers/dictionaries and bundled fonts through RN Web. Isolated providers and retained system choice, no network, native screen reader, physical device or live write acceptance.'};
    fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify({ok:report.ok,cases:report.cases,failures,output},null,2));
    if(failures.length)process.exitCode=1;
  },
}).catch(error=>{console.error(error);process.exitCode=1});
