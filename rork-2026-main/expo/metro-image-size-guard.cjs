const imageSizeModulePath = require.resolve("image-size");
const imageSizeModule = require(imageSizeModulePath);
const originalImageSize = imageSizeModule.imageSize || imageSizeModule.default || imageSizeModule;

const blockedBoxSignatures = new Set(["JXL ", "ftyp", "jP  "]);

function toAscii(input, start, end) {
  return String.fromCharCode(...input.slice(start, end));
}

function assertSafeBuildImage(input) {
  if (!(input instanceof Uint8Array)) return;

  const leadingSignature = toAscii(input, 0, 4);
  const boxSignature = toAscii(input, 4, 8);
  if (leadingSignature === "icns" || blockedBoxSignatures.has(boxSignature)) {
    throw new TypeError("Unsupported image container in build assets.");
  }
}

function guardedImageSize(input, ...args) {
  assertSafeBuildImage(input);
  return originalImageSize(input, ...args);
}

Object.assign(guardedImageSize, imageSizeModule);
guardedImageSize.imageSize = guardedImageSize;
guardedImageSize.default = guardedImageSize;
require.cache[imageSizeModulePath].exports = guardedImageSize;

module.exports = { assertSafeBuildImage };
