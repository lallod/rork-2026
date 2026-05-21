export type ServiceMapInfo = {
  area: string;
  address: string;
  coordinates: string;
  query: string;
};

const CITY_MAP_INFO: Record<string, ServiceMapInfo> = {
  Oslo: { area: "Oslo center", address: "Sentrum, Oslo", coordinates: "59.9139, 10.7522", query: "Sentrum Oslo" },
  Berlin: { area: "Berlin city", address: "Mitte, Berlin", coordinates: "52.5200, 13.4050", query: "Mitte Berlin" },
  Stockholm: { area: "Stockholm city", address: "Norrmalm, Stockholm", coordinates: "59.3293, 18.0686", query: "Norrmalm Stockholm" },
  Online: { area: "Online service", address: "Available through in-app chat", coordinates: "Remote", query: "Online service" },
};

export function getServiceMapInfo(location: string): ServiceMapInfo {
  return CITY_MAP_INFO[location] ?? { area: location, address: `${location} area`, coordinates: "Approximate", query: location };
}
