const fs = require('node:fs');
const path = require('node:path');

const expoRoot = path.dirname(require.resolve('expo/package.json'));
const configRoot = path.dirname(require.resolve('@expo/metro-config/package.json', { paths: [expoRoot] }));
const parserPath = require.resolve('image-size', { paths: [configRoot] });
const parser = require(parserPath);
const parse = parser.imageSize || parser.default;

// SDK 55's Metro passes file paths; the patched parser accepts byte buffers.
function imageSize(input) {
  return parse(typeof input === 'string' ? fs.readFileSync(input) : input);
}

Object.assign(imageSize, parser);
imageSize.default = imageSize;
imageSize.imageSize = imageSize;
require.cache[parserPath].exports = imageSize;
