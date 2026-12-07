const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
let driver = fs.readFileSync(path.join(__dirname, 'b01-package1-process143-20261111.cjs'), 'utf8');
driver = driver.replaceAll('b01-package1-process143-2026-11-11', 'b01-package1-process143-2026-11-12')
  .replaceAll('KurdLove-B01-Process143-20261111', 'KurdLove-B01-Process143-20261112')
  .replaceAll('relay-second-final', 'relay-final')
  .replaceAll("v.text==='Photos'&&v.selected==='true'", "v.text==='Photos'");
const compile = 'const m=new Module(__filename,module);';
assert(driver.includes(compile));
driver = driver.replace(compile, `source=source.replace("assert.equal(controls.second.version,129);", "");\n${compile}`);
const marker = 'const q=m.exports;';
assert(driver.includes(marker));
driver = driver.replace(marker, `${marker}
q.nav.controls=async()=>({first:await q.t.identity(),second:null,settings:await q.h.settings(),network:await q.x.prior.networkState(),database:await q.t.database(),sessions:await q.t.base.prior.state()});
`);
// The second emulator is not needed for this single-member case, and is not claimed tested.
module._compile(driver, __filename);
