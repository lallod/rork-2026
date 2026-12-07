const fs = require('node:fs');
const path = require('node:path');
const { Entry } = require('@napi-rs/keyring');
const { Client } = require('pg');

const args = process.argv.slice(2);
const fileIndex = args.indexOf('--file');
const filePath = fileIndex === -1 ? '' : args[fileIndex + 1] || '';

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
    if (
      value.length >= 2
      && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    process.env[match[1]] = value;
  }
}

loadLocalTargetContext();

const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const host = process.env.SUPABASE_TARGET_DB_HOST;

if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) {
  throw new Error('SUPABASE_TARGET_PROJECT_REF must be a 20-character project ref');
}
if (!host || !host.endsWith('.pooler.supabase.com')) {
  throw new Error('SUPABASE_TARGET_DB_HOST must be a Supabase pooler host');
}
if (!filePath) throw new Error('--file is required');

const absolutePath = path.resolve(process.cwd(), filePath);
const sql = fs.readFileSync(absolutePath, 'utf8').trim();
if (!/^(with|select)\b/iu.test(sql)) {
  throw new Error('Only SELECT or WITH read queries are allowed');
}

const password = new Entry('kurdlove-supabase', projectRef).getPassword();
if (!password) throw new Error('Supabase database credential was not found');

async function main() {
  const caFile = process.env.SUPABASE_TARGET_DB_CA_FILE;
  const client = new Client({
    host,
    port: 5432,
    user: `postgres.${projectRef}`,
    password,
    database: 'postgres',
    ssl: { rejectUnauthorized: true, ...(caFile ? { ca: fs.readFileSync(path.resolve(caFile), 'utf8') } : {}) },
    connectionTimeoutMillis: 20_000,
    statement_timeout: 20_000,
    options: '-c default_transaction_read_only=on',
  });

  try {
    await client.connect();
    await client.query('begin transaction read only');
    // Extended protocol refuses multiple statements that could escape the read-only transaction.
    const result = await client.query({ text: sql, queryMode: 'extended' });
    await client.query('rollback');
    console.log(JSON.stringify({ rows: result.rows }));
  } finally {
    await client.end();
  }
}

module.exports = { main };
if (require.main === module) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
