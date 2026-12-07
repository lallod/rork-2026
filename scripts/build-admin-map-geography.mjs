import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

// Rebuild public reference geography only. No application or user data is read.
const target = path.resolve('apps/web/public/admin-geography');
const cache = path.resolve('.tmp/admin-geography');
await mkdir(target, { recursive: true });
await mkdir(cache, { recursive: true });
const source = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson';
const response = await fetch(source);
if (!response.ok) throw new Error(`Natural Earth download: ${response.status}`);
const raw = await response.json();
const world = {
  type: 'FeatureCollection',
  features: raw.features.map(({ geometry, properties: p }) => ({
    type: 'Feature',
    geometry,
    properties: {
      code: p.ISO_A2_EH !== '-99' ? p.ISO_A2_EH : p.ISO_A2,
      name: p.ADMIN,
      aliases: [p.NAME, p.NAME_LONG, p.FORMAL_EN, p.ISO_A3].filter(Boolean),
      center: [p.LABEL_X, p.LABEL_Y],
    },
  })),
};
await writeFile(path.join(target, 'world.json'), JSON.stringify(world));
const citiesText = await readFile(path.join(cache, 'cities15000.txt'), 'utf8');
const cities = citiesText.trim().split('\n').map(line => {
  const row = line.split('\t');
  return [row[8], row[1], row[2], +row[5], +row[4]];
});
await writeFile(path.join(target, 'cities.json'), JSON.stringify(cities));
await writeFile(path.join(target, 'sources.json'), JSON.stringify({
  generatedAt: new Date().toISOString(),
  countries: { source, license: 'Natural Earth public domain', resolution: '1:110m', count: world.features.length },
  cities: { source: 'https://download.geonames.org/export/dump/cities15000.zip', license: 'GeoNames CC BY 4.0', fields: ['country code', 'name', 'ascii name', 'longitude', 'latitude'], count: cities.length },
}, null, 2));
process.stdout.write(`Built ${world.features.length} countries and ${cities.length} public city reference points.\n`);
