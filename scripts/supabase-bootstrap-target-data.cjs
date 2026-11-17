const fs = require('node:fs');
const path = require('node:path');
const { Entry } = require('@napi-rs/keyring');
const { Client } = require('pg');

const rootDir = path.resolve(__dirname, '..');
const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const confirmedProjectRef = process.env.SUPABASE_TARGET_CONFIRM;
const host = process.env.SUPABASE_TARGET_DB_HOST;
const baseUrl = String(process.env.SYNTHETIC_PHOTO_POOL_BASE_URL || '').replace(/\/+$/u, '');
const manifestPath = path.join(
  rootDir,
  'docs',
  'synthetic-photo-pool-realistic-pilot-hosted-manifest.csv',
);
const seedPath = path.join(rootDir, 'supabase', 'seed.sql');

if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) {
  throw new Error('SUPABASE_TARGET_PROJECT_REF must be a 20-character project ref');
}
if (confirmedProjectRef !== projectRef) {
  throw new Error('SUPABASE_TARGET_CONFIRM must exactly match the target project ref');
}
if (!host || !host.endsWith('.pooler.supabase.com')) {
  throw new Error('SUPABASE_TARGET_DB_HOST must be a Supabase pooler host');
}
if (!baseUrl.startsWith('https://') || /example\.(com|org|net)/iu.test(baseUrl)) {
  throw new Error('SYNTHETIC_PHOTO_POOL_BASE_URL must be the real HTTPS host');
}

function csvCells(line) {
  const cells = [];
  let current = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const next = line[index + 1];
    if (char === '"' && quoted && next === '"') {
      current += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === ',' && !quoted) {
      cells.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  cells.push(current.trim());
  return cells;
}

function readManifest() {
  const lines = fs.readFileSync(manifestPath, 'utf8').split(/\r?\n/u).filter(Boolean);
  const header = csvCells(lines.shift() || '').map((value) => value.toLowerCase());
  const column = (name, required = true) => {
    const index = header.indexOf(name);
    if (required && index < 0) throw new Error(`Manifest is missing ${name}`);
    return index;
  };
  const indexes = {
    filename: column('filename'),
    identityKey: column('identity_key', false),
    imageSlot: column('image_slot', false),
    category: column('category'),
    gender: column('presentation_gender'),
    countries: column('country_scope'),
    tags: column('tags'),
    capacity: column('max_profile_assignments'),
  };

  return lines.map((line) => {
    const cells = csvCells(line);
    const filename = cells[indexes.filename];
    if (!filename || !/\.(avif|jpe?g|png|webp)$/iu.test(filename)) {
      throw new Error(`Invalid hosted image filename: ${filename || '<empty>'}`);
    }
    const stem = path.basename(filename, path.extname(filename));
    const identityMatch = stem.match(/^(.+)-([1-6])-[^-].*$/u);
    const identityKey = indexes.identityKey >= 0
      ? String(cells[indexes.identityKey] || '').trim()
      : identityMatch?.[1] || '';
    const imageSlot = indexes.imageSlot >= 0
      ? Number(cells[indexes.imageSlot])
      : Number(identityMatch?.[2] || 0) - 1;
    if (!identityKey || !Number.isInteger(imageSlot) || imageSlot < 0 || imageSlot > 5) {
      throw new Error(`Invalid identity metadata for hosted image: ${filename}`);
    }
    return {
      externalUrl: `${baseUrl}/${encodeURI(filename)}`,
      identityKey,
      imageSlot,
      category: cells[indexes.category] || 'portrait',
      presentationGender: cells[indexes.gender] || null,
      countryScope: String(cells[indexes.countries] || 'global').split(/[;|]/u).filter(Boolean),
      tags: String(cells[indexes.tags] || '').split(/[;|]/u).filter(Boolean),
      maxProfileAssignments: Math.max(1, Math.min(1000, Number(cells[indexes.capacity]) || 80)),
    };
  });
}

async function main() {
  const rows = readManifest();
  if (rows.length !== 160) throw new Error(`Expected 160 reviewed pilot images, found ${rows.length}`);
  const password = new Entry('kurdlove-supabase', projectRef).getPassword();
  if (!password) throw new Error('Target database password was not found in Windows Credential Manager');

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
    await client.query("set local statement_timeout = '180s'");
    await client.query(fs.readFileSync(seedPath, 'utf8'));

    for (const row of rows) {
      await client.query(
        `insert into public.synthetic_photo_pool (
          external_url, identity_key, image_slot, category, presentation_gender, country_scope, tags,
          max_profile_assignments, status
        ) values ($1, $2, $3, $4, $5, $6::text[], $7::text[], $8, 'available')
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
          status = 'available'`,
        [
          row.externalUrl,
          row.identityKey,
          row.imageSlot,
          row.category,
          row.presentationGender,
          row.countryScope,
          row.tags,
          row.maxProfileAssignments,
        ],
      );
    }
    await client.query('commit');

    const counts = await client.query(`
      select
        (select count(*)::integer from public.service_categories) as service_categories,
        (select count(*)::integer from public.synthetic_photo_pool where deleted_at is null) as hosted_photos,
        (select count(*)::integer from public.profiles where is_synthetic_user = true and deleted_at is null) as synthetic_profiles
    `);
    console.log(JSON.stringify({ ok: true, projectRef, ...counts.rows[0] }));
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
