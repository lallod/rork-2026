const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { createHash } = require('node:crypto');

async function main() {
  const port = Number(process.argv[2]);
  assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535, 'Supply the running local Expo port');
  const output = path.resolve('tmp/expo-preview-2026-09-30');
  fs.mkdirSync(output, { recursive: true });
  const app = createRequire(path.resolve('rork-2026-main/expo/package.json'));
  const cli = createRequire(createRequire(app.resolve('expo/package.json')).resolve('@expo/cli/package.json'));
  const { toQR } = cli('toqr');
  const { PNG } = app('pngjs');
  const result = { checkedAt: new Date().toISOString(), mode: 'Expo Go development preview, not signed native acceptance', platforms: [] };
  for (const platform of ['ios', 'android']) {
    const response = await fetch(`http://127.0.0.1:${port}/`, { headers: { 'expo-platform': platform, accept: 'application/expo+json' }, signal: AbortSignal.timeout(30000) });
    assert.equal(response.status, 200);
    const manifest = await response.json();
    const config = manifest.extra?.expoClient;
    assert.equal(config.name, 'KurdLove');
    assert.equal(config.sdkVersion, '57.0.0');
    assert.match(config.hostUri, /^[a-z0-9-]+\.exp\.direct$/i);
    assert.equal(config.extra?.eas?.projectId, 'd0416f74-338a-46dc-a15d-b5488aee30a3');
    if (result.host) assert.equal(result.host, config.hostUri);
    result.host = config.hostUri;
    const asset = new URL(manifest.launchAsset.url);
    assert.equal(asset.hostname, config.hostUri);
    // Compile through localhost; the public manifest is checked separately without copying secrets into evidence.
    asset.protocol = 'http:'; asset.hostname = '127.0.0.1'; asset.port = String(port);
    const bundle = await fetch(asset, { signal: AbortSignal.timeout(240000) });
    if (!bundle.ok) throw new Error(`${platform} bundle failed (${bundle.status}): ${(await bundle.text()).slice(0,1000)}`);
    const bytes = Buffer.from(await bundle.arrayBuffer());
    assert.ok(bytes.length > 10000, 'Native bundle unexpectedly small');
    result.platforms.push({ platform, manifestStatus: response.status, bundleStatus: bundle.status, bundleBytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex') });
    console.log(`${platform}: manifest and development bundle OK (${bytes.length} bytes)`);
  }
  const remote = await fetch(`https://${result.host}/`, { headers: { 'expo-platform': 'ios', accept: 'application/expo+json', 'ngrok-skip-browser-warning': 'true' }, signal: AbortSignal.timeout(30000) });
  assert.equal(remote.status, 200);
  const remoteManifest = await remote.json();
  assert.equal(remoteManifest.extra?.expoClient?.hostUri, result.host);
  result.publicManifestStatus = remote.status;
  result.url = `exp://${result.host}`;
  const matrix = toQR(result.url), side = Math.sqrt(matrix.length);
  assert.ok(Number.isInteger(side));
  const scale = 12, margin = 4, size = (side + 2 * margin) * scale;
  const png = new PNG({ width: size, height: size });
  png.data.fill(255);
  for (let y=0;y<side;y++) for (let x=0;x<side;x++) if (matrix[y*side+x]) {
    for (let dy=0;dy<scale;dy++) for (let dx=0;dx<scale;dx++) {
      const index = (((y+margin)*scale+dy)*size+(x+margin)*scale+dx)*4;
      png.data[index]=png.data[index+1]=png.data[index+2]=0;
    }
  }
  result.qrPath = path.join(output, 'expo-go-qr.png');
  fs.writeFileSync(result.qrPath, PNG.sync.write(png));
  fs.writeFileSync(path.join(output,'preview.json'), JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify(result,null,2));
}
main().catch(error => { console.error(error.message); process.exitCode=1; });
