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
  Oslo: { area: "Oslo center", address: "Sentrum, Oslo", coordinates: "59.9139, 10.7522", latitude: 59.9139, longitude: 10.7522, zoom: 13, query: "Sentrum Oslo" },
  Berlin: { area: "Berlin city", address: "Mitte, Berlin", coordinates: "52.5200, 13.4050", latitude: 52.52, longitude: 13.405, zoom: 12, query: "Mitte Berlin" },
  Stockholm: { area: "Stockholm city", address: "Norrmalm, Stockholm", coordinates: "59.3293, 18.0686", latitude: 59.3293, longitude: 18.0686, zoom: 13, query: "Norrmalm Stockholm" },
  Online: { area: "Online service", address: "Available through in-app chat", coordinates: "Remote", query: "Online service" },
};

function normalizeLocationKey(location: string) {
  const value = location.trim().toLowerCase();
  if (!value) return undefined;
  if (value.includes("oslo")) return "Oslo";
  if (value.includes("berlin")) return "Berlin";
  if (value.includes("stockholm")) return "Stockholm";
  if (value.includes("online") || value.includes("remote")) return "Online";
  return undefined;
}

export function getServiceMapInfo(location: string): ServiceMapInfo {
  const normalizedKey = normalizeLocationKey(location);
  return (normalizedKey ? CITY_MAP_INFO[normalizedKey] : undefined)
    ?? { area: location, address: `${location} area`, coordinates: "Approximate", query: location };
}
