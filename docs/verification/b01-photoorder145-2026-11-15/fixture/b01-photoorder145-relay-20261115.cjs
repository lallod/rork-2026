const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
let source = fs.readFileSync(path.join(__dirname, 'b01-package1-earlyphotos141-relay-20261111.cjs'), 'utf8');
const replace = (a, b) => { assert(source.includes(a), a); source = source.replaceAll(a, () => b); };
replace("require('./b01-package1-earlyphotos141-20261111.cjs')", "require('./b01-photoorder145-20261115.cjs')");
replace('recoveryReadAvailable:true', 'recoveryReadAvailable:false');
replace("log('firstPhotoResponseDiscarded');done", "mode='hold';for(const s of sockets)s.destroy();log('firstPhotoResponseDiscardedBeforeReorder');done");
module._compile(source, __filename);

