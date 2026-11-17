// Server-only, disabled candidate. The key is purpose-specific, never a project JWT secret.
import { createHmac } from "node:crypto";
import { validateLanguagePackBuild, validateLanguageRelease, type LanguagePackBuild } from "../../../packages/shared/src/languagePackContract.ts";
import { prepareLanguageReleaseCommand, type LanguageReleasePreparationReads } from "./apiPreparation.ts";
import { LanguageReleaseError } from "./producer.ts";
import type { VerifiedLanguageActor } from "./repository.ts";
import type { LanguageReleaseState } from "./service.ts";

const domain = "KurdLove/C02/commit/v1\n";
const limit = 16 * 1024 * 1024;
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const uuid = (value: unknown) => typeof value === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.exec(value)?.[0] === value;
function fail(): never { throw new LanguageReleaseError("RELEASE_UNAVAILABLE"); }

export function createLanguageReleaseApiCommit(buildInput: LanguagePackBuild,
  options: { enabled?: boolean; keyId?: string; key?: Uint8Array },
  // Transport must use the same verified user's bearer, not an owner/service credential.
  commit: (parameters: { payload: string; proof: string }, actor: VerifiedLanguageActor) => Promise<unknown>) {
  const build = validateLanguagePackBuild(clone(buildInput));
  const enabled = options.enabled === true, keyId = options.keyId;
  if (enabled && (!uuid(keyId) || !(options.key instanceof Uint8Array) || options.key.byteLength !== 32)) fail();
  const key = enabled ? Buffer.from(options.key!) : Buffer.alloc(0);
  let disposed = false;
  function state(value: unknown): LanguageReleaseState {
    if (!value || typeof value !== "object" || Array.isArray(value)) fail();
    const row = value as LanguageReleaseState;
    if (!Number.isSafeInteger(row.sequence) || row.sequence < 0 || row.sequence >= Number.MAX_SAFE_INTEGER - 1) fail();
    const release = validateLanguageRelease(build, row.release);
    if (!release || [release.active, release.fallback].some(pin => pin && pin.version > row.sequence)) fail();
    return { sequence: row.sequence, release };
  }
  return {
    async execute(raw: string, identity: VerifiedLanguageActor, reads: LanguageReleasePreparationReads) {
      if (!enabled || disposed) fail();
      const actor = clone(identity);
      // Only the real producer's result is signed; this API accepts no client-supplied preparation.
      const preparation = await prepareLanguageReleaseCommand(build, raw, actor, reads);
      const issuedAt = Math.floor(Date.now() / 1000), expiresAt = Math.min(issuedAt + 60, Math.floor(actor.expiresAt));
      if (disposed || expiresAt <= issuedAt) fail();
      const payload = JSON.stringify({ format: "kurdlove.language-release-commit.v1", keyId, issuedAt, expiresAt, preparation });
      if (Buffer.byteLength(payload, "utf8") > limit) fail();
      const proof = createHmac("sha256", key).update(domain).update(payload, "utf8").digest("hex");
      // Exactly one command call, with no retry after an uncertain response.
      const value = await commit({ payload, proof }, actor);
      if (disposed || actor.expiresAt * 1000 <= Date.now() || !value || typeof value !== "object" || Array.isArray(value)) fail();
      const row = value as { replayed: unknown; result: unknown; head: unknown };
      if (typeof row.replayed !== "boolean") fail();
      const result = state(row.result), head = state(row.head);
      if (result.sequence > head.sequence || !row.replayed && (JSON.stringify(result) !== JSON.stringify(head) ||
        result.sequence !== preparation.command.expectedSequence + 1)) fail();
      return { replayed: row.replayed, result, head };
    },
    dispose() { key.fill(0); disposed = true; },
  };
}
