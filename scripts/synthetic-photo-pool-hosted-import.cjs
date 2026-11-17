#!/usr/bin/env node

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const args = process.argv.slice(2);
const IMAGE_EXTENSIONS = new Set([".avif", ".jpg", ".jpeg", ".png", ".webp"]);

function argValue(name, fallback = "") {
  const index = args.indexOf(name);
  return index === -1 ? fallback : args[index + 1] || fallback;
}

function hasFlag(name) {
  return args.includes(name);
}

function printHelp() {
  console.log(`Usage:
  node scripts/synthetic-photo-pool-hosted-import.cjs --base-url https://your-host.com/synthetic-pool-realistic-pilot --dir sites/synthetic-photo-pool-host/public/synthetic-pool-realistic-pilot
  node scripts/synthetic-photo-pool-hosted-import.cjs --base-url https://your-host.com/synthetic-pool-realistic-pilot --manifest docs/synthetic-photo-pool-realistic-pilot-hosted-manifest.csv --apply

Options:
  --base-url <url>        Public HTTPS URL where the pool files are hosted.
  --dir <path>            Local folder to scan for .webp/.jpg/.png/.avif files.
  --manifest <path>       CSV with filename,identity_key,image_slot,category,presentation_gender,country_scope,tags,max_profile_assignments.
  --apply                 Write rows to Supabase with supabase db query --linked.
  --assign                After import, assign pool images to synthetic profiles.
  --sync                  After assignment, sync profile_photos from the pool.
  --photos-per-profile N  Defaults to 4.
  --target-profiles N     Capacity target used by the dry-run summary. Defaults to 6900.
  --verify-sample N       On --apply, verify this many hosted images first. Defaults to 24.
  --verify-all            On --apply, verify every hosted image first.
  --skip-host-verify      Skip the hosted image reachability check.

Dry-run is the default. The script never uploads image files; it only stores hosted URLs.
`);
}

if (hasFlag("--help") || hasFlag("-h")) {
  printHelp();
  process.exit(0);
}

function cleanBaseUrl(value) {
  const trimmed = String(value || "").trim().replace(/\/+$/, "");
  if (!/^https:\/\//i.test(trimmed)) {
    throw new Error("--base-url must be an HTTPS URL.");
  }
  return trimmed;
}

function isPlaceholderHost(value) {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return host === "example.com" || host === "example.org" || host === "example.net" || host.endsWith(".test") || host.endsWith(".localhost");
  } catch {
    return true;
  }
}

function csvCells(line) {
  const cells = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const next = line[index + 1];
    if (char === '"' && quoted && next === '"') {
      current += '"';
      index += 1;
      continue;
    }
    if (char === '"') {
      quoted = !quoted;
      continue;
    }
    if (char === "," && !quoted) {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  cells.push(current.trim());
  return cells;
}

function readManifest(filePath) {
  const absolute = path.resolve(process.cwd(), filePath);
  if (!fs.existsSync(absolute)) throw new Error(`Manifest not found: ${absolute}`);
  const lines = fs.readFileSync(absolute, "utf8").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const header = csvCells(lines[0] || "").map((cell) => cell.toLowerCase());
  const indexOf = (name) => header.indexOf(name);
  const filenameIndex = indexOf("filename");
  if (filenameIndex === -1) throw new Error("Manifest must include a filename column.");

  return lines.slice(1).map((line) => {
    const cells = csvCells(line);
    const value = (name, fallback = "") => {
      const index = indexOf(name);
      return index === -1 ? fallback : String(cells[index] || fallback).trim();
    };
    const filename = cells[filenameIndex];
    const derivedIdentity = identityFromFilename(filename);
    return {
      filename,
      identityKey: value("identity_key", derivedIdentity.identityKey),
      imageSlot: numberValue(value("image_slot", String(derivedIdentity.imageSlot)), derivedIdentity.imageSlot),
      category: value("category", "portrait"),
      presentationGender: value("presentation_gender"),
      countryScope: splitList(value("country_scope", "global")),
      tags: splitList(value("tags")),
      maxProfileAssignments: numberValue(value("max_profile_assignments"), 80),
    };
  });
}

function scanDirectory(dirPath) {
  const absolute = path.resolve(process.cwd(), dirPath);
  if (!fs.existsSync(absolute)) throw new Error(`Directory not found: ${absolute}`);
  return fs.readdirSync(absolute, { withFileTypes: true })
    .filter((entry) => entry.isFile() && IMAGE_EXTENSIONS.has(path.extname(entry.name).toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((entry) => {
      const identity = identityFromFilename(entry.name);
      return {
        filename: entry.name,
        identityKey: identity.identityKey,
        imageSlot: identity.imageSlot,
        category: categoryFromFilename(entry.name),
        presentationGender: genderFromFilename(entry.name),
        countryScope: ["global"],
        tags: [],
        maxProfileAssignments: 80,
      };
    });
}

function genderFromFilename(filename) {
  const lower = String(filename || "").toLowerCase();
  if (lower.includes("-woman-") || lower.includes("-female-")) return "female";
  if (lower.includes("-man-") || lower.includes("-male-")) return "male";
  return "";
}

function identityFromFilename(filename) {
  const extension = path.extname(String(filename || ""));
  const stem = path.basename(String(filename || ""), extension);
  const match = stem.match(/^(.+)-([1-6])-[^-].*$/);
  return match
    ? { identityKey: match[1], imageSlot: Number(match[2]) - 1 }
    : { identityKey: "", imageSlot: -1 };
}

function categoryFromFilename(filename) {
  const lower = filename.toLowerCase();
  if (lower.includes("travel")) return "travel";
  if (lower.includes("body") || lower.includes("full")) return "full_body";
  if (lower.includes("life") || lower.includes("cafe") || lower.includes("street")) return "lifestyle";
  if (lower.includes("culture") || lower.includes("newroz")) return "culture";
  return "portrait";
}

function splitList(value) {
  return String(value || "")
    .split(/[;|]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function numberValue(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function sqlLiteral(value) {
  if (value === null || value === undefined || value === "") return "null";
  return `'${String(value).replace(/'/g, "''")}'`;
}

function sqlTextArray(values) {
  const clean = values.map((value) => String(value || "").trim()).filter(Boolean);
  if (!clean.length) return "'{}'::text[]";
  return `array[${clean.map(sqlLiteral).join(",")}]::text[]`;
}

function buildSql(rows, baseUrl) {
  if (!rows.length) throw new Error("No pool images found.");
  const values = rows.map((row) => {
    const filename = String(row.filename || "").trim().replace(/^\/+/, "");
    if (!filename) throw new Error("Pool row is missing filename.");
    if (!IMAGE_EXTENSIONS.has(path.extname(filename).toLowerCase())) {
      throw new Error(`Unsupported image extension: ${filename}`);
    }
    if (!row.identityKey || !/^[a-z0-9][a-z0-9_-]*$/i.test(row.identityKey)) {
      throw new Error(`Pool row has an invalid identity_key: ${filename}`);
    }
    if (!Number.isInteger(row.imageSlot) || row.imageSlot < 0 || row.imageSlot > 5) {
      throw new Error(`Pool row has an invalid image_slot: ${filename}`);
    }
    const url = `${baseUrl}/${encodeURI(filename).replace(/'/g, "%27")}`;
    return [
      sqlLiteral(url),
      sqlLiteral(row.identityKey),
      row.imageSlot,
      sqlLiteral(row.category || "portrait"),
      sqlLiteral(row.presentationGender || null),
      sqlTextArray(row.countryScope?.length ? row.countryScope : ["global"]),
      sqlTextArray(row.tags || []),
      Math.max(1, Math.min(1000, Number(row.maxProfileAssignments || 80))),
    ].join(",");
  });

  return `
insert into public.synthetic_photo_pool (
  external_url,
  identity_key,
  image_slot,
  category,
  presentation_gender,
  country_scope,
  tags,
  max_profile_assignments,
  status
)
values
${values.map((value) => `  (${value},'available')`).join(",\n")}
on conflict (identity_key, image_slot) where identity_key is not null and image_slot is not null and deleted_at is null
do update set
  external_url = excluded.external_url,
  identity_key = excluded.identity_key,
  image_slot = excluded.image_slot,
  category = excluded.category,
  presentation_gender = excluded.presentation_gender,
  country_scope = excluded.country_scope,
  tags = excluded.tags,
  max_profile_assignments = excluded.max_profile_assignments,
  status = 'available';
`.trim();
}

function validateIdentityGroups(rows, photosPerProfile) {
  const groups = new Map();
  for (const row of rows) {
    if (!row.identityKey) throw new Error(`Missing identity_key for ${row.filename}`);
    const group = groups.get(row.identityKey) || { slots: new Set(), genders: new Set(), capacities: [] };
    if (group.slots.has(row.imageSlot)) {
      throw new Error(`Duplicate image_slot ${row.imageSlot} for identity ${row.identityKey}`);
    }
    group.slots.add(row.imageSlot);
    const gender = String(row.presentationGender || "").trim().toLowerCase();
    const normalizedGender = gender === "woman" ? "female" : gender === "man" ? "male" : gender;
    if (!new Set(["female", "male"]).has(normalizedGender)) {
      throw new Error(`Identity ${row.identityKey} needs presentation_gender female or male.`);
    }
    group.genders.add(normalizedGender);
    group.capacities.push(Math.max(1, Math.min(1000, Number(row.maxProfileAssignments || 80))));
    groups.set(row.identityKey, group);
  }

  for (const [identityKey, group] of groups) {
    const expectedSlots = Array.from({ length: photosPerProfile }, (_, index) => index);
    if (group.slots.size !== photosPerProfile || expectedSlots.some((slot) => !group.slots.has(slot))) {
      throw new Error(`Identity ${identityKey} must have exactly slots 0-${photosPerProfile - 1}.`);
    }
    if (group.genders.size !== 1) {
      throw new Error(`Identity ${identityKey} must have one consistent presentation_gender.`);
    }
  }

  const totalAssignmentCapacity = [...groups.values()].reduce(
    (total, group) => total + (Math.min(...group.capacities) * photosPerProfile),
    0,
  );
  return { identityCount: groups.size, totalAssignmentCapacity };
}

function runSupabaseQuery(sql) {
  const tempDir = path.join(process.cwd(), ".tmp");
  fs.mkdirSync(tempDir, { recursive: true });
  const tempSqlPath = path.join(tempDir, `synthetic-photo-pool-import-${process.pid}-${Date.now()}.sql`);
  fs.writeFileSync(tempSqlPath, sql, "utf8");
  const result = spawnSync("supabase", ["db", "query", "--linked", "--file", tempSqlPath], {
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
  return result.stdout.trim();
}

function verifyHostedImages(baseUrl, manifestPath) {
  if (hasFlag("--skip-host-verify")) return;

  const verifyArgs = [
    path.join("scripts", "synthetic-photo-pool-verify-host.cjs"),
    "--base-url",
    baseUrl,
  ];

  if (manifestPath) {
    verifyArgs.push("--manifest", manifestPath);
  } else {
    verifyArgs.push("--dir", dirPath);
  }

  if (hasFlag("--verify-all")) {
    verifyArgs.push("--all");
  } else {
    verifyArgs.push("--sample", argValue("--verify-sample", "24"));
  }

  const result = spawnSync(process.execPath, verifyArgs, {
    cwd: process.cwd(),
    encoding: "utf8",
    shell: false,
    stdio: "inherit",
  });

  if (result.status !== 0) {
    throw new Error("Hosted image verification failed.");
  }
}

const baseUrl = cleanBaseUrl(argValue("--base-url", process.env.SYNTHETIC_PHOTO_POOL_BASE_URL || ""));
const manifestPath = argValue("--manifest");
const dirPath = argValue("--dir", "sites/synthetic-photo-pool-host/public/synthetic-pool-realistic-pilot");
const photosPerProfile = Math.max(1, Math.min(6, numberValue(argValue("--photos-per-profile", "4"), 4)));
const targetProfiles = Math.max(1, Math.floor(numberValue(argValue("--target-profiles", "6900"), 6900)));
const rows = manifestPath ? readManifest(manifestPath) : scanDirectory(dirPath);
const identitySummary = validateIdentityGroups(rows, photosPerProfile);
const sql = buildSql(rows, baseUrl);
const requiredPool = Math.ceil((targetProfiles * photosPerProfile) / 80);
const requiredAssignments = targetProfiles * photosPerProfile;
const totalAssignmentCapacity = identitySummary.totalAssignmentCapacity;

console.log(`Synthetic hosted photo pool import`);
console.log(`- source rows: ${rows.length}`);
console.log(`- coherent identities: ${identitySummary.identityCount}`);
console.log(`- base URL: ${baseUrl}`);
console.log(`- photos per profile: ${photosPerProfile}`);
console.log(`- target profiles: ${targetProfiles}`);
console.log(`- rough minimum pool size at max 80/profile-image: ${requiredPool}`);
console.log(`- manifest assignment capacity: ${totalAssignmentCapacity}/${requiredAssignments}`);

if (!hasFlag("--apply")) {
  console.log("\nDry-run only. Add --apply to write hosted URLs to Supabase.");
  if (totalAssignmentCapacity < requiredAssignments) {
    console.log(`Warning: this pool can cover ${totalAssignmentCapacity} assignments, below the required ${requiredAssignments}.`);
  }
  process.exit(0);
}

if (isPlaceholderHost(baseUrl)) {
  throw new Error("--apply requires the real hosted base URL, not a placeholder domain.");
}

verifyHostedImages(baseUrl, manifestPath);

console.log("\nWriting hosted pool URLs to Supabase...");
runSupabaseQuery(sql);

if (hasFlag("--assign")) {
  console.log("Assigning hosted pool images to synthetic profiles...");
  runSupabaseQuery(`select * from public.assign_synthetic_photo_pool(${photosPerProfile}, true);`);
}

if (hasFlag("--sync")) {
  console.log("Syncing synthetic profile_photos from hosted pool...");
  runSupabaseQuery("select * from public.sync_synthetic_profile_photos_from_pool();");
}

console.log("Synthetic hosted photo pool import complete.");
