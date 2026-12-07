// Node-only, default-off composition. No listener, route registration or credential provisioning.
import { createHash } from "node:crypto";
import { validateLanguagePackBuild, type LanguagePackBuild } from "../../../packages/shared/src/languagePackContract.ts";
import { createLanguageSqlPool, type LanguageDatabaseConfig } from "./pool.ts";
import { createLanguageDeliveryGateway, createLanguageDeliveryReader } from "./delivery.ts";

export function createNodeLanguageDeliveryServer(config: { enabled: boolean; build: LanguagePackBuild; database: LanguageDatabaseConfig }) {
  const build = validateLanguagePackBuild(config.build);
  const pool = config.enabled === true ? createLanguageSqlPool(config.database, undefined, "delivery") : null;
  const unavailable = async () => { throw new Error("DELIVERY_UNAVAILABLE"); };
  return { handle: createLanguageDeliveryGateway(build, config.enabled === true, {
    reader: pool ? createLanguageDeliveryReader(build, pool) : { release: unavailable, artifact: unavailable },
    sha256: async body => createHash("sha256").update(body).digest("hex"),
  }), close: async () => { await pool?.close(); } };
}
