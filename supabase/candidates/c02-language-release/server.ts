// Node-only candidate composition. No route registration, listener, environment reads or deployment.
import { createHash } from "node:crypto";
import type { LanguagePackBuild } from "../../../packages/shared/src/languagePackContract.ts";
import { createLanguageSessionVerifier } from "./auth.ts";
import { createLanguageReleaseGateway } from "./gateway.ts";
import { createLanguageSqlPool, type LanguageDatabaseConfig } from "./pool.ts";
import { createPostgresLanguageRepository } from "./repository.ts";
import { createLanguageReleaseCandidate } from "./service.ts";

export function createNodeLanguageReleaseServer(config: { enabled: boolean; build: LanguagePackBuild;
  adminOrigin: string; basePath: string; authOrigin: string; publicKey: string; database: LanguageDatabaseConfig }) {
  const build = JSON.parse(JSON.stringify(config.build)) as LanguagePackBuild;
  const verify = createLanguageSessionVerifier({ authOrigin: config.authOrigin, publicKey: config.publicKey });
  // Even constructing the disabled candidate must not open a database connection.
  const pool = config.enabled === true ? createLanguageSqlPool(config.database) : null;
  const sha256 = async (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
  try {
    const handle = createLanguageReleaseGateway(build, config, { verify, sha256,
      connect(actor) {
        if (!pool) throw new Error("Release disabled");
        const identity = { ...actor };
        const adapter = createPostgresLanguageRepository(build, { pool, sha256, authenticate: async () => ({ ...identity }) });
        return { execute: createLanguageReleaseCandidate(build, adapter.repository), retainEvidence: adapter.retainEvidence,
          readState: () => adapter.repository.transact(build.scope, async tx => { await tx.authorize(); return tx.readRelease(); }) };
      },
    });
    return { handle, close: async () => { await pool?.close(); } };
  } catch (error) { void pool?.close().catch(() => {}); throw error; }
}
