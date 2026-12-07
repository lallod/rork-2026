export type CityLookupConfiguration = { url: string; supabaseUrl: string };

// Enabled only after the scoped endpoint has passed its hosted acceptance checks.
export const CITY_LOOKUP_CONFIGURATION: CityLookupConfiguration | null = {
  url: 'https://kurdlove-city-staging.lalo-peshawa.workers.dev/v1/city',
  supabaseUrl: 'https://jajzwkfwuoxkvisvznet.supabase.co',
};
