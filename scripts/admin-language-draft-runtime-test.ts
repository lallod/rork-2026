import assert from "node:assert/strict";
import { handleLanguageDraft } from "../supabase/candidates/c02-language-drafts/handler.ts";
import { handleLanguageDraftRead } from "../supabase/candidates/c02-language-drafts/readHandler.ts";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const query = { format: "kurdlove.language-draft-read.v1", operation: "list", locale: "ckb-IQ", state: "all", after: null, limit: 5 };
const page = { format: query.format, operation: "list", items: [], next: null };
const command = { format: "kurdlove.language-draft.v1", requestId: id(10), operation: "create",
  base: { locale: "ckb-IQ", catalogHash: "a".repeat(64), mappingHash: "b".repeat(64) },
  changes: [{ id: `runtime.${"c".repeat(64)}`, field: "comment", value: "\u0626\u06ce\u0645\u06d5\u200c" }] };
const receipt = { requestId: id(10), originalRequestId: id(10), replayed: false,
  result: { draftId: id(20), revision: 1, state: "draft", snapshotHash: "d".repeat(64),
    committedAt: "2026-10-05T00:00:00Z", auditId: id(30), operation: "create", intentHash: "e".repeat(64) },
  head: { revision: 1, state: "draft" } };
const baseProfile = { role: "super_admin", status: "active", deleted_at: null, is_synthetic_user: false };
const token = (claims: Record<string, unknown> = {}) => [btoa('{"alg":"HS256"}'),
  btoa(JSON.stringify({ sub: id(1), role: "authenticated", aal: "aal1", exp: Math.floor(Date.now() / 1000) + 300, ...claims })),
  "local-fixture-signature"].join(".");
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.test("C02 actual Deno/SDK composition with loopback Auth/REST fixtures, not live authentication", async (t) => {
  const keys = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "ADMIN_REQUIRE_MFA"];
  const previous = keys.map(key => Deno.env.get(key));
  const calls: { path: string; authorization: string | null; apikey: string | null; body: unknown; search: string }[] = [];
  let profile: Record<string, unknown> = { ...baseProfile }, authDenied = false, rpcError = false, malformed = false;
  const server = Deno.serve({ hostname: "127.0.0.1", port: 0, onListen() {} }, async request => {
    const url = new URL(request.url);
    calls.push({ path: url.pathname, authorization: request.headers.get("authorization"), apikey: request.headers.get("apikey"),
      body: request.method === "POST" ? await request.json() : null, search: url.search });
    if (url.pathname === "/auth/v1/user") return authDenied
      ? json({ msg: "Invalid fixture token", code: "bad_jwt" }, 401)
      : json({ id: id(1), aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-10-05T00:00:00Z" });
    if (url.pathname === "/rest/v1/profiles") return json([profile]);
    if (url.pathname.startsWith("/rest/v1/rpc/admin_language_draft_")) {
      if (rpcError) return json({ code: "PT403", message: "FORBIDDEN", details: "private fixture detail", hint: "private fixture hint" }, 403);
      if (malformed) return json({ unrelated: "private fixture detail" });
      return json(url.pathname.endsWith("_read") ? page : receipt);
    }
    return json({ error: "Unexpected local SDK endpoint" }, 500);
  });
  Deno.env.set("SUPABASE_URL", `http://127.0.0.1:${server.addr.port}`);
  Deno.env.set("SUPABASE_ANON_KEY", "local-fixture-anon-key");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "local-fixture-service-key");
  // The removed setting must not silently restore the old authenticator requirement.
  Deno.env.set("ADMIN_REQUIRE_MFA", "true");
  const reset = () => { calls.length = 0; profile = { ...baseProfile }; authDenied = rpcError = malformed = false; };
  const request = (body: unknown, bearer: string | null = token()) => new Request("http://fixture.invalid/c02", {
    method: "POST", headers: { "Content-Type": "application/json", ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) }, body: JSON.stringify(body),
  });
  const denied = async (status: number, bearer: string | null = token()) => {
    const response = await handleLanguageDraftRead(request(query, bearer));
    assert.equal(response.status, status);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), { error: status === 401 ? "UNAUTHORIZED" : "FORBIDDEN" });
    assert.ok(calls.every(call => !call.path.includes("/rpc/")));
  };
  try {
    for (const kind of ["read", "write"]) await t.step(`${kind}: actual SDK verifies user/profile and sends user credentials, never service credentials, to RPC`, async () => {
      reset(); const bearer = token();
      const response = await (kind === "read" ? handleLanguageDraftRead : handleLanguageDraft)(request(kind === "read" ? query : command, bearer));
      assert.equal(response.status, 200); assert.equal(response.headers.get("cache-control"), "no-store");
      assert.deepEqual(await response.json(), kind === "read" ? page : receipt);
      assert.deepEqual(calls.map(call => call.path), ["/auth/v1/user", "/rest/v1/profiles", `/rest/v1/rpc/admin_language_draft_${kind === "read" ? "read" : "command"}`]);
      assert.equal(calls[0].authorization, `Bearer ${bearer}`); assert.equal(calls[0].apikey, "local-fixture-service-key");
      assert.equal(calls[1].authorization, "Bearer local-fixture-service-key");
      assert.ok(calls[1].search.includes(`user_id=eq.${id(1)}`));
      assert.equal(calls[2].authorization, `Bearer ${bearer}`); assert.equal(calls[2].apikey, "local-fixture-anon-key");
      assert.deepEqual(calls[2].body, { payload: kind === "read" ? query : command });
    });
    await t.step("Missing bearer is rejected without HTTP calls", async () => { reset(); await denied(401, null); assert.equal(calls.length, 0); });
    await t.step("Failed user verification never reaches profile or RPC", async () => { reset(); authDenied = true; await denied(401); assert.equal(calls.length, 1); });
    for (const patch of [{ role: "member" }, { role: "admin" }, { status: "suspended" }, { deleted_at: "2026-10-05T00:00:00Z" }, { is_synthetic_user: true }]) {
      await t.step(`Current profile denies ${JSON.stringify(patch)}`, async () => { reset(); Object.assign(profile, patch); await denied(403); });
    }
    for (const claims of [{ sub: id(2) }, { role: "service_role" }, { exp: 1 }]) {
      await t.step(`Identity claim gate still denies ${JSON.stringify(claims)}`, async () => { reset(); await denied(403, token(claims)); });
    }
    await t.step("Actual SDK SQL errors expose only allowed code, not provider details", async () => {
      reset(); rpcError = true; const response = await handleLanguageDraftRead(request(query));
      assert.equal(response.status, 403); assert.deepEqual(await response.json(), { error: "FORBIDDEN" });
    });
    await t.step("Actual SDK malformed successful response fails closed", async () => {
      reset(); malformed = true; const response = await handleLanguageDraftRead(request(query));
      assert.equal(response.status, 503); assert.deepEqual(await response.json(), { error: "DRAFT_UNAVAILABLE" });
    });
  } finally {
    await server.shutdown();
    keys.forEach((key, index) => previous[index] === undefined ? Deno.env.delete(key) : Deno.env.set(key, previous[index]!));
  }
});
