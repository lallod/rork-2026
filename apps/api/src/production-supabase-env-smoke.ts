process.env.NODE_ENV = "production";
process.env.DATABASE_URL = process.env.DATABASE_URL ?? "postgresql://smoke:smoke@127.0.0.1:5432/smoke";
process.env.JWT_SECRET = process.env.JWT_SECRET ?? "production-smoke-secret-value-at-least-32-chars";
process.env.CORS_ORIGIN = process.env.CORS_ORIGIN ?? "https://kurdlove.example";
process.env.MEDIA_STORAGE_PROVIDER = "supabase";
process.env.MEDIA_PUBLIC_BASE_URL = "";
process.env.SUPABASE_URL = process.env.SUPABASE_URL ?? "https://eauapgyhgzzasibwfxpp.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.signature";
process.env.SUPABASE_STORAGE_BUCKET = process.env.SUPABASE_STORAGE_BUCKET ?? "media";
process.env.EXPO_PUSH_DELIVERY_ENABLED = process.env.EXPO_PUSH_DELIVERY_ENABLED ?? "false";

const { env, validateRuntimeEnv } = await import("./lib/env.js");

validateRuntimeEnv();

if (env.mediaStorageProvider !== "supabase") {
  throw new Error("Production Supabase env smoke did not use MEDIA_STORAGE_PROVIDER=supabase.");
}

if (env.mediaPublicBaseUrl.trim()) {
  throw new Error("Production Supabase env smoke should not require MEDIA_PUBLIC_BASE_URL.");
}

if (env.expoPushDeliveryEnabled) {
  throw new Error("Production Supabase env smoke should keep Expo push delivery disabled until native push rollout.");
}

console.log(JSON.stringify({
  status: "ok",
  mediaStorageProvider: env.mediaStorageProvider,
  supabaseStorageBucket: env.supabaseStorageBucket,
  requiresMediaPublicBaseUrl: false,
  expoPushDeliveryEnabled: env.expoPushDeliveryEnabled,
}, null, 2));
