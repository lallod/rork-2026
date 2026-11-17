const fs = require("node:fs");
const path = require("node:path");
const { Entry } = require("@napi-rs/keyring");
const { Client } = require("pg");
const { loadLocalTargetContext } = require("./lib/load-local-target-context.cjs");

loadLocalTargetContext({
  root: path.resolve(__dirname, ".."),
  allowedKeys: ["SUPABASE_TARGET_PROJECT_REF", "SUPABASE_TARGET_DB_HOST"],
});

const migrationPath = process.argv[2];
const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const host = process.env.SUPABASE_TARGET_DB_HOST;

if (!migrationPath) throw new Error("Migration path is required");
if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) throw new Error("Invalid target project ref");
if (!host || !host.endsWith(".pooler.supabase.com")) throw new Error("Invalid target database host");

const sql = fs.readFileSync(path.resolve(migrationPath), "utf8");
const password = new Entry("kurdlove-supabase", projectRef).getPassword();
if (!password) throw new Error("Supabase database credential was not found");

async function main() {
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
    await client.query("set local statement_timeout = '180s'");
    await client.query(sql);
    await client.query("rollback");
    console.log(JSON.stringify({ ok: true, migration: path.basename(migrationPath), persisted: false }));
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
