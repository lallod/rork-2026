#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");
const { Entry } = require("@napi-rs/keyring");
const { Client } = require("pg");

const root = process.cwd();
const catalogPath = path.join(root, "artifacts", "bashur-50", "PROFILE_CATALOG.csv");
const manifestPath = path.join(root, "docs", "bashur-50-hosted-manifest.csv");
const defaultBaseUrl = "https://kurdlove-synthetic-photo-pool.autoviken.chatgpt.site/synthetic-pool-bashur50";
const batchKey = "BASHUR_50";
const args = process.argv.slice(2);
const allowedPhotoCategories = new Set(["portrait", "full_body", "lifestyle", "travel", "culture", "service", "other"]);

const cityCoordinates = {
  Akre: [36.75, 43.89],
  Amedi: [37.09, 43.49],
  Chamchamal: [35.53, 44.83],
  Duhok: [36.87, 42.99],
  Erbil: [36.19, 44.01],
  Halabja: [35.18, 45.99],
  Kalar: [34.63, 45.32],
  Kirkuk: [35.47, 44.39],
  Koya: [36.08, 44.63],
  Ranya: [36.26, 44.88],
  Rawanduz: [36.62, 44.54],
  Shaqlawa: [36.41, 44.33],
  Soran: [36.65, 44.54],
  Sulaymaniyah: [35.56, 45.44],
  Zakho: [37.15, 42.69],
};

const interestSets = [
  ["Kurdish culture", "Kurdish pop", "Coffee", "Photography"],
  ["Govend / Halparke / Shayi", "Kurdish cinema", "Travel", "Cooking"],
  ["Newroz", "Kurdish history", "Reading", "Hiking & nature"],
  ["Dolma / Yaprakh", "Brinj û Fasolya", "Family gatherings", "Music"],
  ["Daf / tanbur / saz", "Dengbêj & stran", "Football", "Fitness"],
  ["Kurdish poetry", "Traditional clothing", "Art", "Movies & series"],
];

function loadLocalTargetContext() {
  const envPath = path.join(root, ".env.local");
  if (!fs.existsSync(envPath)) return;
  const allowedKeys = new Set([
    "SUPABASE_TARGET_PROJECT_REF",
    "SUPABASE_TARGET_DB_HOST",
    "SUPABASE_TARGET_CONFIRM",
  ]);
  for (const rawLine of fs.readFileSync(envPath, "utf8").split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/u.exec(line);
    if (!match || !allowedKeys.has(match[1]) || process.env[match[1]]) continue;
    let value = match[2].trim();
    if (
      value.length >= 2
      && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
    ) value = value.slice(1, -1);
    process.env[match[1]] = value;
  }
}

function argValue(name, fallback = "") {
  const index = args.indexOf(name);
  return index === -1 ? fallback : args[index + 1] || fallback;
}

function hasFlag(name) {
  return args.includes(name);
}

function parseCsvLine(line) {
  const values = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    const next = line[index + 1];
    if (quoted && character === '"' && next === '"') {
      current += '"';
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === "," && !quoted) {
      values.push(current);
      current = "";
    } else {
      current += character;
    }
  }
  values.push(current);
  return values;
}

function readCsv(filePath) {
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/u).filter(Boolean);
  const columns = parseCsvLine(lines[0] || "");
  return lines.slice(1).map((line) => {
    const values = parseCsvLine(line);
    return Object.fromEntries(columns.map((column, index) => [column, values[index] || ""]));
  });
}

function unique(values) {
  return [...new Set(values.map((value) => String(value || "").trim()).filter(Boolean))];
}

function birthDateFor(age, index) {
  const year = new Date().getUTCFullYear() - Number(age);
  const month = String((index % 8) + 1).padStart(2, "0");
  const day = String(((index * 7) % 20) + 1).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function educationFor(occupation) {
  const text = String(occupation || "").toLowerCase();
  if (/student/u.test(text)) return "University student";
  if (/doctor|dentist|pharmacist|engineer|architect|teacher|lawyer|designer|developer/u.test(text)) {
    return "University education";
  }
  return "Professional training";
}

function profileInterests(row, index) {
  return unique([row.hobby, ...interestSets[index % interestSets.length]]).slice(0, 5);
}

function cultureFor(row) {
  const dialects = unique(String(row.dialects || "").split(/[;|/]/u));
  return {
    dialect: dialects[0] || "Sorani",
    tribe: "Prefer not to say",
    traditionalDance: ["Govend / Halparke"],
    favoriteKurdishFood: [],
    favoriteKurdishMusic: ["Kurdish pop", "Traditional / folk"],
    kurdishValues: [],
    kurdishHeroes: [],
    motherTongueLevel: "native",
    otherLanguages: unique(["Kurdish", "Arabic", "English"]),
    newrozCelebration: "",
    diasporaGeneration: "homeland",
    connectionToHomeland: "I live in Kurdistan",
  };
}

function datingFor(row) {
  return {
    lookingFor: "serious",
    relationshipStatus: "single",
    bodyType: "average",
    smoking: "never",
    drinking: "never",
    religion: "Prefer not to say",
    religiousLevel: "cultural",
    wantsChildren: "maybe",
    familyOriented: true,
    loveLanguage: "quality_time",
    dealbreakers: [],
    idealDate: "Coffee, a relaxed walk, and an honest conversation.",
    greenFlags: [],
    preferredMinAge: 18,
    preferredMaxAge: 50,
    preferredMaxDistanceKm: 10000,
    genderPreferences: row.gender === "female" ? ["male"] : ["female"],
    regionPreferences: [],
  };
}

function readProfiles() {
  const rows = readCsv(catalogPath);
  return rows.map((row, index) => {
    const coordinates = cityCoordinates[row.city];
    const interests = profileInterests(row, index);
    const bio = `${row.display_name} from ${row.city}, interested in ${interests.slice(0, 2).join(" and ")}.`;
    const about = `I live in ${row.city} and work as a ${String(row.occupation).toLowerCase()}. I value family, Kurdish identity, kindness, and clear intentions. In my free time I enjoy ${interests.join(", ").toLowerCase()}.`;
    return {
      identityKey: row.profile_id,
      photoIdentityKey: row.profile_id,
      displayName: row.display_name,
      birthDate: birthDateFor(row.age, index),
      gender: row.gender,
      city: row.city,
      country: "Iraq",
      latitude: coordinates?.[0],
      longitude: coordinates?.[1],
      region: "Kurdistan Region",
      hometown: row.city_kurdish || row.city,
      bio,
      about,
      occupation: row.occupation,
      education: educationFor(row.occupation),
      interests,
      culture: cultureFor(row),
      dating: datingFor(row),
    };
  });
}

function readPhotos(baseUrl) {
  return readCsv(manifestPath).map((row) => ({
    filename: row.filename,
    externalUrl: `${baseUrl}/${encodeURI(row.filename).replace(/'/g, "%27")}`,
    identityKey: row.identity_key,
    imageSlot: Number(row.image_slot),
    category: row.category,
    presentationGender: row.presentation_gender,
    countryScope: unique(String(row.country_scope || "global").split(/[;|]/u)),
    tags: unique(String(row.tags || "").split(/[;|]/u)),
    maxProfileAssignments: Number(row.max_profile_assignments),
  }));
}

function validate(profiles, photos, baseUrl) {
  const failures = [];
  const profileIds = new Set();
  const photoGroups = new Map();
  const genderCounts = { female: 0, male: 0 };
  for (const profile of profiles) {
    if (!/^B50-\d{3}$/u.test(profile.identityKey)) failures.push(`Invalid profile key: ${profile.identityKey}`);
    if (profileIds.has(profile.identityKey)) failures.push(`Duplicate profile key: ${profile.identityKey}`);
    profileIds.add(profile.identityKey);
    if (!(profile.gender in genderCounts)) failures.push(`Invalid gender for ${profile.identityKey}`);
    else genderCounts[profile.gender] += 1;
    if (!Number.isFinite(profile.latitude) || !Number.isFinite(profile.longitude)) failures.push(`Missing coordinates for ${profile.identityKey}`);
    if (profile.interests.length < 3) failures.push(`Too few interests for ${profile.identityKey}`);
    if (profile.bio.trim().length < 12 || profile.about.trim().length < 24) failures.push(`Incomplete text for ${profile.identityKey}`);
  }
  for (const photo of photos) {
    if (!profileIds.has(photo.identityKey)) failures.push(`Photo has unknown identity: ${photo.identityKey}`);
    if (!allowedPhotoCategories.has(photo.category)) failures.push(`Invalid photo category: ${photo.category}`);
    if (!Number.isInteger(photo.imageSlot) || photo.imageSlot < 0 || photo.imageSlot > 3) failures.push(`Invalid photo slot: ${photo.filename}`);
    if (!photo.externalUrl.startsWith(`${baseUrl}/`)) failures.push(`Invalid hosted URL: ${photo.filename}`);
    if (photo.maxProfileAssignments !== 1) failures.push(`Invalid assignment limit: ${photo.filename}`);
    if (!photo.tags.includes("disclosed_ai")) failures.push(`Missing disclosure tag: ${photo.filename}`);
    const group = photoGroups.get(photo.identityKey) || { slots: new Set(), genders: new Set() };
    group.slots.add(photo.imageSlot);
    group.genders.add(photo.presentationGender);
    photoGroups.set(photo.identityKey, group);
  }
  for (const profile of profiles) {
    const group = photoGroups.get(profile.identityKey);
    if (!group || group.slots.size !== 4) failures.push(`${profile.identityKey} does not have four photos`);
    if (!group || group.genders.size !== 1 || !group.genders.has(profile.gender)) failures.push(`${profile.identityKey} has a photo gender mismatch`);
  }
  if (profiles.length !== 50) failures.push(`Expected 50 profiles; found ${profiles.length}`);
  if (photos.length !== 200) failures.push(`Expected 200 photos; found ${photos.length}`);
  if (photoGroups.size !== 50) failures.push(`Expected 50 photo identities; found ${photoGroups.size}`);
  if (genderCounts.female !== 25 || genderCounts.male !== 25) failures.push(`Expected 25/25 genders; found ${genderCounts.female}/${genderCounts.male}`);
  if (failures.length) throw new Error(failures.slice(0, 30).join("\n"));
  return { genderCounts, photoIdentityCount: photoGroups.size };
}

function requireTarget(projectRef, host) {
  if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) throw new Error("SUPABASE_TARGET_PROJECT_REF must be a 20-character project ref");
  const confirmedProjectRef = argValue("--confirm-project", process.env.SUPABASE_TARGET_CONFIRM || "");
  if (confirmedProjectRef !== projectRef) throw new Error("--confirm-project or SUPABASE_TARGET_CONFIRM must exactly match the target project ref");
  if (!host || !host.endsWith(".pooler.supabase.com")) throw new Error("SUPABASE_TARGET_DB_HOST must be a Supabase pooler host");
  if (argValue("--confirm-batch") !== batchKey) throw new Error(`Use --confirm-batch ${batchKey} for database writes`);
}

async function upsertPhotos(client, photos) {
  for (const photo of photos) {
    await client.query(
      `insert into public.synthetic_photo_pool (
         external_url, identity_key, image_slot, category, presentation_gender,
         country_scope, tags, max_profile_assignments, status
       ) values ($1, $2, $3, $4, $5, $6::text[], $7::text[], $8, 'available')
       on conflict (identity_key, image_slot)
         where identity_key is not null and image_slot is not null and deleted_at is null
       do update set
         external_url = excluded.external_url,
         category = excluded.category,
         presentation_gender = excluded.presentation_gender,
         country_scope = excluded.country_scope,
         tags = excluded.tags,
         max_profile_assignments = excluded.max_profile_assignments,
         status = 'available'`,
      [
        photo.externalUrl,
        photo.identityKey,
        photo.imageSlot,
        photo.category,
        photo.presentationGender,
        photo.countryScope,
        photo.tags,
        photo.maxProfileAssignments,
      ],
    );
  }
}

async function upsertProfiles(client, profiles) {
  for (const profile of profiles) {
    await client.query(
      `insert into public.beta_synthetic_profiles (
         identity_key, photo_identity_key, batch_key, display_name, birth_date, gender, city, country,
         latitude, longitude, region, hometown, bio, about, occupation, education,
         interests, culture, dating, status
       ) values (
         $1, $2, $3, $4, $5::date, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16,
         $17::text[], $18::jsonb, $19::jsonb, 'paused'
       ) on conflict (identity_key) do update set
         photo_identity_key = excluded.photo_identity_key,
         batch_key = excluded.batch_key,
         display_name = excluded.display_name,
         birth_date = excluded.birth_date,
         gender = excluded.gender,
         city = excluded.city,
         country = excluded.country,
         latitude = excluded.latitude,
         longitude = excluded.longitude,
         region = excluded.region,
         hometown = excluded.hometown,
         bio = excluded.bio,
         about = excluded.about,
         occupation = excluded.occupation,
         education = excluded.education,
         interests = excluded.interests,
         culture = excluded.culture,
         dating = excluded.dating,
         updated_at = now()`,
      [
        profile.identityKey,
        profile.photoIdentityKey,
        batchKey,
        profile.displayName,
        profile.birthDate,
        profile.gender,
        profile.city,
        profile.country,
        profile.latitude,
        profile.longitude,
        profile.region,
        profile.hometown,
        profile.bio,
        profile.about,
        profile.occupation,
        profile.education,
        profile.interests,
        JSON.stringify(profile.culture),
        JSON.stringify(profile.dating),
      ],
    );
  }
}

async function activateProfiles(client, profileIds, existingActiveCount, availableBefore, maxProfiles) {
  const newActivations = profileIds.length - existingActiveCount;
  const neededPauses = Math.max(0, availableBefore + newActivations - maxProfiles);
  let pausedKeys = [];
  if (neededPauses > 0) {
    const candidates = await client.query(
      `select identity_key
       from public.beta_synthetic_profiles
       where status = 'available' and not (identity_key = any($1::text[]))
       order by (
         select count(*) from public.beta_synthetic_profiles peer
         where peer.photo_identity_key = beta_synthetic_profiles.photo_identity_key
           and peer.status = 'available'
       ) desc, created_at asc, identity_key desc
       limit $2`,
      [profileIds, neededPauses],
    );
    if (candidates.rows.length !== neededPauses) {
      throw new Error(`Need ${neededPauses} replacement candidates; found ${candidates.rows.length}`);
    }
    pausedKeys = candidates.rows.map((row) => row.identity_key);
    await client.query(
      `update public.beta_synthetic_profiles set status = 'paused', updated_at = now()
       where identity_key = any($1::text[])`,
      [pausedKeys],
    );
  }
  await client.query(
    `update public.beta_synthetic_profiles set status = 'available', updated_at = now()
     where identity_key = any($1::text[])`,
    [profileIds],
  );
  return pausedKeys;
}

async function main() {
  loadLocalTargetContext();
  const apply = hasFlag("--apply");
  const activate = hasFlag("--activate");
  const enable = hasFlag("--enable");
  const baseUrl = String(argValue("--base-url", defaultBaseUrl)).replace(/\/+$/u, "");
  const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF || "";
  const host = process.env.SUPABASE_TARGET_DB_HOST || "";
  const profiles = readProfiles();
  const photos = readPhotos(baseUrl);
  const summary = validate(profiles, photos, baseUrl);

  if (!apply) {
    console.log(JSON.stringify({
      ok: true,
      mode: "plan",
      batch: batchKey,
      projectRef: projectRef || "not-configured",
      profiles: profiles.length,
      femaleProfiles: summary.genderCounts.female,
      maleProfiles: summary.genderCounts.male,
      photoIdentities: summary.photoIdentityCount,
      hostedPhotos: photos.length,
      hostedBaseUrl: baseUrl,
      initialProfileStatus: "paused",
      activationReplacementCount: activate ? 50 : 0,
      enable,
      authUsersCreated: 0,
      emailAddressesUsed: 0,
      humanConsentRowsCreated: 0,
      databaseWrites: false,
    }, null, 2));
    return;
  }

  requireTarget(projectRef, host);
  if (enable && !activate) throw new Error("--enable requires --activate");
  const password = new Entry("kurdlove-supabase", projectRef).getPassword();
  if (!password) throw new Error("Supabase database credential is missing");
  const client = new Client({
    host,
    port: 5432,
    user: `postgres.${projectRef}`,
    password,
    database: "postgres",
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 20_000,
  });
  await client.connect();

  try {
    await client.query("begin");
    const profileIds = profiles.map((profile) => profile.identityKey);
    const existingActive = await client.query(
      `select count(*)::integer as count from public.beta_synthetic_profiles
       where identity_key = any($1::text[]) and status = 'available'`,
      [profileIds],
    );
    const existingActiveCount = existingActive.rows[0].count;
    const availableBeforeResult = await client.query(
      `select count(*)::integer as count from public.beta_synthetic_profiles where status = 'available'`,
    );
    const availableBefore = availableBeforeResult.rows[0].count;
    const settings = await client.query(
      `select enabled, max_profiles from public.beta_synthetic_pool_settings
       where singleton = true for update`,
    );
    if (!settings.rows.length) throw new Error("Synthetic pool settings row is missing");

    if (enable) {
      await client.query(
        `update public.beta_synthetic_pool_settings
         set enabled = true,
             max_profiles = greatest(max_profiles, $1),
             updated_by = null,
             updated_at = now()
         where singleton = true`,
        [profiles.length],
      );
    }
    const poolSettingsResult = await client.query(
      `select enabled, max_profiles from public.beta_synthetic_pool_settings
       where singleton = true`,
    );
    const poolSettings = poolSettingsResult.rows[0];

    await upsertPhotos(client, photos);
    await upsertProfiles(client, profiles);
    const pausedKeys = activate
      ? await activateProfiles(client, profileIds, existingActiveCount, availableBefore, poolSettings.max_profiles)
      : [];

    const verification = await client.query(
      `select
         count(*)::integer as profiles,
         count(*) filter (where status = 'available')::integer as available,
         count(*) filter (where status = 'paused')::integer as paused,
         count(*) filter (where gender = 'female')::integer as female,
         count(*) filter (where gender = 'male')::integer as male
       from public.beta_synthetic_profiles
       where identity_key = any($1::text[])`,
      [profileIds],
    );
    const photoVerification = await client.query(
      `select count(*)::integer as photos, count(distinct identity_key)::integer as identities
       from public.synthetic_photo_pool
       where identity_key = any($1::text[]) and image_slot between 0 and 3
         and status = 'available' and deleted_at is null`,
      [profileIds],
    );
    const verified = verification.rows[0];
    const verifiedPhotos = photoVerification.rows[0];
    const availableAfterResult = await client.query(
      `select count(*)::integer as count from public.beta_synthetic_profiles where status = 'available'`,
    );
    const availableAfter = availableAfterResult.rows[0].count;
    if (
      verified.profiles !== 50
      || verified.female !== 25
      || verified.male !== 25
      || verifiedPhotos.photos !== 200
      || verifiedPhotos.identities !== 50
      || (activate && verified.available !== 50)
    ) throw new Error(`Post-import verification failed: ${JSON.stringify({ verified, verifiedPhotos })}`);
    const expectedAvailableAfter = availableBefore - pausedKeys.length + (profiles.length - existingActiveCount);
    if (availableAfter !== expectedAvailableAfter) {
      throw new Error(`Available profile count changed unexpectedly: expected ${expectedAvailableAfter}, found ${availableAfter}`);
    }
    if (availableAfter > poolSettings.max_profiles) {
      throw new Error(`Available profiles exceed the configured maximum: ${availableAfter}/${poolSettings.max_profiles}`);
    }

    await client.query(
      `insert into public.admin_actions (admin_id, action, target_type, metadata)
       values (null, $1, 'beta_synthetic_pool', $2::jsonb)`,
      [
        activate ? "activate_bashur_50_disclosed_ai_profiles" : "stage_bashur_50_disclosed_ai_profiles",
        JSON.stringify({
          batch: batchKey,
          profiles: 50,
          female: 25,
          male: 25,
          hostedPhotos: 200,
          availableBefore,
          availableAfter,
          maxProfiles: poolSettings.max_profiles,
          poolEnabled: poolSettings.enabled,
          pausedReplacements: pausedKeys,
          disclosed: true,
          isolatedFromAuth: true,
          authUsersCreated: 0,
          activated: activate,
          enabled: enable,
        }),
      ],
    );
    await client.query("commit");
    console.log(JSON.stringify({
      ok: true,
      mode: "apply",
      projectRef,
      batch: batchKey,
      ...verified,
      photos: verifiedPhotos.photos,
      photoIdentities: verifiedPhotos.identities,
      pausedReplacementProfiles: pausedKeys.length,
      availableProfilesBefore: availableBefore,
      availableProfilesAfter: availableAfter,
      maxProfiles: poolSettings.max_profiles,
      poolEnabled: poolSettings.enabled,
      isolatedFromAuth: true,
      activated: activate,
    }, null, 2));
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
