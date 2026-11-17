#!/usr/bin/env node

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const args = process.argv.slice(2);

function argValue(name, fallback = "") {
  const index = args.indexOf(name);
  return index === -1 ? fallback : args[index + 1] || fallback;
}

function printHelp() {
  console.log(`Usage:
  node scripts/synthetic-photo-pool-status.cjs
  node scripts/synthetic-photo-pool-status.cjs --photos-per-profile 4

Reads Supabase and reports whether the hosted synthetic photo pool can cover all synthetic profiles.
It does not write data or upload images.
`);
}

if (args.includes("--help") || args.includes("-h")) {
  printHelp();
  process.exit(0);
}

function numberValue(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function runSupabaseQuery(sql) {
  const tempDir = path.join(process.cwd(), ".tmp");
  fs.mkdirSync(tempDir, { recursive: true });
  const tempSqlPath = path.join(tempDir, `synthetic-photo-pool-status-${process.pid}-${Date.now()}.sql`);
  fs.writeFileSync(tempSqlPath, sql, "utf8");
  const useDirectTarget = Boolean(
    process.env.SUPABASE_TARGET_PROJECT_REF && process.env.SUPABASE_TARGET_DB_HOST,
  );
  const result = useDirectTarget
    ? spawnSync(process.execPath, [
      path.join(process.cwd(), "scripts", "supabase-target-read-query.cjs"),
      "--file",
      tempSqlPath,
    ], {
      cwd: process.cwd(),
      encoding: "utf8",
      shell: false,
      stdio: "pipe",
      env: process.env,
    })
    : spawnSync("supabase", ["db", "query", "--linked", "--file", tempSqlPath], {
      cwd: process.cwd(),
      encoding: "utf8",
      shell: true,
      stdio: "pipe",
    });
  fs.rmSync(tempSqlPath, { force: true });

  if (result.status !== 0) {
    process.stderr.write(result.stderr || result.stdout || result.error?.message || "Supabase query failed.");
    throw new Error("Supabase query failed.");
  }

  const jsonStart = result.stdout.indexOf("{");
  const jsonEnd = result.stdout.lastIndexOf("}");
  if (jsonStart === -1 || jsonEnd === -1) {
    throw new Error("Supabase query did not return JSON output.");
  }
  const parsed = JSON.parse(result.stdout.slice(jsonStart, jsonEnd + 1));
  return parsed.rows?.[0] ?? {};
}

const photosPerProfile = Math.max(1, Math.min(6, numberValue(argValue("--photos-per-profile", "4"), 4)));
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
profile_gender as (
  select lower(btrim(gender)) as normalized_gender, count(*)::bigint as required_profiles
  from public.profiles
  where is_synthetic_user = true and deleted_at is null
  group by lower(btrim(gender))
),
capacity_gender as (
  select normalized_gender, sum(profile_capacity)::bigint as available_profiles
  from complete_identities
  group by normalized_gender
),
gender_safety as (
  select count(*) filter (where coalesce(cg.available_profiles, 0) < pg.required_profiles)::integer as under_capacity_genders
  from profile_gender pg
  left join capacity_gender cg using (normalized_gender)
),
stats as (
  select
    (select count(*) from public.profiles where is_synthetic_user = true and deleted_at is null) as synthetic_profiles,
    (select count(*) from complete_identities) as complete_identities,
    (select coalesce(sum(photo_count), 0) from complete_identities) as available_pool_photos,
    (select coalesce(sum(profile_capacity * ${photosPerProfile}), 0) from complete_identities) as total_pool_capacity,
    (select under_capacity_genders from gender_safety) as under_capacity_genders,
    (select count(*) from public.synthetic_profile_photo_assignments) as current_assignments,
    (select count(distinct user_id) from public.synthetic_profile_photo_assignments) as assigned_profiles,
    (select count(*) from storage.objects where bucket_id = 'profile-photos' and name like 'synthetic/%') as old_synthetic_storage_files,
    (select coalesce(sum(coalesce((metadata->>'size')::bigint, 0)), 0) from storage.objects where bucket_id = 'profile-photos' and name like 'synthetic/%') as old_synthetic_storage_bytes
)
select
  synthetic_profiles,
  complete_identities,
  available_pool_photos,
  total_pool_capacity,
  under_capacity_genders,
  current_assignments,
  assigned_profiles,
  old_synthetic_storage_files,
  old_synthetic_storage_bytes,
  ${photosPerProfile}::integer as photos_per_profile,
  (synthetic_profiles * ${photosPerProfile})::bigint as required_assignments,
  ceil((synthetic_profiles * ${photosPerProfile})::numeric / 80)::integer as recommended_min_pool_photos,
  (total_pool_capacity >= (synthetic_profiles * ${photosPerProfile}) and under_capacity_genders = 0) as has_enough_capacity
from stats;
`;

const row = runSupabaseQuery(sql);

const bytes = Number(row.old_synthetic_storage_bytes || 0);
const gb = bytes / 1024 / 1024 / 1024;
const enough = row.has_enough_capacity === true || row.has_enough_capacity === "true";

console.log("Synthetic hosted photo pool status");
console.log(`- synthetic profiles: ${row.synthetic_profiles}`);
console.log(`- photos per profile: ${row.photos_per_profile}`);
console.log(`- required assignments: ${row.required_assignments}`);
console.log(`- hosted pool photos: ${row.available_pool_photos}`);
console.log(`- complete identities: ${row.complete_identities}`);
console.log(`- gender groups without enough capacity: ${row.under_capacity_genders}`);
console.log(`- recommended minimum pool photos: ${row.recommended_min_pool_photos}`);
console.log(`- total pool capacity: ${row.total_pool_capacity}`);
console.log(`- current assignments: ${row.current_assignments}`);
console.log(`- assigned profiles: ${row.assigned_profiles}`);
console.log(`- old synthetic storage: ${row.old_synthetic_storage_files} files / ${gb.toFixed(2)} GB`);
console.log(`- ready for assign+sync: ${enough ? "yes" : "no"}`);

if (!enough) {
  console.log("\nNext action: add hosted pool images, then run synthetic:photo-pool:import with --apply --assign --sync.");
  process.exitCode = 1;
}
