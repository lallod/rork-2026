#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");
const { Entry } = require("@napi-rs/keyring");
const { Client } = require("pg");

function loadLocalTargetContext() {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const allowedKeys = new Set(["SUPABASE_TARGET_PROJECT_REF", "SUPABASE_TARGET_DB_HOST"]);
  for (const rawLine of fs.readFileSync(envPath, "utf8").split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/u.exec(line);
    if (!match || !allowedKeys.has(match[1]) || process.env[match[1]]) continue;
    let value = match[2].trim();
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) value = value.slice(1, -1);
    process.env[match[1]] = value;
  }
}

function parseCsvLine(line) {
  const values = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const next = line[index + 1];
    if (quoted && char === '"' && next === '"') {
      current += '"';
      index += 1;
      continue;
    }
    if (char === '"') {
      quoted = !quoted;
      continue;
    }
    if (!quoted && char === ",") {
      values.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  values.push(current);
  return values;
}

const CURATED_INTEREST_SETS = [
  ["Newroz", "Kurdish language", "Dolma / Yaprakh", "Travel"],
  ["Kurdish pop", "Govend / Halparke / Shayi", "Coffee", "Photography"],
  ["Kurdish history", "Kurdish cinema", "Reading", "Movies & series"],
  ["Daf / tanbur / saz", "Dengbêj & stran", "Fitness", "Football"],
  ["Kurdish poetry", "Traditional clothing", "Cooking", "Technology"],
  ["Brinj û Fasolya", "Kutilk / Kutilke", "Hiking & nature", "Travel"],
  ["Kubba / Kube", "Kurdish biryani", "Coffee", "Cooking"],
  ["Delîlo", "Şêxanî", "Photography", "Movies & series"],
  ["Çopî", "Bablekan", "Reading", "Fitness"],
  ["Kelane", "Kurdish pop", "Technology", "Football"],
];

function readCatalog() {
  const catalogPath = path.join(process.cwd(), "docs", "disclosed-ai-profile-200-catalog.csv");
  const lines = fs.readFileSync(catalogPath, "utf8").split(/\r?\n/u).filter(Boolean);
  const header = parseCsvLine(lines[0] || "");
  return lines.slice(1).map((line, index) => {
    const values = parseCsvLine(line);
    const row = Object.fromEntries(header.map((column, index) => [column, values[index] || ""]));
    return {
      ...row,
      age: Number(row.age),
      latitude: Number(row.latitude),
      longitude: Number(row.longitude),
      interests: [...CURATED_INTEREST_SETS[index % CURATED_INTEREST_SETS.length]],
    };
  });
}

function cultureFor(profile) {
  return {
    dialect: profile.dialect,
    tribe: "Prefer not to say",
    traditionalDance: ["Govend / Halparke"],
    favoriteKurdishFood: [],
    favoriteKurdishMusic: ["Kurdish pop", "Traditional / folk"],
    kurdishValues: [],
    kurdishHeroes: ["Kurdish artists"],
    motherTongueLevel: "fluent",
    otherLanguages: ["English"],
    newrozCelebration: "",
    diasporaGeneration: "second_generation",
    connectionToHomeland: "I visit sometimes",
  };
}

function datingFor(profile) {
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
    genderPreferences: profile.gender === "female" ? ["male"] : ["female"],
    regionPreferences: [],
  };
}

function validateCatalog(profiles) {
  const failures = [];
  const profileKeys = new Set();
  const photoUsage = new Map();
  const cityCounts = new Map();
  const genderCounts = { female: 0, male: 0 };
  for (const profile of profiles) {
    if (!/^AI200-\d{3}$/u.test(profile.slot_id)) failures.push(`Invalid profile key: ${profile.slot_id}`);
    if (!/^AI-[FM]-\d{2}$/u.test(profile.image_identity_key)) failures.push(`Invalid photo identity: ${profile.image_identity_key}`);
    if (profileKeys.has(profile.slot_id)) failures.push(`Duplicate profile key: ${profile.slot_id}`);
    profileKeys.add(profile.slot_id);
    if (!Object.hasOwn(genderCounts, profile.gender)) failures.push(`Invalid gender: ${profile.gender}`);
    else genderCounts[profile.gender] += 1;
    photoUsage.set(profile.image_identity_key, (photoUsage.get(profile.image_identity_key) || 0) + 1);
    const cityKey = `${profile.city}|${profile.country}`;
    cityCounts.set(cityKey, (cityCounts.get(cityKey) || 0) + 1);
    if (profile.interests.length < 3) failures.push(`${profile.slot_id} needs at least three interests`);
    if (!Number.isFinite(profile.latitude) || !Number.isFinite(profile.longitude)) failures.push(`${profile.slot_id} has invalid coordinates`);
  }
  if (profiles.length !== 200) failures.push(`Expected 200 profiles, found ${profiles.length}`);
  if (genderCounts.female !== 100 || genderCounts.male !== 100) failures.push(`Expected 100/100 genders, found ${genderCounts.female}/${genderCounts.male}`);
  if (cityCounts.size !== 50 || [...cityCounts.values()].some((count) => count !== 4)) failures.push("Expected 50 cities with four profiles each");
  if (photoUsage.size !== 20 || [...photoUsage.values()].some((count) => count !== 10)) failures.push("Expected 20 photo identities reused by 10 profiles each");
  if (failures.length) throw new Error(failures.slice(0, 20).join("\n"));
  return { genderCounts, cityCount: cityCounts.size, photoIdentityCount: photoUsage.size };
}

loadLocalTargetContext();
const args = new Set(process.argv.slice(2));
const apply = args.has("--apply");
const enable = args.has("--enable");
const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const confirmedProjectRef = process.env.SUPABASE_TARGET_CONFIRM;
const host = process.env.SUPABASE_TARGET_DB_HOST;
const profiles = readCatalog();
const summary = validateCatalog(profiles);

function requireTarget() {
  if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) throw new Error("SUPABASE_TARGET_PROJECT_REF must be a 20-character project ref");
  if (confirmedProjectRef !== projectRef) throw new Error("SUPABASE_TARGET_CONFIRM must exactly match the target project ref");
  if (!host || !host.endsWith(".pooler.supabase.com")) throw new Error("SUPABASE_TARGET_DB_HOST must be a Supabase pooler host");
  if (enable && !apply) throw new Error("--enable requires --apply");
}

async function main() {
  if (!apply) {
    console.log(JSON.stringify({ ok: true, mode: "plan", profiles: profiles.length, ...summary, images: 80, profilesPerImageIdentity: 10, enable: false }));
    return;
  }

  requireTarget();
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
    const expectedPhotoIdentities = [...new Set(profiles.map((profile) => profile.image_identity_key))];
    const photoResult = await client.query(
      `select identity_key, presentation_gender, count(*)::integer as photo_count,
              count(distinct image_slot)::integer as slot_count
       from public.synthetic_photo_pool
       where identity_key = any($1::text[]) and image_slot between 0 and 3
         and status = 'available' and deleted_at is null and nullif(trim(external_url), '') is not null
       group by identity_key, presentation_gender`,
      [expectedPhotoIdentities],
    );
    const photoGroups = new Map(photoResult.rows.map((row) => [row.identity_key, row]));
    for (const identityKey of expectedPhotoIdentities) {
      const group = photoGroups.get(identityKey);
      if (!group || group.photo_count !== 4 || group.slot_count !== 4) throw new Error(`${identityKey} does not have four available hosted photos`);
      const expectedGender = identityKey.startsWith("AI-F-") ? "female" : "male";
      if (group.presentation_gender !== expectedGender) throw new Error(`${identityKey} has the wrong presentation gender`);
    }

    for (const profile of profiles) {
      const bio = `${profile.display_name} enjoys ${profile.interests.slice(0, 2).join(" and ")} and values honest, respectful connection.`;
      const about = `I live in ${profile.city} and work as a ${profile.occupation.toLowerCase()}. Family, Kurdish identity, warmth, and clear intentions matter to me. I enjoy ${profile.interests.join(", ").toLowerCase()} and would like to meet someone kind and grounded.`;
      await client.query(
        `insert into public.beta_synthetic_profiles (
           identity_key, photo_identity_key, display_name, birth_date, gender, city, country, latitude, longitude,
           region, hometown, bio, about, occupation, education, interests, culture, dating, status
         ) values (
           $1, $2, $3, $4::date, $5, $6, $7, $8, $9, $10, 'Kurdistan', $11, $12, $13, $14,
           $15::text[], $16::jsonb, $17::jsonb, 'available'
         ) on conflict (identity_key) do update set
           photo_identity_key = excluded.photo_identity_key, display_name = excluded.display_name,
           birth_date = excluded.birth_date, gender = excluded.gender, city = excluded.city,
           country = excluded.country, latitude = excluded.latitude, longitude = excluded.longitude,
           region = excluded.region, hometown = excluded.hometown, bio = excluded.bio, about = excluded.about,
           occupation = excluded.occupation, education = excluded.education, interests = excluded.interests,
           culture = excluded.culture, dating = excluded.dating, status = 'available', updated_at = now()`,
        [
          profile.slot_id, profile.image_identity_key, profile.display_name, profile.birth_date, profile.gender,
          profile.city, profile.country, profile.latitude, profile.longitude, profile.region, bio, about,
          profile.occupation, profile.education, profile.interests, JSON.stringify(cultureFor(profile)),
          JSON.stringify(datingFor(profile)),
        ],
      );
    }

    const profileKeys = profiles.map((profile) => profile.slot_id);
    await client.query(
      `update public.beta_synthetic_profiles
       set status = 'paused', updated_at = now()
       where not (identity_key = any($1::text[])) and status <> 'paused'`,
      [profileKeys],
    );

    const eligible = await client.query(
      `select count(*)::integer as total,
              count(*) filter (where beta.gender = 'female')::integer as female,
              count(*) filter (where beta.gender = 'male')::integer as male,
              count(distinct concat_ws('|', beta.city, beta.country))::integer as cities,
              count(distinct beta.photo_identity_key)::integer as photo_identities
       from public.beta_synthetic_profiles beta
       where beta.status = 'available'
         and exists (
           select 1 from public.synthetic_photo_pool photo
           where photo.identity_key = beta.photo_identity_key and photo.presentation_gender = beta.gender
             and photo.image_slot between 0 and 3 and photo.status = 'available'
             and photo.deleted_at is null and nullif(trim(photo.external_url), '') is not null
           group by photo.identity_key
           having count(*) = 4 and count(distinct photo.image_slot) = 4
         )`,
    );
    const counts = eligible.rows[0];
    if (counts.total !== 200 || counts.female !== 100 || counts.male !== 100 || counts.cities !== 50 || counts.photo_identities !== 20) {
      throw new Error(`Eligibility mismatch: ${JSON.stringify(counts)}`);
    }

    if (enable) {
      await client.query(
        `update public.beta_synthetic_pool_settings
         set enabled = true, max_profiles = 200, updated_by = null, updated_at = now()
         where singleton = true`,
      );
    }
    await client.query(
      `insert into public.admin_actions (admin_id, action, target_type, metadata)
       values (null, $1, 'beta_synthetic_pool', $2::jsonb)`,
      [
        enable ? "seed_and_enable_disclosed_ai_profile_200" : "seed_disclosed_ai_profile_200",
        JSON.stringify({ profiles: 200, female: 100, male: 100, cities: 50, shared_photo_identities: 20, photos: 80, disclosed: true, isolated_from_auth: true, enabled: enable }),
      ],
    );
    await client.query("commit");
    console.log(JSON.stringify({ ok: true, mode: "apply", projectRef, ...counts, images: 80, isolatedFromAuth: true, enabled: enable }));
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
