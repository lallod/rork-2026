import { env } from "./lib/env.js";
import { assertSupabaseServiceRoleKey } from "./lib/supabase-service-role.js";

type SupabaseBucket = {
  id?: string;
  name?: string;
  public?: boolean;
};

const shouldCreateBucket = process.argv.includes("--create");

function getStorageConfig() {
  const supabaseUrl = env.supabaseUrl.trim().replace(/\/$/, "");
  const serviceRoleKey = env.supabaseServiceRoleKey.trim();
  const bucket = env.supabaseStorageBucket.trim();

  if (env.mediaStorageProvider !== "supabase") {
    throw new Error("MEDIA_STORAGE_PROVIDER must be set to supabase before checking Supabase Storage.");
  }
  if (!supabaseUrl) {
    throw new Error("SUPABASE_URL is required.");
  }
  if (!serviceRoleKey) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is required.");
  }
  assertSupabaseServiceRoleKey(serviceRoleKey);
  if (!bucket) {
    throw new Error("SUPABASE_STORAGE_BUCKET is required.");
  }

  return { supabaseUrl, serviceRoleKey, bucket };
}

async function requestStorage(path: string, init?: RequestInit) {
  const { supabaseUrl, serviceRoleKey } = getStorageConfig();
  return fetch(`${supabaseUrl}/storage/v1${path}`, {
    ...init,
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      "Content-Type": "application/json",
      ...init?.headers,
    },
  });
}

async function getBucket() {
  const { bucket } = getStorageConfig();
  const response = await requestStorage(`/bucket/${encodeURIComponent(bucket)}`);
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    // Supabase Storage returns 400 with statusCode "404" in the body for missing buckets
    try {
      const parsed = JSON.parse(body) as { statusCode?: string | number };
      if (String(parsed.statusCode) === "404") {
        return null;
      }
    } catch {
      // not JSON — fall through to the error below
    }
    throw new Error(`Could not read Supabase Storage bucket (${response.status})${body ? `: ${body}` : ""}`);
  }

  return response.json() as Promise<SupabaseBucket>;
}

async function createBucket() {
  const { bucket } = getStorageConfig();
  const response = await requestStorage("/bucket", {
    method: "POST",
    body: JSON.stringify({
      name: bucket,
      id: bucket,
      public: true,
      file_size_limit: env.mediaUploadMaxBytes,
      allowed_mime_types: [
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/gif",
        "audio/mp4",
        "audio/m4a",
        "audio/x-m4a",
        "audio/webm",
        "audio/wav",
        "audio/x-wav",
        "audio/mpeg",
        "audio/aac",
      ],
    }),
  });

  if (!response.ok && response.status !== 409) {
    const body = await response.text().catch(() => "");
    throw new Error(`Could not create Supabase Storage bucket (${response.status})${body ? `: ${body}` : ""}`);
  }

  return getBucket();
}

async function main() {
  const { bucket } = getStorageConfig();
  let bucketInfo = await getBucket();
  let createdBucket = false;

  if (!bucketInfo && shouldCreateBucket) {
    bucketInfo = await createBucket();
    createdBucket = true;
  }

  if (!bucketInfo) {
    throw new Error(`Supabase Storage bucket "${bucket}" does not exist. Run pnpm api:storage:create after setting service role env, or create it in Supabase Dashboard.`);
  }

  if (bucketInfo.public !== true) {
    throw new Error(`Supabase Storage bucket "${bucket}" must be public for current media URL flow.`);
  }

  console.log(JSON.stringify({
    status: "ok",
    bucket: bucketInfo.name ?? bucketInfo.id ?? bucket,
    public: bucketInfo.public,
    created: createdBucket,
  }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
