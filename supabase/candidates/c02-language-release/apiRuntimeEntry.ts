import { openSync, fstatSync, readSync, closeSync } from "node:fs";
import type { Readable } from "node:stream";
import { url as inspectorUrl } from "node:inspector";
import { parseLanguageApiRuntimeConfig, startLanguageApiRuntime } from "./apiRuntime.ts";

const allowedFlags = new Set(["--max-old-space-size=512", "--disable-sigusr1", "--report-exclude-env"]);
const rejectedEnvironment = /^(NODE_OPTIONS|NODE_DEBUG|NODE_DEBUG_NATIVE|NODE_V8_COVERAGE|NODE_TLS_REJECT_UNAUTHORIZED|NODE_EXTRA_CA_CERTS|NODE_USE_ENV_PROXY|NODE_USE_SYSTEM_CA|SSLKEYLOGFILE|SSL_CERT_FILE|SSL_CERT_DIR|OPENSSL_CONF|HTTP_PROXY|HTTPS_PROXY|ALL_PROXY|LD_PRELOAD|LD_LIBRARY_PATH|DYLD_.*|OTEL_.*|SENTRY_.*|DATABASE_URL|SUPABASE_SERVICE_ROLE_KEY|C02_.*)$/i;

// A guard for a dedicated trusted supervisor, not a sandbox against its OS owner or preloaded code.
export function assertLanguageApiProcess(input: { environment: NodeJS.ProcessEnv; flags: string[];
  platform: string; inspector: boolean; enabled: boolean }) {
  if (input.inspector || input.flags.some(flag => !allowedFlags.has(flag)) ||
    Object.entries(input.environment).some(([name, value]) => value && rejectedEnvironment.test(name)) ||
    input.enabled && (!input.flags.includes("--max-old-space-size=512") ||
      input.platform !== "win32" && !input.flags.includes("--disable-sigusr1"))) {
    throw new Error("Dedicated API process required");
  }
}

export function readLanguageProducerKey(input: Readable & { isTTY?: boolean }, signal: AbortSignal): Promise<Buffer> {
  if (input.isTTY || input.readableEncoding || input.destroyed || input.readableEnded || signal.aborted) {
    return Promise.reject(new Error("Private binary key input required"));
  }
  return new Promise((resolve, reject) => {
    const key = Buffer.alloc(32); let size = 0, settled = false;
    const clean = () => {
      clearTimeout(timer); input.pause(); input.removeListener("data", data); input.removeListener("end", end);
      input.removeListener("error", fail); input.removeListener("close", closed); signal.removeEventListener("abort", fail);
    };
    const fail = () => { if (settled) return; settled = true; clean(); key.fill(0); reject(new Error("Private binary key input required")); };
    const data = (chunk: unknown) => {
      if (!Buffer.isBuffer(chunk) || chunk.length > key.length - size) { fail(); return; }
      key.set(chunk, size); size += chunk.length;
    };
    const end = () => {
      if (size !== 32 || !key.some(byte => byte !== 0)) { fail(); return; }
      settled = true; clean(); resolve(key);
    };
    const closed = () => { if (!settled) fail(); };
    const timer = setTimeout(fail, 5000);
    input.on("data", data); input.once("end", end); input.once("error", fail); input.once("close", closed);
    signal.addEventListener("abort", fail, { once: true });
    if (signal.aborted) fail();
  });
}

function readConfiguration(file: string): unknown {
  const fd = openSync(file, "r");
  try {
    const stat = fstatSync(fd), limit = 2 * 1024 * 1024;
    if (!stat.isFile() || stat.size < 1 || stat.size > limit) throw new Error();
    const bytes = Buffer.alloc(limit + 1); let length = 0, read: number;
    while ((read = readSync(fd, bytes, length, bytes.length - length, null)) > 0) {
      length += read; if (length > limit) throw new Error();
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, length)));
  } finally { closeSync(fd); }
}

export async function runLanguageApiRuntime(argv: string[], input = process.stdin,
  signal: AbortSignal = new AbortController().signal) {
  if (argv.length !== 2 || argv[0] !== "--config") throw new Error("Explicit API runtime config required");
  const config = readConfiguration(argv[1]), { transport } = parseLanguageApiRuntimeConfig(config);
  assertLanguageApiProcess({ environment: process.env, flags: process.execArgv, platform: process.platform,
    inspector: Boolean(inspectorUrl()), enabled: transport.releaseEnabled });
  let key: Buffer | undefined;
  try {
    if (transport.releaseEnabled) key = await readLanguageProducerKey(input, signal);
    if (signal.aborted) throw new Error("API startup cancelled");
    const runtime = await startLanguageApiRuntime(config, key);
    if (signal.aborted) { await runtime.close(); throw new Error("API startup cancelled"); }
    return runtime;
  } finally { key?.fill(0); }
}

if (require.main === module) {
  const controller = new AbortController();
  let runtime: Awaited<ReturnType<typeof runLanguageApiRuntime>> | undefined, stopping = false;
  const stop = (failed = false) => {
    if (failed) process.exitCode = 1;
    if (stopping) return; stopping = true; controller.abort(); process.stdin.destroy();
    void runtime?.close().catch(() => { process.exitCode = 1; });
  };
  process.once("SIGINT", () => stop()); process.once("SIGTERM", () => stop());
  process.once("uncaughtException", () => { console.error("Language API runtime stopped."); stop(true); });
  process.once("unhandledRejection", () => { console.error("Language API runtime stopped."); stop(true); });
  runLanguageApiRuntime(process.argv.slice(2), process.stdin, controller.signal).then(value => {
    runtime = value;
    if (stopping) { void runtime.close(); return; }
    console.log("Language API runtime listening on private loopback.");
  }).catch(() => { process.stdin.destroy(); console.error("Language API runtime unavailable."); process.exitCode = 1; });
}
