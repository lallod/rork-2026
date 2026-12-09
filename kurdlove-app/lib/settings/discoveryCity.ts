export type DiscoveryLocation = {
  city?: string | null;
  country?: string | null;
  location?: string | null;
};

function normalizePlace(value: string) {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

function splitPlace(value: string) {
  const [city = "", ...country] = value.split(",");
  return { city: normalizePlace(city), country: normalizePlace(country.join(",")) };
}

export function matchesDiscoveryCity(preference: string, location: DiscoveryLocation) {
  const target = splitPlace(preference);
  if (!target.city) return false;
  const label = splitPlace(location.location ?? "");
  const city = normalizePlace(location.city ?? label.city);
  const country = normalizePlace(location.country ?? label.country);
  return city === target.city && (!target.country || country === target.country);
}

// Prioritize only the already-authorized loaded items; never expand or filter the set.
export function prioritizeDiscoveryCity<T>(items: T[], preference: string | undefined, getLocation: (item: T) => DiscoveryLocation): T[] {
  if (!preference?.trim()) return items;
  const nearby: T[] = [];
  const other: T[] = [];
  for (const item of items) {
    (matchesDiscoveryCity(preference, getLocation(item)) ? nearby : other).push(item);
  }
  return nearby.length ? [...nearby, ...other] : items;
}
