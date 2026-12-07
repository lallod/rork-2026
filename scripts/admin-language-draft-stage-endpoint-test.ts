import assert from "node:assert/strict";
import { createStagingEndpoint } from "../supabase/candidates/c02-language-drafts/stageEndpoint.ts";
import { handleLanguageDraft } from "../supabase/candidates/c02-language-drafts/handler.ts";
import { handleLanguageDraftRead } from "../supabase/candidates/c02-language-drafts/readHandler.ts";

const stagingUrl = "https://jajzwkfwuoxkvisvznet.supabase.co";
const request = () => new Request("http://fixture.invalid/draft", { method: "POST", body: "{}" });
Deno.test("Staging endpoint stays closed except for an explicit exact target and switch", async t => {
  let calls = 0;
  const handler = async () => { calls++; return new Response("accepted"); };
  for (const value of [undefined, "false", "1", "TRUE", "true "]) await t.step(`Switch ${String(value)} never invokes a handler`, async () => {
    calls = 0;
    const endpoint = createStagingEndpoint(handler, key => key === "SUPABASE_URL" ? stagingUrl : value);
    const response = await endpoint(request());
    assert.equal(response.status, 503); assert.equal(calls, 0);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.deepEqual(await response.json(), { error: "DRAFT_UNAVAILABLE" });
  });
  for (const url of [undefined, "https://production.supabase.co", stagingUrl + ".invalid", stagingUrl + "/", "http://jajzwkfwuoxkvisvznet.supabase.co"]) {
    await t.step(`Non-exact target ${String(url)} is denied even with switch enabled`, async () => {
      calls = 0;
      const response = await createStagingEndpoint(handler, key => key === "SUPABASE_URL" ? url : "true")(request());
      assert.equal(response.status, 503); assert.equal(calls, 0); await response.body?.cancel();
    });
  }
  await t.step("Environment error fails closed without disclosing the exception", async () => {
    const response = await createStagingEndpoint(handler, () => { throw new Error("private env error"); })(request());
    assert.equal(response.status, 503); assert.deepEqual(await response.json(), { error: "DRAFT_UNAVAILABLE" });
  });
  await t.step("Switch is rechecked per request and respects disabling after previous success", async () => {
    let enabled = "true"; calls = 0;
    const endpoint = createStagingEndpoint(handler, key => key === "SUPABASE_URL" ? stagingUrl : enabled);
    const accepted = await endpoint(request()); assert.equal(accepted.status, 200); assert.equal(await accepted.text(), "accepted");
    enabled = "false";
    const denied = await endpoint(request()); assert.equal(denied.status, 503); await denied.body?.cancel(); assert.equal(calls, 1);
  });
  await t.step("CORS preflight never invokes a handler or opens data access", async () => {
    calls = 0;
    const response = await createStagingEndpoint(handler, () => undefined)(new Request("http://fixture.invalid", { method: "OPTIONS" }));
    assert.equal(response.status, 204); assert.equal(calls, 0);
  });
  for (const [name, actual] of [["command", handleLanguageDraft], ["read", handleLanguageDraftRead]] as const) {
    await t.step(`Enabled ${name} still invokes the original authentication guard`, async () => {
      const response = await createStagingEndpoint(actual, key => key === "SUPABASE_URL" ? stagingUrl : "true")(request());
      assert.equal(response.status, 401); assert.deepEqual(await response.json(), { error: "UNAUTHORIZED" });
    });
  }
});
