import { Platform } from 'react-native';
import * as Location from 'expo-location';
import { supabase } from '@/lib/supabase/client';
import { requestPublicJsonUrl } from '@/lib/api/client';
import { CITY_LOOKUP_CONFIGURATION } from './cityLookupConfig';

export type CityLocation = { city: string; country: string; latitude: number; longitude: number };
export const CITY_LOOKUP_UNAVAILABLE = 'The city service is temporarily unavailable. Your entries are kept. Try again shortly.';
export const LOCATION_UNAVAILABLE = 'Your phone could not get a location. Try again or enter your city and country.';
export const LOCATION_DENIED = 'Allow location access to detect your city automatically.';

export function validCoordinates(latitude: unknown, longitude: unknown): boolean {
  return typeof latitude === 'number' && typeof longitude === 'number'
    && Number.isFinite(latitude) && Number.isFinite(longitude)
    && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
}

export function formatCityCountry(result: { city: string; country: string } | null) {
  if (!result || result.city.trim().length < 2 || result.country.trim().length < 2) return '';
  return `${result.city.trim()}, ${result.country.trim()}`;
}

export function resolveWithin<T>(operation: Promise<T>, timeoutMs: number): Promise<T | undefined> {
  return new Promise(resolve => {
    const timeout = setTimeout(() => resolve(undefined), timeoutMs);
    operation.then(value => { clearTimeout(timeout); resolve(value); }, () => { clearTimeout(timeout); resolve(undefined); });
  });
}

export async function locatePhone(isCurrent: () => boolean) {
  // A system permission prompt belongs to the person, not a four-second network timer.
  const permission = await Location.requestForegroundPermissionsAsync();
  if (!isCurrent()) return null;
  if (permission.status !== 'granted') throw new Error(LOCATION_DENIED);
  const position = await resolveWithin(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), 12_000);
  if (!isCurrent()) return null;
  if (position && validCoordinates(position.coords.latitude, position.coords.longitude)) return position.coords;
  // A recent approximate position is sufficient for selecting a city, never for tracking.
  const recent = await resolveWithin(Location.getLastKnownPositionAsync({ maxAge: 300_000, requiredAccuracy: 5_000 }), 2_000);
  if (!isCurrent()) return null;
  if (recent && validCoordinates(recent.coords.latitude, recent.coords.longitude)) return recent.coords;
  throw new Error(LOCATION_UNAVAILABLE);
}

function nativePlace(place: Location.LocationGeocodedAddress | undefined) {
  const city = place?.city?.trim() || place?.subregion?.trim() || place?.district?.trim() || '';
  const country = place?.country?.trim() || place?.isoCountryCode?.trim() || '';
  return formatCityCountry({ city, country }) ? { city, country } : null;
}

async function lookupGateway(body: { city: string; country: string } | { latitude: number; longitude: number }, isCurrent: () => boolean): Promise<CityLocation | null> {
  if (!isCurrent()) throw new Error(CITY_LOOKUP_UNAVAILABLE);
  const config = CITY_LOOKUP_CONFIGURATION;
  if (!config || config.supabaseUrl !== process.env.EXPO_PUBLIC_SUPABASE_URL?.trim()) throw new Error(CITY_LOOKUP_UNAVAILABLE);
  const url = new URL(config.url);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/v1/city') throw new Error(CITY_LOOKUP_UNAVAILABLE);
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session?.access_token || !isCurrent()) throw new Error(CITY_LOOKUP_UNAVAILABLE);
  try {
    const payload = await requestPublicJsonUrl<{ result?: CityLocation | null; attribution?: string }>(config.url, {
      method: 'POST', timeoutMs: 20_000, redirect: 'error',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session.access_token}` },
      body: JSON.stringify(body),
    });
    if (payload.attribution !== 'OpenStreetMap') throw new Error(CITY_LOOKUP_UNAVAILABLE);
    if (payload.result === null) return null;
    const result = payload.result;
    if (!result || typeof result.city !== 'string' || typeof result.country !== 'string'
      || !formatCityCountry(result) || !validCoordinates(result.latitude, result.longitude)) throw new Error(CITY_LOOKUP_UNAVAILABLE);
    return result;
  } catch { throw new Error(CITY_LOOKUP_UNAVAILABLE); }
}

export async function resolveCityCountry(latitude: number, longitude: number, isCurrent: () => boolean) {
  if (!validCoordinates(latitude, longitude)) throw new Error(LOCATION_UNAVAILABLE);
  if (Platform.OS !== 'web') {
    const places = await resolveWithin(Location.reverseGeocodeAsync({ latitude, longitude }), 6_000);
    const place = nativePlace(places?.[0]);
    if (place) return place;
  }
  return lookupGateway({ latitude: Number(latitude.toFixed(2)), longitude: Number(longitude.toFixed(2)) }, isCurrent);
}

export async function resolveManualCityCountry(query: string, isCurrent: () => boolean): Promise<CityLocation | null> {
  const parts = query.normalize('NFC').split(',').map(part => part.trim());
  if (parts.length !== 2 || parts.some(part => part.length < 2 || part.length > 80 || !/^[\p{L}\p{M} .'\u2019\u2010-\u2015-]+$/u.test(part))) return null;
  return lookupGateway({ city: parts[0], country: parts[1] }, isCurrent);
}
