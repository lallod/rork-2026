import assert from "node:assert/strict";
import path from "node:path";
import type { Server } from "node:http";

// This test owns its server and scratch store; it never connects to an existing API.
if (!path.basename(process.cwd()).startsWith("api-smoke-isolated")
  || process.env.DATABASE_URL || process.env.SUPABASE_URL
  || process.env.NODE_ENV !== "test" || process.env.EXPO_PUSH_DELIVERY_ENABLED !== "false") {
  throw new Error("Run only in an api-smoke-isolated scratch directory with test mode, no database and push delivery disabled.");
}
const [{ createApp }, { createToken }, { mutateDemoStore, getDemoStore }, { env }] = await Promise.all([
  import("./app.js"), import("./lib/auth.js"), import("./lib/demo-store.js"), import("./lib/env.js"),
]);
assert.equal(env.databaseUrl, "");
assert.equal(env.supabaseUrl, "");
assert.equal(env.mediaStorageProvider, "local");

const owner = "read-smoke-owner";
const peer = "read-smoke-peer";
const other = "read-smoke-other";
const tokens = new Map([owner, peer, other].map(userId => [userId, createToken({ userId, email: `${userId}@example.invalid`, role: "MEMBER" })]));
mutateDemoStore(store => {
  const template = store.profiles[0];
  const preferences = store.userPreferences[0];
  for (const id of [owner, peer, other]) {
    store.profiles = store.profiles.filter(row => row.id !== id);
    store.profiles.push({ ...template, id, role: "member", accountStatus: "active", profileVisibility: "everyone" } as typeof template);
    store.userPreferences = store.userPreferences.filter(row => row.userId !== id);
    store.userPreferences.push({ ...preferences, userId: id, hiddenProfileIds: [], blockedProfileIds: [] });
  }
  store.messages = store.messages.filter(row => !row.id.startsWith("read-smoke-"));
  const message = { ...store.messages[0], text: "Isolated receipt test", read: false, createdAt: new Date().toISOString(), senderId: peer, recipientId: owner };
  store.messages.push(
    { ...message, id: "read-smoke-old", createdAt: "2026-01-01T00:00:00.000Z" },
    { ...message, id: "read-smoke-visible" },
    { ...message, id: "read-smoke-outgoing", senderId: owner, recipientId: peer },
    { ...message, id: "read-smoke-other-owner", recipientId: other },
  );
});

const server = await new Promise<Server>((resolve, reject) => {
  const instance = createApp().listen(0, "127.0.0.1", () => resolve(instance));
  instance.once("error", reject);
});
const address = server.address();
assert.ok(address && typeof address === "object");
const base = `http://127.0.0.1:${address.port}`;
let passed = 0;
async function request(route: string, user: string | null = owner, method = "GET", body?: unknown) {
  const response = await fetch(`${base}/api${route}`, {
    method, signal: AbortSignal.timeout(5000),
    headers: { "Content-Type": "application/json", ...(user ? { Authorization: `Bearer ${tokens.get(user)}` } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json() };
}
async function check(name: string, run: () => Promise<void>) {
  await run(); passed++; console.log(`PASS ${name}`);
}
try {
  await check("HTTP: history retrieval leaves unread state unchanged", async () => {
    const before = await request("/messages");
    const page = await request(`/messages/${peer}?limit=1`);
    assert.equal(page.status, 200); assert.equal(page.body.data.length, 1);
    assert.deepEqual((await request("/messages")).body, before.body);
  });
  await check("HTTP: explicit read ignores spoofed owner and unrelated IDs", async () => {
    const response = await request(`/messages/${peer}/read`, owner, "POST", {
      userId: other, messageIds: ["read-smoke-visible", "read-smoke-outgoing", "read-smoke-other-owner"],
    });
    assert.equal(response.status, 200);
    assert.deepEqual(response.body.data, { userId: owner, recipientId: peer, messageIds: ["read-smoke-visible"] });
    const own = await request(`/messages/${peer}`);
    assert.equal(own.body.data.find((row: { id: string }) => row.id === "read-smoke-old").read, false);
    assert.equal(own.body.data.find((row: { id: string }) => row.id === "read-smoke-visible").read, true);
    const foreign = await request(`/messages/${peer}`, other);
    assert.equal(foreign.body.data.find((row: { id: string }) => row.id === "read-smoke-other-owner").read, false);
  });
  await check("HTTP: acknowledgement retry is idempotent", async () => {
    const response = await request(`/messages/${peer}/read`, owner, "POST", { messageIds: ["read-smoke-visible"] });
    assert.equal(response.status, 200); assert.deepEqual(response.body.data.messageIds, ["read-smoke-visible"]);
  });
  await check("HTTP: malformed, unauthenticated and cross-thread acknowledgements are rejected or empty", async () => {
    assert.equal((await request(`/messages/${peer}/read`, null, "POST", { messageIds: ["read-smoke-old"] })).status, 401);
    assert.equal((await request(`/messages/${peer}/read`, owner, "POST", { messageIds: [null] })).status, 400);
    const response = await request(`/messages/${other}/read`, owner, "POST", { messageIds: ["read-smoke-old"] });
    assert.equal(response.status, 200); assert.deepEqual(response.body.data.messageIds, []);
  });
  await check("HTTP: a block in either direction stops history and read writes", async () => {
    for (const blocker of [owner, peer]) {
      mutateDemoStore(store => {
        for (const row of store.userPreferences) {
          if (row.userId === owner || row.userId === peer) row.blockedProfileIds = row.userId === blocker ? [blocker === owner ? peer : owner] : [];
        }
      });
      assert.equal((await request(`/messages/${peer}`)).status, 404);
      assert.equal((await request(`/messages/${peer}/history`)).status, 404);
      assert.equal((await request(`/messages/${peer}/history?messageId=read-smoke-old`)).status, 404);
      assert.equal((await request(`/messages/${peer}/read`, owner, "POST", { messageIds: ["read-smoke-old"] })).status, 404);
    }
  });
  await check("HTTP: 451 equal-time messages page without gaps, duplicates or implicit receipts", async () => {
    mutateDemoStore(store => {
      for (const row of store.userPreferences) if (row.userId === owner || row.userId === peer) row.blockedProfileIds = [];
      store.messages = store.messages.filter(row => row.senderId !== owner && row.recipientId !== owner);
      for (let n = 1; n <= 451; n++) store.messages.push({ id: `history-${String(n).padStart(4, "0")}`, senderId: peer, recipientId: owner,
        text: `History ${n}`, type: "text", read: false, createdAt: "2026-09-25T10:00:00.123Z" });
    });
    const before = JSON.stringify(getDemoStore().messages);
    const ids: string[] = []; const sizes: number[] = []; let query = "";
    do {
      const result = await request(`/messages/${peer}/history${query}`);
      assert.equal(result.status, 200); assert.equal(result.body.userId, owner); assert.equal(result.body.recipientId, peer);
      sizes.push(result.body.data.length); ids.push(...result.body.data.map((row: { id: string }) => row.id));
      const oldest = result.body.data[0];
      query = result.body.hasMore ? `?${new URLSearchParams({ beforeId: oldest.id, beforeCreatedAt: oldest.createdAt })}` : "";
    } while (query);
    assert.deepEqual(sizes, [200, 200, 51]); assert.equal(new Set(ids).size, 451);
    assert.equal(JSON.stringify(getDemoStore().messages), before);
  });
  await check("HTTP: exact old-message lookup remains account-scoped", async () => {
    const result = await request(`/messages/${peer}/history?messageId=history-0001`);
    assert.equal(result.status, 200); assert.deepEqual(result.body.data.map((row: { id: string }) => row.id), ["history-0001"]);
    assert.equal(result.body.hasMore, false);
    assert.deepEqual((await request(`/messages/${peer}/history?messageId=history-0001`, other)).body.data, []);
    assert.equal((await request(`/messages/${peer}/history`, null)).status, 401);
  });
  await check("HTTP: malformed, repeated and conflicting cursor parameters are rejected", async () => {
    for (const query of ["limit=201", "limit=20&limit=30", "beforeId=history-0001", "beforeCreatedAt=now",
      "messageId[]=history-0001", "beforeId=a&beforeCreatedAt=2026-02-30T00%3A00%3A00.000Z",
      "messageId=history-0001&beforeId=a&beforeCreatedAt=2026-09-25T10%3A00%3A00.123Z"]) {
      assert.equal((await request(`/messages/${peer}/history?${query}`)).status, 400, query);
    }
  });
  await check("HTTP: hidden shared previews and disabled read receipts stay private on exact lookup", async () => {
    mutateDemoStore(store => {
      store.userPreferences.find(row => row.userId === peer)!.notifications["Read receipts"] = false;
      store.messages.push({ id: "history-private-preview", senderId: owner, recipientId: peer, text: "Shared a profile", type: "text", read: true,
        createdAt: "2026-09-25T11:00:00.123Z", sharedProfileId: "nonexistent-private-profile", sharedProfileName: "Must stay private", sharedProfileImage: "https://example.invalid/private.png" });
    });
    const result = await request(`/messages/${peer}/history?messageId=history-private-preview`);
    assert.equal(result.status, 200); assert.equal(result.body.data[0].read, false);
    assert.equal(result.body.data[0].sharedProfileId, undefined); assert.equal(result.body.data[0].sharedProfileName, undefined);
    assert.equal(result.body.data[0].sharedProfileImage, undefined);
  });
  await check("HTTP: private and incomplete accounts can manage only their own push registration", async () => {
    mutateDemoStore(store => {
      const profile = store.profiles.find(row => row.id === owner)!;
      Object.assign(profile, { accountStatus: "incomplete", profileVisibility: "none" });
    });
    assert.equal((await request(`/messages/${peer}/history`)).status, 404);
    const body = { token: "ExpoPushToken[isolated-read-smoke-device]", platform: "ios", userId: other };
    assert.equal((await request("/push/devices", owner, "POST", body)).status, 201);
    const devices = await request("/push/devices");
    assert.equal(devices.status, 200); assert.equal(devices.body.data.length, 1);
    assert.equal((await request("/push/devices", other)).body.data.length, 0);
    assert.equal((await request("/push/devices/remove", owner, "POST", body)).body.data.removed, true);
    mutateDemoStore(store => { store.profiles = store.profiles.filter(row => row.id !== owner); });
    assert.equal((await request("/push/devices", owner, "POST", body)).status, 404);
    assert.equal((await request("/push/devices", owner)).status, 404);
  });
  console.log(JSON.stringify({ status: "ok", passed, database: false, externalNetwork: false }));
} finally {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}
