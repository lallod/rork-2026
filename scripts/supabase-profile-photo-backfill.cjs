const crypto = require("node:crypto");
const { Entry } = require("@napi-rs/keyring");
const { Client } = require("pg");
const sharp = require("sharp");
const { loadLocalTargetContext } = require("./lib/load-local-target-context.cjs");

loadLocalTargetContext();

const apply = process.argv.includes("--apply");
const limitArgument = process.argv.find((value) => value.startsWith("--limit="));
const limit = Math.min(Math.max(Number.parseInt(limitArgument?.split("=")[1] || "50", 10) || 50, 1), 50);
const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const host = process.env.SUPABASE_TARGET_DB_HOST;
const requiredApplyPhrase = "MIGRATE_REAL_PROFILE_PHOTOS_KEEP_ORIGINALS";

if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) throw new Error("Invalid Supabase target project ref");
if (!host || !host.endsWith(".pooler.supabase.com")) throw new Error("Invalid Supabase target database host");
if (apply && process.env.SUPABASE_TARGET_CONFIRM !== projectRef) {
  throw new Error("SUPABASE_TARGET_CONFIRM must exactly match the target project ref");
}
if (apply && process.env.MEDIA_BACKFILL_CONFIRM !== requiredApplyPhrase) {
  throw new Error(`MEDIA_BACKFILL_CONFIRM must equal ${requiredApplyPhrase}`);
}

const baseUrl = `https://${projectRef}.supabase.co`;
const databasePassword = new Entry("kurdlove-supabase", projectRef).getPassword();
const serviceRoleKey = new Entry("kurdlove-supabase-service-role", projectRef).getPassword();
if (!databasePassword || !serviceRoleKey) throw new Error("Required Supabase credentials are unavailable");

const VARIANT_SPECS = [
  { kind: "full", maxEdge: 1440, byteBudget: 1024 * 1024, qualities: [78, 68, 58, 48, 38, 28] },
  { kind: "card", maxEdge: 720, byteBudget: 512 * 1024, qualities: [74, 64, 54, 44, 34, 24] },
  { kind: "avatar", maxEdge: 256, byteBudget: 192 * 1024, qualities: [70, 60, 50, 40, 30, 22] },
  { kind: "blur", maxEdge: 48, byteBudget: 64 * 1024, qualities: [45, 35, 25] },
];

function deterministicUuid(value) {
  const bytes = crypto.createHash("sha256").update(value).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function sha256(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function storageObjectUrl(path, authenticated = false) {
  const safePath = path.split("/").map(encodeURIComponent).join("/");
  return `${baseUrl}/storage/v1/object/${authenticated ? "authenticated/" : ""}profile-photos/${safePath}`;
}

async function downloadSource(path) {
  const response = await fetch(storageObjectUrl(path, true), {
    headers: { apikey: serviceRoleKey, authorization: `Bearer ${serviceRoleKey}` },
  });
  if (!response.ok) throw new Error(`Could not read legacy profile photo (${response.status})`);
  const contentLength = Number(response.headers.get("content-length") || 0);
  if (contentLength > 20 * 1024 * 1024) throw new Error("Legacy profile photo exceeds the 20 MB migration limit");
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length === 0 || buffer.length > 20 * 1024 * 1024) throw new Error("Legacy profile photo has an invalid size");
  return buffer;
}

async function createVariant(source, spec) {
  for (const quality of spec.qualities) {
    let pipeline = sharp(source, { failOn: "warning", limitInputPixels: 40_000_000 })
      .rotate()
      .resize({ width: spec.maxEdge, height: spec.maxEdge, fit: "inside", withoutEnlargement: true });
    if (spec.kind === "blur") pipeline = pipeline.blur(3);
    const { data, info } = await pipeline
      .jpeg({ quality, mozjpeg: true, chromaSubsampling: "4:2:0" })
      .toBuffer({ resolveWithObject: true });
    if (data.length <= spec.byteBudget) {
      return {
        kind: spec.kind,
        buffer: data,
        byteSize: data.length,
        pixelWidth: info.width,
        pixelHeight: info.height,
        contentSha256: sha256(data),
      };
    }
  }
  throw new Error(`${spec.kind} variant could not be reduced to its byte budget`);
}

async function prepareVariants(candidate) {
  const source = await downloadSource(candidate.storage_path);
  const metadata = await sharp(source, { failOn: "warning", limitInputPixels: 40_000_000 }).metadata();
  const longestEdge = Math.max(metadata.width || 0, metadata.height || 0);
  if (longestEdge < 320) throw new Error("Legacy source is smaller than the 320 px minimum");

  const uploadId = deterministicUuid(`${projectRef}:${candidate.id}:${candidate.storage_path}:pipeline-v2`);
  const variants = [];
  for (const spec of VARIANT_SPECS) {
    const prepared = await createVariant(source, spec);
    variants.push({
      ...prepared,
      storagePath: `${candidate.user_id}/v2/${uploadId}/${spec.kind}.jpg`,
      mimeType: "image/jpeg",
    });
  }
  return { uploadId, sourceBytes: source.length, variants };
}

async function uploadVariant(variant) {
  const response = await fetch(storageObjectUrl(variant.storagePath), {
    method: "POST",
    headers: {
      apikey: serviceRoleKey,
      authorization: `Bearer ${serviceRoleKey}`,
      "content-type": "image/jpeg",
      "cache-control": "max-age=300",
      "x-upsert": "false",
    },
    body: variant.buffer,
  });
  if (response.ok) return true;

  if (response.status === 400 || response.status === 409) {
    const existing = await downloadSource(variant.storagePath);
    if (sha256(existing) === variant.contentSha256) return false;
  }
  const body = await response.text().catch(() => "");
  throw new Error(`Variant upload failed (${response.status}): ${body.slice(0, 300)}`);
}

async function removeNewVariant(path) {
  const response = await fetch(storageObjectUrl(path), {
    method: "DELETE",
    headers: { apikey: serviceRoleKey, authorization: `Bearer ${serviceRoleKey}` },
  });
  if (!response.ok && response.status !== 404) {
    throw new Error(`Could not compensate newly uploaded variant (${response.status})`);
  }
}

async function commitMigration(candidate, prepared) {
  const response = await fetch(`${baseUrl}/rest/v1/rpc/service_commit_profile_photo_legacy_migration`, {
    method: "POST",
    headers: {
      apikey: serviceRoleKey,
      authorization: `Bearer ${serviceRoleKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      target_photo_id: candidate.id,
      expected_old_storage_path: candidate.storage_path,
      migration_upload_id: prepared.uploadId,
      variants_value: prepared.variants.map(({ buffer, ...variant }) => variant),
    }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Migration commit failed (${response.status}): ${body.message || body.error || "unknown error"}`);
  if (!Array.isArray(body) || !body[0]?.migration_id) throw new Error("Migration commit returned an invalid response");
  return body[0];
}

async function loadCandidates(client) {
  const result = await client.query(
    `select
       photo.id,
       photo.user_id,
       photo.media_asset_id,
       photo.storage_path,
       photo.status::text as photo_status,
       profile.status::text as profile_status
     from public.profile_photos photo
     join public.profiles profile on profile.user_id = photo.user_id
     join public.media_assets asset on asset.id = photo.media_asset_id
     where photo.deleted_at is null
       and profile.deleted_at is null
       and asset.deleted_at is null
       and profile.status::text = 'active'
       and profile.is_synthetic_user = false
       and photo.external_url is null
       and photo.storage_path is not null
       and coalesce(asset.metadata->>'pipelineVersion', '') <> '2'
       and not exists (
         select 1 from public.media_variants variant
         where variant.media_asset_id = asset.id and variant.deleted_at is null
       )
     order by photo.user_id, photo.sort_order, photo.created_at
     limit $1`,
    [limit],
  );
  return result.rows;
}

async function assertSafeFlags(client) {
  const result = await client.query(
    `select key, enabled from public.feature_flags
     where key in ('media_pipeline_v2', 'photo_blur_enabled', 'media_moderation_pending', 'media_cleanup_enabled')`,
  );
  const enabled = result.rows.filter((row) => row.enabled).map((row) => row.key);
  if (enabled.length > 0) throw new Error(`Backfill requires media rollout flags to remain off: ${enabled.join(", ")}`);
}

async function main() {
  const client = new Client({
    host,
    port: 5432,
    user: `postgres.${projectRef}`,
    password: databasePassword,
    database: "postgres",
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 20_000,
  });
  await client.connect();

  const report = { ok: true, mode: apply ? "apply" : "dry_run", projectRef, candidates: 0, prepared: 0, committed: 0, blocked: 0, sourceBytes: 0, projectedVariantBytes: 0, originalsRetained: true, rows: [] };
  try {
    await assertSafeFlags(client);
    const candidates = await loadCandidates(client);
    report.candidates = candidates.length;

    for (const candidate of candidates) {
      try {
        const prepared = await prepareVariants(candidate);
        const projectedBytes = prepared.variants.reduce((sum, variant) => sum + variant.byteSize, 0);
        report.prepared += 1;
        report.sourceBytes += prepared.sourceBytes;
        report.projectedVariantBytes += projectedBytes;

        if (!apply) {
          report.rows.push({ photoId: candidate.id, ready: true, sourceBytes: prepared.sourceBytes, projectedVariantBytes: projectedBytes });
          continue;
        }

        const uploadedThisRun = [];
        try {
          for (const variant of prepared.variants) {
            if (await uploadVariant(variant)) uploadedThisRun.push(variant.storagePath);
          }
          await commitMigration(candidate, prepared);
          report.committed += 1;
          report.rows.push({ photoId: candidate.id, committed: true, sourceBytes: prepared.sourceBytes, variantBytes: projectedBytes });
        } catch (error) {
          for (const path of uploadedThisRun.reverse()) {
            await removeNewVariant(path).catch(() => undefined);
          }
          throw error;
        }
      } catch (error) {
        report.blocked += 1;
        report.rows.push({ photoId: candidate.id, ready: false, error: error instanceof Error ? error.message : String(error) });
      }
    }
  } finally {
    await client.end();
  }

  if (report.blocked > 0) report.ok = false;
  console.log(JSON.stringify(report));
  if (!report.ok) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
