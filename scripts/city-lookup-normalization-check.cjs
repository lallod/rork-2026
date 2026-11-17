const assert = require('node:assert/strict');
const { test } = require('node:test');

const oslo = {
  lat: '59.9133301', lon: '10.7389701', category: 'boundary', type: 'administrative',
  addresstype: 'county', name: 'Oslo', address: { county: 'Oslo', country: 'Norway' },
  extratags: { place: 'county', linked_place: 'city', capital: 'yes' },
};

(async () => {
  const { normalizePlace, CityQueue } = await import('../services/city-lookup/worker.mjs');
  test('Oslo county boundary linked to a city resolves without inventing a name', () => {
    assert.deepEqual(normalizePlace(oslo), { city: 'Oslo', country: 'Norway', latitude: 59.9133301, longitude: 10.7389701 });
  });
  for (const [name, change] of [
    ['county alone', { extratags: undefined }],
    ['capital flag alone', { extratags: { capital: 'yes' } }],
    ['uninhabited linked type', { extratags: { linked_place: 'county' } }],
    ['mismatched name', { name: 'Different place' }],
    ['missing canonical name', { name: undefined }],
    ['missing address classification', { addresstype: undefined }],
    ['non-boundary result', { category: 'tourism' }],
    ['non-administrative result', { type: 'hotel' }],
    ['missing country', { address: { county: 'Oslo' } }],
    ['invalid latitude', { lat: '91' }],
    ['invalid longitude', { lon: '' }],
  ]) test('linked-place fallback rejects ' + name, () => {
    assert.equal(normalizePlace({ ...oslo, ...change }), null);
  });
  for (const kind of ['city', 'town', 'village', 'municipality']) test('existing ' + kind + ' names still take precedence', () => {
    assert.equal(normalizePlace({ ...oslo, address: { ...oslo.address, [kind]: 'Actual locality' } }).city, 'Actual locality');
  });
  test('linked Sorani place names are preserved', () => {
    const name = '\u0647\u06d5\u0648\u0644\u06ce\u0631', country = '\u0639\u06ce\u0631\u0627\u0642';
    assert.equal(normalizePlace({ ...oslo, name, address: { county: name, country } }).city, name);
  });
  test('queue requests explicit place metadata and caches only normalized public fields', async () => {
    const original = global.fetch, storage = new Map(), calls = [];
    global.fetch = async (url, options) => {
      calls.push({ url: new URL(url), options }); return Response.json([oslo]);
    };
    try {
      const queue = new CityQueue({ storage: { get: async key => storage.get(key),
        put: async (key, value) => storage.set(key, value), setAlarm: async () => {} } }, {
        PROVIDER_BASE_URL: 'https://provider.fixture.test/', PROVIDER_USER_AGENT: 'KurdLove/fixture',
      });
      const lookup = { city: 'Oslo', country: 'Norway' }, actor = 'a'.repeat(64);
      const response = await queue.lookup(lookup, actor); assert.equal(response.status, 200);
      assert.equal((await response.json()).result.city, 'Oslo');
      assert.equal(calls.length, 1); assert.equal(calls[0].url.searchParams.get('extratags'), '1');
      assert.equal(calls[0].url.searchParams.get('city'), 'Oslo'); assert.equal(calls[0].options.redirect, 'manual');
      const cached = storage.get('cache')[0].result;
      assert.deepEqual(Object.keys(cached).sort(), ['city', 'country', 'latitude', 'longitude']);
      assert.equal((await queue.lookup(lookup, actor)).status, 200); assert.equal(calls.length, 1);
    } finally { global.fetch = original; }
  });
})().catch(error => { console.error(error); process.exitCode = 1; });
