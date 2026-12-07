import type { Server } from "node:http";
import { createServer as createNetServer } from "node:net";

process.env.NODE_ENV = "production";

async function findAvailablePort() {
  return await new Promise<number>((resolve, reject) => {
    const server = createNetServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address !== "object") {
        server.close(() => reject(new Error("Could not resolve an available production smoke port.")));
        return;
      }
      const port = address.port;
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(port);
      });
    });
  });
}

process.env.PORT = process.env.PORT ?? String(await findAvailablePort());
process.env.JWT_SECRET = process.env.JWT_SECRET ?? "production-smoke-secret-value-at-least-32-chars";
process.env.DATABASE_URL = process.env.DATABASE_URL ?? "postgresql://smoke:smoke@127.0.0.1:5432/smoke";
process.env.CORS_ORIGIN = process.env.CORS_ORIGIN ?? "https://kurdlove.example";
process.env.MEDIA_STORAGE_PROVIDER = "local";
process.env.MEDIA_PUBLIC_BASE_URL = process.env.MEDIA_PUBLIC_BASE_URL ?? "https://kurdlove.example";

const { createApp } = await import("./app.js");

const baseUrl = `http://127.0.0.1:${process.env.PORT}`;

function closeServer(server: Server) {
  return new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  });
}

async function request(path: string, init?: RequestInit) {
  return fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...init?.headers,
    },
  });
}

async function requestWithoutDefaultHeaders(path: string, init?: RequestInit) {
  return fetch(`${baseUrl}${path}`, init);
}

async function parseJson(response: Response) {
  return await response.json() as Record<string, unknown>;
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

const app = createApp();
const server = await new Promise<Server>((resolve, reject) => {
  const nextServer = app.listen(Number(process.env.PORT), "127.0.0.1", () => resolve(nextServer));
  nextServer.once("error", reject);
});

try {
  const health = await request("/health");
  assert(health.status === 200, `Production health returned ${health.status}`);
  assert(health.headers.get("x-frame-options") === "DENY", "X-Frame-Options header is missing");
  assert(health.headers.get("x-content-type-options") === "nosniff", "X-Content-Type-Options header is missing");
  assert(health.headers.get("referrer-policy") === "no-referrer", "Referrer-Policy header is missing");

  const apiHealth = await request("/api/health");
  assert(apiHealth.status === 200 || apiHealth.status === 503, `Production API health returned ${apiHealth.status}`);
  const apiHealthBody = await parseJson(apiHealth);
  assert(apiHealthBody.service === "kurdlove-api", "Production API health did not return service name");
  assert(typeof apiHealthBody.timestamp === "string", "Production API health did not return timestamp");
  assert(apiHealthBody.status === "ok" || apiHealthBody.status === "degraded", "Production API health returned invalid status");
  assert(!("demoStoreFile" in apiHealthBody), "Production API health exposed demo store file path");

  const allowedCorsHealth = await request("/health", {
    headers: { Origin: "https://kurdlove.example" },
  });
  assert(
    allowedCorsHealth.headers.get("access-control-allow-origin") === "https://kurdlove.example",
    "Production CORS did not allow the configured origin"
  );

  const localCorsHealth = await request("/health", {
    headers: { Origin: "http://localhost:8091" },
  });
  assert(
    !localCorsHealth.headers.get("access-control-allow-origin"),
    "Production CORS allowed localhost without explicit configuration"
  );

  const unsupportedMediaResponse = await requestWithoutDefaultHeaders("/api/membership/restore", {
    method: "POST",
    body: "[]",
  });
  assert(
    unsupportedMediaResponse.status === 415,
    `Production mutation body without JSON content type returned ${unsupportedMediaResponse.status}`
  );

  const developmentOnlyStatuses = await Promise.all([
    request("/api/demo/summary"),
    request("/api/demo/inspector"),
    request("/api/demo/reset", { method: "POST", body: JSON.stringify({}) }),
    request("/api/demo/preset", { method: "POST", body: JSON.stringify({ scenario: "fresh-user" }) }),
    request("/api/dev/cleanup-smoke", { method: "POST", body: JSON.stringify({}) }),
    request("/api/moderation/check-text", { method: "POST", body: JSON.stringify({ text: "unsafe text" }) }),
  ]);
  assert(
    developmentOnlyStatuses.every((response) => response.status === 404),
    `Development-only routes should return 404 in production, got ${developmentOnlyStatuses.map((response) => response.status).join(", ")}`
  );

  const privateStatuses = await Promise.all([
    request("/api/current-user"),
    request("/api/reports"),
    request("/api/current-user", { method: "PATCH", body: JSON.stringify({ name: "Production Spoof" }) }),
    request("/api/media", { method: "POST", body: JSON.stringify({ dataUrl: "data:image/png;base64,iVBORw0KGgo=" }) }),
    request("/api/push/devices", { method: "POST", body: JSON.stringify({ token: "ExpoPushToken[prod-smoke]", platform: "ios" }) }),
    request("/api/push/devices/remove", { method: "POST", body: JSON.stringify({ token: "ExpoPushToken[prod-smoke]" }) }),
    request("/api/membership/checkout", { method: "POST", body: JSON.stringify({ userId: "u1", plan: "gold" }) }),
    request("/api/membership/restore", { method: "POST", body: JSON.stringify({ userId: "u1" }) }),
    request("/api/profiles/u2/follow", { method: "POST", body: JSON.stringify({ userId: "u1", following: true }) }),
    request("/api/profiles/u2/connect", { method: "POST", body: JSON.stringify({ userId: "u1" }) }),
    request("/api/feed", { method: "POST", body: JSON.stringify({ userId: "u1", caption: "Should be rejected" }) }),
    request("/api/feed/hidden"),
    request("/api/feed/p1/hide", { method: "POST", body: JSON.stringify({}) }),
    request("/api/feed/p1/hide", { method: "DELETE" }),
    request("/api/feed/p1/comments", { method: "POST", body: JSON.stringify({ userId: "u1", body: "Should be rejected" }) }),
    request("/api/feed/p1/comments/pc1/like", { method: "POST", body: JSON.stringify({ userId: "u1", liked: true }) }),
    request("/api/feed/p1/like", { method: "POST", body: JSON.stringify({ userId: "u1", liked: true }) }),
    request("/api/posts", { method: "POST", body: JSON.stringify({ userId: "u1", content: "Should be rejected" }) }),
    request("/api/messages", { method: "POST", body: JSON.stringify({ senderId: "u1", recipientId: "u2", text: "Should be rejected" }) }),
    request("/api/message-requests/missing/accept", { method: "POST", body: JSON.stringify({ userId: "u1" }) }),
    request("/api/settings/preferences", { method: "PATCH", body: JSON.stringify({ userId: "u1", city: "Oslo" }) }),
    request("/api/questions", { method: "POST", body: JSON.stringify({ userId: "u1", title: "Should be rejected", body: "Should be rejected", city: "Oslo" }) }),
    request("/api/questions/q1/answers", { method: "POST", body: JSON.stringify({ userId: "u1", body: "Should be rejected" }) }),
    request("/api/services/providers", { method: "POST", body: JSON.stringify({
      userId: "u1",
      businessName: "Should be rejected",
      category: "wellness",
      subcategories: ["Wellness"],
      location: "Oslo, Norway",
      bio: "Should be rejected",
      servicesOffered: [{ name: "Rejected service", price: "100 NOK" }],
    }) }),
    request("/api/services/providers/s1/reviews", { method: "POST", body: JSON.stringify({ userId: "u1", rating: 5, body: "Should be rejected" }) }),
    request("/api/services", { method: "POST", body: JSON.stringify({ userId: "u1", name: "Should be rejected", category: "wellness", description: "Should be rejected", city: "Oslo" }) }),
    request("/api/events", { method: "POST", body: JSON.stringify({ userId: "u1", title: "Should be rejected", description: "Should be rejected", city: "Oslo", startsAt: new Date(Date.now() + 86_400_000).toISOString() }) }),
    request("/api/events/e1/rsvp", { method: "PATCH", body: JSON.stringify({ userId: "u1", isRsvp: true }) }),
    request("/api/saved", { method: "POST", body: JSON.stringify({ userId: "u1", entityType: "post", entityId: "p1" }) }),
    request("/api/notifications/read", { method: "POST", body: JSON.stringify({ userId: "u1" }) }),
    request("/api/reports", { method: "POST", body: JSON.stringify({ reporterId: "u1", entityType: "profile", entityId: "u2", reason: "Should be rejected" }) }),
  ]);
  assert(
    privateStatuses.every((response) => response.status === 401),
    `Private production routes should require authentication, got ${privateStatuses.map((response) => response.status).join(", ")}`
  );

  const previewAdminBypassResponse = await request("/api/admin/users", {
    headers: { "X-KurdLove-Preview-Role": "admin" },
  });
  assert(
    previewAdminBypassResponse.status === 401,
    `Production preview admin header bypass returned ${previewAdminBypassResponse.status}`
  );

  console.log(JSON.stringify({ status: "ok", baseUrl }, null, 2));
} finally {
  await closeServer(server);
}
