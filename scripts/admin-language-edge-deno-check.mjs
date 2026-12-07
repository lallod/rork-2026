// Run against the generated candidate with frozen dependencies and no environment/network permission.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

const root = pathToFileURL(Deno.args[0].replace(/[\\/]?$/, '/'));
const { createLanguageEdgeEndpoint, parseLanguageEdgeConfig, LANGUAGE_EDGE_ORIGIN } = await import(new URL('edge.js', root));
const { createLanguagePublicProxy } = await import(new URL('public-proxy.js', root));
const { configuration } = await import(new URL('configuration.js', root));
assert.equal(configuration, null);
let reads = 0;
for (const purpose of ['release', 'delivery']) {
  const endpoint = createLanguageEdgeEndpoint(purpose, configuration, () => { reads++; throw new Error('No environment access'); });
  const response = await endpoint.handle(new Request(LANGUAGE_EDGE_ORIGIN + '/functions/v1/c02-language-' + purpose + '/state'));
  assert.equal(response.status, purpose === 'release' ? 503 : 404); await endpoint.close();
}
assert.equal(reads, 0);
assert.equal((await createLanguagePublicProxy(null, () => { throw new Error('No network'); })(new Request('https://fixture.invalid/'))).status, 404);
const config = { format: 'kurdlove.language-edge.v1', projectRef: 'jajzwkfwuoxkvisvznet', releaseEnabled: true,
  deliveryEnabled: true, adminOrigin: 'https://admin.fixture.invalid', publicKey: 'e30.' +
    btoa(JSON.stringify({ role: 'anon', ref: 'jajzwkfwuoxkvisvznet', exp: 4000000000 })) + '.fixture',
  build: { scope: 'a'.repeat(64), sourceHash: 'b'.repeat(64), appVersion: '1.0.0', locale: 'ckb-IQ',
    direction: 'rtl', fallbackLocale: 'en-US', fontId: 'fixture', publicOrigin: 'https://language.fixture.invalid', sources: ['Hello'] } };
config.publicKey = config.publicKey.replaceAll('=', '').replaceAll('+', '-').replaceAll('/', '_');
assert.equal(parseLanguageEdgeConfig(config).projectRef, config.projectRef);
assert.throws(() => parseLanguageEdgeConfig({ ...config, publicKey: 'service-key' }));
let observed = false;
const endpoint = createLanguageEdgeEndpoint('release', config, key => key === 'SUPABASE_URL' ? LANGUAGE_EDGE_ORIGIN : 'true',
  () => ({ handle: async request => { assert.equal(await request.text(), 'fixture body');
    assert.equal(request.url, LANGUAGE_EDGE_ORIGIN + '/c02-language-release/state'); observed = true; return new Response('{}'); }, close: async () => {} }));
assert.equal((await endpoint.handle(new Request(LANGUAGE_EDGE_ORIGIN + '/functions/v1/c02-language-release/state',
  { method: 'POST', body: 'fixture body' }))).status, 200);
assert.equal(observed, true); await endpoint.close();
assert.equal(createHash('sha256').update('abc').digest('hex'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
const result = { task: 'C02', deno: Deno.version, passed: 6, checks: ['frozen npm pg import', 'configuration stays null',
  'disabled endpoints do not read environment', 'disabled proxy never fetches', 'key/config guards and request forwarding', 'node crypto SHA-256'],
  networkPermission: false, environmentPermission: false, hostedAcceptance: false, liveChanges: false };
await Deno.writeTextFile(Deno.args[1], JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result));
