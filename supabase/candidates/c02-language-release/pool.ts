import { Pool, type PoolConfig, type PoolClient } from "pg";
import type { LanguageSqlPool } from "./repository.ts";
import { LanguageReleaseError } from "./producer.ts";

export type LanguageDatabaseConfig = { host: string; port: number; database: string;
  user: string; password: string; ca?: string };
type Driver = Pick<Pool, "connect" | "end" | "on">;

export function createLanguageSqlPool(config: LanguageDatabaseConfig,
  createDriver: (options: PoolConfig) => Driver = options => new Pool(options),
  purpose: "release" | "delivery" = "release"): LanguageSqlPool & { close(): Promise<void> } {
  if (purpose !== "release" && purpose !== "delivery") throw new Error("Invalid language database purpose");
  const user = purpose === "delivery" ? "language_delivery_connection" : "language_release_connection";
  const role = purpose === "delivery" ? "language_delivery_reader" : "language_release_executor";
  if (!/^[a-z0-9.-]+$/i.test(config.host) || config.host.includes("..") ||
    !Number.isInteger(config.port) || config.port < 1 || config.port > 65535 ||
    config.database !== "postgres" || !new RegExp(`^${user}(?:\\.[a-z0-9]+)?$`).test(config.user) ||
    !config.password || config.password.length > 4096 || config.ca !== undefined && !config.ca.includes("BEGIN CERTIFICATE")) {
    throw new Error("Invalid dedicated language database configuration");
  }
  // Discrete options avoid connection-string SSL overrides. Never use the owner/service connection.
  const driver = createDriver({ host: config.host, port: config.port, database: config.database,
    user: config.user, password: config.password, ssl: { rejectUnauthorized: true, ...(config.ca ? { ca: config.ca } : {}) },
    max: 2, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000, maxLifetimeSeconds: 300,
    query_timeout: 12000, statement_timeout: 10000, idle_in_transaction_session_timeout: 15000,
    application_name: `kurdlove-language-${purpose}`, options: "-c search_path=pg_catalog" });
  // pg removes failed idle clients itself; never log connection errors containing credentials.
  driver.on("error", () => {});
  let pending = 0, closed = false;
  return {
    async acquire() {
      if (closed || pending >= 4) throw new LanguageReleaseError("RELEASE_UNAVAILABLE");
      pending++;
      let client: PoolClient | undefined;
      try {
        client = await driver.connect();
        await client.query("reset role");
        const access = await client.query(`select r.rolname, r.rolcanlogin, r.rolsuper, r.rolinherit, r.rolcreaterole,
          r.rolcreatedb, r.rolreplication, r.rolbypassrls,
          (select array_agg(m.rolname::text order by m.rolname) from pg_roles m
            where m.oid<>r.oid and pg_has_role(r.oid,m.oid,'MEMBER')) memberships
          from pg_roles r where r.rolname=session_user`);
        const row = access.rows[0];
        if (!row || row.rolname !== user || row.rolcanlogin !== true ||
          ["rolsuper", "rolinherit", "rolcreaterole", "rolcreatedb", "rolreplication", "rolbypassrls"].some(key => row[key] !== false) ||
          JSON.stringify(row.memberships) !== JSON.stringify([role])) throw new Error("Dedicated role required");
        await client.query(`set role ${role}`);
        const connection = client;
        let released = false, tainted = false;
        return {
          async query<T>(sql: string, values?: unknown[]) {
            if (released) throw new LanguageReleaseError("RELEASE_UNAVAILABLE");
            try { return { rows: (await connection.query(sql, values)).rows as T[] }; }
            catch { tainted = true; throw new LanguageReleaseError("RELEASE_UNAVAILABLE"); }
          },
          async release(discard: boolean) {
            if (released) return;
            released = true;
            try {
              if (!discard && !tainted) {
                try { await connection.query("reset role"); }
                catch { tainted = true; }
              }
              connection.release(discard || tainted);
            } finally { pending--; }
          },
        };
      } catch {
        try { client?.release(true); } finally { pending--; }
        throw new LanguageReleaseError("RELEASE_UNAVAILABLE");
      }
    },
    async close() { closed = true; await driver.end(); },
  };
}
