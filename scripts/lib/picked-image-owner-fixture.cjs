const { loadSource } = require('./isolated-source-test.cjs');
const root = 'rork-2026-main/expo/lib/media/';

function imageOwner() {
  const releasedImages = [];
  const { createPickedImageLease } = loadSource(root + 'pickedImageLease.ts', { globals: { URL }, imports: {
    './releaseSanitizedImage': { releaseSanitizedImage: uri => releasedImages.push(uri) },
  } });
  return { releasedImages, createPickedImageLease,
    profileImages: loadSource(root + 'pickedImageDraft.ts').createPickedImageDraft() };
}

module.exports = { imageOwner };
