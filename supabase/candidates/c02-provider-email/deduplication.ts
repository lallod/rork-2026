import { createHash, createHmac, randomUUID } from "node:crypto";
import { prepareProviderEmailBinding, type ProviderEmailBindingPolicy } from "../../functions/_shared/providerEmailBinding.ts";
import type { EmailLocaleSettingsReader } from "../../functions/_shared/providerEmailLocale.ts";

type Connection = {
  query<T = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<{ rows: T[] }>;
  release(discard: boolean): void | Promise<void>;
};
export type ProviderEmailDedupePool = { acquire(): Promise<Connection> };
type Plan = Readonly<{ scopeHash: string; eventHash: string; payloadHash: string; contentHash: string;
  purposes: readonly string[]; runtimeReady: false }>;
type Reservation = Readonly<{ status: "RESERVED_REVIEW_ONLY"; dispatchAllowed: false }>;
type Claim = { plan: Plan; purpose: string; claimHash: string };
type Code = "INVALID_CONFIGURATION" | "INVALID_PLAN" | "INVALID_RECEIPT" | "CANCELLED" | "STORE_UNAVAILABLE" | "OUTCOME_UNCERTAIN" | "CONTENT_CONFLICT";
export class ProviderEmailDedupeError extends Error {
  constructor(public readonly code: Code) { super(code); this.name = "ProviderEmailDedupeError"; }
}
function fail(code: Code): never { throw new ProviderEmailDedupeError(code); }
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

// Unconnected candidate. The pool must lease an exclusive, clean connection with
// bounded acquisition/query timeouts. No sender or delivery acknowledgement exists.
export function createProviderEmailDedupeGuard(pool: ProviderEmailDedupePool, fingerprintSecret: string) {
  if (typeof fingerprintSecret !== "string" || fingerprintSecret.length !== 64 || !/^[a-f0-9]{64}$/.test(fingerprintSecret)) fail("INVALID_CONFIGURATION");
  const key = Buffer.from(fingerprintSecret, "hex");
  const mac = (kind: string, text: string) => createHmac("sha256", key).update(JSON.stringify([kind, text])).digest("hex");
  const plans = new WeakSet<Plan>(), claims = new WeakMap<Reservation, Claim>();

  async function transaction(sql: string, values: unknown[], signal?: AbortSignal): Promise<string> {
    if (signal?.aborted) fail("CANCELLED");
    let client: Connection;
    try { client = await pool.acquire(); } catch { return fail("STORE_UNAVAILABLE"); }
    let committing = false, discard = false;
    try {
      if (signal?.aborted) fail("CANCELLED");
      await client.query("begin isolation level read committed");
      await client.query("set local statement_timeout='5s'");
      await client.query("set local lock_timeout='2s'");
      await client.query("set local idle_in_transaction_session_timeout='8s'");
      const result = await client.query<{ status: string }>(sql, values);
      if (result.rows.length !== 1 || !["RESERVED", "ALREADY_ACCEPTED", "UNRESOLVED", "ACCEPTED", "CONFLICT", "INVALID"].includes(result.rows[0]?.status)) fail("STORE_UNAVAILABLE");
      if (result.rows[0].status === "CONFLICT") fail("CONTENT_CONFLICT");
      if (result.rows[0].status === "INVALID") fail("INVALID_PLAN");
      if (signal?.aborted) fail("CANCELLED");
      committing = true;
      await client.query("commit");
      if (signal?.aborted) fail("OUTCOME_UNCERTAIN");
      return result.rows[0].status;
    } catch (error) {
      discard = true;
      try { await client.query("rollback"); } catch { /* A discarded connection cannot be reused. */ }
      if (committing) fail("OUTCOME_UNCERTAIN");
      if (error instanceof ProviderEmailDedupeError) throw error;
      return fail("STORE_UNAVAILABLE");
    } finally {
      try { await client.release(discard); } catch { fail(committing ? "OUTCOME_UNCERTAIN" : "STORE_UNAVAILABLE"); }
    }
  }

  return Object.freeze({
    async prepare(rawBody: string, headers: Readonly<Record<string, string>>, hookSecret: string,
      readSettings: EmailLocaleSettingsReader, policy: ProviderEmailBindingPolicy, signal?: AbortSignal): Promise<Plan> {
      const snapshotHeaders = Object.freeze({ ...headers }), origin = policy.projectOrigin;
      const bound = await prepareProviderEmailBinding(rawBody, snapshotHeaders, hookSecret, readSettings, policy, signal);
      if (signal?.aborted) fail("CANCELLED");
      const id = Object.entries(snapshotHeaders).find(([name]) => name.toLowerCase() === "webhook-id")![1];
      const scopeHash = sha(JSON.stringify(["provider-email-v1", origin]));
      // Stable across signing/fingerprint-key rotation, new timestamps and retries.
      // Changing the fingerprint key yields a conflict, never a new event identity.
      const plan: Plan = Object.freeze({ scopeHash, eventHash: sha(JSON.stringify([scopeHash, id])),
        payloadHash: mac("payload", rawBody), contentHash: mac("binding", JSON.stringify(bound)),
        purposes: Object.freeze(bound.messages.map(message => message.purpose)), runtimeReady: false });
      plans.add(plan); return plan;
    },
    async reserve(plan: Plan, purpose: string, signal?: AbortSignal) {
      if (!plans.has(plan) || !plan.purposes.includes(purpose)) fail("INVALID_PLAN");
      const claimHash = sha(randomUUID());
      const status = await transaction("select email_delivery_private.claim($1,$2,$3,$4,$5::jsonb,$6,$7) status",
        [plan.scopeHash, plan.eventHash, plan.payloadHash, plan.contentHash, JSON.stringify(plan.purposes), purpose, claimHash], signal);
      if (status === "RESERVED") {
        const reservation: Reservation = Object.freeze({ status: "RESERVED_REVIEW_ONLY", dispatchAllowed: false });
        claims.set(reservation, { plan, purpose, claimHash }); return reservation;
      }
      if (status !== "ALREADY_ACCEPTED" && status !== "UNRESOLVED") fail("STORE_UNAVAILABLE");
      return Object.freeze({ status, dispatchAllowed: false as const });
    },
    async recordOutcome(reservation: Reservation, receipt: string | null, signal?: AbortSignal) {
      const claim = claims.get(reservation);
      if (!claim) fail("INVALID_PLAN");
      if (receipt !== null && (typeof receipt !== "string" || receipt.length < 1 || receipt.length > 256 || /[^\x21-\x7e]/.test(receipt))) fail("INVALID_RECEIPT");
      const status = await transaction("select email_delivery_private.finish($1,$2,$3,$4,$5) status",
        [claim.plan.scopeHash, claim.plan.eventHash, claim.purpose, claim.claimHash, receipt === null ? null : mac("receipt", receipt)], signal);
      if (!["ACCEPTED", "ALREADY_ACCEPTED", "UNRESOLVED"].includes(status)) fail("STORE_UNAVAILABLE");
      return Object.freeze({ status, dispatchAllowed: false as const });
    },
  });
}
