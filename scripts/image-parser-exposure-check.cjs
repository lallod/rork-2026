const assert = require('node:assert/strict');
const path = require('node:path');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');

const appRoot = path.resolve(__dirname, '../rork-2026-main/expo');

function legacyMetroAssets() {
  const expo = require.resolve('expo/package.json', { paths: [path.resolve(__dirname, '../apps/mobile')] });
  const config = require.resolve('@expo/metro-config/package.json', { paths: [path.dirname(expo)] });
  return path.join(path.dirname(require.resolve('metro/package.json', { paths: [path.dirname(config)] })), 'src/Assets.js');
}

if (!isMainThread) {
  if (workerData.target === 'metro') require(path.join(appRoot, 'metro.config.js'));
  if (workerData.target === 'legacy-metro') require(path.resolve(__dirname, '../apps/mobile/metro.config.js'));
  const parse = workerData.target === 'legacy-metro'
    ? (content) => require(legacyMetroAssets()).getAssetSize('png', content, 'in-memory-fixture.png')
    : workerData.target === 'metro'
    ? (content) => require(path.join(appRoot, 'node_modules/metro/src/Assets.js')).getAssetSize('png', content, 'in-memory-fixture.png')
    : require(path.join(appRoot, 'node_modules/image-size')).imageSize;
  // Load the Metro entry point before starting the parser's deadline.
  if (workerData.target === 'metro') require(path.join(appRoot, 'node_modules/metro/src/Assets.js'));
  if (workerData.target === 'legacy-metro') require(legacyMetroAssets());
  parentPort.once('message', () => {
    const content = workerData.fixture === 'valid-png' ? Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jhUYAAAAASUVORK5CYII=', 'base64',
    ) : workerData.fixture === 'malformed-jxl' ? Buffer.from([
      0x00, 0x00, 0x00, 0x0c, 0x4a, 0x58, 0x4c, 0x20, 0x0d, 0x0a, 0x87, 0x0a,
      0x00, 0x00, 0x00, 0x14, 0x66, 0x74, 0x79, 0x70, 0x6a, 0x78, 0x6c, 0x20,
      0x00, 0x00, 0x00, 0x00, 0x6a, 0x78, 0x6c, 0x20,
      0x00, 0x00, 0x00, 0x00, 0x6a, 0x78, 0x6c, 0x70,
    ]) : Buffer.alloc(16);
    if (workerData.fixture === 'malformed-icns') {
      content.write('icns', 0);
      content.writeUInt32BE(16, 4);
      content.write('icp4', 8);
      // A zero-length entry must be rejected, not loop indefinitely.
      content.writeUInt32BE(0, 12);
    }
    try {
      const size = parse(content);
      parentPort.postMessage({ outcome: 'returned', width: size?.width, height: size?.height });
    } catch {
      parentPort.postMessage({ outcome: 'rejected' });
    }
  });
  parentPort.postMessage({ ready: true });
} else {
  async function probe(target, fixture) {
    const worker = new Worker(__filename, { workerData: { target, fixture }, resourceLimits: { maxOldGenerationSizeMb: 32, maxYoungGenerationSizeMb: 4 } });
    let timer;
    let ready = false;
    try {
      return await new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`Worker startup timeout: ${target}`)), 5000);
        worker.on('message', (message) => {
          if (message.ready) {
            ready = true;
            clearTimeout(timer);
            timer = setTimeout(() => resolve({ outcome: 'parser-timeout' }), 250);
            worker.postMessage({ run: true });
          } else resolve(message);
        });
        worker.on('error', (error) => {
          if (ready && error.code === 'ERR_WORKER_OUT_OF_MEMORY') resolve({ outcome: 'parser-memory-limit' });
          else reject(error);
        });
        worker.on('exit', (code) => { if (code !== 0) reject(new Error(`Worker exited unexpectedly: ${code}`)); });
      });
    } finally {
      clearTimeout(timer);
      await worker.terminate();
    }
  }

  async function main() {
    const results = [];
    for (const target of ['image-size', 'metro', 'legacy-metro']) {
      const valid = await probe(target, 'valid-png');
      assert.deepEqual(valid, { outcome: 'returned', width: 1, height: 1 }, `PNG control: ${target}`);
      const malformedIcns = await probe(target, 'malformed-icns');
      const malformedJxl = await probe(target, 'malformed-jxl');
      const protectedEntryPoint = target === 'metro' || target === 'legacy-metro';
      results.push({
        target,
        validPng: 'PASS',
        malformedIcns: malformedIcns.outcome,
        malformedJxl: malformedJxl.outcome,
        status: protectedEntryPoint
          && malformedIcns.outcome === 'rejected'
          && malformedJxl.outcome === 'rejected'
          ? 'PASS'
          : protectedEntryPoint ? 'FINDING'
            : malformedIcns.outcome === 'rejected' && malformedJxl.outcome === 'rejected' ? 'REJECTED_MALFORMED_INPUT' : 'ISOLATED_UPSTREAM_RISK',
      });
    }
    const ok = ['metro', 'legacy-metro'].every((target) => results.some((result) => result.target === target && result.status === 'PASS'));
    require(path.resolve(__dirname, '../apps/mobile/metro.config.js'));
    const legacyAsset = await require(legacyMetroAssets()).getAssetData(path.resolve(__dirname, '../apps/mobile/assets/images/icon.png'), 'assets/images/icon.png', [], 'web', '/assets');
    assert.ok(legacyAsset.width > 0 && legacyAsset.height > 0, 'Legacy Metro file-path compatibility');
    console.log(JSON.stringify({
      ok, packageName: require(path.join(appRoot, 'node_modules/image-size/package.json')).name,
      packageVersion: require(path.join(appRoot, 'node_modules/image-size/package.json')).version,
      scope: 'Tests the active app parser, guarded active Metro and legacy apps/mobile Metro with its resolved parser. Both build entry points must reject malformed ICNS/JXL. In-memory fixtures use isolated workers with 250ms parsing deadlines and memory limits; a bundled legacy icon also verifies the file-path API. No public endpoint or uploaded image tested.',
      results,
    }, null, 2));
    if (!ok) process.exitCode = 1;
  }
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
