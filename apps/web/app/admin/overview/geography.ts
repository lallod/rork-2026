import type { FeatureCollection, Geometry } from "geojson";

export type GeographyRow = { city: string; country: string; createdAt: string | null };
export type GeographyInput = { rows: GeographyRow[]; sampledProfiles: number; totalProfiles: number | null; limit: number };
export type CountryProperties = { code: string; name: string; aliases: string[]; center: [number, number] };
export type WorldData = FeatureCollection<Geometry, CountryProperties>;
export type CityReference = [country: string, name: string, asciiName: string, longitude: number, latitude: number];
export type GeographicGroup = {
  id: string; name: string; country: string; code: string; precision: "city" | "country";
  count: number; recent: number; coordinates: [number, number];
};
export type GeographicSummary = { groups: GeographicGroup[]; located: number; unresolved: number; missing: number; sampledProfiles: number };

export function normalizePlace(value: string) {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

export function createGeographyIndex(world: WorldData, cities: CityReference[]) {
  const countries = new Map<string, CountryProperties>();
  const byCode = new Map<string, CountryProperties>();
  world.features.forEach(({ properties }) => {
    byCode.set(properties.code, properties);
    [properties.code, properties.name, ...properties.aliases].forEach(name => countries.set(normalizePlace(name), properties));
  });
  const byCity = new Map<string, CityReference | null>();
  for (const city of cities) {
    for (const name of new Set([normalizePlace(city[1]), normalizePlace(city[2])])) {
      const key = `${city[0]}:${name}`;
      if (byCity.has(key)) {
        const existing = byCity.get(key);
        // Ambiguous same-named cities require country-level fallback, never a guess.
        if (!existing || Math.abs(existing[3] - city[3]) + Math.abs(existing[4] - city[4]) > .03) byCity.set(key, null);
      } else byCity.set(key, city);
    }
  }
  const displayNames = ["en", "nb", "ar", "tr"].map(locale => new Intl.DisplayNames([locale], { type: "region" }));
  byCode.forEach((country, code) => {
    if (!/^[A-Z]{2}$/.test(code)) return;
    displayNames.forEach(names => countries.set(normalizePlace(names.of(code) ?? code), country));
  });
  return { countries, byCity };
}

export function aggregateGeography(input: GeographyInput, index: ReturnType<typeof createGeographyIndex>, updatedAt: string | null): GeographicSummary {
  const groups = new Map<string, GeographicGroup>();
  let unresolved = 0;
  const now = updatedAt ? Date.parse(updatedAt) : NaN;
  for (const row of input.rows) {
    const country = index.countries.get(normalizePlace(row.country));
    if (!country || !country.center.every(Number.isFinite)) { unresolved++; continue; }
    const city = row.city ? index.byCity.get(`${country.code}:${normalizePlace(row.city)}`) : undefined;
    const precision = city ? "city" : "country";
    const id = city ? `${country.code}:${normalizePlace(city[2])}:${city[3]}:${city[4]}` : `${country.code}:country`;
    const created = row.createdAt ? Date.parse(row.createdAt) : NaN;
    const recent = Number(Number.isFinite(created) && created <= now && created > now - 7 * 86400000);
    const group = groups.get(id);
    if (group) { group.count++; group.recent += recent; }
    else groups.set(id, {
      id, name: city?.[1] ?? country.name, country: country.name, code: country.code, precision,
      count: 1, recent, coordinates: city ? [city[3], city[4]] : country.center,
    });
  }
  const sorted = [...groups.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return { groups: sorted, located: sorted.reduce((sum, item) => sum + item.count, 0), unresolved, missing: Math.max(0, input.sampledProfiles - input.rows.length), sampledProfiles: input.sampledProfiles };
}
