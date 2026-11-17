const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {main}=require('./local-event-publication-visual-check.cjs');
main({output:'event-safe-area',mocks:{
 'expo-crypto':`export const randomUUID=()=>String(++window.__ids);export const CryptoDigestAlgorithm={SHA256:'sha256'};
  export const digestStringAsync=async(_,value)=>encodeURIComponent(value);export const AESEncryptionKey={};export const AESSealedData={};export const aesDecryptAsync=()=>{throw Error('Unexpected native crypto')};export const aesEncryptAsync=aesDecryptAsync;`,
 '@/contexts/MobileLayoutContext':`export const useMobileLayout=()=>({topInset:0,bottomInset:window.__state.inset,bottomNavHeight:window.__state.nav});`,
},run:async({page,output,errors,requests})=>{
 const results=[];
 for(const [width,height,inset] of [[320,740,48],[390,844,34],[412,915,48]])for(const language of ['en','ckb'])for(const theme of ['kurdlove','midnight'])for(const hidden of [false,true]){
  const caseId=`${width}-${language}-${theme}-${hidden?'hidden':'visible'}`,nav=hidden?0:74+inset;
  await page.setViewportSize({width,height});
  await page.evaluate(config=>window.__render(config),{caseId,language,theme,inset,nav,failure:null});
  await page.getByTestId('create-event-title').fill('Layout verification');
  const submit=page.getByTestId('create-event-submit');await submit.scrollIntoViewIfNeeded();
  const box=await submit.boundingBox();
  assert.ok(box.height>=44&&box.x>=0&&box.x+box.width<=width);
  assert.ok(box.y>=0&&box.y+box.height<=height-Math.max(inset,nav),caseId);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.equal(await page.evaluate(()=>window.__writes.length),0);
  if(language==='ckb')assert.doesNotMatch(await submit.textContent(),/[A-Za-z]/);
  await page.evaluate(()=>document.fonts.ready);
  if(hidden)await page.screenshot({path:path.join(output,caseId+'.png')});
  results.push({caseId,box,reservedBottom:Math.max(inset,nav),passed:true});
 }
 const result={task:'C05/H08',scope:'Actual event UI with isolated providers and simulated insets; not native acceptance',passed:results.length,results,errors,requests};
 fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
}}).catch(e=>{console.error(e);process.exitCode=1;});
