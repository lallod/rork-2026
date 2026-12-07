const fs = require('node:fs');
const path = require('node:path');
const { Entry } = require('@napi-rs/keyring');
const { Client } = require('pg');

function loadLocalTargetContext() {
  const envPath = path.join(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return;
  const allowedKeys = new Set(['SUPABASE_TARGET_PROJECT_REF', 'SUPABASE_TARGET_DB_HOST']);
  for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/u.exec(line);
    if (!match || !allowedKeys.has(match[1]) || process.env[match[1]]) continue;
    let value = match[2].trim();
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) value = value.slice(1, -1);
    process.env[match[1]] = value;
  }
}

loadLocalTargetContext();

const rawArgs = process.argv.slice(2);
const args = new Set(rawArgs);
const apply = args.has('--apply');
const enable = args.has('--enable');
const countArgumentIndex = rawArgs.indexOf('--count');
const requestedCount = countArgumentIndex >= 0 ? Number.parseInt(rawArgs[countArgumentIndex + 1] ?? '', 10) : 15;
const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const confirmedProjectRef = process.env.SUPABASE_TARGET_CONFIRM;
const host = process.env.SUPABASE_TARGET_DB_HOST;

const CURATED_INTEREST_SETS = [
  ['Newroz', 'Kurdish language', 'Dolma / Yaprakh', 'Travel'],
  ['Kurdish pop', 'Govend / Halparke / Shayi', 'Coffee', 'Photography'],
  ['Kurdish history', 'Kurdish cinema', 'Reading', 'Movies & series'],
  ['Daf / tanbur / saz', 'Dengbêj & stran', 'Fitness', 'Football'],
  ['Kurdish poetry', 'Traditional clothing', 'Cooking', 'Technology'],
];

const availableProfiles = [
  ['pilot-003-woman-21-sweden', 'Rojin', '2005-04-18', 'Stockholm', 'Sweden', 59.3293, 18.0686, 'Graphic designer', 'Art and design', ['Photography', 'Coffee', 'Kurdish music', 'City walks']],
  ['pilot-005-woman-21-germany', 'Dilan', '2005-02-11', 'Berlin', 'Germany', 52.5200, 13.4050, 'Student', 'Business student', ['Fitness', 'Travel', 'Cooking', 'Newroz']],
  ['pilot-007-woman-23-denmark', 'Berfin', '2003-06-09', 'Copenhagen', 'Denmark', 55.6761, 12.5683, 'Nurse', 'Health sciences', ['Family', 'Reading', 'Dance', 'Nature']],
  ['pilot-009-woman-25-uk', 'Avin', '2001-03-22', 'London', 'United Kingdom', 51.5072, -0.1276, 'Marketing coordinator', 'Media and communication', ['Concerts', 'Fashion', 'Friends', 'Travel']],
  ['pilot-011-woman-27-norway', 'Narin', '1999-05-14', 'Oslo', 'Norway', 59.9139, 10.7522, 'Teacher', 'Education', ['Hiking', 'Languages', 'Family', 'Kurdish culture']],
  ['pilot-013-woman-29-sweden', 'Jiyan', '1997-01-30', 'Gothenburg', 'Sweden', 57.7089, 11.9746, 'Project coordinator', 'Social sciences', ['Govend', 'Food', 'Podcasts', 'Weekend trips']],
  ['pilot-015-woman-26-germany', 'Rojda', '2000-07-07', 'Hamburg', 'Germany', 53.5511, 9.9937, 'Pharmacist', 'Pharmacy', ['Yoga', 'Books', 'Cafes', 'Family']],
  ['pilot-017-woman-23-denmark', 'Helin', '2003-02-25', 'Aarhus', 'Denmark', 56.1629, 10.2039, 'UX designer', 'Digital design', ['Design', 'Running', 'Music', 'Travel']],
  ['pilot-019-woman-25-uk', 'Zilan', '2001-06-16', 'Manchester', 'United Kingdom', 53.4808, -2.2426, 'Accountant', 'Finance', ['Cooking', 'Cinema', 'Family', 'Walking']],
  ['pilot-021-woman-27-norway', 'Sara', '1999-03-12', 'Bergen', 'Norway', 60.3913, 5.3221, 'Architect', 'Architecture', ['Mountains', 'Sketching', 'Newroz', 'Coffee']],
  ['pilot-023-woman-29-sweden', 'Lorin', '1997-05-03', 'Malmo', 'Sweden', 55.6050, 13.0038, 'Social worker', 'Community studies', ['Community', 'Dance', 'Travel', 'Photography']],
  ['pilot-025-woman-26-germany', 'Delal', '2000-04-27', 'Cologne', 'Germany', 50.9375, 6.9603, 'Software developer', 'Computer science', ['Technology', 'Gym', 'Food', 'Road trips']],
  ['pilot-027-woman-30-denmark', 'Ronya', '1996-02-08', 'Copenhagen', 'Denmark', 55.6761, 12.5683, 'Dentist', 'Dentistry', ['Art', 'Swimming', 'Family', 'Restaurants']],
  ['pilot-029-woman-32-uk', 'Arya', '1994-06-20', 'London', 'United Kingdom', 51.5072, -0.1276, 'Legal adviser', 'Law', ['Theatre', 'Travel', 'Books', 'Kurdish history']],
  ['pilot-031-woman-34-norway', 'Viyan', '1992-03-17', 'Oslo', 'Norway', 59.9139, 10.7522, 'Business owner', 'Business administration', ['Nature', 'Family dinners', 'Music', 'Culture']],
].map(([identityKey, name, birthDate, city, country, latitude, longitude, occupation, education], index) => ({
  identityKey,
  name,
  birthDate,
  city,
  country,
  latitude,
  longitude,
  occupation,
  education,
  interests: [...CURATED_INTEREST_SETS[index % CURATED_INTEREST_SETS.length]],
  region: ['bashur', 'bakur', 'rojava', 'rojhalat'][index % 4],
  dialect: ['Sorani', 'Kurmanji'][index % 2],
}));
const profiles = availableProfiles.slice(0, requestedCount);

function requireTarget() {
  if (!Number.isInteger(requestedCount) || requestedCount < 1 || requestedCount > availableProfiles.length) {
    throw new Error(`--count must be a whole number from 1 to ${availableProfiles.length}`);
  }
  if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) throw new Error('SUPABASE_TARGET_PROJECT_REF must be a 20-character project ref');
  if (confirmedProjectRef !== projectRef) throw new Error('SUPABASE_TARGET_CONFIRM must exactly match the target project ref');
  if (!host || !host.endsWith('.pooler.supabase.com')) throw new Error('SUPABASE_TARGET_DB_HOST must be a Supabase pooler host');
  if (enable && !apply) throw new Error('--enable requires --apply');
}

function cultureFor(profile) {
  return {
    dialect: profile.dialect,
    tribe: 'Prefer not to say',
    traditionalDance: ['Govend / Halparke'],
    favoriteKurdishFood: [],
    favoriteKurdishMusic: ['Kurdish pop', 'Traditional / folk'],
    kurdishValues: [],
    kurdishHeroes: ['Kurdish artists'],
    motherTongueLevel: 'fluent',
    otherLanguages: ['English'],
    newrozCelebration: '',
    diasporaGeneration: 'second_generation',
    connectionToHomeland: 'I visit sometimes',
  };
}

function datingFor() {
  return {
    lookingFor: 'serious',
    relationshipStatus: 'single',
    height: '',
    bodyType: 'average',
    smoking: 'never',
    drinking: 'never',
    religion: 'Prefer not to say',
    religiousLevel: 'cultural',
    wantsChildren: 'maybe',
    familyOriented: true,
    loveLanguage: 'quality_time',
    dealbreakers: [],
    idealDate: 'Coffee, a relaxed walk, and an honest conversation.',
    greenFlags: [],
    preferredMinAge: 23,
    preferredMaxAge: 42,
    preferredMaxDistanceKm: 10000,
    genderPreferences: ['male'],
    regionPreferences: [],
  };
}

async function main() {
  requireTarget();
  if (!apply) {
    console.log(JSON.stringify({ ok: true, mode: 'plan', projectRef, profiles: profiles.length, women: profiles.length, photos: profiles.length * 4, isolatedFromAuth: true, enable: false }));
    return;
  }

  const password = new Entry('kurdlove-supabase', projectRef).getPassword();
  if (!password) throw new Error('Supabase database credential is missing');
  const client = new Client({
    host,
    port: 5432,
    user: `postgres.${projectRef}`,
    password,
    database: 'postgres',
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 20_000,
  });
  await client.connect();

  try {
    await client.query('begin');
    for (const profile of profiles) {
      const photoCheck = await client.query(
        `select count(*)::integer as photo_count
         from public.synthetic_photo_pool
         where identity_key = $1 and image_slot between 0 and 3
           and status = 'available' and deleted_at is null and external_url is not null`,
        [profile.identityKey],
      );
      if (photoCheck.rows[0].photo_count !== 4) throw new Error(`${profile.identityKey} does not have four available hosted photos`);
      const bio = `${profile.name} enjoys ${profile.interests.slice(0, 2).join(' and ')} and values honest, respectful connection.`;
      const about = `I live in ${profile.city} and work as a ${profile.occupation.toLowerCase()}. Family, Kurdish identity, warmth, and clear intentions matter to me. I enjoy ${profile.interests.join(', ').toLowerCase()} and would like to meet someone kind and grounded.`;
      await client.query(
        `insert into public.beta_synthetic_profiles (
           identity_key, display_name, birth_date, gender, city, country, latitude, longitude,
           region, hometown, bio, about, occupation, education, interests, culture, dating, status
         ) values (
           $1, $2, $3::date, 'female', $4, $5, $6, $7, $8, 'Kurdistan', $9, $10, $11, $12, $13::text[], $14::jsonb, $15::jsonb, 'available'
         ) on conflict (identity_key) do update set
           display_name = excluded.display_name, birth_date = excluded.birth_date, gender = excluded.gender,
           city = excluded.city, country = excluded.country, latitude = excluded.latitude, longitude = excluded.longitude,
           region = excluded.region, hometown = excluded.hometown, bio = excluded.bio, about = excluded.about,
           occupation = excluded.occupation, education = excluded.education, interests = excluded.interests,
           culture = excluded.culture, dating = excluded.dating, status = 'available', updated_at = now()`,
        [
          profile.identityKey,
          profile.name,
          profile.birthDate,
          profile.city,
          profile.country,
          profile.latitude,
          profile.longitude,
          profile.region,
          bio,
          about,
          profile.occupation,
          profile.education,
          profile.interests,
          JSON.stringify(cultureFor(profile)),
          JSON.stringify(datingFor()),
        ],
      );
      console.log(`ready ${profile.name} (${profile.identityKey})`);
    }

    const eligible = await client.query(
      `select count(*)::integer as count
       from public.beta_synthetic_profiles beta
       where beta.status = 'available'
         and exists (
           select 1 from public.synthetic_photo_pool photo
           where photo.identity_key = beta.identity_key and photo.image_slot between 0 and 3
             and photo.status = 'available' and photo.deleted_at is null and photo.external_url is not null
           group by photo.identity_key
           having count(*) = 4 and count(distinct photo.image_slot) = 4
         )`,
    );
    if (eligible.rows[0].count < profiles.length) throw new Error(`Only ${eligible.rows[0].count} isolated beta profiles are eligible`);

    if (enable) {
      await client.query(
        `update public.beta_synthetic_pool_settings
         set enabled = true, max_profiles = $1, updated_by = null, updated_at = now()
         where singleton = true`,
        [profiles.length],
      );
    }
    await client.query(
      `insert into public.admin_actions (admin_id, action, target_type, metadata)
       values (null, $1, 'beta_synthetic_pool', $2::jsonb)`,
      [enable ? 'seed_and_enable_isolated_disclosed_beta_pool' : 'seed_isolated_disclosed_beta_pool', JSON.stringify({ profiles: profiles.length, photos: profiles.length * 4, disclosed: true, isolated_from_auth: true, enabled: enable })],
    );
    await client.query('commit');
    console.log(JSON.stringify({ ok: true, mode: 'apply', projectRef, profiles: profiles.length, women: profiles.length, photos: profiles.length * 4, isolatedFromAuth: true, enabled: enable }));
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
