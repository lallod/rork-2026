const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
let source = fs.readFileSync(path.join(__dirname, 'b01-postinsert-sign145-relay-20261115.cjs'), 'utf8');
const previous = "./b01-postinsert-sign145-20261115.cjs";
assert(source.includes(previous));
source = source.replaceAll(previous, './b01-postinsert-sign145-recovered-20261115.cjs');
module._compile(source, __filename);

