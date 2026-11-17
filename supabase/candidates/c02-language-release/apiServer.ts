// Disabled Node-only composition. No listener, environment lookup, deployment or DB login.
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { validateLanguagePackBuild, type LanguagePackBuild } from "../../../packages/shared/src/languagePackContract.ts";
import { createLanguageSessionVerifier } from "./auth.ts";
import { createLanguageReleaseApiAccess, type LanguageReleaseProducerKey } from "./apiAccess.ts";
import { createLanguageReleaseRpc } from "./apiTransport.ts";
import { createLanguageReleaseGateway } from "./gateway.ts";
import { LanguageHttpError } from "./http.ts";
import type { VerifiedLanguageActor } from "./repository.ts";

export function createNodeLanguageReleaseApiServer(config: { enabled?: boolean; build: LanguagePackBuild; adminOrigin: string;
  basePath: string; authOrigin: string; publicKey: string; producer?: Omit<LanguageReleaseProducerKey, "enabled"> },
  fetcher: typeof fetch = fetch) {
  const build = validateLanguagePackBuild(JSON.parse(JSON.stringify(config.build))), enabled = config.enabled === true;
  const authOrigin = config.authOrigin, publicKey = config.publicKey, keyId = config.producer?.keyId;
  if (enabled && (!(config.producer?.key instanceof Uint8Array) || config.producer.key.byteLength !== 32 || !keyId)) {
    throw new Error("Language producer configuration required");
  }
  const key = enabled ? Buffer.from(config.producer!.key!) : Buffer.alloc(0);
  const verify = createLanguageSessionVerifier({ authOrigin, publicKey }, fetcher);
  type Context = { request: Request; controller: AbortController; actor?: VerifiedLanguageActor;
    access?: ReturnType<typeof createLanguageReleaseApiAccess> };
  const current = new AsyncLocalStorage<Context>(), active = new Set<Context>();
  let closed = false;
  const gateway = createLanguageReleaseGateway(build, { enabled, adminOrigin: config.adminOrigin, basePath: config.basePath }, {
    async verify(request) {
      const context = current.getStore();
      if (closed || !context || context.request !== request) throw new LanguageHttpError(503, "RELEASE_UNAVAILABLE");
      const actor = await verify(request); context.actor = { ...actor }; return actor;
    },
    connect(actor) {
      const context = current.getStore();
      if (closed || !context || !isDeepStrictEqual(actor, context.actor) || context.access) throw new LanguageHttpError(503, "RELEASE_UNAVAILABLE");
      const rpc = createLanguageReleaseRpc({ authOrigin, publicKey,
        authorization: context.request.headers.get("Authorization") ?? "", signal: context.controller.signal }, actor, fetcher);
      context.access = createLanguageReleaseApiAccess(build, actor, { enabled, keyId, key }, rpc);
      return context.access;
    },
    sha256: async bytes => createHash("sha256").update(bytes).digest("hex"),
  });
  return {
    async handle(request: Request): Promise<Response> {
      if (closed) return new Response(JSON.stringify({ error: "RELEASE_UNAVAILABLE" }), {
        status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
      const controller = new AbortController();
      const cancel = () => controller.abort();
      request.signal.addEventListener("abort", cancel, { once: true });
      if (request.signal.aborted) cancel();
      // Shutdown must cancel online Auth as well as the later RPCs and body reads.
      const scopedRequest = new Request(request, { signal: controller.signal });
      const context: Context = { request: scopedRequest, controller };
      active.add(context);
      try { return await current.run(context, () => gateway(scopedRequest)); }
      finally { context.access?.dispose(); active.delete(context); request.signal.removeEventListener("abort", cancel); }
    },
    close() { closed = true; key.fill(0); for (const context of active) { context.controller.abort(); context.access?.dispose(); } },
  };
}
