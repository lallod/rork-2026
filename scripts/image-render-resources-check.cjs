const assert = require('node:assert/strict');
const { loadSource } = require('./lib/isolated-source-test.cjs');

const ROOT = 'rork-2026-main/expo/';
const baseline = process.argv.includes('--baseline');
const results = [];
const SOURCE = 'blob:https://example.test/source';
const RENDER = 'blob:https://example.test/render';
const OUTPUT = 'blob:https://example.test/output';
const formats = { JPEG: 'jpeg', PNG: 'png', WEBP: 'webp' };
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture(options = {}) {
  const state = { created: 0, calls: [], revoked: [], contexts: [], images: [] };
  const failure = Error('Original conversion failure');
  const ImageManipulator = { manipulate(source) {
    state.created++;
    if (options.fail === 'create') throw failure;
    const id = state.created;
    const context = {
      released: 0,
      resize(size) { state.calls.push(['resize', id, size]); if (options.fail === 'resize') throw failure; return this; },
      async renderAsync() {
        state.calls.push(['render', id]);
        await options.renderGate?.promise;
        if (options.fail === 'render') throw failure;
        const image = {
          released: 0, uri: options.renderUri ?? RENDER,
          async saveAsync(settings) {
            state.calls.push(['save', id, settings]);
            if (!options.gateFirstOnly || id === 1) await options.saveGate?.promise;
            assert.equal(context.released, 0, 'Context released before save settled');
            assert.equal(image.released, 0, 'Image released before save settled');
            if (options.fail === 'save') throw failure;
            return { uri: options.outputUri ?? OUTPUT, width: 800, height: 600 };
          },
          release() { this.released++; state.calls.push(['release-image', id]); if (options.releaseImageError) throw Error('Image cleanup failed'); },
        };
        if (options.renderUriGetterError) Object.defineProperty(image, 'uri', { get() { throw Error('Unknown render URI'); } });
        state.images.push(image);
        return image;
      },
      release() { this.released++; state.calls.push(['release-context', id]); if (options.releaseContextError) throw Error('Context cleanup failed'); },
    };
    state.contexts.push(context);
    return context;
  } };
  const cleanup = loadSource(ROOT + 'lib/media/releaseSanitizedImage.ts', { globals: { URL: {
    revokeObjectURL(uri) { state.revoked.push(uri); if (options.revokeError) throw Error('URL cleanup failed'); },
  } } });
  let api;
  if (baseline) {
    const validators = loadSource(ROOT + 'node_modules/expo-image-manipulator/src/validators.ts', {
      imports: { './ImageManipulator.types': { SaveFormat: formats, FlipType: { Horizontal: 'horizontal', Vertical: 'vertical' } } },
    });
    api = loadSource(ROOT + 'node_modules/expo-image-manipulator/src/ImageManipulator.ts', { imports: {
      'expo-modules-core': {}, './ImageManipulator.types': { SaveFormat: formats },
      './NativeImageManipulatorModule': { default: ImageManipulator }, './validators': validators,
    } });
  } else {
    api = loadSource(ROOT + 'lib/media/manipulateImage.ts', { imports: {
      'expo-image-manipulator': { ImageManipulator, SaveFormat: formats },
      'react-native': { Platform: { OS: options.platform ?? 'web' } },
      './releaseSanitizedImage': cleanup,
    } });
  }
  return { state, failure, run: api.manipulateImageAsync ?? api.manipulateAsync };
}

async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}

async function main() {
  for (const stage of ['create', 'resize', 'render', 'save']) await test(`${stage} failure preserves error and releases all obtained resources`, async () => {
    const f = fixture({ fail: stage });
    await assert.rejects(f.run(SOURCE, [{ resize: { width: 800 } }], { format: 'jpeg' }), error => error === f.failure);
    assert.ok(f.state.contexts.every(context => context.released === 1));
    assert.ok(f.state.images.every(image => image.released === 1));
    assert.deepEqual(f.state.revoked, stage === 'save' ? [RENDER] : []);
  });
  await test('Successful conversion transfers the saved image but releases the intermediate web blob', async () => {
    const f = fixture(); const output = await f.run(SOURCE, [], { format: 'jpeg', compress: 0.78 });
    assert.equal(output.uri, OUTPUT);
    assert.deepEqual(f.state.revoked, [RENDER]);
    assert.equal(f.state.contexts[0].released, 1); assert.equal(f.state.images[0].released, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(f.state.calls.find(([name]) => name === 'save')[2])), { format: 'jpeg', compress: 0.78 });
  });
  if (!baseline) {
    for (const platform of ['ios', 'android']) await test(`${platform}: shared objects released without touching file paths or URLs`, async () => {
      const f = fixture({ platform }); await f.run(SOURCE);
      assert.deepEqual(f.state.revoked, []);
      assert.equal(f.state.contexts[0].released, 1); assert.equal(f.state.images[0].released, 1);
    });
    for (const fail of [undefined, 'save']) {
      for (const cleanup of ['releaseImageError', 'releaseContextError', 'revokeError']) await test(`${cleanup} cannot mask ${fail ?? 'success'} or skip another cleanup`, async () => {
        const f = fixture({ fail, [cleanup]: true });
        if (fail) await assert.rejects(f.run(SOURCE), error => error === f.failure);
        else assert.equal((await f.run(SOURCE)).uri, OUTPUT);
        assert.equal(f.state.contexts[0].released, 1); assert.equal(f.state.images[0].released, 1);
        assert.deepEqual(f.state.revoked, [RENDER]);
      });
    }
    for (const protectedUri of [SOURCE, `${SOURCE}#preview`, OUTPUT, `${OUTPUT}?preview`, 'file:///private.jpg', 'https://example.test/image.jpg', 'blob:https://example.test/render%20id']) await test(`Unowned or aliased resource is retained: ${protectedUri}`, async () => {
      const f = fixture({ renderUri: protectedUri }); await f.run(SOURCE);
      assert.deepEqual(f.state.revoked, []);
    });
    for (const outputUri of [`${RENDER}#saved`, `${RENDER}?saved`, 'blob:https://example.test/ambiguous%20id']) await test(`Saved result alias/ambiguity is retained: ${outputUri}`, async () => {
      const f = fixture({ outputUri }); await f.run(SOURCE);
      assert.deepEqual(f.state.revoked, []);
    });
    await test('Deferred rendering does not release the context while native work runs', async () => {
      const gate = deferred(), f = fixture({ renderGate: gate }); const promise = f.run(SOURCE);
      await tick(); assert.equal(f.state.contexts[0].released, 0); assert.equal(f.state.images.length, 0);
      gate.resolve(); await promise; assert.equal(f.state.contexts[0].released, 1);
    });
    await test('Deferred saving keeps both resources until the output is available', async () => {
      const gate = deferred(), f = fixture({ saveGate: gate }); const promise = f.run(SOURCE);
      await tick(); assert.equal(f.state.contexts[0].released, 0); assert.equal(f.state.images[0].released, 0);
      gate.resolve(); await promise; assert.equal(f.state.images[0].released, 1);
    });
    await test('Parallel conversion completion does not release another operation', async () => {
      const gate = deferred(), f = fixture({ saveGate: gate, gateFirstOnly: true });
      const promise = f.run(SOURCE); await tick(); await f.run('blob:https://example.test/second');
      assert.equal(f.state.contexts[0].released, 0); assert.equal(f.state.images[0].released, 0);
      assert.equal(f.state.contexts[1].released, 1); assert.equal(f.state.images[1].released, 1);
      gate.resolve(); await promise; assert.equal(f.state.images[0].released, 1);
    });
    for (const phase of ['render', 'save']) await test(`Late ${phase} rejection releases owned resources`, async () => {
      const gate = deferred(), f = fixture({ [phase + 'Gate']: gate });
      const promise = f.run(SOURCE), rejection = assert.rejects(promise, error => error === f.failure);
      await tick(); gate.reject(f.failure); await rejection;
      assert.ok(f.state.contexts.every(item => item.released === 1));
      assert.ok(f.state.images.every(item => item.released === 1));
    });
    await test('Unknown internal URI cannot stop shared object release or hide success', async () => {
      const f = fixture({ renderUriGetterError: true }); assert.equal((await f.run(SOURCE)).uri, OUTPUT);
      assert.deepEqual(f.state.revoked, []);
      assert.equal(f.state.contexts[0].released, 1); assert.equal(f.state.images[0].released, 1);
    });
    await test('Repeated conversions release every per-operation shared object exactly once', async () => {
      const f = fixture(); for (let index = 0; index < 30; index++) await f.run(SOURCE);
      assert.equal(f.state.contexts.length, 30); assert.equal(f.state.images.length, 30);
      assert.ok(f.state.contexts.every(item => item.released === 1));
      assert.ok(f.state.images.every(item => item.released === 1));
    });
    for (const [name, args] of [
      ['empty source', ['', [], {}]], ['non-string source', [null, [], {}]],
      ['unsupported action', [SOURCE, [{ rotate: 90 }], {}]], ['empty resize', [SOURCE, [{ resize: {} }], {}]],
      ['invalid resize', [SOURCE, [{ resize: { width: Infinity } }], {}]], ['negative resize', [SOURCE, [{ resize: { height: -1 } }], {}]],
      ['invalid quality', [SOURCE, [], { compress: NaN }]], ['excess quality', [SOURCE, [], { compress: 1.1 }]],
      ['invalid format', [SOURCE, [], { format: 'gif' }]], ['invalid base64', [SOURCE, [], { base64: 'yes' }]],
    ]) await test(`Invalid ${name} is rejected before allocation`, async () => {
      const f = fixture(); await assert.rejects(f.run(...args)); assert.equal(f.state.created, 0);
    });
    await test('Default encoding remains JPEG', async () => {
      const f = fixture(); await f.run(SOURCE); assert.equal(f.state.calls.find(([name]) => name === 'save')[2].format, 'jpeg');
    });
  }
  console.log(JSON.stringify({ suite: 'image-render-resources', mode: baseline ? 'installed-library-baseline' : 'application', total: results.length, passed: results.filter(row => row.status === 'PASS').length, results }, null, 2));
  if (results.some(row => row.status === 'FAIL')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
