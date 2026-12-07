const { loadSource } = require('./isolated-source-test.cjs');

function imageManipulatorFixture(convert) {
  const resources = [];
  const expo = { SaveFormat: { JPEG: 'jpeg', PNG: 'png', WEBP: 'webp' }, ImageManipulator: {
    manipulate(source) {
      const actions = [];
      const image = { releases: 0, saveAsync: settings => convert(source, actions, settings), release() { this.releases++; } };
      const context = { releases: 0,
        resize(size) { actions.push({ resize: size }); return this; },
        renderAsync: async () => image,
        release() { this.releases++; },
      };
      resources.push({ context, image });
      return context;
    },
  } };
  const api = loadSource('rork-2026-main/expo/lib/media/manipulateImage.ts', { imports: {
    'expo-image-manipulator': expo, 'react-native': { Platform: { OS: 'ios' } },
    './releaseSanitizedImage': { releaseSanitizedImage() { throw Error('Native render cleanup must not remove files'); } },
  } });
  return { expo, api, resources };
}

module.exports = { imageManipulatorFixture };
