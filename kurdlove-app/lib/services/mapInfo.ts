export type ServiceMapInfo = {
  area: string;
  address: string;
  coordinates: string;
  latitude?: number;
  longitude?: number;
  zoom?: number;
  query: string;
};

const CITY_MAP_INFO: Record<string, ServiceMapInfo> = {
  Erbil: { area: "Erbil / Hewler", address: "Erbil, Kurdistan Region", coordinates: "36.1911, 44.0092", latitude: 36.1911, longitude: 44.0092, zoom: 13, query: "Erbil Kurdistan Region" },
  Sulaymaniyah: { area: "Sulaymaniyah / Slemani", address: "Sulaymaniyah, Kurdistan Region", coordinates: "35.5650, 45.4329", latitude: 35.565, longitude: 45.4329, zoom: 13, query: "Sulaymaniyah Kurdistan Region" },
  Duhok: { area: "Duhok", address: "Duhok, Kurdistan Region", coordinates: "36.8660, 42.9885", latitude: 36.866, longitude: 42.9885, zoom: 13, query: "Duhok Kurdistan Region" },
  Kirkuk: { area: "Kirkuk", address: "Kirkuk, Iraq", coordinates: "35.4668, 44.3922", latitude: 35.4668, longitude: 44.3922, zoom: 13, query: "Kirkuk Iraq" },
  Zakho: { area: "Zakho", address: "Zakho, Kurdistan Region", coordinates: "37.1430, 42.6828", latitude: 37.143, longitude: 42.6828, zoom: 13, query: "Zakho Kurdistan Region" },
  Halabja: { area: "Halabja", address: "Halabja, Kurdistan Region", coordinates: "35.1778, 45.9861", latitude: 35.1778, longitude: 45.9861, zoom: 13, query: "Halabja Kurdistan Region" },
  Oslo: { area: "Oslo center", address: "Sentrum, Oslo", coordinates: "59.9139, 10.7522", latitude: 59.9139, longitude: 10.7522, zoom: 13, query: "Sentrum Oslo" },
  Berlin: { area: "Berlin city", address: "Mitte, Berlin", coordinates: "52.5200, 13.4050", latitude: 52.52, longitude: 13.405, zoom: 12, query: "Mitte Berlin" },
  Stockholm: { area: "Stockholm city", address: "Norrmalm, Stockholm", coordinates: "59.3293, 18.0686", latitude: 59.3293, longitude: 18.0686, zoom: 13, query: "Norrmalm Stockholm" },
  London: { area: "London", address: "Central London", coordinates: "51.5074, -0.1278", latitude: 51.5074, longitude: -0.1278, zoom: 12, query: "Central London" },
  Online: { area: "Online service", address: "Available through in-app chat", coordinates: "Remote", query: "Online service" },
};

function parseCoordinateLocation(location: string): ServiceMapInfo | undefined {
  const match = location.trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)(?:\s+(.+))?$/);
  if (!match) return undefined;

  const latitude = Number(match[1]);
  const longitude = Number(match[2]);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return undefined;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return undefined;

  const label = match[3]?.trim() || "Pinned location";
  const coordinates = `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`;
  return {
    area: label,
    address: label,
    coordinates,
    latitude,
    longitude,
    zoom: 14,
    query: coordinates,
  };
}

function normalizeLocationKey(location: string) {
  const [city, ...regions] = location.trim().toLowerCase().split(/\s*,\s*/);
  const references: { key: string; aliases: string[]; regions: string[] }[] = [
    { key: "Erbil", aliases: ["hewler", "hawler", "erbil"], regions: ["iraq", "iq", "kurdistan", "kurdistan region"] },
    { key: "Sulaymaniyah", aliases: ["slemani", "sulaimani", "sulaymaniyah"], regions: ["iraq", "iq", "kurdistan", "kurdistan region"] },
    { key: "Duhok", aliases: ["duhok", "dohuk"], regions: ["iraq", "iq", "kurdistan", "kurdistan region"] },
    { key: "Kirkuk", aliases: ["kirkuk"], regions: ["iraq", "iq", "kurdistan"] },
    { key: "Zakho", aliases: ["zakho"], regions: ["iraq", "iq", "kurdistan", "kurdistan region"] },
    { key: "Halabja", aliases: ["halabja"], regions: ["iraq", "iq", "kurdistan", "kurdistan region"] },
    { key: "Oslo", aliases: ["oslo"], regions: ["norway", "norge", "no"] },
    { key: "Berlin", aliases: ["berlin"], regions: ["germany", "deutschland", "de"] },
    { key: "Stockholm", aliases: ["stockholm"], regions: ["sweden", "sverige", "se"] },
    { key: "London", aliases: ["london"], regions: ["united kingdom", "uk", "gb", "england"] },
    { key: "Online", aliases: ["online", "remote"], regions: [] },
  ];
  // Unrecognized or conflicting place names stay as search queries, without a guessed pin.
  return references.find(reference => reference.aliases.includes(city)
    && regions.every(region => reference.regions.includes(region)))?.key;
}

export function getServiceMapInfo(location: string): ServiceMapInfo {
  const coordinateLocation = parseCoordinateLocation(location);
  if (coordinateLocation) {
    return coordinateLocation;
  }

  const normalizedKey = normalizeLocationKey(location);
  return (normalizedKey ? CITY_MAP_INFO[normalizedKey] : undefined)
    ?? { area: location, address: `${location} area`, coordinates: "Approximate", query: location };
}
