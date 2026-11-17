import assert from "node:assert/strict";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";

if (!path.basename(process.cwd()).startsWith("api-smoke-isolated")
  || process.env.DATABASE_URL || process.env.SUPABASE_URL || process.env.NODE_ENV !== "test"
  || process.env.EXPO_PUSH_DELIVERY_ENABLED !== "false") throw new Error("Isolated, offline-provider test environment required");
const [{ createApp }, { createToken }, { getDemoStore, mutateDemoStore }, { env }] = await Promise.all([
  import("./app.js"), import("./lib/auth.js"), import("./lib/demo-store.js"), import("./lib/env.js"),
]);
assert.equal(env.databaseUrl, ""); assert.equal(env.supabaseUrl, ""); assert.equal(env.mediaStorageProvider, "local");
const owner = "send-smoke-owner", peer = "send-smoke-peer", other = "send-smoke-other";
const tokens = new Map([owner, peer, other].map(userId => [userId, createToken({ userId, email: `${userId}@example.invalid`, role: "MEMBER" })]));
const input = { clientMessageId: "00000000-0000-4000-8000-000000000009", recipientId: peer, text: "Isolated HTTP send attempt", type: "text" };
const replay = process.env.MESSAGE_SEND_SMOKE_PHASE === "replay";
if (!replay) mutateDemoStore(store => {
  for (const id of [owner, peer, other]) {
    store.profiles.push({ ...store.profiles[0], id, role: "member", accountStatus: "active", profileVisibility: "everyone" } as typeof store.profiles[number]);
    store.userPreferences.push({ ...store.userPreferences[0], userId: id, hiddenProfileIds: [], blockedProfileIds: [], notifications: { ...store.userPreferences[0].notifications, "Read receipts": true } });
  }
});
const server = await new Promise<Server>((resolve, reject) => {
  const instance = createApp().listen(0, "127.0.0.1", () => resolve(instance)); instance.once("error", reject);
});
const address = server.address(); assert.ok(address && typeof address === "object");
const base = `http://127.0.0.1:${address.port}/api`;
let passed = 0;
async function request(body: unknown, user: string | null = owner, route = "/messages/send") {
  const response = await fetch(base + route, { method: "POST", signal: AbortSignal.timeout(5000),
    headers: { "Content-Type": "application/json", ...(user ? { Authorization: `Bearer ${tokens.get(user)}` } : {}) }, body: JSON.stringify(body) });
  return { status: response.status, body: await response.json() };
}
async function check(name: string, run: () => Promise<void>) { await run(); passed++; console.log(`PASS HTTP send ${replay ? "restart" : "initial"}: ${name}`); }
try {
  if (replay) {
    await check("a fresh process replays the persisted message without another notification", async () => {
      const before = getDemoStore().messages.find(row => row.senderId === owner && row.text === input.text)!;
      assert.ok(before); const notifications = getDemoStore().notifications.length;
      const response = await request(input); assert.equal(response.status, 200); assert.equal(response.body.messageId, before.id);
      assert.equal(response.body.data.createdAt, before.createdAt); assert.equal(response.body.data.clientMessageId, input.clientMessageId);
      assert.equal(getDemoStore().messages.filter(row => row.id === before.id).length, 1); assert.equal(getDemoStore().notifications.length, notifications);
    });
  } else {
    await check("six simultaneous requests create one message and notification", async () => {
      const responses = await Promise.all(Array.from({ length: 6 }, () => request(input)));
      assert.equal(responses.filter(row => row.status === 201).length, 1); assert.equal(responses.filter(row => row.status === 200).length, 5);
      assert.equal(new Set(responses.map(row => row.body.messageId)).size, 1);
      assert.equal(getDemoStore().messages.filter(row => row.senderId === owner && row.text === input.text).length, 1);
      assert.equal(getDemoStore().notifications.filter(row => row.userId === peer && row.body === input.text).length, 1);
    });
    await check("ignored response can be recovered through the same ID on either endpoint", async () => {
      const a = await request(input), b = await request(input, owner, "/messages"); assert.equal(a.status, 200); assert.deepEqual(a.body, b.body);
    });
    await check("invalid and unauthenticated attempts do not write", async () => {
      const before = getDemoStore().messages.length;
      for (const clientMessageId of [undefined, null, "", "wrong", `${input.clientMessageId} `, {}]) assert.equal((await request({ ...input, clientMessageId })).status, 400);
      assert.equal((await request(input, null)).status, 401); assert.equal(getDemoStore().messages.length, before);
    });
    await check("payload and recipient changes cannot overwrite the original attempt", async () => {
      for (const patch of [{ text: "Changed" }, { recipientId: other }, { type: "voice" }, { mediaUri: "https://example.invalid/changed.jpg" }, { sharedProfileId: other }]) {
        assert.equal((await request({ ...input, ...patch })).status, 409);
      }
    });
    await check("identity is scoped to authenticated sender, not the posted sender", async () => {
      const own = await request({ ...input, senderId: other }); assert.equal(own.body.data.senderId, owner); assert.equal(own.status, 200);
      const separate = await request(input, other); assert.equal(separate.status, 201); assert.equal(separate.body.data.senderId, other);
      assert.notEqual(separate.body.messageId, own.body.messageId);
    });
    await check("new deliberate attempt and legacy sends remain separate", async () => {
      assert.equal((await request({ ...input, clientMessageId: randomUUID(), text: "Deliberate next message" })).status, 201);
      const legacy = { recipientId: peer, text: "Legacy send" };
      const a = await request(legacy, owner, "/messages"), b = await request(legacy, owner, "/messages");
      assert.equal(a.status, 201); assert.equal(b.status, 201); assert.notEqual(a.body.messageId, b.body.messageId);
    });
    await check("image, voice, GIF and profile previews preserve exact acknowledgement content", async () => {
      for (const type of ["image", "voice", "gif"]) {
        const body = { ...input, type, clientMessageId: randomUUID(), mediaUri: "https://example.invalid/message.jpg" };
        const a = await request(body), b = await request(body); assert.equal(a.status, 201); assert.equal(b.status, 200);
        assert.deepEqual(a.body, b.body); assert.equal(a.body.data.type, type); assert.equal(a.body.data.mediaUri, body.mediaUri);
      }
      const body = { ...input, clientMessageId: randomUUID(), sharedProfileId: other, sharedProfileName: "Preview", sharedProfileImage: "https://example.invalid/profile.jpg" };
      const a = await request(body); assert.equal(a.status, 201); assert.equal(a.body.data.sharedProfileId, other); assert.deepEqual((await request(body)).body, a.body);
    });
    await check("blocking and private profiles deny retries before returning old content", async () => {
      for (const userId of [owner, peer]) {
        mutateDemoStore(store => { store.userPreferences.find(row => row.userId === userId)!.blockedProfileIds = [userId === owner ? peer : owner]; });
        const result = await request(input); assert.equal(result.status, 403); assert.equal(result.body.data, undefined);
        mutateDemoStore(store => { store.userPreferences.find(row => row.userId === userId)!.blockedProfileIds = []; });
      }
      mutateDemoStore(store => { Object.assign(store.profiles.find(row => row.id === peer)!, { profileVisibility: "none" }); });
      assert.equal((await request(input)).status, 404);
      mutateDemoStore(store => { Object.assign(store.profiles.find(row => row.id === peer)!, { profileVisibility: "everyone" }); });
    });
    await check("retries respect disabled read receipts", async () => {
      mutateDemoStore(store => {
        store.userPreferences.find(row => row.userId === peer)!.notifications["Read receipts"] = false;
        store.messages.find(row => row.senderId === owner && row.text === input.text)!.read = true;
      });
      assert.equal((await request(input)).body.data.read, false);
    });
  }
  console.log(JSON.stringify({ phase: replay ? "restart" : "initial", passed }));
} finally {
  server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}
