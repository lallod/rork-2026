#!/usr/bin/env node

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = process.cwd();
const args = process.argv.slice(2);
const bucket = "profile-photos";
const defaultPrefix = "synthetic/";

function argValue(name, fallback = "") {
  const index = args.indexOf(name);
  return index === -1 ? fallback : args[index + 1] || fallback;
}

function hasFlag(name) {
  return args.includes(name);
}

function numberValue(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function printHelp() {
  console.log(`Usage:
  pnpm synthetic:photo-pool:cleanup-legacy-storage
  pnpm synthetic:photo-pool:cleanup-legacy-storage -- --apply --confirm-delete-legacy-synthetic-storage

Dry-run is the default. The apply mode deletes old Supabase Storage objects under
profile-photos/synthetic/ only after hosted pool assignment and sync are complete.
It never deletes profiles.
`);
}

if (hasFlag("--help") || hasFlag("-h")) {
  printHelp();
  process.exit(0);
}

function runLinkedQuery(sql) {
  const tempDir = path.join(root, ".tmp");
  fs.mkdirSync(tempDir, { recursive: true });
  const sqlPath = path.join(tempDir, `synthetic-photo-pool-cleanup-${process.pid}-${Date.now()}.sql`);
  fs.writeFileSync(sqlPath, sql, "utf8");
  const result = spawnSync("supabase", ["db", "query", "--linked", "--file", sqlPath], {
    cwd: root,
    encoding: "utf8",
    shell: true,
    stdio: "pipe",
  });
  fs.rmSync(sqlPath, { force: true });

  if (result.status !== 0) {
    process.stderr.write(result.stderr || result.stdout || result.error?.message || "Supabase query failed.");
    throw new Error("Could not query linked Supabase project.");
  }

  const jsonStart = result.stdout.indexOf("{");
  const jsonEnd = result.stdout.lastIndexOf("}");
  if (jsonStart === -1 || jsonEnd === -1) {
    throw new Error("Supabase query did not return JSON output.");
  }
  return JSON.parse(result.stdout.slice(jsonStart, jsonEnd + 1)).rows ?? [];
}

function sqlLiteral(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function readCleanupStats(prefix, photosPerProfile) {
  const sql = `
with pool_rows as (
  select
    identity_key,
    image_slot,
    case lower(btrim(presentation_gender)) when 'woman' then 'female' when 'man' then 'male' else lower(btrim(presentation_gender)) end as normalized_gender,
    max_profile_assignments
  from public.synthetic_photo_pool
  where status = 'available'
    and deleted_at is null
    and identity_key is not null
    and image_slot between 0 and ${photosPerProfile - 1}
    and (external_url is not null or storage_path is not null)
),
complete_identities as (
  select identity_key, normalized_gender, min(max_profile_assignments)::bigint as profile_capacity, count(*)::bigint as photo_count
  from pool_rows
  group by identity_key, normalized_gender
  having count(*) = ${photosPerProfile}
    and count(distinct image_slot) = ${photosPerProfile}
    and min(image_slot) = 0
    and max(image_slot) = ${photosPerProfile - 1}
),
stats as (
  select
    (select count(*) from public.profiles where is_synthetic_user = true and deleted_at is null) as synthetic_profiles,
    (select count(*) from complete_identities) as complete_identities,
    (select coalesce(sum(photo_count), 0) from complete_identities) as available_pool_photos,
    (select coalesce(sum(profile_capacity * ${photosPerProfile}), 0) from complete_identities) as total_pool_capacity,
    (select count(*) from public.synthetic_profile_photo_assignments) as current_assignments,
    (select count(distinct user_id) from public.synthetic_profile_photo_assignments) as assigned_profiles,
    (select count(*) from public.profile_photos pp join public.profiles p on p.user_id = pp.user_id where p.is_synthetic_user = true and pp.deleted_at is null and pp.external_url is not null) as synthetic_external_profile_photo_rows,
    (select count(*) from public.profile_photos pp join public.profiles p on p.user_id = pp.user_id where coalesce(p.is_synthetic_user, false) = false and pp.deleted_at is null and pp.storage_path like ${sqlLiteral(prefix + "%")}) as real_profile_photo_rows_using_legacy_synthetic,
    (select count(*) from public.media_assets ma join public.profiles p on p.user_id = ma.owner_id where coalesce(p.is_synthetic_user, false) = false and ma.deleted_at is null and ma.storage_path like ${sqlLiteral(prefix + "%")}) as real_media_asset_rows_using_legacy_synthetic,
    (select count(*) from storage.objects where bucket_id = ${sqlLiteral(bucket)} and name like ${sqlLiteral(prefix + "%")}) as old_synthetic_storage_files,
    (select coalesce(sum(coalesce((metadata->>'size')::bigint, 0)), 0) from storage.objects where bucket_id = ${sqlLiteral(bucket)} and name like ${sqlLiteral(prefix + "%")}) as old_synthetic_storage_bytes
)
select
  *,
  ${photosPerProfile}::integer as photos_per_profile,
  (synthetic_profiles * ${photosPerProfile})::bigint as required_assignments,
  (total_pool_capacity >= (synthetic_profiles * ${photosPerProfile})) as has_enough_capacity
from stats;
`;
  return runLinkedQuery(sql)[0] ?? {};
}

function readObjectNames(prefix, limit) {
  const sql = `
select name
from storage.objects
where bucket_id = ${sqlLiteral(bucket)}
  and name like ${sqlLiteral(prefix + "%")}
order by name
limit ${Math.max(1, limit)};
`;
  return runLinkedQuery(sql).map((row) => String(row.name || "")).filter(Boolean);
}

function readObjectNamesPage(prefix, limit, offset) {
  const sql = `
select name
from storage.objects
where bucket_id = ${sqlLiteral(bucket)}
  and name like ${sqlLiteral(prefix + "%")}
order by name
limit ${Math.max(1, limit)}
offset ${Math.max(0, offset)};
`;
  return runLinkedQuery(sql).map((row) => String(row.name || "")).filter(Boolean);
}

function readAllObjectNames(prefix, total, pageSize) {
  const objectNames = [];
  for (let offset = 0; offset < total; offset += pageSize) {
    const page = readObjectNamesPage(prefix, Math.min(pageSize, total - offset), offset);
    objectNames.push(...page);
    console.log(`- loaded ${objectNames.length}/${total} legacy object names`);
    if (page.length === 0) break;
  }
  return objectNames;
}

function printStats(stats) {
  const bytes = Number(stats.old_synthetic_storage_bytes || 0);
  console.log("Legacy synthetic storage cleanup status");
  console.log(`- synthetic profiles: ${stats.synthetic_profiles}`);
  console.log(`- photos per profile: ${stats.photos_per_profile}`);
  console.log(`- required assignments: ${stats.required_assignments}`);
  console.log(`- hosted pool photos: ${stats.available_pool_photos}`);
  console.log(`- complete hosted identities: ${stats.complete_identities}`);
  console.log(`- total pool capacity: ${stats.total_pool_capacity}`);
  console.log(`- current assignments: ${stats.current_assignments}`);
  console.log(`- assigned profiles: ${stats.assigned_profiles}`);
  console.log(`- synthetic external profile photo rows: ${stats.synthetic_external_profile_photo_rows}`);
  console.log(`- real profile photo rows using legacy synthetic path: ${stats.real_profile_photo_rows_using_legacy_synthetic}`);
  console.log(`- real media asset rows using legacy synthetic path: ${stats.real_media_asset_rows_using_legacy_synthetic}`);
  console.log(`- old synthetic storage: ${stats.old_synthetic_storage_files} files / ${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`);
}

function blockersFor(stats) {
  const blockers = [];
  const syntheticProfiles = Number(stats.synthetic_profiles || 0);
  const requiredAssignments = Number(stats.required_assignments || 0);
  const assignedProfiles = Number(stats.assigned_profiles || 0);
  const currentAssignments = Number(stats.current_assignments || 0);
  const syntheticExternalRows = Number(stats.synthetic_external_profile_photo_rows || 0);
  const realProfileLegacyRows = Number(stats.real_profile_photo_rows_using_legacy_synthetic || 0);
  const realMediaLegacyRows = Number(stats.real_media_asset_rows_using_legacy_synthetic || 0);
  const hasEnoughCapacity = stats.has_enough_capacity === true || stats.has_enough_capacity === "true";

  if (!hasEnoughCapacity) blockers.push("Hosted pool capacity is not enough yet.");
  if (assignedProfiles < syntheticProfiles) blockers.push("Not every synthetic profile has hosted pool assignments yet.");
  if (currentAssignments < requiredAssignments) blockers.push("Hosted pool assignments are below required count.");
  if (syntheticExternalRows < requiredAssignments) blockers.push("profile_photos has not been synced to hosted external URLs for every synthetic profile photo.");
  if (realProfileLegacyRows > 0) blockers.push("At least one real profile_photo row still points at the legacy synthetic storage path.");
  if (realMediaLegacyRows > 0) blockers.push("At least one real media_asset row still points at the legacy synthetic storage path.");
  return blockers;
}

function loadSupabaseClient() {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "https://eauapgyhgzzasibwfxpp.supabase.co";
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is required for apply mode.");
  }

  const supabaseJsPath = require.resolve("@supabase/supabase-js", {
    paths: [path.join(root, "apps", "web")],
  });
  const { createClient } = require(supabaseJsPath);
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

async function removeObjects(objectNames, batchSize) {
  const supabase = loadSupabaseClient();
  let deleted = 0;
  for (let index = 0; index < objectNames.length; index += batchSize) {
    const batch = objectNames.slice(index, index + batchSize);
    const { error } = await supabase.storage.from(bucket).remove(batch);
    if (error) throw new Error(`Storage delete failed: ${error.message}`);
    deleted += batch.length;
    console.log(`- deleted ${deleted}/${objectNames.length}`);
  }
}

async function main() {
  const prefix = argValue("--prefix", defaultPrefix).replace(/^\/+/, "").replace(/\/?$/, "/");
  const sampleLimit = Math.max(1, numberValue(argValue("--sample", "10"), 10));
  const maxDelete = Math.max(1, numberValue(argValue("--max-delete", "100000"), 100000));
  const batchSize = Math.max(1, Math.min(100, numberValue(argValue("--batch-size", "100"), 100)));
  const photosPerProfile = Math.max(1, Math.min(6, numberValue(argValue("--photos-per-profile", "4"), 4)));
  const apply = hasFlag("--apply");

  if (prefix !== defaultPrefix) {
    throw new Error("This cleanup is locked to profile-photos/synthetic/. Do not pass a custom prefix.");
  }

  const stats = readCleanupStats(prefix, photosPerProfile);
  printStats(stats);

  const samples = readObjectNames(prefix, sampleLimit);
  if (samples.length) {
    console.log("\nSample legacy objects:");
    for (const sample of samples) console.log(`- ${sample}`);
  }

  const blockers = blockersFor(stats);
  if (blockers.length) {
    console.log("\nBlocked:");
    for (const blocker of blockers) console.log(`- ${blocker}`);
    process.exit(1);
  }

  const oldFiles = Number(stats.old_synthetic_storage_files || 0);
  if (!oldFiles) {
    console.log("\nNo old synthetic storage objects found.");
    return;
  }

  if (!apply) {
    console.log("\nDry-run passed. Add --apply --confirm-delete-legacy-synthetic-storage to delete legacy synthetic storage objects.");
    return;
  }

  if (!hasFlag("--confirm-delete-legacy-synthetic-storage")) {
    throw new Error("--apply requires --confirm-delete-legacy-synthetic-storage.");
  }

  const objectNames = readAllObjectNames(prefix, Math.min(oldFiles, maxDelete), 1000);
  if (objectNames.length !== oldFiles && objectNames.length >= maxDelete) {
    throw new Error(`Refusing partial cleanup: ${oldFiles} objects exist, but --max-delete is ${maxDelete}.`);
  }

  await removeObjects(objectNames, batchSize);
  console.log("\nLegacy synthetic storage cleanup complete.");
}

main().catch((error) => {
  console.error(error?.message || error);
  process.exit(1);
});
