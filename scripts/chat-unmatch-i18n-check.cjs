const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { main } = require('./i18n-build-sorani-catalog.cjs');
const helper = 'rork-2026-main/expo/lib/messages/unmatchChat.ts';
const screen = 'rork-2026-main/expo/app/(tabs)/messages/chat.tsx';
const results = [];
const headers = ['final_disposition','file','source_text','occurrence_count','surface','suggested_key','kinds','property_or_context'];
const csv = rows => [headers,...rows].map(row => row.map(cell => '"'+String(cell).replaceAll('"','""')+'"').join(',')).join('\n')+'\n';
const logs = console.log;
try {
  console.log = () => {};
  for (const text of ['Match service unavailable','Match removal was not confirmed']) {
    for (const [files, expected] of [[[helper],0],[[screen],1],[[helper,screen],1]]) {
      const report = main({ checkOnly:true, worklist:csv(files.map(file => ['translate',file,text,1,'user-app','','string-literal',''])) });
      assert.equal(report.summary.activeSourcesMissing,expected);
      results.push({text,files,onlyInternalGuardExcluded:expected===0,status:'PASS'});
    }
  }
  const report = main({ checkOnly:true, worklist:csv([['translate',helper,'A brand new unreviewed failure message',1,'user-app','','string-literal','']]) });
  assert.equal(report.summary.activeSourcesMissing,1);
  results.push({name:'No blanket exclusion of new helper strings',status:'PASS'});
} finally { console.log = logs; }
const result = {at:new Date().toISOString(),scope:'Exact internal error classification only; generic visible failure remains translated and source-tested',total:results.length,passed:results.length,results};
const index = process.argv.indexOf('--output');
if (index>=0) fs.writeFileSync(path.resolve(process.argv[index+1]),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(result));
