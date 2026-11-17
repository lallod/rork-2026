import { readFileSync, statSync } from "node:fs";
import { parseLanguageRuntimeConfig } from "./runtimeConfig.ts";
import { startLanguageRuntime } from "./runtime.ts";

export async function runLanguageRuntime(argv: string[], environment: NodeJS.ProcessEnv = process.env) {
  if (argv.length !== 2 || argv[0] !== "--config") throw new Error("Explicit language runtime config required");
  if (statSync(argv[1]).size > 2 * 1024 * 1024) throw new Error("Language runtime configuration too large");
  const config = parseLanguageRuntimeConfig(JSON.parse(readFileSync(argv[1], "utf8")));
  // No dotenv, generic DATABASE_URL, service key or credentials in client-side configuration.
  const secrets = config.releaseEnabled || config.deliveryEnabled ? {
    releasePassword: config.releaseEnabled ? environment.C02_RELEASE_DB_PASSWORD : undefined,
    deliveryPassword: config.deliveryEnabled ? environment.C02_DELIVERY_DB_PASSWORD : undefined,
    ca: environment.C02_DB_CA_FILE ? readFileSync(environment.C02_DB_CA_FILE, "utf8") : undefined,
  } : {};
  return startLanguageRuntime(config, secrets);
}

if (require.main === module) {
  runLanguageRuntime(process.argv.slice(2)).then(runtime => {
    console.log("Language runtime listening on private loopback.");
    let stopping = false;
    const stop = () => {
      if (stopping) return; stopping = true;
      void runtime.close().then(() => { process.exitCode = 0; }, () => { process.exitCode = 1; });
    };
    process.once("SIGINT", stop); process.once("SIGTERM", stop);
  }).catch(() => { console.error("Language runtime failed to start; configuration or dependency check failed."); process.exitCode = 1; });
}
