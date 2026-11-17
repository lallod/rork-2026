const fs = require('node:fs');
const path = require('node:path');
const { Entry } = require('@napi-rs/keyring');

const rootDir = path.resolve(__dirname, '..');
const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const host = process.env.SUPABASE_TARGET_DB_HOST;
const confirmedProjectRef = process.env.SUPABASE_TARGET_CONFIRM;

if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) {
  throw new Error('SUPABASE_TARGET_PROJECT_REF must be a 20-character project ref');
}
if (!host || !host.endsWith('.pooler.supabase.com')) {
  throw new Error('SUPABASE_TARGET_DB_HOST must be a Supabase pooler host');
}
if (confirmedProjectRef !== projectRef) {
  throw new Error('SUPABASE_TARGET_CONFIRM must exactly match the target project ref');
}

function credential(service) {
  const value = new Entry(service, projectRef).getPassword();
  if (!value) throw new Error(`Missing ${service} credential in Windows Credential Manager`);
  return value;
}

function updateEnvFile(relativePath, updates) {
  const filePath = path.join(rootDir, relativePath);
  const current = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : '';
  const newline = current.includes('\r\n') ? '\r\n' : '\n';
  const lines = current ? current.split(/\r?\n/u) : [];
  const remaining = new Map(Object.entries(updates));
  const updated = lines.map((line) => {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=/u.exec(line);
    if (!match || !remaining.has(match[1])) return line;
    const value = remaining.get(match[1]);
    remaining.delete(match[1]);
    return `${match[1]}=${JSON.stringify(value)}`;
  });

  if (updated.length && updated.at(-1) === '') updated.pop();
  for (const [key, value] of remaining) updated.push(`${key}=${JSON.stringify(value)}`);
  fs.writeFileSync(filePath, `${updated.join(newline)}${newline}`, { encoding: 'utf8', mode: 0o600 });
  return relativePath;
}

const anonKey = credential('kurdlove-supabase-anon');
const serviceRoleKey = credential('kurdlove-supabase-service-role');
const supabaseUrl = `https://${projectRef}.supabase.co`;
const legacyApiDatabaseUrl =
  process.env.LEGACY_API_DATABASE_URL ||
  'postgresql://postgres:postgres@localhost:5432/kurdlove';

const files = [];
files.push(
  updateEnvFile('apps/api/.env', {
    DATABASE_URL: legacyApiDatabaseUrl,
    DIRECT_URL: legacyApiDatabaseUrl,
    MEDIA_STORAGE_PROVIDER: 'local',
    SUPABASE_URL: supabaseUrl,
    SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey,
    SUPABASE_STORAGE_BUCKET: 'profile-photos',
  }),
);
files.push(
  updateEnvFile('apps/web/.env.local', {
    NEXT_PUBLIC_SUPABASE_URL: supabaseUrl,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey,
  }),
);
files.push(
  updateEnvFile('apps/mobile/.env', {
    EXPO_PUBLIC_AUTH_PROVIDER: 'supabase',
    EXPO_PUBLIC_SUPABASE_URL: supabaseUrl,
    EXPO_PUBLIC_SUPABASE_ANON_KEY: anonKey,
  }),
);
files.push(
  updateEnvFile('rork-2026-main/expo/.env', {
    EXPO_PUBLIC_AUTH_PROVIDER: 'supabase',
    EXPO_PUBLIC_SUPABASE_URL: supabaseUrl,
    EXPO_PUBLIC_SUPABASE_ANON_KEY: anonKey,
  }),
);

console.log(JSON.stringify({ ok: true, projectRef, files }));
