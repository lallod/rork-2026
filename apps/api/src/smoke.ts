import type { Server } from "node:http";

const apiBaseUrlConfigured = Boolean(process.env.API_BASE_URL);
if (!apiBaseUrlConfigured) {
  process.env.MEDIA_STORAGE_PROVIDER = "local";
}

const [
  { createApp },
  { createToken },
  { mutateDemoStore },
  { env },
  { disconnectPrisma, getPrisma },
] = await Promise.all([
  import("./app.js"),
  import("./lib/auth.js"),
  import("./lib/demo-store.js"),
  import("./lib/env.js"),
  import("./lib/prisma.js"),
]);

let baseUrl = process.env.API_BASE_URL ?? "http://localhost:4000";
const localSmokeHosts = new Set(["localhost", "127.0.0.1", "::1"]);
const smokeClientId = `api-smoke-${Date.now()}-${Math.random().toString(36).slice(2)}`;
let smokeDatabaseUnavailable = false;

function createOversizedBase64Payload(maxBytes: number) {
  return "A".repeat(Math.ceil((maxBytes + 1) / 3) * 4);
}

function getSmokePrisma() {
  return smokeDatabaseUnavailable ? null : getPrisma();
}

function markSmokeDatabaseUnavailable(error: unknown, context: string) {
  smokeDatabaseUnavailable = true;
  console.warn(`[smoke] Skipping database ${context} because the database is unavailable`, error instanceof Error ? error.message : error);
}

async function isApiReachable() {
  try {
    const response = await fetch(`${baseUrl}/api/health`);
    return response.ok || response.status === 503;
  } catch {
    return false;
  }
}

async function startSmokeServerIfNeeded(): Promise<Server | null> {
  if (await isApiReachable()) {
    return null;
  }

  const url = new URL(baseUrl);
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  if (!localSmokeHosts.has(hostname)) {
    throw new Error(`API_BASE_URL is not reachable and cannot be auto-started for non-local host: ${baseUrl}`);
  }

  if (url.pathname !== "/" || url.search || url.hash) {
    throw new Error(`API_BASE_URL must be a base origin for smoke tests: ${baseUrl}`);
  }

  const port = Number(url.port || (url.protocol === "https:" ? 443 : 80));
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`API_BASE_URL contains an invalid port: ${baseUrl}`);
  }

  const app = createApp();
  return new Promise((resolve, reject) => {
    const listenPort = apiBaseUrlConfigured ? port : 0;
    const server = app.listen(listenPort, () => {
      const address = server.address();
      if (!apiBaseUrlConfigured && address && typeof address === "object") {
        baseUrl = `${url.protocol}//${url.hostname}:${address.port}`;
      }
      resolve(server);
    });
    server.once("error", reject);
  });
}

function closeServer(server: Server) {
  return new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      server.closeAllConnections?.();
      resolve();
    }, 5000);

    server.close((error) => {
      clearTimeout(timeout);
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
    server.closeIdleConnections?.();
  });
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    signal: init?.signal ?? AbortSignal.timeout(15000),
    headers: {
      "Content-Type": "application/json",
      "X-KurdLove-Smoke-Client": smokeClientId,
      ...init?.headers,
    },
  });

  if (!response.ok) {
    throw new Error(`${init?.method ?? "GET"} ${path} failed with ${response.status}`);
  }

  return response.json() as Promise<T>;
}

async function requestJsonWithStatuses<T>(path: string, allowedStatuses: number[], init?: RequestInit): Promise<{ body: T; status: number }> {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    signal: init?.signal ?? AbortSignal.timeout(15000),
    headers: {
      "Content-Type": "application/json",
      "X-KurdLove-Smoke-Client": smokeClientId,
      ...init?.headers,
    },
  });

  if (!allowedStatuses.includes(response.status)) {
    throw new Error(`${init?.method ?? "GET"} ${path} failed with ${response.status}`);
  }

  return { body: await response.json() as T, status: response.status };
}

async function requestStatus(path: string, init?: RequestInit): Promise<number> {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    signal: init?.signal ?? AbortSignal.timeout(15000),
    headers: {
      "Content-Type": "application/json",
      "X-KurdLove-Smoke-Client": smokeClientId,
      ...init?.headers,
    },
  });

  return response.status;
}

async function requestRaw(path: string, init?: RequestInit): Promise<{ status: number; contentType: string; accessControlAllowOrigin: string; text: string }> {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    signal: init?.signal ?? AbortSignal.timeout(15000),
    headers: {
      "Content-Type": "application/json",
      "X-KurdLove-Smoke-Client": smokeClientId,
      ...init?.headers,
    },
  });

  return {
    status: response.status,
    contentType: response.headers.get("content-type") ?? "",
    accessControlAllowOrigin: response.headers.get("access-control-allow-origin") ?? "",
    text: await response.text(),
  };
}

async function requestStatusWithoutDefaultHeaders(path: string, init?: RequestInit): Promise<number> {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    signal: init?.signal ?? AbortSignal.timeout(15000),
  });
  return response.status;
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

function eventIsoFromNow(daysFromNow: number, hour = 21, minute = 0) {
  const date = new Date();
  date.setDate(date.getDate() + daysFromNow);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

function birthDateForAge(age: number) {
  const year = new Date().getUTCFullYear() - age;
  return `${year}-01-01`;
}

function assertMediaUploadUrl(url: string, extension: string, label: string) {
  if (env.mediaStorageProvider === "supabase") {
    const escapedBucket = env.supabaseStorageBucket.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`/storage/v1/object/public/${escapedBucket}/.+\\.${extension}$`, "i");
    assert(pattern.test(url), `${label} did not return a Supabase Storage public URL`);
    return;
  }

  assert(new RegExp(`^https?:\\/\\/.+\\/uploads\\/.+\\.${extension}$`, "i").test(url), `${label} did not return a public uploads URL`);
}

async function assertLocalMediaServed(url: string, expectedContentTypePrefix: string, label: string) {
  if (env.mediaStorageProvider === "supabase") {
    return;
  }

  const uploadedMedia = await requestRaw(new URL(url).pathname);
  assert(uploadedMedia.status === 200, `${label} was not served publicly`);
  assert(uploadedMedia.contentType.startsWith(expectedContentTypePrefix), `${label} content type was not ${expectedContentTypePrefix}`);
}

type PreviousCurrentUserProfile = {
  displayName: string;
  profile: {
    bio: string | null;
    age: number | null;
    aboutMe: string | null;
    avatarUrl: string | null;
    city: string | null;
    country: string | null;
    origin: string | null;
    hometown: string | null;
    gender: string | null;
    occupation: string | null;
    education: string | null;
    interests: string[];
    photos: string[];
    isVerified: boolean;
  } | null;
};

async function main() {
  const smokeServer = await startSmokeServerIfNeeded();
  let postId: string | undefined;
  let feedPostId: string | undefined;
  let mediaOnlyFeedPostId: string | undefined;
  let messageId: string | undefined;
  let sharedEventMessageId: string | undefined;
  let sharedLegacyEventMessageId: string | undefined;
  let sharedServiceMessageId: string | undefined;
  let sharedProfileMessageId: string | undefined;
  let sharedPostMessageId: string | undefined;
  let messageRequestId: string | undefined;
  let serviceId: string | undefined;
  let authOwnedServiceId: string | undefined;
  let registeredServiceId: string | undefined;
  let questionId: string | undefined;
  let createdEventId: string | undefined;
  let storyId: string | undefined;
  let rsvpEventId: string | undefined;
  let authUserId: string | undefined;
  let registeredUserId: string | undefined;
  let publicAdminProbeId: string | undefined;
  let previousFollow: boolean | undefined;
  let previousConnection: boolean | undefined;
  let previousEventRsvp: boolean | undefined;
  let previousMembership: { plan: string; status: string; renewsAt: Date | null } | null | undefined;
  let previousSettingsCity: string | null | undefined;
  let previousHiddenProfileIds: string[] | undefined;
  let previousBlockedProfileIds: string[] | undefined;
  let previousCurrentUserProfile: PreviousCurrentUserProfile | undefined;
  const smokeEventStartsAt = eventIsoFromNow(30);
  const smokeEventYear = new Date(smokeEventStartsAt).getFullYear();
  const smokePastEventStartsAt = eventIsoFromNow(-1);

  try {
    const health = await requestJsonWithStatuses<{ status: string; service?: string }>("/api/health", [200, 503]);
    assert(health.body.status === "ok" || health.body.status === "degraded", "Health endpoint did not return ok or degraded");
    assert(health.status === 200 || health.body.status === "degraded", "Health endpoint returned non-200 without degraded status");

    const ipv6LocalhostCors = await requestRaw("/health", {
      headers: {
        Origin: "http://[::1]:8091",
      },
    });
    assert(ipv6LocalhostCors.accessControlAllowOrigin === "http://[::1]:8091", "IPv6 localhost origin was not allowed by CORS");

    const login = await requestJson<{ token: string; user: { id: string } }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "demo@kurdlove.app", password: "password123" }),
    });
    assert(login.token, "Login response is missing token");
    assert(login.user.id, "Login response is missing user id");
    authUserId = login.user.id;

    const malformedTokenStatus = await requestStatus("/api/auth/me", {
      headers: {
        Authorization: `Bearer ${login.token}.extra`,
      },
    });
    assert(malformedTokenStatus === 401, "Malformed auth token with extra segments was accepted");

    const unauthenticatedMediaUploadStatus = await requestStatus("/api/media", {
      method: "POST",
      body: JSON.stringify({
        dataUrl: "data:image/png;base64,iVBORw0KGgo=",
      }),
    });
    assert(unauthenticatedMediaUploadStatus === 401, "Unauthenticated media upload should be rejected");

    const invalidMediaUploadStatuses = await Promise.all([
      requestStatus("/api/media", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${login.token}`,
        },
        body: JSON.stringify({
          mimeType: "image/png",
          base64: "not-valid-base64!",
        }),
      }),
      requestStatus("/api/media", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${login.token}`,
        },
        body: JSON.stringify({
          dataUrl: "data:text/plain;base64,SGVsbG8=",
        }),
      }),
      requestStatus("/api/media", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${login.token}`,
        },
        body: JSON.stringify({
          dataUrl: "data:image/png;base64,SGVsbG8=",
        }),
      }),
    ]);
    assert(
      invalidMediaUploadStatuses.every((status) => status === 400),
      `Invalid media uploads should return 400, got ${invalidMediaUploadStatuses.join(", ")}`
    );

    const oversizedMediaUploadStatus = await requestStatus("/api/media", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${login.token}`,
      },
      body: JSON.stringify({
        mimeType: "image/png",
        base64: createOversizedBase64Payload(env.mediaUploadMaxBytes),
      }),
    });
    assert(oversizedMediaUploadStatus === 413, `Oversized media upload should return 413, got ${oversizedMediaUploadStatus}`);

    const mediaUpload = await requestJson<{ media: { bytes: number; mimeType: string; url: string } }>("/api/media", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${login.token}`,
      },
      body: JSON.stringify({
        dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=",
      }),
    });
    assert(mediaUpload.media.mimeType === "image/png", "Media upload did not preserve PNG MIME type");
    assert(mediaUpload.media.bytes > 0, "Media upload did not return a file size");
    assertMediaUploadUrl(mediaUpload.media.url, "png", "Media upload");
    await assertLocalMediaServed(mediaUpload.media.url, "image/png", "Uploaded media");

    const audioUpload = await requestJson<{ media: { bytes: number; mimeType: string; url: string } }>("/api/media", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${login.token}`,
      },
      body: JSON.stringify({
        dataUrl: "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=",
      }),
    });
    assert(audioUpload.media.mimeType === "audio/wav", "Media upload did not preserve WAV MIME type");
    assertMediaUploadUrl(audioUpload.media.url, "wav", "Audio upload");
    await assertLocalMediaServed(audioUpload.media.url, "audio/", "Uploaded audio");

    const pushToken = "ExpoPushToken[smoke-test-token]";
    const pushDevice = await requestJson<{ data: { tokenPreview: string; updatedAt: string } }>("/api/push/devices", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${login.token}`,
      },
      body: JSON.stringify({ token: pushToken, platform: "ios", deviceName: "Smoke Device" }),
    });
    assert(pushDevice.data.updatedAt, "Push device registration did not return updatedAt");
    const pushDevices = await requestJson<{ data: Array<{ tokenPreview: string }> }>("/api/push/devices", {
      headers: {
        Authorization: `Bearer ${login.token}`,
      },
    });
    assert(pushDevices.data.some((device) => device.tokenPreview), "Push device list did not include the registered device");
    const invalidPushDeviceStatus = await requestStatus("/api/push/devices", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${login.token}`,
      },
      body: JSON.stringify({ token: "not-an-expo-token", platform: "ios" }),
    });
    assert(invalidPushDeviceStatus === 400, "Invalid push token should be rejected");
    const removedPushDevice = await requestJson<{ data: { removed: boolean } }>("/api/push/devices/remove", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${login.token}`,
      },
      body: JSON.stringify({ token: pushToken }),
    });
    assert(removedPushDevice.data.removed === true, "Push device removal did not report removal");

    const missingEmailLoginStatus = await requestStatus("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ password: "password123" }),
    });
    assert(missingEmailLoginStatus === 400, "Login without email should be rejected");
    const invalidEmailLoginStatus = await requestStatus("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "missing-tld@example", password: "password123" }),
    });
    assert(invalidEmailLoginStatus === 400, "Login with invalid email format should be rejected");
    const longPasswordLoginStatus = await requestStatus("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "demo@kurdlove.app", password: "p".repeat(257) }),
    });
    assert(longPasswordLoginStatus === 400, "Login with overlong password should be rejected");

    const authMe = await requestJson<{ user: { id: string; email: string } }>("/api/auth/me", {
      headers: {
        Authorization: `Bearer ${login.token}`,
      },
    });
    assert(authMe.user.id === login.user.id, "Authenticated user does not match login user");

    const home = await requestJson<{ data: { recommendedServices: unknown[]; upcomingEvents: unknown[]; communityFeed: unknown[]; nearYouQuestion?: unknown } }>("/api/home?city=Oslo&country=Norway", {
      headers: {
        Authorization: `Bearer ${login.token}`,
      },
    });
    assert(Array.isArray(home.data.recommendedServices), "Home response is missing recommended services");
    assert(Array.isArray(home.data.upcomingEvents), "Home response is missing upcoming events");
    assert(Array.isArray(home.data.communityFeed), "Home response is missing community feed");

    const unauthenticatedPrivateReadStatuses = await Promise.all([
      requestStatus("/api/current-user"),
      requestStatus(`/api/membership?userId=${encodeURIComponent(login.user.id)}`),
      requestStatus(`/api/messages/conversations?userId=${encodeURIComponent(login.user.id)}`),
      requestStatus(`/api/messages/u2?userId=${encodeURIComponent(login.user.id)}`),
      requestStatus(`/api/message-requests?userId=${encodeURIComponent(login.user.id)}`),
      requestStatus(`/api/settings/preferences?userId=${encodeURIComponent(login.user.id)}`),
      requestStatus(`/api/saved?userId=${encodeURIComponent(login.user.id)}`),
      requestStatus(`/api/notifications?userId=${encodeURIComponent(login.user.id)}`),
    ]);
    assert(unauthenticatedPrivateReadStatuses.every((status) => status === 401), "Private user reads should require authentication");

    const unauthenticatedMutationStatuses = await Promise.all([
      requestStatus("/api/feed", {
        method: "POST",
        body: JSON.stringify({ userId: login.user.id, caption: "Smoke test unauthenticated feed post" }),
      }),
      requestStatus("/api/feed/p1/comments", {
        method: "POST",
        body: JSON.stringify({ userId: login.user.id, body: "Smoke test unauthenticated comment" }),
      }),
      requestStatus("/api/feed/p1/comments/pc1/like", {
        method: "POST",
        body: JSON.stringify({ userId: login.user.id, liked: true }),
      }),
      requestStatus("/api/feed/p1/like", {
        method: "POST",
        body: JSON.stringify({ userId: login.user.id, liked: true }),
      }),
      requestStatus("/api/posts", {
        method: "POST",
        body: JSON.stringify({ userId: login.user.id, content: "Smoke test unauthenticated legacy post" }),
      }),
      requestStatus("/api/messages", {
        method: "POST",
        body: JSON.stringify({ senderId: login.user.id, recipientId: "u2", text: "Smoke test unauthenticated message" }),
      }),
      requestStatus("/api/message-requests/smoke-missing-request/accept", {
        method: "POST",
        body: JSON.stringify({ userId: login.user.id }),
      }),
      requestStatus("/api/settings/preferences", {
        method: "PATCH",
        body: JSON.stringify({ userId: login.user.id, city: "Smoke Unauth City" }),
      }),
      requestStatus("/api/services/providers", {
        method: "POST",
        body: JSON.stringify({
          userId: login.user.id,
          businessName: "Smoke test unauthenticated provider",
          category: "wellness",
          subcategories: ["Wellness"],
          location: "Oslo, Norway",
          bio: "Smoke test unauthenticated provider body",
          servicesOffered: [{ name: "Smoke test service", price: "100 NOK" }],
        }),
      }),
      requestStatus("/api/services/s1/reviews", {
        method: "POST",
        body: JSON.stringify({ userId: login.user.id, rating: 5, body: "Smoke test unauthenticated review" }),
      }),
      requestStatus("/api/services", {
        method: "POST",
        body: JSON.stringify({
          userId: login.user.id,
          name: "Smoke test unauthenticated service",
          category: "wellness",
          description: "Smoke test unauthenticated service body",
          city: "Oslo",
        }),
      }),
      requestStatus("/api/current-user", {
        method: "PATCH",
        body: JSON.stringify({ name: "Unauthenticated Current User" }),
      }),
      requestStatus("/api/membership/checkout", {
        method: "POST",
        body: JSON.stringify({ userId: login.user.id, plan: "gold" }),
      }),
      requestStatus("/api/membership/restore", {
        method: "POST",
        body: JSON.stringify({ userId: login.user.id }),
      }),
      requestStatus("/api/profiles/u2/follow", {
        method: "POST",
        body: JSON.stringify({ userId: login.user.id, following: true }),
      }),
      requestStatus("/api/profiles/u2/connect", {
        method: "POST",
        body: JSON.stringify({ userId: login.user.id }),
      }),
      requestStatus("/api/questions", {
        method: "POST",
        body: JSON.stringify({
          userId: login.user.id,
          title: "Smoke test unauthenticated question",
          body: "Smoke test unauthenticated question body",
          city: "Oslo",
        }),
      }),
      requestStatus("/api/questions/q1/answers", {
        method: "POST",
        body: JSON.stringify({ userId: login.user.id, body: "Smoke test unauthenticated answer" }),
      }),
      requestStatus("/api/saved", {
        method: "POST",
        body: JSON.stringify({ userId: login.user.id, entityType: "post", entityId: "p1" }),
      }),
      requestStatus("/api/notifications/read", {
        method: "POST",
        body: JSON.stringify({ userId: login.user.id }),
      }),
      requestStatus("/api/reports", {
        method: "POST",
        body: JSON.stringify({
          reporterId: login.user.id,
          entityType: "profile",
          entityId: "u2",
          reason: "Smoke test unauthenticated report",
        }),
      }),
      requestStatus("/api/events", {
        method: "POST",
        body: JSON.stringify({
          userId: login.user.id,
          title: "Smoke test unauthenticated event",
          description: "Smoke test unauthenticated event body",
          category: "Community",
          city: "Oslo",
          startsAt: smokeEventStartsAt
        }),
      }),
      requestStatus("/api/events/e1/rsvp", {
        method: "PATCH",
        body: JSON.stringify({ userId: login.user.id, isRsvp: true }),
      }),
    ]);
    assert(
      unauthenticatedMutationStatuses.every((status) => status === 401),
      `Unauthenticated mutations should return 401, got ${unauthenticatedMutationStatuses.join(", ")}`
    );

    const invalidCleanupBodyStatus = await requestStatus("/api/dev/cleanup-smoke", {
      method: "POST",
      body: JSON.stringify([]),
    });
    assert(invalidCleanupBodyStatus === 400, "Invalid cleanup body did not return 400");

    const cleanupEmail = `email-cleanup-${Date.now()}@example.invalid`;
    await requestJson<{ token: string; user: { id: string } }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        email: cleanupEmail,
        password: "password123",
        displayName: "Email Cleanup Probe",
        gender: "female"
      }),
    });
    const emailCleanup = await requestJson<{ status: string }>("/api/dev/cleanup-smoke", {
      method: "POST",
      body: JSON.stringify({ email: cleanupEmail }),
    });
    assert(emailCleanup.status === "ok", "Cleanup by email did not return ok");
    const cleanupDb = getSmokePrisma();
    if (cleanupDb) {
      const cleanupSeedMessagesMissingConversation = await cleanupDb.message.count({
        where: {
          id: { in: ["msg-live-1", "msg-live-2"] },
          conversationId: null,
        },
      });
      assert(cleanupSeedMessagesMissingConversation === 0, "Cleanup smoke recreated seed messages without conversationId");
    }
    const cleanupEmailLoginStatus = await requestStatus("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: cleanupEmail, password: "password123" }),
    });
    assert(cleanupEmailLoginStatus === 401, "Cleanup by email did not remove registered test user");

    const unauthenticatedAccountDeletionStatus = await requestStatus("/api/account", {
      method: "DELETE",
    });
    assert(unauthenticatedAccountDeletionStatus === 401, "Unauthenticated account deletion should be rejected");

    const deletionProbeEmail = `smoke-delete-${Date.now()}@kurdlove.test`;
    const deletionProbe = await requestJson<{ token: string; user: { id: string } }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        email: deletionProbeEmail,
        password: "password123",
        displayName: "Smoke Delete Probe",
        gender: "female"
      }),
    });
    const deletionProbeHeaders = {
      Authorization: `Bearer ${deletionProbe.token}`,
    };
    await requestJson<{ data: { tokenPreview: string } }>("/api/push/devices", {
      method: "POST",
      headers: deletionProbeHeaders,
      body: JSON.stringify({ token: "ExpoPushToken[smoke-delete-token]", platform: "ios" }),
    });
    const deletionDb = getSmokePrisma();
    if (deletionDb) {
      await deletionDb.userSettings.upsert({
        where: { userId: "u1" },
        create: {
          userId: "u1",
          preferredLanguage: "English",
          secondaryLanguages: [],
          hiddenProfileIds: [deletionProbe.user.id],
          blockedProfileIds: [deletionProbe.user.id],
        },
        update: {
          hiddenProfileIds: { push: deletionProbe.user.id },
          blockedProfileIds: { push: deletionProbe.user.id },
        },
      });
      await deletionDb.block.createMany({
        data: [
          { blockerId: "u1", blockedId: deletionProbe.user.id, status: "ACTIVE" },
          { blockerId: deletionProbe.user.id, blockedId: "u1", status: "ACTIVE" },
        ],
      });
    }
    const deletedAccount = await requestJson<{ data: { deleted: boolean; userId: string; referencesRemoved: number; profileReferencesRemoved?: number } }>("/api/account", {
      method: "DELETE",
      headers: deletionProbeHeaders,
    });
    assert(deletedAccount.data.deleted === true, "Authenticated account deletion did not report success");
    assert(deletedAccount.data.userId === deletionProbe.user.id, "Authenticated account deletion returned the wrong userId");
    if (deletionDb) {
      assert((deletedAccount.data.profileReferencesRemoved ?? 0) >= 2, "Account deletion did not report removed profile references");
      const seedSettingsAfterDeletion = await deletionDb.userSettings.findUnique({
        where: { userId: "u1" },
        select: { hiddenProfileIds: true, blockedProfileIds: true },
      });
      assert(!seedSettingsAfterDeletion?.hiddenProfileIds.includes(deletionProbe.user.id), "Account deletion did not remove deleted user from hiddenProfileIds");
      assert(!seedSettingsAfterDeletion?.blockedProfileIds.includes(deletionProbe.user.id), "Account deletion did not remove deleted user from blockedProfileIds");
      const activeDeletionBlocks = await deletionDb.block.count({
        where: {
          status: "ACTIVE",
          OR: [{ blockerId: deletionProbe.user.id }, { blockedId: deletionProbe.user.id }],
        },
      });
      assert(activeDeletionBlocks === 0, "Account deletion did not remove active block rows for deleted user");
      await deletionDb.block.deleteMany({
        where: {
          OR: [{ blockerId: deletionProbe.user.id }, { blockedId: deletionProbe.user.id }],
        },
      });
    }
    const deletedAccountAuthMeStatus = await requestStatus("/api/auth/me", {
      headers: deletionProbeHeaders,
    });
    assert(deletedAccountAuthMeStatus === 404, "Deleted account token should not load auth user");
    const deletedAccountCurrentUserStatus = await requestStatus("/api/current-user", {
      headers: deletionProbeHeaders,
    });
    assert(deletedAccountCurrentUserStatus === 404, "Deleted account token should not load current user");
    const deletedAccountCurrentUserUpdateStatus = await requestStatus("/api/current-user", {
      method: "PATCH",
      headers: deletionProbeHeaders,
      body: JSON.stringify({ name: "Deleted Account Mutated User" }),
    });
    assert(deletedAccountCurrentUserUpdateStatus === 404, "Deleted account token should not update current user");
    const deletedAccountAdminHeaders = {
      Authorization: `Bearer ${createToken({ userId: deletionProbe.user.id, email: deletionProbeEmail, role: "ADMIN" })}`,
    };
    const deletedAccountAdminReportsStatus = await requestStatus("/api/reports", {
      headers: deletedAccountAdminHeaders,
    });
    assert(deletedAccountAdminReportsStatus === 404, "Deleted account admin token should not read admin reports");
    const deletedAccountAdminServiceStatus = await requestStatus("/api/admin/services/s1", {
      method: "PATCH",
      headers: deletedAccountAdminHeaders,
      body: JSON.stringify({ action: "feature" }),
    });
    assert(deletedAccountAdminServiceStatus === 404, "Deleted account admin token should not update admin services");
    const deletedAccountPushListStatus = await requestStatus("/api/push/devices", {
      headers: deletionProbeHeaders,
    });
    assert(deletedAccountPushListStatus === 404, "Account deletion did not invalidate push-device listing for the deleted user");
    const deletedAccountPushRegisterStatus = await requestStatus("/api/push/devices", {
      method: "POST",
      headers: deletionProbeHeaders,
      body: JSON.stringify({ token: "ExpoPushToken[smoke-delete-token-again]", platform: "ios" }),
    });
    assert(deletedAccountPushRegisterStatus === 404, "Deleted account token should not register push devices");
    const deletedAccountPushRemoveStatus = await requestStatus("/api/push/devices/remove", {
      method: "POST",
      headers: deletionProbeHeaders,
      body: JSON.stringify({ token: "ExpoPushToken[smoke-delete-token]", platform: "ios" }),
    });
    assert(deletedAccountPushRemoveStatus === 404, "Deleted account token should not remove push devices");
    const deletedAccountMediaUploadStatus = await requestStatus("/api/media", {
      method: "POST",
      headers: deletionProbeHeaders,
      body: JSON.stringify({
        dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=",
      }),
    });
    assert(deletedAccountMediaUploadStatus === 404, "Deleted account token should not upload media");
    const deletedAccountPreferenceStatus = await requestStatus("/api/settings/preferences", {
      headers: deletionProbeHeaders,
    });
    assert(deletedAccountPreferenceStatus === 404, "Deleted account token should not load settings preferences");
    const deletedAccountPreferenceUpdateStatus = await requestStatus("/api/settings/preferences", {
      method: "PATCH",
      headers: deletionProbeHeaders,
      body: JSON.stringify({ city: "Deleted City" }),
    });
    assert(deletedAccountPreferenceUpdateStatus === 404, "Deleted account token should not update settings preferences");
    const deletedAccountMembershipStatus = await requestStatus("/api/membership", {
      headers: deletionProbeHeaders,
    });
    assert(deletedAccountMembershipStatus === 404, "Deleted account token should not load membership");
    const deletedAccountMembershipCheckoutStatus = await requestStatus("/api/membership/checkout", {
      method: "POST",
      headers: deletionProbeHeaders,
      body: JSON.stringify({ plan: "premium" }),
    });
    assert(deletedAccountMembershipCheckoutStatus === 404, "Deleted account token should not start membership checkout");
    const deletedAccountMembershipRestoreStatus = await requestStatus("/api/membership/restore", {
      method: "POST",
      headers: deletionProbeHeaders,
      body: JSON.stringify({}),
    });
    assert(deletedAccountMembershipRestoreStatus === 404, "Deleted account token should not restore membership");
    const deletedAccountSavedListStatus = await requestStatus("/api/saved", {
      headers: deletionProbeHeaders,
    });
    assert(deletedAccountSavedListStatus === 404, "Deleted account token should not load saved items");
    const deletedAccountSavedStatus = await requestStatus("/api/saved", {
      method: "POST",
      headers: deletionProbeHeaders,
      body: JSON.stringify({ entityType: "post", entityId: "p1" }),
    });
    assert(deletedAccountSavedStatus === 404, "Deleted account token should not save items");
    const deletedAccountNotificationsStatus = await requestStatus("/api/notifications", {
      headers: deletionProbeHeaders,
    });
    assert(deletedAccountNotificationsStatus === 404, "Deleted account token should not load notifications");
    const deletedAccountNotificationsReadStatus = await requestStatus("/api/notifications/read", {
      method: "POST",
      headers: deletionProbeHeaders,
      body: JSON.stringify({}),
    });
    assert(deletedAccountNotificationsReadStatus === 404, "Deleted account token should not mark notifications read");
    const deletedAccountConversationsStatus = await requestStatus("/api/messages/conversations", {
      headers: deletionProbeHeaders,
    });
    assert(deletedAccountConversationsStatus === 404, "Deleted account token should not load conversations");
    const deletedAccountThreadStatus = await requestStatus("/api/messages/u1", {
      headers: deletionProbeHeaders,
    });
    assert(deletedAccountThreadStatus === 404, "Deleted account token should not load message threads");
    const deletedAccountSendMessageStatus = await requestStatus("/api/messages", {
      method: "POST",
      headers: deletionProbeHeaders,
      body: JSON.stringify({ recipientId: "u1", text: "Deleted user should not send" }),
    });
    assert(deletedAccountSendMessageStatus === 404, "Deleted account token should not send messages");
    const deletedAccountMessageRequestsStatus = await requestStatus("/api/message-requests", {
      headers: deletionProbeHeaders,
    });
    assert(deletedAccountMessageRequestsStatus === 404, "Deleted account token should not load message requests");
    const deletedAccountMessageRequestActionStatus = await requestStatus("/api/message-requests/smoke-missing-request/accept", {
      method: "POST",
      headers: deletionProbeHeaders,
      body: JSON.stringify({}),
    });
    assert(deletedAccountMessageRequestActionStatus === 404, "Deleted account token should not update message requests");
    const deletedAccountFollowStatus = await requestStatus("/api/profiles/u1/follow", {
      method: "POST",
      headers: deletionProbeHeaders,
      body: JSON.stringify({ following: true }),
    });
    assert(deletedAccountFollowStatus === 404, "Deleted account token should not follow profiles");
    const deletedAccountConnectStatus = await requestStatus("/api/profiles/u1/connect", {
      method: "POST",
      headers: deletionProbeHeaders,
      body: JSON.stringify({}),
    });
    assert(deletedAccountConnectStatus === 404, "Deleted account token should not connect with profiles");
    const deletedAccountReportStatus = await requestStatus("/api/reports", {
      method: "POST",
      headers: deletionProbeHeaders,
      body: JSON.stringify({ entityType: "profile", entityId: "u1", reason: "Deleted account should not report" }),
    });
    assert(deletedAccountReportStatus === 404, "Deleted account token should not create reports");
    const deletedAccountFeedStatus = await requestStatus("/api/feed", {
      method: "POST",
      headers: deletionProbeHeaders,
      body: JSON.stringify({ caption: "Deleted account should not post" }),
    });
    assert(deletedAccountFeedStatus === 404, "Deleted account token should not create feed posts");
    const deletedAccountFeedCommentStatus = await requestStatus("/api/feed/p1/comments", {
      method: "POST",
      headers: deletionProbeHeaders,
      body: JSON.stringify({ body: "Deleted account should not comment" }),
    });
    assert(deletedAccountFeedCommentStatus === 404, "Deleted account token should not comment on feed posts");
    const deletedAccountFeedLikeStatus = await requestStatus("/api/feed/p1/like", {
      method: "POST",
      headers: deletionProbeHeaders,
      body: JSON.stringify({ liked: true }),
    });
    assert(deletedAccountFeedLikeStatus === 404, "Deleted account token should not like feed posts");
    const deletedAccountStoryStatus = await requestStatus("/api/stories", {
      method: "POST",
      headers: deletionProbeHeaders,
      body: JSON.stringify({ caption: "Deleted account should not create story" }),
    });
    assert(deletedAccountStoryStatus === 404, "Deleted account token should not create stories");
    const deletedAccountStoryLikeStatus = await requestStatus("/api/stories/s1/like", {
      method: "POST",
      headers: deletionProbeHeaders,
      body: JSON.stringify({ liked: true }),
    });
    assert(deletedAccountStoryLikeStatus === 404, "Deleted account token should not like stories");
    const deletedAccountStoryDeleteStatus = await requestStatus("/api/stories/s1", {
      method: "DELETE",
      headers: deletionProbeHeaders,
    });
    assert(deletedAccountStoryDeleteStatus === 404, "Deleted account token should not delete stories");
    const deletedAccountQuestionStatus = await requestStatus("/api/questions", {
      method: "POST",
      headers: deletionProbeHeaders,
      body: JSON.stringify({
        title: "Deleted account question",
        body: "Deleted account should not create a question",
        city: "Oslo",
      }),
    });
    assert(deletedAccountQuestionStatus === 404, "Deleted account token should not create questions");
    const deletedAccountAnswerStatus = await requestStatus("/api/questions/q1/answers", {
      method: "POST",
      headers: deletionProbeHeaders,
      body: JSON.stringify({ body: "Deleted account should not answer" }),
    });
    assert(deletedAccountAnswerStatus === 404, "Deleted account token should not answer questions");
    const deletedAccountServiceStatus = await requestStatus("/api/services", {
      method: "POST",
      headers: deletionProbeHeaders,
      body: JSON.stringify({
        name: "Deleted account service",
        category: "Wellness",
        description: "Deleted account should not create a service",
        city: "Oslo",
      }),
    });
    assert(deletedAccountServiceStatus === 404, "Deleted account token should not create services");
    const deletedAccountServiceProviderStatus = await requestStatus("/api/services/providers", {
      method: "POST",
      headers: deletionProbeHeaders,
      body: JSON.stringify({
        businessName: "Deleted account provider",
        category: "Beauty / Self-care",
        bio: "Deleted account should not create a service provider profile",
        location: "Oslo, Norway",
        subcategories: ["Hair"],
        servicesOffered: [{ name: "Deleted provider service", price: "500 NOK" }],
      }),
    });
    assert(deletedAccountServiceProviderStatus === 404, "Deleted account token should not create service provider profiles");
    const deletedAccountEventStatus = await requestStatus("/api/events", {
      method: "POST",
      headers: deletionProbeHeaders,
      body: JSON.stringify({
        title: "Deleted account event",
        description: "Deleted account should not create an event",
        category: "Community",
        city: "Oslo",
        startsAt: smokeEventStartsAt,
      }),
    });
    assert(deletedAccountEventStatus === 404, "Deleted account token should not create events");
    const deletedAccountEventRsvpStatus = await requestStatus("/api/events/e1/rsvp", {
      method: "PATCH",
      headers: deletionProbeHeaders,
      body: JSON.stringify({ isRsvp: true }),
    });
    assert(deletedAccountEventRsvpStatus === 404, "Deleted account token should not RSVP to events");

    const invalidDemoResetBodyStatus = await requestStatus("/api/demo/reset", {
      method: "POST",
      body: JSON.stringify([]),
    });
    assert(invalidDemoResetBodyStatus === 400, "Invalid demo reset body did not return 400");

    const invalidJsonResponse = await requestRaw("/api/moderation/check-text", {
      method: "POST",
      body: "{ bad json",
    });
    assert(invalidJsonResponse.status === 400, "Invalid JSON did not return 400");
    assert(invalidJsonResponse.contentType.includes("application/json"), "Invalid JSON did not return a JSON error");
    assert(!invalidJsonResponse.text.includes("<!DOCTYPE html>"), "Invalid JSON leaked an HTML error response");

    const invalidModerationBodyStatus = await requestStatus("/api/moderation/check-text", {
      method: "POST",
      body: JSON.stringify([]),
    });
    assert(invalidModerationBodyStatus === 400, "Invalid moderation body did not return 400");

    const missingModerationTextStatus = await requestStatus("/api/moderation/check-text", {
      method: "POST",
      body: JSON.stringify({}),
    });
    assert(missingModerationTextStatus === 400, "Missing moderation text did not return 400");

    const flaggedModeration = await requestJson<{ data: { flagged: boolean; category: string } }>("/api/moderation/check-text", {
      method: "POST",
      body: JSON.stringify({ text: "Violence is not welcome here" }),
    });
    assert(flaggedModeration.data.flagged === true, "Moderation check did not flag unsafe text");
    assert(flaggedModeration.data.category === "unsafe-language", "Moderation check returned wrong category");

    const invalidRegisterStatuses = await Promise.all([
      requestStatus("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          email: "not-an-email",
          password: "password123",
          displayName: "Smoke Invalid Email",
          gender: "female"
        }),
      }),
      requestStatus("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          email: "missing-tld@example",
          password: "password123",
          displayName: "Smoke Missing Email TLD",
          gender: "female"
        }),
      }),
      requestStatus("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          email: `smoke-weak-password-${Date.now()}@kurdlove.test`,
          password: "short",
          displayName: "Smoke Weak Password",
          gender: "female"
        }),
      }),
      requestStatus("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          email: `smoke-long-password-${Date.now()}@kurdlove.test`,
          password: "p".repeat(257),
          displayName: "Smoke Long Password",
          gender: "female"
        }),
      }),
      requestStatus("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          email: `smoke-missing-gender-${Date.now()}@kurdlove.test`,
          password: "password123",
          displayName: "Smoke Missing Gender"
        }),
      }),
      requestStatus("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          email: `smoke-underage-${Date.now()}@kurdlove.test`,
          password: "password123",
          displayName: "Smoke Underage",
          gender: "female",
          birthDate: birthDateForAge(17)
        }),
      }),
      requestStatus("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          email: `smoke-invalid-photo-${Date.now()}@kurdlove.test`,
          password: "password123",
          displayName: "Smoke Invalid Photo",
          gender: "female",
          photoUrl: "ftp://invalid.example/photo.jpg"
        }),
      }),
    ]);
    assert(invalidRegisterStatuses.every((status) => status === 400), `Invalid registration payloads should return 400, got ${invalidRegisterStatuses.join(", ")}`);

    const registrationEmail = `smoke-register-${Date.now()}@kurdlove.test`;
    const registration = await requestJson<{ token: string; user: { id: string } }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        email: registrationEmail,
        password: "password123",
        displayName: "Smoke Register",
        gender: "female"
      }),
    });
    registeredUserId = registration.user.id;
    const duplicateRegistrationStatus = await requestStatus("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        email: registrationEmail,
        password: "password123",
        displayName: "Smoke Register Duplicate",
        gender: "female"
      }),
    });
    assert(duplicateRegistrationStatus === 409, "Duplicate registration email did not return 409");
    const registeredCurrentUser = await requestJson<{ user: { id: string; interests: string[]; photos: string[] } }>("/api/current-user", {
      headers: {
        Authorization: `Bearer ${registration.token}`,
      },
    });
    assert(registeredCurrentUser.user.id === registeredUserId, "Registered current user does not match session");
    assert(registeredCurrentUser.user.interests.length === 0, "Registered user should start without hardcoded profile interests before onboarding");
    assert(registeredCurrentUser.user.photos.length <= 1, "Registered user should not receive duplicate fallback photos");
    assert(new Set(registeredCurrentUser.user.photos).size === registeredCurrentUser.user.photos.length, "Registered user photos should be unique");
    const registeredAuthHeaders = {
      Authorization: `Bearer ${registration.token}`,
    };
    const registeredMembership = await requestJson<{ membership: { userId: string; plan: string; status: string } }>("/api/membership", {
      headers: registeredAuthHeaders,
    });
    assert(registeredMembership.membership.userId === registeredUserId, "Registered user membership did not use authenticated user id");
    assert(registeredMembership.membership.plan === "free" && registeredMembership.membership.status === "inactive", "Registered user should receive default free membership");

    const completedOnboardingProfile = await requestJson<{ user: { id: string; photos: string[]; kurdishCulture?: Record<string, unknown>; dating?: Record<string, unknown> } }>("/api/current-user", {
      method: "PATCH",
      headers: registeredAuthHeaders,
      body: JSON.stringify({
        name: "Smoke Register",
        birthDate: birthDateForAge(29),
        bio: "Kurdish community member testing onboarding",
        aboutMe: "I value family, culture, and a calm dating experience.",
        location: "Oslo, Norway",
        region: "Duhok",
        hometown: "Amedi",
        occupation: "UX Designer",
        education: "University of Oslo",
        interests: ["culture", "food", "music"],
        photos: ["https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=800"],
        avatar: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=800",
        kurdishCulture: {
          dialect: "Kurmanji",
          motherTongueLevel: "fluent",
          otherLanguages: ["Norwegian", "English"],
          traditionalDance: ["Govend", "Choopi"],
          favoriteKurdishFood: ["Dolma", "Kubba"],
          favoriteKurdishMusic: ["Traditional", "Modern Kurdish"],
          kurdishValues: ["Family", "Hospitality", "Community"],
          kurdishHeroes: ["Qazi Muhammad"],
          newrozCelebration: "Family dinner and fire with music",
          connectionToHomeland: "Family in Duhok and yearly visits"
        },
        dating: {
          lookingFor: "serious",
          relationshipStatus: "single",
          height: "168 cm",
          bodyType: "Average",
          religion: "Muslim",
          loveLanguage: "Quality Time",
          wantsChildren: "maybe",
          idealDate: "Coffee, a walk, and honest conversation",
          greenFlags: ["Kind", "Ambitious"],
          dealbreakers: ["Dishonesty"]
        }
      }),
    });
    assert(completedOnboardingProfile.user.id === registeredUserId, "Completed onboarding update returned the wrong user");
    assert(completedOnboardingProfile.user.photos.length === 1, "Completed onboarding did not persist profile photos");
    assert(Boolean(completedOnboardingProfile.user.kurdishCulture?.dialect), "Completed onboarding did not persist Kurdish culture data");
    assert(Boolean(completedOnboardingProfile.user.dating?.lookingFor), "Completed onboarding did not persist dating data");
    assert(completedOnboardingProfile.user.kurdishCulture?.favoriteFood === "Dolma, Kubba", "Completed onboarding did not normalize favorite Kurdish food aliases");
    assert(completedOnboardingProfile.user.kurdishCulture?.favoriteMusic === "Traditional, Modern Kurdish", "Completed onboarding did not normalize favorite Kurdish music aliases");
    assert(Array.isArray(completedOnboardingProfile.user.kurdishCulture?.values) && completedOnboardingProfile.user.kurdishCulture.values.includes("Hospitality"), "Completed onboarding did not normalize Kurdish value aliases");
    assert(Array.isArray(completedOnboardingProfile.user.kurdishCulture?.heroes) && completedOnboardingProfile.user.kurdishCulture.heroes.includes("Qazi Muhammad"), "Completed onboarding did not normalize Kurdish hero aliases");
    assert(completedOnboardingProfile.user.dating?.heightCm === undefined, "Completed onboarding should not invent heightCm from display height text");
    assert(completedOnboardingProfile.user.dating?.idealDate === "Coffee, a walk, and honest conversation", "Completed onboarding did not persist ideal date");
    const completedOnboardingLogin = await requestJson<{ user: { onboardingComplete: boolean } }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: registrationEmail, password: "password123" }),
    });
    assert(completedOnboardingLogin.user.onboardingComplete === true, "Completed onboarding user should not be sent back to onboarding on next login");
    const completedOnboardingMe = await requestJson<{ user: { onboardingComplete: boolean } }>("/api/auth/me", {
      headers: registeredAuthHeaders,
    });
    assert(completedOnboardingMe.user.onboardingComplete === true, "Completed onboarding user should remain complete from /auth/me");

    const transferPushToken = "ExpoPushToken[smoke-transfer-token]";
    await requestJson<{ data: { tokenPreview: string } }>("/api/push/devices", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${login.token}`,
      },
      body: JSON.stringify({ token: transferPushToken, platform: "ios" }),
    });
    await requestJson<{ data: { tokenPreview: string } }>("/api/push/devices", {
      method: "POST",
      headers: registeredAuthHeaders,
      body: JSON.stringify({ token: transferPushToken, platform: "ios" }),
    });
    const originalUserPushDevices = await requestJson<{ data: Array<{ tokenPreview: string }> }>("/api/push/devices", {
      headers: {
        Authorization: `Bearer ${login.token}`,
      },
    });
    assert(!originalUserPushDevices.data.some((device) => device.tokenPreview === "ExpoPushToken[sm...token]"), "Push token should move away from the previous user when re-registered");
    const registeredProfiles = await requestJson<{ profiles: { id: string }[] }>("/api/profiles", {
      headers: registeredAuthHeaders,
    });
    assert(!registeredProfiles.profiles.some((profile) => profile.id === "me"), "Profiles list leaked a non-current profile as me");
    assert(registeredProfiles.profiles.some((profile) => profile.id === login.user.id), "Profiles list hid the seeded current user for another account");
    const seededProfileForRegisteredUser = await requestJson<{ data: { id: string } }>(`/api/profiles/${encodeURIComponent(login.user.id)}`, {
      headers: registeredAuthHeaders,
    });
    assert(seededProfileForRegisteredUser.data.id === login.user.id, "Profile detail mapped another user as me");
    const smokeDbForProfileAlias = getSmokePrisma();
    if (smokeDbForProfileAlias) {
      const seededDbProfile = await smokeDbForProfileAlias.profile.findUnique({
        where: { userId: login.user.id },
        select: { id: true },
      });
      if (seededDbProfile?.id) {
        const seededProfileByDbProfileId = await requestJson<{ data: { id: string } }>(`/api/profiles/${encodeURIComponent(seededDbProfile.id)}`, {
          headers: registeredAuthHeaders,
        });
        assert(seededProfileByDbProfileId.data.id === login.user.id, "Profile detail did not resolve database Profile.id to the owning user profile");
        const seededSocialByDbProfileId = await requestJson<{ data: { id: string }[] }>(`/api/profiles/${encodeURIComponent(seededDbProfile.id)}/social?mode=followers`, {
          headers: registeredAuthHeaders,
        });
        assert(Array.isArray(seededSocialByDbProfileId.data), "Profile social list did not resolve database Profile.id");
      }
    }

    const registeredPreferenceEmail = await requestJson<{ data: { userId: string; notifications: Record<string, boolean> } }>("/api/settings/preferences", {
      method: "PATCH",
      headers: registeredAuthHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", notifications: { Email: true } }),
    });
    assert(registeredPreferenceEmail.data.userId === registeredUserId, "Registered settings update trusted body userId over auth user");
    assert(registeredPreferenceEmail.data.notifications.Email === true, "Settings notification update did not persist Email");
    const registeredPreferencePush = await requestJson<{ data: { notifications: Record<string, boolean> } }>("/api/settings/preferences", {
      method: "PATCH",
      headers: registeredAuthHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", notifications: { Push: false } }),
    });
    assert(registeredPreferencePush.data.notifications.Email === true, "Settings notification update did not merge with existing notifications");
    assert(registeredPreferencePush.data.notifications.Push === false, "Settings notification update did not persist Push");
    const registeredPreferenceStringBoolean = await requestJson<{ data: { notifications: Record<string, boolean> } }>("/api/settings/preferences", {
      method: "PATCH",
      headers: registeredAuthHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", notifications: { Email: "false", Sounds: "0", Push: "on" } }),
    });
    assert(registeredPreferenceStringBoolean.data.notifications.Email === false, "Settings notification string false was not normalized");
    assert(registeredPreferenceStringBoolean.data.notifications.Sounds === false, "Settings notification string 0 was not normalized");
    assert(registeredPreferenceStringBoolean.data.notifications.Push === true, "Settings notification string on was not normalized");
    const registeredPreferenceOnlineHidden = await requestJson<{ data: { notifications: Record<string, boolean> } }>("/api/settings/preferences", {
      method: "PATCH",
      headers: registeredAuthHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", notifications: { "Online status": false } }),
    });
    assert(registeredPreferenceOnlineHidden.data.notifications["Online status"] === false, "Settings online status preference did not persist");
    const hiddenOnlineProfile = await requestJson<{ data: { id: string; online: boolean; lastActive: string } }>(`/api/profiles/${encodeURIComponent(registeredUserId)}`, {
      headers: {
        Authorization: `Bearer ${login.token}`,
      },
    });
    assert(hiddenOnlineProfile.data.online === false, "Profile online status stayed visible after Online status was disabled");
    assert(hiddenOnlineProfile.data.lastActive !== "Now", "Profile lastActive still exposed live online status after Online status was disabled");
    const registeredPreferenceOnlineRestored = await requestJson<{ data: { notifications: Record<string, boolean> } }>("/api/settings/preferences", {
      method: "PATCH",
      headers: registeredAuthHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", notifications: { "Online status": true } }),
    });
    assert(registeredPreferenceOnlineRestored.data.notifications["Online status"] === true, "Settings online status preference did not restore");

    const report = await requestJson<{ data: { id: string; reporterId: string; entityType: string; entityId: string; reason: string } }>("/api/reports", {
      method: "POST",
      headers: registeredAuthHeaders,
      body: JSON.stringify({
        reporterId: "u-body-spoof",
        entityType: "profile",
        entityId: login.user.id,
        reason: "Smoke test report moderation target"
      }),
    });
    assert(report.data.reporterId === registeredUserId, "Report creation trusted body reporterId over auth user");
    assert(report.data.entityType === "profile", "Report creation returned wrong entity type");
    assert(report.data.entityId === login.user.id, "Report creation returned wrong entity id");
    const duplicateReport = await requestJson<{ data: { id: string; reporterId: string; entityType: string; entityId: string; reason: string } }>("/api/reports", {
      method: "POST",
      headers: registeredAuthHeaders,
      body: JSON.stringify({
        reporterId: "u-body-spoof",
        entityType: "profile",
        entityId: login.user.id,
        reason: "Smoke test report moderation target"
      }),
    });
    assert(duplicateReport.data.id === report.data.id, "Duplicate report created another open report");
    assert(duplicateReport.data.reporterId === registeredUserId, "Duplicate report used the wrong reporter");
    const longReportReasonStatus = await requestStatus("/api/reports", {
      method: "POST",
      headers: registeredAuthHeaders,
      body: JSON.stringify({
        entityType: "profile",
        entityId: login.user.id,
        reason: "x".repeat(1001)
      }),
    });
    assert(longReportReasonStatus === 400, "Overlong report reason did not return 400");
    const missingReportTargetStatus = await requestStatus("/api/reports", {
      method: "POST",
      headers: registeredAuthHeaders,
      body: JSON.stringify({
        reporterId: "u-body-spoof",
        entityType: "profile",
        entityId: "missing-smoke-profile",
        reason: "Smoke test missing report target"
      }),
    });
    assert(missingReportTargetStatus === 404, "Missing report target did not return 404");
    const verificationRequest = await requestJson<{ data: { id: string; reporterId: string; entityId: string; reason: string } }>("/api/reports", {
      method: "POST",
      headers: registeredAuthHeaders,
      body: JSON.stringify({
        reporterId: "u-body-spoof",
        entityType: "profile",
        entityId: registeredUserId,
        reason: "Verification request"
      }),
    });
    assert(verificationRequest.data.reporterId === registeredUserId, "Verification request did not use authenticated reporter");
    assert(verificationRequest.data.entityId === registeredUserId, "Verification request did not target the authenticated profile");
    const accountDeletionRequest = await requestJson<{ data: { id: string; reporterId: string; entityId: string; reason: string } }>("/api/reports", {
      method: "POST",
      headers: registeredAuthHeaders,
      body: JSON.stringify({
        reporterId: "u-body-spoof",
        entityType: "profile",
        entityId: registeredUserId,
        reason: "Account deletion request"
      }),
    });
    assert(accountDeletionRequest.data.reporterId === registeredUserId, "Account deletion request did not use authenticated reporter");
    assert(accountDeletionRequest.data.entityId === registeredUserId, "Account deletion request did not target the authenticated profile");
    const duplicateAccountDeletionRequest = await requestJson<{ data: { id: string; reporterId: string; entityId: string; reason: string } }>("/api/reports", {
      method: "POST",
      headers: registeredAuthHeaders,
      body: JSON.stringify({
        reporterId: "u-body-spoof",
        entityType: "profile",
        entityId: registeredUserId,
        reason: "Account deletion request"
      }),
    });
    assert(duplicateAccountDeletionRequest.data.id === accountDeletionRequest.data.id, "Duplicate account deletion request created another open report");

    const authHeaders = {
      Authorization: `Bearer ${login.token}`,
    };
    const smokeDbForProfileReferences = getSmokePrisma();
    const u2DbProfileReference = smokeDbForProfileReferences
      ? await smokeDbForProfileReferences.profile.findUnique({ where: { userId: "u2" }, select: { id: true } })
      : null;
    const u3DbProfileReference = smokeDbForProfileReferences
      ? await smokeDbForProfileReferences.profile.findUnique({ where: { userId: "u3" }, select: { id: true } })
      : null;

    const registeredServiceProfileImageUrl = "https://images.example.com/smoke-service-profile.jpg";
    const registeredServiceCoverImageUrl = "https://images.example.com/smoke-service-cover.jpg";
    const registeredService = await requestJson<{ provider: { id: string; ownerId?: string; location?: string; tags?: string[]; profileImage?: string; coverImage?: string; servicesOffered?: Array<{ name?: string; price?: string; duration?: string }> } }>("/api/services/providers", {
      method: "POST",
      headers: registeredAuthHeaders,
      body: JSON.stringify({
        userId: "u-body-spoof",
        businessName: "Smoke test registered hidden owner service",
        category: "wellness",
        subcategories: ["Wellness"],
        location: "Berlin, Germany",
        bio: "Smoke test provider profile that should disappear when owner is suspended",
        profileImageUrl: registeredServiceProfileImageUrl,
        coverImageUrl: registeredServiceCoverImageUrl,
        tags: ["#smoke-hidden-provider"],
        servicesOffered: [
          { name: "Smoke test registered owner consultation", price: "120 NOK", duration: "30 min" }
        ]
      }),
    });
    assert(registeredService.provider.id, "Registered service provider response is missing id");
    assert(registeredService.provider.ownerId === registeredUserId, "Registered service provider trusted body userId over auth user");
    assert(registeredService.provider.location === "Berlin", "Registered service provider did not parse city from location");
    assert(registeredService.provider.profileImage === registeredServiceProfileImageUrl, "Registered service provider did not return profile image URL");
    assert(registeredService.provider.coverImage === registeredServiceCoverImageUrl, "Registered service provider did not return cover image URL");
    assert(
      registeredService.provider.servicesOffered?.some((service) => service.name === "Smoke test registered owner consultation"),
      "Registered service provider did not return separate service offerings"
    );
    registeredServiceId = registeredService.provider.id;
    const registeredServiceDetail = await requestJson<{ provider: { profileImage?: string; coverImage?: string; servicesOffered?: Array<{ name?: string }> } }>(`/api/services/providers/${registeredService.provider.id}`, {
      headers: authHeaders,
    });
    assert(registeredServiceDetail.provider.profileImage === registeredServiceProfileImageUrl, "Registered service detail did not persist profile image URL");
    assert(registeredServiceDetail.provider.coverImage === registeredServiceCoverImageUrl, "Registered service detail did not persist cover image URL");
    assert(
      registeredServiceDetail.provider.servicesOffered?.some((service) => service.name === "Smoke test registered owner consultation"),
      "Registered service detail did not persist separate service offerings"
    );
    const berlinServiceProviders = await requestJson<{ providers: { id: string }[] }>("/api/services/providers?city=Berlin", {
      headers: authHeaders,
    });
    assert(berlinServiceProviders.providers.some((provider) => provider.id === registeredService.provider.id), "Service city filter did not include matching Berlin provider");
    const osloServiceProviders = await requestJson<{ providers: { id: string }[] }>("/api/services/providers?city=Oslo", {
      headers: authHeaders,
    });
    assert(!osloServiceProviders.providers.some((provider) => provider.id === registeredService.provider.id), "Service city filter included non-matching Berlin provider");

    if (u2DbProfileReference?.id) {
      const profileReportByDbProfileId = await requestJson<{ data: { reporterId: string; entityType: string; entityId: string; reason: string } }>("/api/reports", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          entityType: "profile",
          entityId: u2DbProfileReference.id,
          reason: "Smoke test profile report by database profile id"
        }),
      });
      assert(profileReportByDbProfileId.data.reporterId === login.user.id, "Profile report by database Profile.id used the wrong reporter");
      assert(profileReportByDbProfileId.data.entityType === "profile", "Profile report by database Profile.id returned wrong type");
      assert(profileReportByDbProfileId.data.entityId === "u2", "Profile report by database Profile.id was not canonicalized to the owning user id");
    }

    const selfProfileReportStatus = await requestStatus("/api/reports", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        reporterId: "u-body-spoof",
        entityType: "profile",
        entityId: login.user.id,
        reason: "Smoke test self profile report"
      }),
    });
    assert(selfProfileReportStatus === 400, "Report creation allowed a user to report their own profile");

    const unsupportedMediaStatus = await requestStatusWithoutDefaultHeaders("/api/membership/restore", {
      method: "POST",
      headers: authHeaders,
      body: "[]",
    });
    assert(unsupportedMediaStatus === 415, "Mutation body without JSON content type did not return 415");

    const invalidFeedBodyStatus = await requestStatus("/api/feed", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify([]),
    });
    assert(invalidFeedBodyStatus === 400, "Invalid feed body did not return 400");

    const invalidRestoreBodyStatus = await requestStatus("/api/membership/restore", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify([]),
    });
    assert(invalidRestoreBodyStatus === 400, "Invalid membership restore body did not return 400");

    const invalidConnectBodyStatus = await requestStatus("/api/profiles/u2/connect", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify([]),
    });
    assert(invalidConnectBodyStatus === 400, "Invalid profile connect body did not return 400");

    let db = getSmokePrisma();
    if (db) {
      try {
        const [membershipSnapshot, settingsSnapshot, followSnapshot, connectionSnapshot, currentUserProfileSnapshot] = await Promise.all([
          db.membership.findUnique({ where: { userId: login.user.id }, select: { plan: true, status: true, renewsAt: true } }),
          db.userSettings.findUnique({ where: { userId: login.user.id }, select: { city: true, hiddenProfileIds: true, blockedProfileIds: true } }),
          db.profileFollow.findUnique({ where: { followerId_followingId: { followerId: login.user.id, followingId: "u2" } }, select: { id: true } }),
          db.profileConnection.findUnique({ where: { actorId_targetId: { actorId: login.user.id, targetId: "u2" } }, select: { id: true } }),
          db.user.findUnique({
            where: { id: login.user.id },
            select: {
              displayName: true,
              profile: {
                select: {
                  bio: true,
                  age: true,
                  aboutMe: true,
                  avatarUrl: true,
                  city: true,
                  country: true,
                  origin: true,
                  hometown: true,
                  gender: true,
                  occupation: true,
                  education: true,
                  interests: true,
                  photos: true,
                  isVerified: true
                }
              }
            }
          })
        ]);
        previousMembership = membershipSnapshot;
        previousSettingsCity = settingsSnapshot?.city ?? null;
        previousHiddenProfileIds = settingsSnapshot?.hiddenProfileIds ?? [];
        previousBlockedProfileIds = settingsSnapshot?.blockedProfileIds ?? [];
        previousFollow = Boolean(followSnapshot);
        previousConnection = Boolean(connectionSnapshot);
        previousCurrentUserProfile = currentUserProfileSnapshot ?? undefined;
      } catch (error) {
        markSmokeDatabaseUnavailable(error, "snapshot");
        db = null;
      }
    }

    const registeredRecipientId = registeredUserId;
    const smokeMessageRequestId = `smoke-message-request-${Date.now()}`;
    const smokeMessageRequestBody = "Smoke test message request";
    if (db) {
      await db.messageRequest.create({
        data: {
          id: smokeMessageRequestId,
          userId: login.user.id,
          recipientId: registeredRecipientId,
          name: "Smoke test message request",
          avatar: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200&h=200&fit=crop&crop=face",
          message: smokeMessageRequestBody,
          status: "pending"
        }
      });
    } else {
      mutateDemoStore((store) => {
        store.messageRequests.unshift({
          id: smokeMessageRequestId,
          userId: login.user.id,
          recipientId: registeredRecipientId,
          name: "Smoke test message request",
          avatar: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200&h=200&fit=crop&crop=face",
          message: smokeMessageRequestBody,
          createdAt: new Date().toISOString(),
          status: "pending"
        });
        return store.messageRequests[0];
      });
    }
    messageRequestId = smokeMessageRequestId;

    const registeredMessageRequests = await requestJson<{ data: { id: string; recipientId: string; status: string }[] }>(`/api/message-requests?userId=${encodeURIComponent("u-body-spoof")}`, {
      headers: registeredAuthHeaders,
    });
    assert(registeredMessageRequests.data.some((request) => request.id === smokeMessageRequestId && request.recipientId === registeredRecipientId), "Message requests did not use authenticated recipient");
    const forbiddenMessageRequestStatus = await requestStatus(`/api/message-requests/${encodeURIComponent(smokeMessageRequestId)}/accept`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: registeredRecipientId }),
    });
    assert(forbiddenMessageRequestStatus === 403, "Message request accept allowed a non-recipient");
    const acceptedMessageRequest = await requestJson<{ data: { id: string; status: string; recipientId: string; userId: string } }>(`/api/message-requests/${encodeURIComponent(smokeMessageRequestId)}/accept`, {
      method: "POST",
      headers: registeredAuthHeaders,
      body: JSON.stringify({ userId: "u-body-spoof" }),
    });
    assert(acceptedMessageRequest.data.status === "accepted", "Message request accept did not return accepted status");
    assert(acceptedMessageRequest.data.recipientId === registeredRecipientId, "Message request accept returned wrong recipient");
    const registeredMessageThread = await requestJson<{ data: { text: string; senderId: string; recipientId: string }[] }>(
      `/api/messages/${encodeURIComponent(login.user.id)}?userId=${encodeURIComponent("u-body-spoof")}`,
      { headers: registeredAuthHeaders }
    );
    assert(
      registeredMessageThread.data.some((message) => message.text === smokeMessageRequestBody && message.senderId === login.user.id && message.recipientId === registeredRecipientId),
      "Accepted message request did not create a chat message"
    );
    if (db) {
      const acceptedRequestMessage = await db.message.findFirst({
        where: {
          senderId: login.user.id,
          recipientId: registeredRecipientId,
          text: smokeMessageRequestBody
        },
        select: { conversationId: true }
      });
      assert(acceptedRequestMessage?.conversationId, "Accepted message request created a message without conversationId");
    }
    const registeredConversations = await requestJson<{ data: { userId: string; online: boolean }[] }>("/api/messages/conversations", {
      headers: registeredAuthHeaders,
    });
    const registeredConversationWithDemoUser = registeredConversations.data.find((conversation) => conversation.userId === login.user.id);
    assert(registeredConversationWithDemoUser?.online === false, "Conversation list exposed online status without a live presence source");

    const currentUser = await requestJson<{ user: { id: string; name: string } }>("/api/current-user", {
      headers: authHeaders,
    });
    assert(currentUser.user.id, "Current user is missing id");

    const profiles = await requestJson<{ profiles: unknown[] }>("/api/profiles");
    assert(Array.isArray(profiles.profiles), "Profiles payload is invalid");
    const limitedProfiles = await requestJson<{ profiles: unknown[] }>("/api/profiles?limit=1");
    assert(limitedProfiles.profiles.length <= 1, "Profiles limit was not applied");

    const categories = await requestJson<{ categories: { id?: string; subcategories?: unknown[] }[] }>("/api/services/categories");
    assert(categories.categories.length > 0, "Service categories are empty");
    const beautyCategory = categories.categories.find((category) => category.id === "beauty_selfcare");
    assert(
      Array.isArray(beautyCategory?.subcategories)
      && beautyCategory.subcategories.includes("Hair")
      && beautyCategory.subcategories.includes("Aesthetic Beauty"),
      "Beauty service category is missing expected marketplace subcategories"
    );

    const providers = await requestJson<{ providers: { id: string; ownerId?: string; tags?: string[] }[] }>("/api/services/providers");
    assert(Array.isArray(providers.providers), "Service providers payload is invalid");
    const limitedProviders = await requestJson<{ providers: unknown[] }>("/api/services/providers?limit=1");
    assert(limitedProviders.providers.length <= 1, "Service providers limit was not applied");
    const limitedServices = await requestJson<{ data: unknown[] }>("/api/services?limit=1");
    assert(limitedServices.data.length <= 1, "Services limit was not applied");
    const beautyServices = await requestJson<{ data: { category: string; subcategories?: string[] }[] }>("/api/services?category=beauty_selfcare");
    assert(
      beautyServices.data.some((service) => ["hair", "brows", "lashes", "nails", "wellness", "makeup", "hair_removal", "aesthetic"].includes(service.category)),
      "Services category filter did not include beauty marketplace subcategories"
    );
    const beautyHairProviders = await requestJson<{ providers: { category: string; businessName: string; subcategories?: string[] }[] }>("/api/services/providers?category=beauty_selfcare&subcategory=Hair");
    assert(
      beautyHairProviders.providers.length > 0
        && beautyHairProviders.providers.every((provider) => provider.category === "hair" || provider.subcategories?.some((subcategory) => subcategory.toLowerCase() === "hair")),
      `Beauty Hair filter returned providers without hair services: ${beautyHairProviders.providers.map((provider) => `${provider.businessName}:${provider.category}`).join(", ")}`
    );
    const exactTagProvider = providers.providers.find((provider) => provider.tags?.some((tag) => tag.trim().length > 1));
    const exactTag = exactTagProvider?.tags?.[0]?.replace(/^#+/, "");
    assert(exactTag, "No tagged service provider available for hashtag smoke");
    const exactTagProviders = await requestJson<{ providers: { tags?: string[] }[] }>(`/api/services/providers?tag=${encodeURIComponent(exactTag)}`);
    assert(
      exactTagProviders.providers.length > 0 && exactTagProviders.providers.every((provider) => provider.tags?.some((tag) => tag.toLowerCase() === `#${exactTag.toLowerCase()}`)),
      "Service provider hashtag filter did not return exact tagged providers"
    );
    const doubleHashTagProviders = await requestJson<{ providers: { tags?: string[] }[] }>(`/api/services/providers?tag=${encodeURIComponent(`##${exactTag}`)}`);
    assert(
      doubleHashTagProviders.providers.length > 0 && doubleHashTagProviders.providers.every((provider) => provider.tags?.some((tag) => tag.toLowerCase() === `#${exactTag.toLowerCase()}`)),
      "Service provider hashtag filter did not normalize repeated hash prefixes"
    );

    const events = await requestJson<{ events: { id: string; title: string }[] }>("/api/events");
    assert(events.events.length > 0, "Events payload is empty");
    const limitedEvents = await requestJson<{ events: unknown[] }>("/api/events?limit=1");
    assert(limitedEvents.events.length <= 1, "Events limit was not applied");
    const culturalEvents = await requestJson<{ events: { category: string; title: string }[] }>("/api/events?category=Cultural&q=festival");
    assert(
      culturalEvents.events.length > 0 && culturalEvents.events.every((event) => event.category === "Cultural" && event.title.toLowerCase().includes("festival")),
      "Events category/query filters were not applied"
    );
    const descriptionMatchedEvents = await requestJson<{ events: { description: string; title: string }[] }>("/api/events?q=professionals");
    assert(
      descriptionMatchedEvents.events.length > 0 && descriptionMatchedEvents.events.some((event) => event.description.toLowerCase().includes("professionals")),
      "Events query filter did not search event descriptions"
    );

    const limitedFeed = await requestJson<{ data: unknown[] }>("/api/feed?limit=1");
    assert(limitedFeed.data.length <= 1, "Feed limit was not applied");
    const hashtagFeed = await requestJson<{ data: { caption: string }[] }>("/api/feed?tag=Kurdistan");
    assert(
      hashtagFeed.data.length > 0 && hashtagFeed.data.every((post) => /#Kurdistan\b/i.test(post.caption)),
      "Feed hashtag filter did not return exact hashtag posts"
    );
    const doubleHashFeed = await requestJson<{ data: { caption: string }[] }>("/api/feed?tag=%23%23Kurdistan");
    assert(
      doubleHashFeed.data.length > 0 && doubleHashFeed.data.every((post) => /#Kurdistan\b/i.test(post.caption)),
      "Feed hashtag filter did not normalize repeated hash prefixes"
    );

    const limitedQuestions = await requestJson<{ data: unknown[] }>("/api/questions?limit=1");
    assert(limitedQuestions.data.length <= 1, "Questions limit was not applied");
    const communityQuestions = await requestJson<{ data: { category: string; body: string }[] }>("/api/questions?category=Housing&q=food");
    assert(
      communityQuestions.data.length > 0 && communityQuestions.data.every((question) => question.category === "Housing" && question.body.toLowerCase().includes("food")),
      "Questions category/query filters were not applied"
    );

    const lowercaseCityQuestions = await requestJson<{ data: { id: string; title: string }[] }>("/api/questions?city=oslo&language=english");
    assert(lowercaseCityQuestions.data.length > 0, "Questions city/language filters should be case-insensitive");

    const lowercaseCityServices = await requestJson<{ data: { id: string; name: string }[] }>("/api/services?city=oslo");
    assert(lowercaseCityServices.data.length > 0, "Services city filter should be case-insensitive");

    const faceMarketplaceProviders = await requestJson<{ providers: { id: string; category: string; subcategories: string[] }[] }>("/api/services/providers?category=face");
    assert(
      faceMarketplaceProviders.providers.some((provider) => provider.subcategories.some((subcategory) => /facial|cleanse|skin|glow/i.test(subcategory))),
      "Service provider face category did not include related facial/cleanse providers"
    );

    const feetMarketplaceProviders = await requestJson<{ providers: { id: string; category: string; subcategories: string[] }[] }>("/api/services/providers?category=feet");
    assert(
      feetMarketplaceProviders.providers.some((provider) => provider.subcategories.some((subcategory) => /pedicure|foot|spa/i.test(subcategory))),
      "Service provider feet category did not include related pedicure/foot providers"
    );

    const hairRemovalMarketplaceProviders = await requestJson<{ providers: { id: string; category: string; subcategories: string[] }[] }>("/api/services/providers?category=hair_removal");
    assert(
      hairRemovalMarketplaceProviders.providers.some((provider) => provider.subcategories.some((subcategory) => /waxing|threading|laser/i.test(subcategory))),
      "Service provider hair removal category did not include related waxing/threading providers"
    );

    const lowercaseCityEvents = await requestJson<{ data: { id: string; title: string }[] }>("/api/events?city=oslo");
    assert(lowercaseCityEvents.data.length > 0, "Events city filter should be case-insensitive");

    const lowercaseCityProfiles = await requestJson<{ data: { id: string; name: string }[] }>("/api/profiles/discover?city=oslo&language=english");
    assert(lowercaseCityProfiles.data.length > 0, "Profile discovery city/language filters should be case-insensitive");
    if (db) {
      const publicAdminProbe = await db.user.create({
        data: {
          email: `smoke-public-admin-${Date.now()}@kurdlove.test`,
          passwordHash: "smoke-test-password-hash",
          displayName: "Smoke Public Admin",
          role: "ADMIN",
          accountStatus: "ACTIVE",
          profile: {
            create: {
              bio: "Smoke test public admin profile",
              city: "Oslo",
              country: "Norway",
              interests: ["Smoke"],
              photos: []
            }
          },
          settings: {
            create: {
              preferredLanguage: "English",
              peopleDiscoveryOn: true,
              profileVisibility: "everyone"
            }
          }
        },
        select: { id: true }
      });
      publicAdminProbeId = publicAdminProbe.id;
      const publicAdminProfileStatus = await requestStatus(`/api/profiles/${encodeURIComponent(publicAdminProbe.id)}`, {
        headers: authHeaders,
      });
      assert(publicAdminProfileStatus === 404, "Public profile API exposed an admin account");
      const publicAdminDiscover = await requestJson<{ data: { id: string }[] }>("/api/profiles/discover?city=Oslo&limit=100", {
        headers: authHeaders,
      });
      assert(!publicAdminDiscover.data.some((item) => item.id === publicAdminProbe.id), "Profile discovery exposed an admin account");
      await db.userSettings.update({
        where: { userId: publicAdminProbe.id },
        data: { peopleDiscoveryOn: false, profileVisibility: "none" }
      });
      const hiddenAdminReportsStatus = await requestStatus("/api/reports", {
        headers: {
          Authorization: `Bearer ${createToken({ userId: publicAdminProbe.id, email: "smoke-public-admin@kurdlove.test", role: "ADMIN" })}`,
        },
      });
      assert(hiddenAdminReportsStatus === 200, "Hidden admin profile should still access admin-only reports");
    }

    const profileUpdate = await requestJson<{ user: { name: string; age: number; birthDate?: string; aboutMe?: string; gender?: string; hometown?: string; region?: string; location?: string } }>("/api/current-user", {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({
        name: currentUser.user.name,
        birthDate: birthDateForAge(31),
        aboutMe: "Smoke profile about text",
        gender: "non-binary",
        region: "Smoke Region",
        hometown: "Smoke Hometown",
        location: "Berlin, Germany"
      }),
    });
    assert(profileUpdate.user.name === currentUser.user.name, "Profile update response is invalid");
    assert(profileUpdate.user.age === 31, "Profile update did not persist age");
    assert(profileUpdate.user.birthDate === birthDateForAge(31), "Profile update did not persist birthDate for current user");
    assert(profileUpdate.user.aboutMe === "Smoke profile about text", "Profile update did not persist aboutMe");
    assert(profileUpdate.user.gender === "non-binary", "Profile update did not persist gender");
    assert(profileUpdate.user.hometown === "Smoke Hometown", "Profile update did not persist hometown");
    assert(profileUpdate.user.region === "Smoke Region", "Profile update did not persist region");
    assert(profileUpdate.user.location === "Berlin, Germany", "Profile update did not persist city/country location");

    const cityOnlyProfileUpdate = await requestJson<{ user: { location?: string } }>("/api/current-user", {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({
        name: currentUser.user.name,
        location: "Munich"
      }),
    });
    assert(cityOnlyProfileUpdate.user.location === "Munich, Germany", "City-only profile update should preserve the previous country");

    const membershipCheckout = await requestJsonWithStatuses<{
      membership?: { userId: string; plan: string };
      message?: string;
    }>("/api/membership/checkout", [201, 503], {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", plan: "gold" }),
    });
    if (membershipCheckout.status === 503) {
      assert(
        membershipCheckout.body.message?.includes("not configured"),
        "Disabled membership checkout should return a clear not-configured message"
      );
    } else {
      assert(membershipCheckout.body.membership?.userId === login.user.id, "Membership checkout trusted body userId over auth user");
    }

    const restoredMembership = await requestJsonWithStatuses<{
      membership?: { userId: string; plan: string; status: string };
      message?: string;
    }>("/api/membership/restore", [200, 503], {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof" }),
    });
    if (restoredMembership.status === 503) {
      assert(
        restoredMembership.body.message?.includes("not configured"),
        "Disabled membership restore should return a clear not-configured message"
      );
    } else {
      assert(restoredMembership.body.membership?.userId === login.user.id, "Membership restore trusted body userId over auth user");
      assert(restoredMembership.body.membership.status === "restored", "Membership restore did not return restored status");
    }

    const currentMembership = await requestJson<{ membership: { userId: string; plan: string; status: string } }>(
      `/api/membership?userId=${encodeURIComponent("u-body-spoof")}`,
      { headers: authHeaders }
    );
    assert(currentMembership.membership.userId === login.user.id, "Membership lookup trusted query userId over auth user");

    const preferences = await requestJson<{ data: { userId: string; city: string } }>("/api/settings/preferences", {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", city: "Auth Smoke City" }),
    });
    assert(preferences.data.userId === login.user.id, "Settings update trusted body userId over auth user");

    const ownProfileByMeAlias = await requestJson<{ data: { id: string; name: string } }>("/api/profiles/me", {
      headers: authHeaders,
    });
    assert(ownProfileByMeAlias.data.id === login.user.id, "Profile me alias did not return the authenticated user id");

    const ownSocialByMeAlias = await requestJson<{ data: { id: string }[] }>("/api/profiles/me/social?mode=connections", {
      headers: authHeaders,
    });
    assert(Array.isArray(ownSocialByMeAlias.data), "Profile me social alias did not return a list");

    const follow = await requestJson<{ data: { actorId: string; profileId: string; following: boolean } }>("/api/profiles/u2/follow", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", following: true }),
    });
    assert(follow.data.actorId === login.user.id, "Profile follow trusted body userId over auth user");
    const smokeDbForFollowAlias = getSmokePrisma();
    if (smokeDbForFollowAlias) {
      const u2DbProfile = await smokeDbForFollowAlias.profile.findUnique({
        where: { userId: "u2" },
        select: { id: true },
      });
      if (u2DbProfile?.id) {
        const followByDbProfileId = await requestJson<{ data: { actorId: string; profileId: string; following: boolean } }>(`/api/profiles/${encodeURIComponent(u2DbProfile.id)}/follow`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ following: true }),
        });
        assert(followByDbProfileId.data.actorId === login.user.id, "Profile follow did not resolve database Profile.id to the target user");
        assert(followByDbProfileId.data.profileId === "u2", "Profile follow returned the database Profile.id instead of the owning user id");
      }
    }
    const selfFollowStatus = await requestStatus(`/api/profiles/${encodeURIComponent(login.user.id)}/follow`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", following: true }),
    });
    assert(selfFollowStatus === 400, "Profile follow allowed a user to follow themselves");

    await requestJson<{ data: { blockedProfileIds: string[] } }>("/api/settings/preferences", {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ blockedProfileIds: ["u2"] }),
    });
    const blockedFollowStatus = await requestStatus("/api/profiles/u2/follow", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ following: true }),
    });
    assert(blockedFollowStatus === 403, "Profile follow allowed interaction with an actor-blocked profile");
    const blockedConnectStatus = await requestStatus("/api/profiles/u2/connect", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ connected: true }),
    });
    assert(blockedConnectStatus === 403, "Profile connect allowed interaction with an actor-blocked profile");
    await requestJson<{ data: { blockedProfileIds: string[] } }>("/api/settings/preferences", {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ blockedProfileIds: previousBlockedProfileIds ?? [] }),
    });

    const connection = await requestJson<{ data: { actorId: string; profileId: string; connected: boolean } }>("/api/profiles/u2/connect", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof" }),
    });
    assert(connection.data.actorId === login.user.id, "Profile connect trusted body userId over auth user");
    if (smokeDbForFollowAlias) {
      const u2DbProfile = await smokeDbForFollowAlias.profile.findUnique({
        where: { userId: "u2" },
        select: { id: true },
      });
      if (u2DbProfile?.id) {
        const connectByDbProfileId = await requestJson<{ data: { actorId: string; profileId: string; connected: boolean } }>(`/api/profiles/${encodeURIComponent(u2DbProfile.id)}/connect`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ connected: true }),
        });
        assert(connectByDbProfileId.data.actorId === login.user.id, "Profile connect did not resolve database Profile.id to the target user");
        assert(connectByDbProfileId.data.profileId === "u2", "Profile connect returned the database Profile.id instead of the owning user id");
      }
    }
    const selfConnectStatus = await requestStatus(`/api/profiles/${encodeURIComponent(login.user.id)}/connect`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof" }),
    });
    assert(selfConnectStatus === 400, "Profile connect allowed a user to connect with themselves");
    const connectedProfiles = await requestJson<{ data: { id: string; location?: string }[] }>(`/api/profiles/${encodeURIComponent(login.user.id)}/social?mode=connections`, {
      headers: authHeaders,
    });
    const connectedProfile = connectedProfiles.data.find((profile) => profile.id === "1" || profile.id === "u2");
    assert(
      Boolean(connectedProfile),
      "Profile connections social list did not include connected profile"
    );
    assert(
      typeof connectedProfile?.location === "string" && connectedProfile.location.includes(","),
      "Profile connections social list did not return app-ready profile fields"
    );

    const invalidDatingActionStatus = await requestStatus("/api/dating-actions", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ profileId: "u3", action: "wave" }),
    });
    assert(invalidDatingActionStatus === 400, "Dating action accepted an unsupported action");

    const selfDatingActionStatus = await requestStatus("/api/dating-actions", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ profileId: "me", action: "like" }),
    });
    assert(selfDatingActionStatus === 400, "Dating action allowed a user to swipe on themselves");

    const datingActionTargetId = smokeDbForFollowAlias
      ? (await smokeDbForFollowAlias.profile.findUnique({ where: { userId: "u3" }, select: { id: true } }))?.id ?? "u3"
      : "u3";
    const savedDatingAction = await requestJson<{ data: { userId: string; profileId: string; action: string; createdAt: string } }>("/api/dating-actions", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", profileId: datingActionTargetId, action: "superlike" }),
    });
    assert(savedDatingAction.data.userId === login.user.id, "Dating action trusted body userId over auth user");
    assert(savedDatingAction.data.profileId === "u3", "Dating action did not resolve database Profile.id to the target user");
    assert(savedDatingAction.data.action === "superlike", "Dating action did not save the requested action");

    const datingActions = await requestJson<{ data: { profileId: string; action: string }[] }>("/api/dating-actions", {
      headers: authHeaders,
    });
    assert(
      datingActions.data.some((action) => action.profileId === "u3" && action.action === "superlike"),
      "Dating action list did not include the saved action"
    );

    await requestJson<{ data: { profileId: string; removed: boolean } }>("/api/dating-actions/u3", {
      method: "DELETE",
      headers: authHeaders,
    });
    const datingActionsAfterDelete = await requestJson<{ data: { profileId: string; action: string }[] }>("/api/dating-actions", {
      headers: authHeaders,
    });
    assert(
      !datingActionsAfterDelete.data.some((action) => action.profileId === "u3"),
      "Dating action delete did not remove the saved action"
    );

    const clearDatingActionTargetId = smokeDbForFollowAlias
      ? (await smokeDbForFollowAlias.profile.findUnique({ where: { userId: "u4" }, select: { id: true } }))?.id ?? "u4"
      : "u4";
    await requestJson<{ data: { userId: string; profileId: string; action: string } }>("/api/dating-actions", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ profileId: clearDatingActionTargetId, action: "pass" }),
    });
    const clearedDatingActions = await requestJson<{ data: { userId: string; removed: boolean } }>("/api/dating-actions", {
      method: "DELETE",
      headers: authHeaders,
    });
    assert(clearedDatingActions.data.userId === login.user.id, "Dating actions clear trusted body userId over auth user");
    assert(clearedDatingActions.data.removed === true, "Dating actions clear did not confirm removal");
    const datingActionsAfterClear = await requestJson<{ data: { profileId: string; action: string }[] }>("/api/dating-actions", {
      headers: authHeaders,
    });
    assert(
      !datingActionsAfterClear.data.some((action) => action.profileId === "u4"),
      "Dating actions clear did not remove the saved pass action"
    );

    await requestJson<{ data: { hiddenProfileIds: string[] } }>("/api/settings/preferences", {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ hiddenProfileIds: ["u2"] }),
    });
    const hiddenConnectedProfiles = await requestJson<{ data: { id: string }[] }>(`/api/profiles/${encodeURIComponent(login.user.id)}/social?mode=connections`, {
      headers: authHeaders,
    });
    assert(
      !hiddenConnectedProfiles.data.some((profile) => profile.id === "1" || profile.id === "u2"),
      "Profile connections social list included a hidden profile"
    );
    await requestJson<{ data: { hiddenProfileIds: string[] } }>("/api/settings/preferences", {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ hiddenProfileIds: previousHiddenProfileIds ?? [] }),
    });
    const disconnected = await requestJson<{ data: { actorId: string; profileId: string; connected: boolean } }>("/api/profiles/u2/connect", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", connected: false }),
    });
    assert(disconnected.data.actorId === login.user.id, "Profile disconnect trusted body userId over auth user");
    assert(disconnected.data.connected === false, "Profile disconnect did not return connected=false");
    const disconnectedProfiles = await requestJson<{ data: { id: string }[] }>(`/api/profiles/${encodeURIComponent(login.user.id)}/social?mode=connections`, {
      headers: authHeaders,
    });
    assert(
      !disconnectedProfiles.data.some((profile) => profile.id === "1" || profile.id === "u2"),
      "Profile connections social list still included disconnected profile"
    );

    const post = await requestJson<{ postId: string }>("/api/posts", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", content: "Smoke test post", tags: ["Smoke"], visibility: "Public", mood: "Happy" }),
    });
    assert(post.postId, "Create post response is missing postId");
    postId = post.postId;

    const privatePost = await requestJson<{ postId: string }>("/api/posts", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", content: "Smoke test private post", visibility: "Private" }),
    });
    assert(privatePost.postId, "Private post creation response is missing id");
    const privatePostPublicStatus = await requestStatus(`/api/feed/${privatePost.postId}`);
    assert(privatePostPublicStatus === 404, "Private post was visible to a public feed viewer");
    const privatePostOwnerRead = await requestJson<{ data: { id: string; visibility?: string } }>(`/api/feed/${privatePost.postId}`, {
      headers: authHeaders,
    });
    assert(privatePostOwnerRead.data.id === privatePost.postId, "Private post was not visible to its owner");
    assert(privatePostOwnerRead.data.visibility === "Private", "Private post response did not preserve visibility");
    const reportVisibilityDb = getSmokePrisma();
    if (reportVisibilityDb) {
      const otherPrivatePost = await reportVisibilityDb.post.create({
        data: {
          authorId: registeredRecipientId,
          caption: "Smoke test report-invisible private post",
          visibility: "Private",
          language: "English",
          status: "PUBLISHED"
        },
        select: { id: true }
      });
      const otherPrivatePostReportStatus = await requestStatus("/api/reports", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ entityType: "post", entityId: otherPrivatePost.id, reason: "Smoke test invisible private post report" }),
      });
      assert(otherPrivatePostReportStatus === 404, "Report creation allowed reporting another user's private post");
    }

    const feedPost = await requestJson<{ data: { id: string; authorId: string } }>("/api/feed", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", caption: "Smoke test auth-owned feed post", city: "Berlin", country: "Germany" }),
    });
    assert(feedPost.data.id, "Create feed post response is missing id");
    assert(feedPost.data.authorId === login.user.id, "Feed post creation trusted body userId over auth user");
    feedPostId = feedPost.data.id;
    const mediaOnlyFeedPost = await requestJson<{ data: { id: string; media?: string; mediaUrl?: string; type?: string } }>("/api/feed", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ caption: "", mediaUrl: "https://example.com/smoke-media-only.jpg", city: "Berlin", country: "Germany", type: "image" }),
    });
    assert(mediaOnlyFeedPost.data.id, "Media-only feed post response is missing id");
    mediaOnlyFeedPostId = mediaOnlyFeedPost.data.id;
    assert((mediaOnlyFeedPost.data.media ?? mediaOnlyFeedPost.data.mediaUrl) === "https://example.com/smoke-media-only.jpg", "Media-only feed post did not keep media URL");
    const mediaOnlyComment = await requestJson<{ data: { id: string } }>(`/api/feed/${mediaOnlyFeedPost.data.id}/comments`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ body: "Smoke test media post comment" }),
    });
    assert(mediaOnlyComment.data.id, "Media-only feed post comment response is missing id");
    const deletedMediaOnlyPost = await requestJson<{ data: { postId: string; deleted: boolean } }>(`/api/feed/${mediaOnlyFeedPost.data.id}`, {
      method: "DELETE",
      headers: authHeaders,
    });
    assert(deletedMediaOnlyPost.data.postId === mediaOnlyFeedPost.data.id, "Feed post delete response post id does not match");
    assert(deletedMediaOnlyPost.data.deleted === true, "Feed post delete did not confirm deletion");
    const deletedMediaOnlyPostStatus = await requestStatus(`/api/feed/${mediaOnlyFeedPost.data.id}`, {
      headers: authHeaders,
    });
    assert(deletedMediaOnlyPostStatus === 404, "Deleted feed post detail should return 404");
    if (db) {
      const [publishedDeletedPostComments, hiddenPostMedia] = await Promise.all([
        db.postComment.count({ where: { postId: mediaOnlyFeedPost.data.id, status: "PUBLISHED" } }),
        db.mediaAsset.count({ where: { entityType: "post", entityId: mediaOnlyFeedPost.data.id, status: "HIDDEN", deletedAt: { not: null } } })
      ]);
      assert(publishedDeletedPostComments === 0, "Feed post deletion left published comments");
      assert(hiddenPostMedia > 0, "Feed post deletion did not hide linked media assets");
    }
    const berlinFeed = await requestJson<{ data: { id: string }[] }>("/api/feed?city=Berlin", {
      headers: authHeaders,
    });
    assert(berlinFeed.data.some((item) => item.id === feedPost.data.id), "Feed city filter did not include matching Berlin post");
    const osloFeed = await requestJson<{ data: { id: string }[] }>("/api/feed?city=Oslo", {
      headers: authHeaders,
    });
    assert(!osloFeed.data.some((item) => item.id === feedPost.data.id), "Feed city filter included non-matching Berlin post");

    const legacyFeedPost = await requestJson<{ data: { id: string; authorId?: string } }>("/api/feed/1", {
      headers: authHeaders,
    });
    assert(legacyFeedPost.data.id === "p1", "Legacy numeric feed detail did not resolve to p1");
    const legacyFeedComments = await requestJson<{ data: { id: string; postId: string; liked?: boolean; likes: number }[] }>("/api/feed/1/comments", {
      headers: authHeaders,
    });
    assert(legacyFeedComments.data.every((item) => item.postId === "p1"), "Legacy numeric feed comments did not resolve to p1");
    const legacyFeedUnlike = await requestJson<{ data: { postId: string; actorId: string; liked: boolean } }>("/api/feed/1/like", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", liked: false }),
    });
    assert(legacyFeedUnlike.data.postId === "p1", "Legacy numeric feed like did not return canonical p1");
    assert(legacyFeedUnlike.data.actorId === login.user.id, "Legacy numeric feed like trusted body userId over auth user");
    if (legacyFeedComments.data[0]) {
      const legacyCommentUnlike = await requestJson<{ data: { commentId: string; actorId: string; liked: boolean } }>(`/api/feed/1/comments/${legacyFeedComments.data[0].id}/like`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ userId: "u-body-spoof", liked: false }),
      });
      assert(legacyCommentUnlike.data.commentId === legacyFeedComments.data[0].id, "Legacy numeric feed comment like did not resolve comment");
      assert(legacyCommentUnlike.data.actorId === login.user.id, "Legacy numeric feed comment like trusted body userId over auth user");
    }
    const legacyQuestion = await requestJson<{ data: { id: string; title: string; authorId?: string } }>("/api/questions/1", {
      headers: authHeaders,
    });
    assert(legacyQuestion.data.id === "q1", "Legacy numeric question detail did not resolve to q1");
    const legacyQuestionAnswers = await requestJson<{ data: { id: string; questionId: string }[] }>("/api/questions/1/answers", {
      headers: authHeaders,
    });
    assert(legacyQuestionAnswers.data.every((item) => item.questionId === "q1"), "Legacy numeric question answers did not resolve to q1");
    const legacyEvent = await requestJson<{ data: { id: string; title: string; organizerId?: string } }>("/api/events/1", {
      headers: authHeaders,
    });
    assert(legacyEvent.data.id === "e1", "Legacy numeric event detail did not resolve to e1");
    const legacyServiceProvider = await requestJson<{ provider: { id: string; businessName: string; ownerId?: string } }>("/api/services/providers/1", {
      headers: authHeaders,
    });
    assert(legacyServiceProvider.provider.id === "s1", "Legacy numeric service provider detail did not resolve to s1");
    const legacyService = await requestJson<{ data: { id: string; name: string; ownerId?: string } }>("/api/services/1", {
      headers: authHeaders,
    });
    assert(legacyService.data.id === "s1", "Legacy numeric service detail did not resolve to s1");
    const legacyServiceReviews = await requestJson<{ reviews: { id: string }[] }>("/api/services/providers/1/reviews", {
      headers: authHeaders,
    });
    assert(Array.isArray(legacyServiceReviews.reviews), "Legacy numeric service reviews did not return a list");

    const hiddenDetailOwners = Array.from(new Set([
      legacyFeedPost.data.authorId,
      legacyQuestion.data.authorId,
      legacyEvent.data.organizerId,
      legacyServiceProvider.provider.ownerId,
      legacyService.data.ownerId
    ].filter((id): id is string => Boolean(id && id !== login.user.id))));
    if (hiddenDetailOwners.length > 0) {
      await requestJson<{ data: { hiddenProfileIds: string[] } }>("/api/settings/preferences", {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ hiddenProfileIds: hiddenDetailOwners }),
      });
      if (legacyFeedPost.data.authorId && legacyFeedPost.data.authorId !== login.user.id) {
        const dbForHiddenNotification = getSmokePrisma();
        if (dbForHiddenNotification) {
          await dbForHiddenNotification.notification.create({
            data: {
              userId: login.user.id,
              type: "LIKE",
              entityType: "post",
              entityId: legacyFeedPost.data.id,
              title: "Smoke test hidden notification",
              body: "Smoke test hidden notification body"
            }
          });
          const hiddenOwnerNotifications = await requestJson<{ data: { title: string }[] }>(`/api/notifications?userId=${encodeURIComponent(login.user.id)}`, { headers: authHeaders });
          assert(
            !hiddenOwnerNotifications.data.some((notification) => notification.title === "Smoke test hidden notification"),
            "Notifications list returned a notification for a hidden owner entity"
          );
        }
        const hiddenOwnerFeed = await requestJson<{ data: { id: string }[] }>(`/api/feed?userId=${encodeURIComponent(login.user.id)}&limit=100`, { headers: authHeaders });
        assert(!hiddenOwnerFeed.data.some((item) => item.id === legacyFeedPost.data.id), "Feed list returned a post from a hidden author");
        const hiddenPostDetailStatus = await requestStatus(`/api/feed/${legacyFeedPost.data.id}?userId=${encodeURIComponent(login.user.id)}`, { headers: authHeaders });
        assert(hiddenPostDetailStatus === 404, "Feed detail returned a post from a hidden author");
        const hiddenPostComments = await requestJson<{ data: { id: string }[] }>(`/api/feed/${legacyFeedPost.data.id}/comments?userId=${encodeURIComponent(login.user.id)}`, { headers: authHeaders });
        assert(hiddenPostComments.data.length === 0, "Feed comments returned comments for a hidden post author");
        const hiddenPostLikeStatus = await requestStatus(`/api/feed/${legacyFeedPost.data.id}/like`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ liked: true }),
        });
        assert(hiddenPostLikeStatus === 404, "Feed like allowed a post from a hidden author");
        const hiddenPostCommentStatus = await requestStatus(`/api/feed/${legacyFeedPost.data.id}/comments`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ body: "Smoke hidden owner comment" }),
        });
        assert(hiddenPostCommentStatus === 404, "Feed comment allowed a post from a hidden author");
        if (legacyFeedComments.data[0]) {
          const hiddenCommentLikeStatus = await requestStatus(`/api/feed/${legacyFeedPost.data.id}/comments/${legacyFeedComments.data[0].id}/like`, {
            method: "POST",
            headers: authHeaders,
            body: JSON.stringify({ liked: true }),
          });
          assert(hiddenCommentLikeStatus === 404, "Comment like allowed a post from a hidden author");
        }
      }
      if (legacyQuestion.data.authorId && legacyQuestion.data.authorId !== login.user.id) {
        const hiddenOwnerQuestions = await requestJson<{ data: { id: string }[] }>(`/api/questions?userId=${encodeURIComponent(login.user.id)}&limit=100`, { headers: authHeaders });
        assert(!hiddenOwnerQuestions.data.some((item) => item.id === legacyQuestion.data.id), "Questions list returned a question from a hidden author");
        const hiddenQuestionDetailStatus = await requestStatus(`/api/questions/${legacyQuestion.data.id}?userId=${encodeURIComponent(login.user.id)}`, { headers: authHeaders });
        assert(hiddenQuestionDetailStatus === 404, "Question detail returned a question from a hidden author");
        const hiddenQuestionAnswers = await requestJson<{ data: { id: string }[] }>(`/api/questions/${legacyQuestion.data.id}/answers?userId=${encodeURIComponent(login.user.id)}`, { headers: authHeaders });
        assert(hiddenQuestionAnswers.data.length === 0, "Question answers returned answers for a hidden question author");
        const hiddenQuestionAnswerStatus = await requestStatus(`/api/questions/${legacyQuestion.data.id}/answers`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ body: "Smoke hidden owner answer" }),
        });
        assert(hiddenQuestionAnswerStatus === 404, "Question answer allowed a question from a hidden author");
      }
      if (legacyEvent.data.organizerId && legacyEvent.data.organizerId !== login.user.id) {
        const hiddenOwnerEvents = await requestJson<{ data: { id: string }[] }>(`/api/events?userId=${encodeURIComponent(login.user.id)}&limit=100`, { headers: authHeaders });
        assert(!hiddenOwnerEvents.data.some((item) => item.id === legacyEvent.data.id), "Events list returned an event from a hidden organizer");
        const hiddenEventDetailStatus = await requestStatus(`/api/events/${legacyEvent.data.id}?userId=${encodeURIComponent(login.user.id)}`, { headers: authHeaders });
        assert(hiddenEventDetailStatus === 404, "Event detail returned an event from a hidden organizer");
        const hiddenEventRsvpStatus = await requestStatus(`/api/events/${legacyEvent.data.id}/rsvp`, {
          method: "PATCH",
          headers: authHeaders,
          body: JSON.stringify({ isRsvp: true }),
        });
        assert(hiddenEventRsvpStatus === 404, "Event RSVP allowed an event from a hidden organizer");
      }
      if (legacyServiceProvider.provider.ownerId && legacyServiceProvider.provider.ownerId !== login.user.id) {
        const hiddenOwnerProviders = await requestJson<{ providers: { id: string }[] }>(`/api/services/providers?userId=${encodeURIComponent(login.user.id)}&limit=100`, { headers: authHeaders });
        assert(!hiddenOwnerProviders.providers.some((item) => item.id === legacyServiceProvider.provider.id), "Service providers list returned a service from a hidden owner");
        const hiddenProviderDetailStatus = await requestStatus(`/api/services/providers/${legacyServiceProvider.provider.id}?userId=${encodeURIComponent(login.user.id)}`, { headers: authHeaders });
        assert(hiddenProviderDetailStatus === 404, "Service provider detail returned a service from a hidden owner");
        const hiddenServiceReviews = await requestJson<{ reviews: { id: string }[] }>(`/api/services/providers/${legacyServiceProvider.provider.id}/reviews?userId=${encodeURIComponent(login.user.id)}`, { headers: authHeaders });
        assert(hiddenServiceReviews.reviews.length === 0, "Service reviews returned reviews for a hidden service owner");
        const hiddenServiceReviewStatus = await requestStatus(`/api/services/providers/${legacyServiceProvider.provider.id}/reviews`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ rating: 5, body: "Smoke hidden owner review" }),
        });
        assert(hiddenServiceReviewStatus === 404, "Service review allowed a service from a hidden owner");
      }
      if (legacyService.data.ownerId && legacyService.data.ownerId !== login.user.id) {
        const hiddenOwnerServices = await requestJson<{ data: { id: string }[] }>(`/api/services?userId=${encodeURIComponent(login.user.id)}&limit=100`, { headers: authHeaders });
        assert(!hiddenOwnerServices.data.some((item) => item.id === legacyService.data.id), "Services list returned a service from a hidden owner");
        const hiddenServiceDetailStatus = await requestStatus(`/api/services/${legacyService.data.id}?userId=${encodeURIComponent(login.user.id)}`, { headers: authHeaders });
        assert(hiddenServiceDetailStatus === 404, "Service detail returned a service from a hidden owner");
      }
      await requestJson<{ data: { hiddenProfileIds: string[] } }>("/api/settings/preferences", {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ hiddenProfileIds: previousHiddenProfileIds ?? [] }),
      });
    }
    const legacyEventReport = await requestJson<{ data: { reporterId: string; entityType: string; entityId: string; reason: string } }>("/api/reports", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        reporterId: "u-body-spoof",
        entityType: "event",
        entityId: "1",
        reason: "Smoke test legacy event report target"
      }),
    });
    assert(legacyEventReport.data.reporterId === login.user.id, "Legacy event report trusted body reporterId over auth user");
    assert(legacyEventReport.data.entityId === "e1", "Legacy numeric event report did not canonicalize to e1");
    const legacyServiceReport = await requestJson<{ data: { reporterId: string; entityType: string; entityId: string; reason: string } }>("/api/reports", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        reporterId: "u-body-spoof",
        entityType: "service",
        entityId: "1",
        reason: "Smoke test legacy service report target"
      }),
    });
    assert(legacyServiceReport.data.reporterId === login.user.id, "Legacy service report trusted body reporterId over auth user");
    assert(legacyServiceReport.data.entityId === "s1", "Legacy numeric service report did not canonicalize to s1");

    const selfPostReportStatus = await requestStatus("/api/reports", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        reporterId: "u-body-spoof",
        entityType: "post",
        entityId: feedPost.data.id,
        reason: "Smoke test self post report"
      }),
    });
    assert(selfPostReportStatus === 400, "Report creation allowed a user to report their own post");

    const comment = await requestJson<{ data: { id: string; authorId: string } }>(`/api/feed/${feedPost.data.id}/comments`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", body: "Smoke test auth-owned comment" }),
    });
    assert(comment.data.authorId === login.user.id, "Feed comment trusted body userId over auth user");
    const longCommentStatus = await requestStatus(`/api/feed/${feedPost.data.id}/comments`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ body: "x".repeat(1001) }),
    });
    assert(longCommentStatus === 400, "Overlong feed comment did not return 400");

    const commentLike = await requestJson<{ data: { actorId: string; commentId: string; liked: boolean; likes: number } }>(`/api/feed/${feedPost.data.id}/comments/${comment.data.id}/like`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", liked: true }),
    });
    assert(commentLike.data.commentId === comment.data.id, "Comment like response comment id does not match");
    assert(commentLike.data.actorId === login.user.id, "Feed comment like trusted body userId over auth user");
    assert(commentLike.data.liked === true, "Feed comment like did not return liked state");
    assert(commentLike.data.likes >= 1, "Feed comment like did not increment likes");
    const repeatedCommentLike = await requestJson<{ data: { actorId: string; commentId: string; liked: boolean; likes: number } }>(`/api/feed/${feedPost.data.id}/comments/${comment.data.id}/like`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", liked: true }),
    });
    assert(repeatedCommentLike.data.actorId === login.user.id, "Repeated feed comment like trusted body userId over auth user");
    assert(repeatedCommentLike.data.liked === true, "Repeated feed comment like did not return liked state");
    assert(repeatedCommentLike.data.likes === commentLike.data.likes, "Repeated feed comment like inflated like count");
    const commentsAfterLike = await requestJson<{ data: { id: string; liked?: boolean; likes: number }[] }>(`/api/feed/${feedPost.data.id}/comments?userId=u-body-spoof`, {
      headers: authHeaders,
    });
    const commentAfterLike = commentsAfterLike.data.find((item) => item.id === comment.data.id);
    assert(commentAfterLike?.liked === true, "Feed comments did not return authenticated user's comment liked state");
    assert(commentAfterLike.likes === commentLike.data.likes, "Feed comments returned stale comment like count");
    const deletedComment = await requestJson<{ data: { commentId: string; postId: string; deleted: boolean } }>(`/api/feed/${feedPost.data.id}/comments/${comment.data.id}`, {
      method: "DELETE",
      headers: authHeaders,
    });
    assert(deletedComment.data.commentId === comment.data.id, "Feed comment delete response comment id does not match");
    assert(deletedComment.data.postId === feedPost.data.id, "Feed comment delete response post id does not match");
    assert(deletedComment.data.deleted === true, "Feed comment delete did not confirm deletion");
    const commentsAfterDelete = await requestJson<{ data: { id: string }[] }>(`/api/feed/${feedPost.data.id}/comments`, {
      headers: authHeaders,
    });
    assert(!commentsAfterDelete.data.some((item) => item.id === comment.data.id), "Deleted feed comment was still listed");
    const repeatedCommentDeleteStatus = await requestStatus(`/api/feed/${feedPost.data.id}/comments/${comment.data.id}`, {
      method: "DELETE",
      headers: authHeaders,
    });
    assert(repeatedCommentDeleteStatus === 404, "Repeated feed comment delete should return 404");

    const like = await requestJson<{ data: { actorId: string } }>(`/api/feed/${feedPost.data.id}/like`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", liked: true }),
    });
    assert(like.data.actorId === login.user.id, "Feed like trusted body userId over auth user");
    const postAfterLike = await requestJson<{ data: { id: string; likes: number; liked?: boolean } }>(`/api/feed/${feedPost.data.id}?userId=u-body-spoof`, {
      headers: authHeaders,
    });
    assert(postAfterLike.data.liked === true, "Feed detail did not return authenticated user's liked state");
    const repeatedLike = await requestJson<{ data: { actorId: string } }>(`/api/feed/${feedPost.data.id}/like`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", liked: true }),
    });
    assert(repeatedLike.data.actorId === login.user.id, "Repeated feed like trusted body userId over auth user");
    const postAfterRepeatedLike = await requestJson<{ data: { id: string; likes: number; liked?: boolean } }>(`/api/feed/${feedPost.data.id}?userId=u-body-spoof`, {
      headers: authHeaders,
    });
    assert(postAfterRepeatedLike.data.liked === true, "Repeated feed like lost authenticated user's liked state");
    assert(postAfterRepeatedLike.data.likes === postAfterLike.data.likes, "Repeated feed like inflated like count");

    const story = await requestJson<{ storyId: string }>("/api/stories", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        userId: "u-body-spoof",
        caption: "Smoke test story",
        mediaUrl: "https://images.unsplash.com/photo-1520975916090-3105956dac38?auto=format&fit=crop&w=900&q=80"
      }),
    });
    storyId = story.storyId;
    assert(storyId, "Story creation did not return a story id");
    const storyDetail = await requestJson<{ data: { id: string; userId: string; isOwn: boolean; liked?: boolean } }>(`/api/stories/${storyId}`, {
      headers: authHeaders,
    });
    assert(storyDetail.data.id === storyId, "Story detail did not return created story");
    assert(storyDetail.data.userId === login.user.id, "Story creation trusted body userId over auth user");
    assert(storyDetail.data.isOwn === true, "Story detail did not mark auth-owned story as own");
    const storyList = await requestJson<{ data: { id: string }[] }>("/api/stories", {
      headers: authHeaders,
    });
    assert(storyList.data.some((item) => item.id === storyId), "Stories list did not include created story");
    const storyLike = await requestJson<{ data: { storyId: string; actorId: string; liked: boolean } }>(`/api/stories/${storyId}/like`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", liked: true }),
    });
    assert(storyLike.data.storyId === storyId, "Story like response story id does not match");
    assert(storyLike.data.actorId === login.user.id, "Story like trusted body userId over auth user");
    assert(storyLike.data.liked === true, "Story like did not return liked state");
    const storyUnlike = await requestJson<{ data: { storyId: string; actorId: string; liked: boolean } }>(`/api/stories/${storyId}/like`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ liked: false }),
    });
    assert(storyUnlike.data.storyId === storyId, "Story unlike response story id does not match");
    assert(storyUnlike.data.actorId === login.user.id, "Story unlike did not return auth user");
    assert(storyUnlike.data.liked === false, "Story unlike did not clear liked state");
    const deletedStory = await requestJson<{ data: { storyId: string; deleted: boolean } }>(`/api/stories/${storyId}`, {
      method: "DELETE",
      headers: authHeaders,
    });
    assert(deletedStory.data.storyId === storyId, "Story delete response story id does not match");
    assert(deletedStory.data.deleted === true, "Story delete did not confirm deletion");
    const deletedStoryStatus = await requestStatus(`/api/stories/${storyId}`, {
      headers: authHeaders,
    });
    assert(deletedStoryStatus === 404, "Deleted story detail should return 404");
    if (db) {
      const hiddenStoryMedia = await db.mediaAsset.count({
        where: { entityType: "story", entityId: storyId, status: "HIDDEN", deletedAt: { not: null } }
      });
      assert(hiddenStoryMedia > 0, "Story deletion did not hide linked media assets");
    }

    const ownAuthorFeed = await requestJson<{ data: { id: string; authorId: string }[] }>(`/api/feed?userId=${encodeURIComponent(login.user.id)}&authorId=${encodeURIComponent(login.user.id)}&limit=100`, {
      headers: authHeaders,
    });
    assert(ownAuthorFeed.data.some((item) => item.id === feedPost.data.id), "Feed author filter did not include auth-owned post");
    assert(ownAuthorFeed.data.every((item) => item.authorId === login.user.id), "Feed author filter returned another author's post");

    const likedOnlyFeed = await requestJson<{ data: { id: string; liked?: boolean }[] }>(`/api/feed?userId=${encodeURIComponent(login.user.id)}&likedOnly=true&limit=100`, {
      headers: authHeaders,
    });
    assert(likedOnlyFeed.data.some((item) => item.id === feedPost.data.id), "Feed likedOnly filter did not include liked post");
    assert(likedOnlyFeed.data.every((item) => item.liked === true), "Feed likedOnly filter returned an unliked post");

    const savedPost = await requestJson<{ data: { entityId: string; removed?: boolean } }>("/api/saved", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", entityType: "post", entityId: feedPost.data.id }),
    });
    assert(savedPost.data.entityId === feedPost.data.id, "Saved post response target does not match");
    assert(savedPost.data.removed !== true, "First saved post toggle incorrectly returned removed");

    const unsavedPost = await requestJson<{ data: { entityId: string; removed?: boolean } }>("/api/saved", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", entityType: "post", entityId: feedPost.data.id }),
    });
    assert(unsavedPost.data.entityId === feedPost.data.id, "Unsave post response target does not match");
    assert(unsavedPost.data.removed === true, "Second saved post toggle did not return removed");

    const savedItemsAfterToggle = await requestJson<{ data: { entityType: string; entityId: string }[] }>(`/api/saved?userId=${encodeURIComponent(login.user.id)}`, {
      headers: authHeaders,
    });
    assert(
      !savedItemsAfterToggle.data.some((item) => item.entityType === "post" && item.entityId === feedPost.data.id),
      "Saved items still contained post after unsave toggle"
    );

    const savedProfileInputId = u2DbProfileReference?.id ?? "api-person-u2";
    const savedProfile = await requestJson<{ data: { entityType: string; entityId: string; removed?: boolean } }>("/api/saved", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", entityType: "profile", entityId: savedProfileInputId }),
    });
    assert(savedProfile.data.entityType === "person", "Saved profile response was not normalized to person");
    assert(savedProfile.data.entityId === "u2", "Saved profile response target was not canonicalized");
    assert(savedProfile.data.removed !== true, "First saved profile toggle incorrectly returned removed");

    await requestJson<{ data: { hiddenProfileIds: string[] } }>("/api/settings/preferences", {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ hiddenProfileIds: ["u2"] }),
    });
    const savedItemsWithHiddenProfile = await requestJson<{ data: { entityType: string; entityId: string }[] }>(`/api/saved?userId=${encodeURIComponent(login.user.id)}`, {
      headers: authHeaders,
    });
    assert(
      !savedItemsWithHiddenProfile.data.some((item) => (item.entityType === "profile" || item.entityType === "person") && item.entityId === "u2"),
      "Saved items included a hidden saved profile"
    );

    const unsavedProfile = await requestJson<{ data: { entityType: string; entityId: string; removed?: boolean } }>("/api/saved", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", entityType: "person", entityId: "u2" }),
    });
    assert(unsavedProfile.data.entityId === "u2", "Unsave profile response target does not match");
    assert(unsavedProfile.data.removed === true, "Saved profile aliases did not resolve to the same toggle target");

    const hiddenProfileSaveStatus = await requestStatus("/api/saved", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ entityType: "profile", entityId: "u2" }),
    });
    assert(hiddenProfileSaveStatus === 404, "Saved profile creation allowed a hidden profile target");
    await requestJson<{ data: { hiddenProfileIds: string[] } }>("/api/settings/preferences", {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ hiddenProfileIds: previousHiddenProfileIds ?? [] }),
    });

    const savedItemsAfterProfileToggle = await requestJson<{ data: { entityType: string; entityId: string }[] }>(`/api/saved?userId=${encodeURIComponent(login.user.id)}`, {
      headers: authHeaders,
    });
    assert(
      !savedItemsAfterProfileToggle.data.some((item) => (item.entityType === "profile" || item.entityType === "person") && item.entityId === "u2"),
      "Saved items still contained profile after alias unsave toggle"
    );

    let savedLegacyEvent = await requestJson<{ data: { entityType: string; entityId: string; removed?: boolean } }>("/api/saved", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", entityType: "event", entityId: "1" }),
    });
    if (savedLegacyEvent.data.removed === true) {
      savedLegacyEvent = await requestJson<{ data: { entityType: string; entityId: string; removed?: boolean } }>("/api/saved", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ userId: "u-body-spoof", entityType: "event", entityId: "1" }),
      });
    }
    assert(savedLegacyEvent.data.entityType === "event", "Legacy numeric event saved response type changed");
    assert(savedLegacyEvent.data.entityId === legacyEvent.data.id, "Legacy numeric event saved response was not canonicalized");
    assert(savedLegacyEvent.data.removed !== true, "First legacy numeric event save incorrectly returned removed");

    const unsavedLegacyEvent = await requestJson<{ data: { entityId: string; removed?: boolean } }>("/api/saved", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", entityType: "event", entityId: legacyEvent.data.id }),
    });
    assert(unsavedLegacyEvent.data.entityId === legacyEvent.data.id, "Legacy numeric event unsave response target does not match");
    assert(unsavedLegacyEvent.data.removed === true, "Legacy numeric event saved alias did not toggle canonical target");

    let savedLegacyService = await requestJson<{ data: { entityType: string; entityId: string; removed?: boolean } }>("/api/saved", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", entityType: "service", entityId: "1" }),
    });
    if (savedLegacyService.data.removed === true) {
      savedLegacyService = await requestJson<{ data: { entityType: string; entityId: string; removed?: boolean } }>("/api/saved", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ userId: "u-body-spoof", entityType: "service", entityId: "1" }),
      });
    }
    assert(savedLegacyService.data.entityType === "service", "Legacy numeric service saved response type changed");
    assert(savedLegacyService.data.entityId === legacyServiceProvider.provider.id, "Legacy numeric service saved response was not canonicalized");
    assert(savedLegacyService.data.removed !== true, "First legacy numeric service save incorrectly returned removed");

    if (legacyServiceProvider.provider.ownerId && legacyServiceProvider.provider.ownerId !== login.user.id) {
      await requestJson<{ data: { hiddenProfileIds: string[] } }>("/api/settings/preferences", {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ hiddenProfileIds: [legacyServiceProvider.provider.ownerId] }),
      });
      const savedItemsWithHiddenServiceOwner = await requestJson<{ data: { entityType: string; entityId: string }[] }>(`/api/saved?userId=${encodeURIComponent(login.user.id)}`, {
        headers: authHeaders,
      });
      assert(
        !savedItemsWithHiddenServiceOwner.data.some((item) => item.entityType === "service" && item.entityId === legacyServiceProvider.provider.id),
        "Saved items included a service from a hidden owner"
      );
    }

    const unsavedLegacyService = await requestJson<{ data: { entityId: string; removed?: boolean } }>("/api/saved", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", entityType: "service", entityId: legacyServiceProvider.provider.id }),
    });
    assert(unsavedLegacyService.data.entityId === legacyServiceProvider.provider.id, "Legacy numeric service unsave response target does not match");
    assert(unsavedLegacyService.data.removed === true, "Legacy numeric service saved alias did not toggle canonical target");

    if (legacyServiceProvider.provider.ownerId && legacyServiceProvider.provider.ownerId !== login.user.id) {
      const hiddenServiceSaveStatus = await requestStatus("/api/saved", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ entityType: "service", entityId: legacyServiceProvider.provider.id }),
      });
      assert(hiddenServiceSaveStatus === 404, "Saved service creation allowed a hidden owner target");
      await requestJson<{ data: { hiddenProfileIds: string[] } }>("/api/settings/preferences", {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ hiddenProfileIds: previousHiddenProfileIds ?? [] }),
      });
    }

    const dbForSavedRace = getSmokePrisma();
    if (dbForSavedRace) {
      const concurrentSavedPosts = await Promise.all([
        requestJson<{ data: { entityId: string; removed?: boolean } }>("/api/saved", {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ userId: "u-body-spoof", entityType: "post", entityId: feedPost.data.id }),
        }),
        requestJson<{ data: { entityId: string; removed?: boolean } }>("/api/saved", {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ userId: "u-body-spoof", entityType: "post", entityId: feedPost.data.id }),
        }),
      ]);
      assert(
        concurrentSavedPosts.every((item) => item.data.entityId === feedPost.data.id && item.data.removed !== true),
        "Concurrent saved post toggles did not return saved state"
      );

      const savedItemsAfterConcurrentToggle = await requestJson<{ data: { entityType: string; entityId: string }[] }>(`/api/saved?userId=${encodeURIComponent(login.user.id)}`, {
        headers: authHeaders,
      });
      assert(
        savedItemsAfterConcurrentToggle.data.filter((item) => item.entityType === "post" && item.entityId === feedPost.data.id).length === 1,
        "Concurrent saved post toggles created duplicate saved items"
      );

      const cleanupConcurrentSavedPost = await requestJson<{ data: { entityId: string; removed?: boolean } }>("/api/saved", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ userId: "u-body-spoof", entityType: "post", entityId: feedPost.data.id }),
      });
      assert(cleanupConcurrentSavedPost.data.removed === true, "Concurrent saved post cleanup did not remove saved item");
    }

    const service = await requestJson<{ provider: { id: string; ownerId?: string; priceIndication?: string; listingPeriod?: string; listingStatus?: string } }>("/api/services/providers", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        userId: "u-body-spoof",
        businessName: "Smoke test auth-owned service",
        category: "wellness",
        subcategories: ["Wellness"],
        location: "Oslo",
        bio: "Smoke test provider profile",
        listingPeriod: "week",
        profileImageUrl: "https://images.unsplash.com/photo-1517245386807-bb43f82c33c4?w=400&h=400&fit=crop",
        coverImageUrl: "https://images.unsplash.com/photo-1515378791036-0648a3ef77b2?w=900&h=540&fit=crop",
        galleryImageUrls: [
          "https://images.unsplash.com/photo-1522202176988-66273c2fd55f?w=900&h=540&fit=crop"
        ],
        servicesOffered: [
          { name: "Smoke test consultation", price: "100 NOK", duration: "30 min" }
        ]
      }),
    });
    assert(service.provider.id, "Create service provider response is missing id");
    assert(service.provider.ownerId === login.user.id, "Service provider creation trusted body userId over auth user");
    assert(service.provider.priceIndication === "100 NOK", "Service provider did not derive price indication from first listed service");
    assert(service.provider.listingPeriod === "week", "Service provider did not return listing period");
    assert(service.provider.listingStatus === "pending_payment", "Service provider did not return pending payment listing status");
    serviceId = service.provider.id;
    const serviceDetail = await requestJson<{ provider: { listingStatus?: string; listingPeriod?: string } }>(`/api/services/providers/${service.provider.id}`, {
      headers: authHeaders,
    });
    assert(serviceDetail.provider.listingPeriod === "week", "Service provider detail did not persist listing period");
    assert(serviceDetail.provider.listingStatus === "pending_payment", "Service provider detail did not persist pending payment listing status");

    const invalidServiceImageStatus = await requestStatus("/api/services/providers", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        userId: "u-body-spoof",
        businessName: "Smoke test invalid image service",
        category: "wellness",
        subcategories: ["Wellness"],
        location: "Oslo",
        bio: "Smoke test invalid image provider profile",
        profileImageUrl: "ftp://invalid-image.example/profile.jpg",
        servicesOffered: [
          { name: "Smoke test consultation", price: "100 NOK", duration: "30 min" }
        ]
      }),
    });
    assert(invalidServiceImageStatus === 400, "Invalid service image URL did not return 400");
    const longServiceProviderStatus = await requestStatus("/api/services/providers", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        businessName: "x".repeat(161),
        category: "wellness",
        subcategories: ["Wellness"],
        location: "Oslo",
        bio: "Smoke test provider profile",
        servicesOffered: [
          { name: "Smoke test consultation", price: "100 NOK", duration: "30 min" }
        ]
      }),
    });
    assert(longServiceProviderStatus === 400, "Overlong service provider name did not return 400");

    const selfServiceReviewStatus = await requestStatus(`/api/services/providers/${service.provider.id}/reviews`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        userId: "u-body-spoof",
        rating: 5,
        body: "Smoke test self service review"
      }),
    });
    assert(selfServiceReviewStatus === 400, "Service owner was allowed to review their own listing");

    const externalReviewTarget = providers.providers.find((provider) => provider.ownerId !== login.user.id);
    assert(externalReviewTarget?.id, "No external service provider available for review smoke");
    const serviceReview = await requestJson<{ review: { id: string; serviceId: string; authorId: string } }>(`/api/services/providers/${externalReviewTarget.id}/reviews`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        userId: "u-body-spoof",
        rating: 5,
        body: "Smoke test auth-owned external service review"
      }),
    });
    assert(serviceReview.review.authorId === login.user.id, "Service review trusted body userId over auth user");
    const longServiceReviewStatus = await requestStatus(`/api/services/providers/${externalReviewTarget.id}/reviews`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        rating: 5,
        body: "x".repeat(1001)
      }),
    });
    assert(longServiceReviewStatus === 400, "Overlong service review did not return 400");

    const serviceCommentAliasReview = await requestJson<{ review: { id: string; serviceId: string; authorId: string; body: string } }>(`/api/services/providers/${externalReviewTarget.id}/reviews`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        userId: "u-body-spoof",
        rating: 4,
        comment: "Smoke test auth-owned external service comment alias"
      }),
    });
    assert(serviceCommentAliasReview.review.authorId === login.user.id, "Service review comment alias trusted body userId over auth user");
    assert(serviceCommentAliasReview.review.body === "Smoke test auth-owned external service comment alias", "Service review comment alias was not stored as body");
    const deletedServiceReview = await requestJson<{ data: { reviewId: string; serviceId: string; deleted: boolean } }>(`/api/services/providers/${externalReviewTarget.id}/reviews/${serviceCommentAliasReview.review.id}`, {
      method: "DELETE",
      headers: authHeaders,
    });
    assert(deletedServiceReview.data.reviewId === serviceCommentAliasReview.review.id, "Service review delete response review id does not match");
    assert(deletedServiceReview.data.serviceId === serviceCommentAliasReview.review.serviceId, "Service review delete response service id does not match");
    assert(deletedServiceReview.data.deleted === true, "Service review delete did not confirm deletion");
    const repeatedServiceReviewDeleteStatus = await requestStatus(`/api/services/providers/${externalReviewTarget.id}/reviews/${serviceCommentAliasReview.review.id}`, {
      method: "DELETE",
      headers: authHeaders,
    });
    assert(repeatedServiceReviewDeleteStatus === 404, "Repeated service review delete should return 404");

    const adminPreviewHeaders = {
      ...authHeaders,
      "x-kurdlove-preview-role": "admin",
    };
    const featuredService = await requestJson<{ provider: { id: string; featured?: boolean; tags?: string[] } }>(`/api/admin/services/${service.provider.id}`, {
      method: "PATCH",
      headers: adminPreviewHeaders,
      body: JSON.stringify({ action: "feature" }),
    });
    assert(featuredService.provider.id === service.provider.id, "Admin service feature response id does not match");
    assert(featuredService.provider.featured === true, "Admin service feature did not mark provider as featured");
    assert(featuredService.provider.tags?.some((tag) => tag.toLowerCase() === "#featured"), "Admin service feature did not persist featured tag");

    const reviewedService = await requestJson<{ provider: { id: string; adminReviewed?: boolean; tags?: string[] } }>(`/api/admin/services/${service.provider.id}`, {
      method: "PATCH",
      headers: adminPreviewHeaders,
      body: JSON.stringify({ action: "review" }),
    });
    assert(reviewedService.provider.id === service.provider.id, "Admin service review response id does not match");
    assert(reviewedService.provider.adminReviewed === true, "Admin service review did not mark provider as reviewed");
    assert(reviewedService.provider.tags?.some((tag) => tag.toLowerCase() === "#reviewed"), "Admin service review did not persist reviewed tag");

    const authOwnedService = await requestJson<{ data: { id: string; ownerId: string } }>("/api/services", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        userId: "u-body-spoof",
        name: "Smoke test auth-owned service",
        category: "wellness",
        description: "Smoke test service",
        city: "Oslo"
      }),
    });
    assert(authOwnedService.data.id, "Create auth-owned service response is missing id");
    assert(authOwnedService.data.ownerId === login.user.id, "Auth-owned service creation trusted body userId over auth user");
    authOwnedServiceId = authOwnedService.data.id;
    const longServiceStatus = await requestStatus("/api/services", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        name: "x".repeat(161),
        category: "wellness",
        description: "Smoke test service",
        city: "Oslo"
      }),
    });
    assert(longServiceStatus === 400, "Overlong service name did not return 400");

    const selfServiceReportStatus = await requestStatus("/api/reports", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        reporterId: "u-body-spoof",
        entityType: "service",
        entityId: authOwnedService.data.id,
        reason: "Smoke test self service report"
      }),
    });
    assert(selfServiceReportStatus === 400, "Report creation allowed a user to report their own service");

    const question = await requestJson<{ data: { id: string; authorId: string } }>("/api/questions", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        userId: "u-body-spoof",
        title: "Smoke test auth-owned question",
        body: "Smoke test question body",
        category: "Community",
        city: "Oslo"
      }),
    });
    assert(question.data.id, "Create question response is missing id");
    assert(question.data.authorId === login.user.id, "Question creation trusted body userId over auth user");
    questionId = question.data.id;
    const longQuestionStatus = await requestStatus("/api/questions", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        title: "x".repeat(161),
        body: "Smoke test question body",
        city: "Oslo"
      }),
    });
    assert(longQuestionStatus === 400, "Overlong question title did not return 400");
    const osloQuestions = await requestJson<{ data: { id: string }[] }>("/api/questions?city=Oslo", {
      headers: authHeaders,
    });
    assert(osloQuestions.data.some((item) => item.id === question.data.id), "Question city filter did not include matching Oslo question");
    const berlinQuestions = await requestJson<{ data: { id: string }[] }>("/api/questions?city=Berlin", {
      headers: authHeaders,
    });
    assert(!berlinQuestions.data.some((item) => item.id === question.data.id), "Question city filter included non-matching Oslo question");

    const selfQuestionReportStatus = await requestStatus("/api/reports", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        reporterId: "u-body-spoof",
        entityType: "question",
        entityId: question.data.id,
        reason: "Smoke test self question report"
      }),
    });
    assert(selfQuestionReportStatus === 400, "Report creation allowed a user to report their own question");

    const answer = await requestJson<{ data: { id: string; questionId: string; authorId: string } }>(`/api/questions/${question.data.id}/answers`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        userId: "u-body-spoof",
        body: "Smoke test auth-owned answer"
      }),
    });
    assert(answer.data.authorId === login.user.id, "Question answer trusted body userId over auth user");
    assert(answer.data.questionId === question.data.id, "Question answer response question id does not match");
    const longAnswerStatus = await requestStatus(`/api/questions/${question.data.id}/answers`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ body: "x".repeat(4001) }),
    });
    assert(longAnswerStatus === 400, "Overlong question answer did not return 400");
    const deletedAnswer = await requestJson<{ data: { answerId: string; questionId: string; deleted: boolean } }>(`/api/questions/${question.data.id}/answers/${answer.data.id}`, {
      method: "DELETE",
      headers: authHeaders,
    });
    assert(deletedAnswer.data.answerId === answer.data.id, "Question answer delete response answer id does not match");
    assert(deletedAnswer.data.questionId === question.data.id, "Question answer delete response question id does not match");
    assert(deletedAnswer.data.deleted === true, "Question answer delete did not confirm deletion");
    const repeatedAnswerDeleteStatus = await requestStatus(`/api/questions/${question.data.id}/answers/${answer.data.id}`, {
      method: "DELETE",
      headers: authHeaders,
    });
    assert(repeatedAnswerDeleteStatus === 404, "Repeated answer delete should return 404");
    const deletedQuestion = await requestJson<{ data: { questionId: string; deleted: boolean } }>(`/api/questions/${question.data.id}`, {
      method: "DELETE",
      headers: authHeaders,
    });
    assert(deletedQuestion.data.questionId === question.data.id, "Question delete response question id does not match");
    assert(deletedQuestion.data.deleted === true, "Question delete did not confirm deletion");
    const deletedQuestionStatus = await requestStatus(`/api/questions/${question.data.id}`, {
      headers: authHeaders,
    });
    assert(deletedQuestionStatus === 404, "Deleted question detail should return 404");
    if (db) {
      const publishedDeletedQuestionAnswers = await db.answer.count({
        where: { questionId: question.data.id, status: "PUBLISHED" }
      });
      assert(publishedDeletedQuestionAnswers === 0, "Question deletion left published answers");
    }

    const smokeEventCoverImageUrl = "https://images.unsplash.com/photo-1511795409834-ef04bbd61622?w=900&h=540&fit=crop";
    const createdEvent = await requestJson<{ data: { id: string; title: string; organizerId: string; city?: string; country?: string; dateLabel: string; startsAt?: string; timeLabel?: string; coverImage?: string }; event: { date?: string; time?: string; cover?: string } }>("/api/events", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        userId: "u-body-spoof",
        title: "Smoke test auth-owned event",
        description: "Smoke test event description",
        category: "Community",
        city: "Berlin",
        country: "Germany",
        coverImageUrl: smokeEventCoverImageUrl,
        startsAt: smokeEventStartsAt
      }),
    });
    assert(createdEvent.data.id, "Create event response is missing id");
    assert(createdEvent.data.organizerId === login.user.id, "Event creation trusted body userId over auth user");
    assert(createdEvent.data.city === "Berlin" && createdEvent.data.country === "Germany", "Event creation did not preserve submitted city/country");
    assert(createdEvent.data.dateLabel !== "Coming soon", "Event creation returned placeholder date label");
    assert(createdEvent.data.startsAt === smokeEventStartsAt, "Event creation did not preserve the submitted startsAt timestamp");
    assert(createdEvent.event.date?.includes(String(smokeEventYear)), "Rork event response did not preserve the startsAt year");
    assert(createdEvent.data.timeLabel === "9:00 PM", "Event creation did not preserve the startsAt time label");
    assert(createdEvent.event.time === "9:00 PM", "Rork event response did not preserve the startsAt time");
    assert(createdEvent.data.coverImage === smokeEventCoverImageUrl, "Event creation did not preserve the submitted cover image");
    assert(createdEvent.event.cover === smokeEventCoverImageUrl, "Rork event response did not preserve the submitted cover image");
    createdEventId = createdEvent.data.id;
    const berlinEvents = await requestJson<{ events: { id: string }[] }>("/api/events?city=Berlin", {
      headers: authHeaders,
    });
    assert(berlinEvents.events.some((event) => event.id === createdEvent.data.id), "Event city filter did not include matching Berlin event");
    const osloEvents = await requestJson<{ events: { id: string }[] }>("/api/events?city=Oslo", {
      headers: authHeaders,
    });
    assert(!osloEvents.events.some((event) => event.id === createdEvent.data.id), "Event city filter included non-matching Berlin event");

    const selfEventReportStatus = await requestStatus("/api/reports", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        reporterId: "u-body-spoof",
        entityType: "event",
        entityId: createdEvent.data.id,
        reason: "Smoke test self event report"
      }),
    });
    assert(selfEventReportStatus === 400, "Report creation allowed a user to report their own event");

    const selfRsvpStatus = await requestStatus(`/api/events/${createdEvent.data.id}/rsvp`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", isRsvp: true }),
    });
    assert(selfRsvpStatus === 400, "Event organizer should not be able to RSVP to their own event");

    const invalidEventStatus = await requestStatus("/api/events", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        userId: "u-body-spoof",
        title: "Smoke test invalid event",
        description: "Smoke test invalid date",
        category: "Community",
        city: "Oslo",
        startsAt: "not-a-date"
      }),
    });
    assert(invalidEventStatus === 400, "Invalid event date did not return 400");
    const longEventStatus = await requestStatus("/api/events", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        title: "x".repeat(161),
        description: "Smoke test overlong title",
        category: "Community",
        city: "Oslo",
        startsAt: smokeEventStartsAt
      }),
    });
    assert(longEventStatus === 400, "Overlong event title did not return 400");

    const pastEventStatus = await requestStatus("/api/events", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        userId: "u-body-spoof",
        title: "Smoke test past event",
        description: "Smoke test past date",
        category: "Community",
        city: "Oslo",
        startsAt: smokePastEventStartsAt
      }),
    });
    assert(pastEventStatus === 400, "Past event date did not return 400");

    const invalidEventCoverStatus = await requestStatus("/api/events", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        userId: "u-body-spoof",
        title: "Smoke test invalid event cover",
        description: "Smoke test invalid cover image",
        category: "Community",
        city: "Oslo",
        coverImageUrl: "ftp://invalid-image.example/event.jpg",
        startsAt: smokeEventStartsAt
      }),
    });
    assert(invalidEventCoverStatus === 400, "Invalid event cover image URL did not return 400");

    const invalidMessageMediaStatus = await requestStatus("/api/messages", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ recipientId: registeredRecipientId, text: "Smoke test invalid media", type: "voice", mediaUri: "file:///smoke/voice-message.m4a" }),
    });
    assert(invalidMessageMediaStatus === 400, "Invalid message media URI did not return 400");
    const longMessageStatus = await requestStatus("/api/messages", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ recipientId: registeredRecipientId, text: "x".repeat(4001) }),
    });
    assert(longMessageStatus === 400, "Overlong message text did not return 400");

    const smokeMediaUri = audioUpload.media.url;
    const message = await requestJson<{ messageId: string; data?: { type?: string; mediaUri?: string } }>("/api/messages", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ senderId: "u-body-spoof", recipientId: registeredRecipientId, text: "Smoke test message", type: "voice", mediaUri: smokeMediaUri }),
    });
    assert(message.messageId, "Send message response is missing messageId");
    assert(message.data?.type === "voice", "Send message response did not preserve message type");
    assert(message.data?.mediaUri === smokeMediaUri, "Send message response did not preserve mediaUri");
    messageId = message.messageId;

    const messageDb = getSmokePrisma();
    if (messageDb) {
      const storedMessage = await messageDb.message.findUnique({
        where: { id: message.messageId },
        select: {
          conversationId: true,
          senderId: true,
          recipientId: true,
          conversation: {
            select: {
              participantAId: true,
              participantBId: true,
              lastMessageAt: true,
            },
          },
        },
      });
      assert(storedMessage?.conversationId, "Stored message is missing conversationId");
      assert(storedMessage.conversation, "Stored message did not create a conversation row");
      const expectedParticipants = [login.user.id, registeredRecipientId].sort();
      const storedParticipants = [storedMessage.conversation.participantAId, storedMessage.conversation.participantBId].sort();
      assert(
        expectedParticipants[0] === storedParticipants[0] && expectedParticipants[1] === storedParticipants[1],
        "Stored message conversation participants do not match sender and recipient"
      );
      assert(storedMessage.conversation.lastMessageAt, "Stored message conversation did not update lastMessageAt");
    }

    const messageThread = await requestJson<{ data: { id: string; mediaUri?: string; read: boolean; type?: string }[] }>(
      `/api/messages/${encodeURIComponent(registeredRecipientId)}?userId=${encodeURIComponent(login.user.id)}`,
      { headers: authHeaders }
    );
    const fetchedMessage = messageThread.data.find((item) => item.id === message.messageId);
    assert(fetchedMessage?.type === "voice", "Fetched message thread did not preserve message type");
    assert(fetchedMessage?.mediaUri === smokeMediaUri, "Fetched message thread did not preserve mediaUri");
    assert(fetchedMessage.read === false, "Newly sent message should not start as read for the sender");

    const recipientReadThread = await requestJson<{ data: { id: string; read: boolean }[] }>(
      `/api/messages/${encodeURIComponent(login.user.id)}?userId=${encodeURIComponent("u-body-spoof")}`,
      { headers: registeredAuthHeaders }
    );
    assert(recipientReadThread.data.some((item) => item.id === message.messageId), "Recipient message thread did not include sent message");
    const recipientConversationsBeforeAcknowledgement = await requestJson<{ data: { userId: string; unreadCount: number }[] }>("/api/messages/conversations", {
      headers: registeredAuthHeaders,
    });
    assert(
      (recipientConversationsBeforeAcknowledgement.data.find((conversation) => conversation.userId === login.user.id)?.unreadCount ?? 0) > 0,
      "Fetching message history must not clear unread messages"
    );
    const acknowledgedMessageIds = recipientReadThread.data.filter(item => !item.read).map(item => item.id);
    const readAcknowledgement = await requestJson<{ data: { userId: string; recipientId: string; messageIds: string[] } }>(
      `/api/messages/${encodeURIComponent(login.user.id)}/read`, {
        method: "POST", headers: registeredAuthHeaders,
        body: JSON.stringify({ userId: "u-body-spoof", messageIds: acknowledgedMessageIds }),
      }
    );
    assert(readAcknowledgement.data.userId === registeredRecipientId, "Read acknowledgement trusted a spoofed owner");
    assert(readAcknowledgement.data.recipientId === login.user.id, "Read acknowledgement returned another recipient");
    assert(readAcknowledgement.data.messageIds.includes(message.messageId), "Explicit read acknowledgement did not confirm the visible incoming message");
    const recipientConversationsAfterRead = await requestJson<{ data: { userId: string; unreadCount: number }[] }>("/api/messages/conversations", {
      headers: registeredAuthHeaders,
    });
    assert(
      recipientConversationsAfterRead.data.find((conversation) => conversation.userId === login.user.id)?.unreadCount === 0,
      "Conversation unread count did not clear after recipient opened the thread"
    );

    const readReceiptVisibleThread = await requestJson<{ data: { id: string; read: boolean }[] }>(
      `/api/messages/${encodeURIComponent(registeredRecipientId)}?userId=${encodeURIComponent(login.user.id)}`,
      { headers: authHeaders }
    );
    assert(readReceiptVisibleThread.data.find((item) => item.id === message.messageId)?.read === true, "Sender did not see read receipt after recipient opened the thread");

    const hiddenReadReceiptPreference = await requestJson<{ data: { notifications: Record<string, boolean> } }>("/api/settings/preferences", {
      method: "PATCH",
      headers: registeredAuthHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", notifications: { "Read receipts": false } }),
    });
    assert(hiddenReadReceiptPreference.data.notifications["Read receipts"] === false, "Read receipt preference did not persist as disabled");
    const hiddenReadReceiptThread = await requestJson<{ data: { id: string; read: boolean }[] }>(
      `/api/messages/${encodeURIComponent(registeredRecipientId)}?userId=${encodeURIComponent(login.user.id)}`,
      { headers: authHeaders }
    );
    assert(hiddenReadReceiptThread.data.find((item) => item.id === message.messageId)?.read === false, "Sender still saw read receipt after recipient disabled read receipts");
    const restoredReadReceiptPreference = await requestJson<{ data: { notifications: Record<string, boolean> } }>("/api/settings/preferences", {
      method: "PATCH",
      headers: registeredAuthHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", notifications: { "Read receipts": true } }),
    });
    assert(restoredReadReceiptPreference.data.notifications["Read receipts"] === true, "Read receipt preference did not restore");

    const invalidSharedPreviewImageStatus = await requestStatus("/api/messages", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        recipientId: registeredRecipientId,
        text: "Smoke test invalid shared preview image",
        sharedServiceId: "p18",
        sharedServiceImage: "ftp://invalid-image.example/service.jpg"
      }),
    });
    assert(invalidSharedPreviewImageStatus === 400, "Invalid shared preview image URL did not return 400");
    const longSharedPreviewNameStatus = await requestStatus("/api/messages", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        recipientId: registeredRecipientId,
        sharedProfileId: "u3",
        sharedProfileName: "x".repeat(161)
      }),
    });
    assert(longSharedPreviewNameStatus === 400, "Overlong shared preview name did not return 400");

    const sharedEventMessage = await requestJson<{ messageId: string; data?: { sharedEventId?: string } }>("/api/messages", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        senderId: "u-body-spoof",
        recipientId: registeredRecipientId,
        text: "Smoke test shared event",
        sharedEventId: createdEvent.data.id
      }),
    });
    assert(sharedEventMessage.messageId, "Shared event message response is missing messageId");
    assert(sharedEventMessage.data?.sharedEventId === createdEvent.data.id, "Shared event message did not preserve sharedEventId");
    sharedEventMessageId = sharedEventMessage.messageId;

    const legacySharedEventMessage = await requestJson<{ messageId: string; data?: { sharedEventId?: string; sharedEventName?: string } }>("/api/messages", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        senderId: "u-body-spoof",
        recipientId: registeredRecipientId,
        text: "Smoke test legacy shared event",
        sharedEventId: "1",
        sharedEventName: "Newroz Festival"
      }),
    });
    assert(legacySharedEventMessage.messageId, "Legacy shared event message response is missing messageId");
    assert(legacySharedEventMessage.data?.sharedEventId === "e1", "Legacy shared event message did not canonicalize sharedEventId");
    assert(legacySharedEventMessage.data?.sharedEventName === "Newroz Festival", "Legacy shared event message did not preserve sharedEventName");
    sharedLegacyEventMessageId = legacySharedEventMessage.messageId;

    const legacySharedServiceMessage = await requestJson<{ messageId: string; data?: { sharedServiceId?: string; sharedServiceName?: string } }>("/api/messages", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        senderId: "u-body-spoof",
        recipientId: registeredRecipientId,
        text: "Smoke test shared service",
        sharedServiceId: " p18 ",
        sharedServiceName: "Kurdish-Norwegian Translation"
      }),
    });
    assert(legacySharedServiceMessage.messageId, "Legacy shared service message response is missing messageId");
    assert(legacySharedServiceMessage.data?.sharedServiceId === "s1", "Legacy shared service message did not canonicalize sharedServiceId");
    assert(legacySharedServiceMessage.data?.sharedServiceName === "Kurdish-Norwegian Translation", "Legacy shared service message did not preserve sharedServiceName");
    sharedServiceMessageId = legacySharedServiceMessage.messageId;

    const sharedProfileInputId = u3DbProfileReference?.id ?? "u3";
    const sharedProfileMessage = await requestJson<{ messageId: string; data?: { sharedProfileId?: string; sharedProfileName?: string } }>("/api/messages", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        senderId: "u-body-spoof",
        recipientId: registeredRecipientId,
        text: "Smoke test shared profile",
        sharedProfileId: sharedProfileInputId,
        sharedProfileName: "Rezan Khalid"
      }),
    });
    assert(sharedProfileMessage.messageId, "Shared profile message response is missing messageId");
    assert(sharedProfileMessage.data?.sharedProfileId === "u3", "Shared profile message did not canonicalize sharedProfileId");
    assert(sharedProfileMessage.data?.sharedProfileName === "Rezan Khalid", "Shared profile message did not preserve sharedProfileName");
    sharedProfileMessageId = sharedProfileMessage.messageId;

    const sharedPostMessage = await requestJson<{ messageId: string; data?: { sharedPostId?: string; sharedPostName?: string } }>("/api/messages", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        senderId: "u-body-spoof",
        recipientId: registeredRecipientId,
        text: "Smoke test shared post",
        sharedPostId: feedPost.data.id,
        sharedPostName: "Smoke test post"
      }),
    });
    assert(sharedPostMessage.messageId, "Shared post message response is missing messageId");
    assert(sharedPostMessage.data?.sharedPostId === feedPost.data.id, "Shared post message did not preserve sharedPostId");
    assert(sharedPostMessage.data?.sharedPostName === "Smoke test post", "Shared post message did not preserve sharedPostName");
    sharedPostMessageId = sharedPostMessage.messageId;

    const recipientNotifications = await requestJson<{
      data: { userId: string; type: string; entityType?: string; entityId?: string; body: string; entityTitle?: string; route?: string }[];
    }>(`/api/notifications?userId=${encodeURIComponent("u-body-spoof")}`, {
      headers: registeredAuthHeaders,
    });
    const messageNotification = recipientNotifications.data.find((notification) => notification.body === "Smoke test message");
    assert(messageNotification, "Recipient did not receive a message notification");
    assert(messageNotification.userId === registeredRecipientId, "Message notification was assigned to the wrong user");
    assert(messageNotification.type === "connect", "Message notification did not use connect type");
    assert(messageNotification.entityType === "profile", "Message notification did not point to a profile");
    assert(messageNotification.entityId === login.user.id, "Message notification did not point to the sender profile");
    assert(messageNotification.entityTitle, "Message notification did not include a profile preview title");
    assert(messageNotification.route === "/user-profile", "Message notification did not include a profile route");
    const sharedEventNotification = recipientNotifications.data.find((notification) => notification.body === "Smoke test shared event");
    assert(sharedEventNotification, "Recipient did not receive a shared event notification");
    assert(sharedEventNotification.type === "event", "Shared event notification did not use event type");
    assert(sharedEventNotification.entityType === "event", "Shared event notification did not point to an event");
    assert(sharedEventNotification.entityId === createdEvent.data.id, "Shared event notification did not point to the shared event");
    assert(sharedEventNotification.entityTitle === createdEvent.data.title, "Shared event notification did not include event preview title");
    assert(sharedEventNotification.route === "/event-detail", "Shared event notification did not include event route");
    const sharedServiceNotification = recipientNotifications.data.find((notification) => notification.body === "Smoke test shared service");
    assert(sharedServiceNotification, "Recipient did not receive a shared service notification");
    assert(sharedServiceNotification.type === "service", "Shared service notification did not use service type");
    assert(sharedServiceNotification.entityType === "service", "Shared service notification did not point to a service");
    assert(sharedServiceNotification.entityId === "s1", "Shared service notification did not point to the shared service");
    assert(sharedServiceNotification.entityTitle === "Kurdish-Norwegian Translation", "Shared service notification did not include service preview title");
    assert(sharedServiceNotification.route === "/service-profile", "Shared service notification did not include service route");
    const sharedProfileNotification = recipientNotifications.data.find((notification) => notification.body === "Smoke test shared profile");
    assert(sharedProfileNotification, "Recipient did not receive a shared profile notification");
    assert(sharedProfileNotification.type === "connect", "Shared profile notification did not use connect type");
    assert(sharedProfileNotification.entityType === "profile", "Shared profile notification did not point to a profile");
    assert(sharedProfileNotification.entityId === "u3", "Shared profile notification did not canonicalize the shared profile id");
    assert(Boolean(sharedProfileNotification.entityTitle), "Shared profile notification did not include profile preview title");
    assert(sharedProfileNotification.route === "/user-profile", "Shared profile notification did not include profile route");
    const sharedPostNotification = recipientNotifications.data.find((notification) => notification.body === "Smoke test shared post");
    assert(sharedPostNotification, "Recipient did not receive a shared post notification");
    assert(sharedPostNotification.type === "post", "Shared post notification did not use post type");
    assert(sharedPostNotification.entityType === "post", "Shared post notification did not point to a post");
    assert(sharedPostNotification.entityId === feedPost.data.id, "Shared post notification did not point to the shared post");
    assert(sharedPostNotification.entityTitle, "Shared post notification did not include post preview title");
    assert(sharedPostNotification.route === "/post-detail", "Shared post notification did not include post route");

    const deletedEvent = await requestJson<{ data: { eventId: string; deleted: boolean } }>(`/api/events/${createdEvent.data.id}`, {
      method: "DELETE",
      headers: authHeaders,
    });
    assert(deletedEvent.data.eventId === createdEvent.data.id, "Event delete response event id does not match");
    assert(deletedEvent.data.deleted === true, "Event delete did not confirm deletion");
    const deletedEventStatus = await requestStatus(`/api/events/${createdEvent.data.id}`, {
      headers: authHeaders,
    });
    assert(deletedEventStatus === 404, "Deleted event detail should return 404");
    if (db) {
      const hiddenEventMedia = await db.mediaAsset.count({
        where: { entityType: "event", entityId: createdEvent.data.id, status: "HIDDEN", deletedAt: { not: null } }
      });
      assert(hiddenEventMedia > 0, "Event deletion did not hide linked media assets");
    }

    const missingNotificationStatus = await requestStatus("/api/notifications/read", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", notificationId: "missing-smoke-notification" }),
    });
    assert(missingNotificationStatus === 404, "Missing notification read did not return 404");

    const invalidNotificationIdStatus = await requestStatus("/api/notifications/read", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", notificationId: 123 }),
    });
    assert(invalidNotificationIdStatus === 400, "Invalid notification id type did not return 400");

    const invalidNotificationBodyStatus = await requestStatus("/api/notifications/read", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify([]),
    });
    assert(invalidNotificationBodyStatus === 400, "Invalid notification body did not return 400");

    const eventId = events.events[0]?.id;
    assert(eventId, "No event id available for RSVP smoke");
    rsvpEventId = eventId;

    if (db) {
      const previousRsvp = await db.eventAttendee.findUnique({
        where: { eventId_userId: { eventId, userId: login.user.id } },
        select: { eventId: true }
      });
      previousEventRsvp = Boolean(previousRsvp);
    }

    const rsvp = await requestJson<{ event: { id: string; attendees?: number; isRsvp?: boolean } }>(`/api/events/${eventId}/rsvp`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", isRsvp: true }),
    });
    assert(rsvp.event.id === eventId, "RSVP response event id does not match");
    assert(rsvp.event.isRsvp === true, "RSVP response did not return authenticated user's RSVP state");
    const repeatedRsvp = await requestJson<{ event: { id: string; attendees?: number; isRsvp?: boolean } }>(`/api/events/${eventId}/rsvp`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", isRsvp: true }),
    });
    assert(repeatedRsvp.event.isRsvp === true, "Repeated RSVP response lost authenticated user's RSVP state");
    assert(repeatedRsvp.event.attendees === rsvp.event.attendees, "Repeated RSVP inflated attendee count");

    const personalizedEvents = await requestJson<{ events: { id: string; isRsvp?: boolean }[] }>(`/api/events?userId=u-body-spoof`, {
      headers: authHeaders,
    });
    assert(
      personalizedEvents.events.find((event) => event.id === eventId)?.isRsvp === true,
      "Events list trusted query userId over auth user for RSVP state"
    );

    const personalizedEvent = await requestJson<{ event: { id: string; isRsvp?: boolean } }>(`/api/events/${eventId}?userId=u-body-spoof`, {
      headers: authHeaders,
    });
    assert(personalizedEvent.event.isRsvp === true, "Event detail trusted query userId over auth user for RSVP state");

    const unauthAdminStatus = await requestStatus(`/api/admin/events/${eventId}`, {
      method: "PATCH",
      body: JSON.stringify({ action: "publish" }),
    });
    assert(unauthAdminStatus === 401, "Unauthenticated admin event update did not return 401");
    const unauthAdminServiceStatus = await requestStatus(`/api/admin/services/${service.provider.id}`, {
      method: "PATCH",
      body: JSON.stringify({ action: "feature" }),
    });
    assert(unauthAdminServiceStatus === 401, "Unauthenticated admin service update did not return 401");
    const deletedServiceProvider = await requestJson<{ data: { providerId: string; deleted: boolean } }>(`/api/services/providers/${service.provider.id}`, {
      method: "DELETE",
      headers: authHeaders,
    });
    assert(deletedServiceProvider.data.providerId === service.provider.id, "Service provider delete response provider id does not match");
    assert(deletedServiceProvider.data.deleted === true, "Service provider delete did not confirm deletion");
    const providersAfterDelete = await requestJson<{ providers: { id: string }[] }>("/api/services/providers?limit=100", {
      headers: authHeaders,
    });
    assert(!providersAfterDelete.providers.some((provider) => provider.id === service.provider.id), "Deleted service provider was still listed");
    if (db) {
      const [publishedDeletedServiceReviews, hiddenServiceMedia] = await Promise.all([
        db.serviceReview.count({ where: { serviceId: service.provider.id, status: "PUBLISHED" } }),
        db.mediaAsset.count({ where: { entityType: "service", entityId: service.provider.id, status: "HIDDEN", deletedAt: { not: null } } })
      ]);
      assert(publishedDeletedServiceReviews === 0, "Service provider deletion left published reviews");
      assert(hiddenServiceMedia > 0, "Service provider deletion did not hide linked media assets");
    }

    const selfRoleStatus = await requestStatus(`/api/admin/users/${login.user.id}`, {
      method: "PATCH",
      headers: { ...authHeaders, "X-KurdLove-Preview-Role": "admin" },
      body: JSON.stringify({ action: "role" }),
    });
    assert(selfRoleStatus === 400, "Admin self-role update was not rejected");

    const promotedAdminUser = await requestJson<{ user: { id: string; role?: string; profileVisibility?: string } }>(`/api/admin/users/${registeredRecipientId}`, {
      method: "PATCH",
      headers: { ...authHeaders, "X-KurdLove-Preview-Role": "admin" },
      body: JSON.stringify({ action: "role", role: "ADMIN" }),
    });
    assert(promotedAdminUser.user.role === "admin", "Admin role action did not promote the target user");
    if (db) {
      const promotedSettings = await db.userSettings.findUnique({
        where: { userId: registeredRecipientId },
        select: { peopleDiscoveryOn: true, profileVisibility: true }
      });
      assert(promotedSettings?.peopleDiscoveryOn === false, "Admin role action did not disable public discovery");
      assert(promotedSettings?.profileVisibility === "none", "Admin role action did not hide the promoted admin profile");
    }
    await requestJson<{ user: { id: string; role?: string } }>(`/api/admin/users/${registeredRecipientId}`, {
      method: "PATCH",
      headers: { ...authHeaders, "X-KurdLove-Preview-Role": "admin" },
      body: JSON.stringify({ action: "role", role: "MEMBER" }),
    });
    if (db) {
      await db.userSettings.update({
        where: { userId: registeredRecipientId },
        data: { peopleDiscoveryOn: true, profileVisibility: "everyone" }
      });
    }

    const selfSuspendStatus = await requestStatus(`/api/admin/users/${login.user.id}`, {
      method: "PATCH",
      headers: { ...authHeaders, "X-KurdLove-Preview-Role": "admin" },
      body: JSON.stringify({ action: "suspend" }),
    });
    assert(selfSuspendStatus === 400, "Admin self-suspend update was not rejected");

    const suspendedUser = await requestJson<{ user: { id: string; accountStatus?: string; profileVisibility?: string; verified?: boolean } }>(`/api/admin/users/${registeredRecipientId}`, {
      method: "PATCH",
      headers: { ...authHeaders, "X-KurdLove-Preview-Role": "admin" },
      body: JSON.stringify({ action: "suspend" }),
    });
    assert(suspendedUser.user.accountStatus === "suspended", "Admin suspend did not mark user as suspended");
    assert(suspendedUser.user.profileVisibility === "none", "Admin suspend did not hide user profile");

    const suspendedProfileStatus = await requestStatus(`/api/profiles/${registeredRecipientId}`, {
      headers: authHeaders,
    });
    assert(suspendedProfileStatus === 404, "Suspended profile detail was still publicly readable");
    const suspendedProfileReportStatus = await requestStatus("/api/reports", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ entityType: "profile", entityId: registeredRecipientId, reason: "Smoke test suspended profile report" }),
    });
    assert(suspendedProfileReportStatus === 404, "Report creation allowed reporting a suspended profile");

    const suspendedSocialStatus = await requestStatus(`/api/profiles/${registeredRecipientId}/social?mode=followers`, {
      headers: authHeaders,
    });
    assert(suspendedSocialStatus === 404, "Suspended profile social list was still publicly readable");

    const suspendedThreadStatus = await requestStatus(`/api/messages/${encodeURIComponent(registeredRecipientId)}`, {
      headers: authHeaders,
    });
    assert(suspendedThreadStatus === 404, "Message thread with suspended recipient was still readable");

    const suspendedConversationsStatus = await requestStatus("/api/messages/conversations", {
      headers: registeredAuthHeaders,
    });
    assert(suspendedConversationsStatus === 404, "Suspended user could still read conversations");

    const suspendedMessageStatus = await requestStatus("/api/messages", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ recipientId: registeredRecipientId, text: "Smoke hidden recipient message" }),
    });
    assert(suspendedMessageStatus === 404, "Message send to suspended recipient did not return 404");

    assert(registeredServiceId, "Registered service id was not captured before suspend");
    const suspendedOwnerServiceStatus = await requestStatus(`/api/services/providers/${registeredServiceId}`, {
      headers: authHeaders,
    });
    assert(suspendedOwnerServiceStatus === 404, "Service provider owned by suspended user was still publicly readable");

    const suspendedOwnerTaggedServices = await requestJson<{ providers: { id: string }[] }>("/api/services/providers?tag=smoke-hidden-provider", {
      headers: authHeaders,
    });
    assert(
      !suspendedOwnerTaggedServices.providers.some((provider) => provider.id === registeredServiceId),
      "Service providers list included a provider owned by a suspended user"
    );

    const suspendedOwnerSavedServiceStatus = await requestStatus("/api/saved", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", entityType: "service", entityId: registeredServiceId }),
    });
    assert(suspendedOwnerSavedServiceStatus === 404, "Suspended owner service could still be saved");

    const unsuspendedUser = await requestJson<{ user: { id: string; accountStatus?: string; profileVisibility?: string; verified?: boolean } }>(`/api/admin/users/${registeredRecipientId}`, {
      method: "PATCH",
      headers: { ...authHeaders, "X-KurdLove-Preview-Role": "admin" },
      body: JSON.stringify({ action: "suspend" }),
    });
    assert(unsuspendedUser.user.accountStatus === "active", "Admin unsuspend did not reactivate user");
    assert(unsuspendedUser.user.profileVisibility === "everyone", "Admin unsuspend did not restore profile visibility");

    const invalidModerationActionStatus = await requestStatus(`/api/admin/moderation/${encodeURIComponent(accountDeletionRequest.data.id)}`, {
      method: "PATCH",
      headers: { ...authHeaders, "X-KurdLove-Preview-Role": "admin" },
      body: JSON.stringify({ action: "unsupported" }),
    });
    assert(invalidModerationActionStatus === 400, "Admin moderation invalid action did not return 400");
    const missingModerationItemStatus = await requestStatus("/api/admin/moderation/missing-smoke-report", {
      method: "PATCH",
      headers: { ...authHeaders, "X-KurdLove-Preview-Role": "admin" },
      body: JSON.stringify({ action: "resolve" }),
    });
    assert(missingModerationItemStatus === 404, "Admin moderation missing item did not return 404");
    const resolvedModerationItem = await requestJson<{ item: { id: string; status: string } }>(`/api/admin/moderation/${encodeURIComponent(accountDeletionRequest.data.id)}`, {
      method: "PATCH",
      headers: { ...authHeaders, "X-KurdLove-Preview-Role": "admin" },
      body: JSON.stringify({ action: "resolve" }),
    });
    assert(resolvedModerationItem.item.id === accountDeletionRequest.data.id, "Admin moderation updated the wrong item");
    assert(resolvedModerationItem.item.status === "resolved", "Admin moderation did not resolve the item");

    const accountDeletion = await requestJson<{ data: { deleted: boolean; userId: string } }>("/api/account", {
      method: "DELETE",
      headers: registeredAuthHeaders,
    });
    assert(accountDeletion.data.deleted === true, "Account deletion did not report success");
    assert(accountDeletion.data.userId === registeredUserId, "Account deletion returned the wrong user id");
    const deletedAccountLoginStatus = await requestStatus("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: registrationEmail, password: "password123" }),
    });
    assert(deletedAccountLoginStatus === 401, "Deleted account could still log in");

    const demoSummary = await requestJson<{ data: { counts: { profiles: number; feedPosts: number } } }>("/api/demo/summary");
    assert(typeof demoSummary.data.counts.profiles === "number", "Demo summary did not return profile count");
    assert(typeof demoSummary.data.counts.feedPosts === "number", "Demo summary did not return feed post count");
    const demoInspector = await requestJson<{ data: { feedPosts: unknown[]; services: unknown[]; events: unknown[] } }>("/api/demo/inspector");
    assert(Array.isArray(demoInspector.data.feedPosts), "Demo inspector did not return feed posts");
    assert(Array.isArray(demoInspector.data.services), "Demo inspector did not return services");
    assert(Array.isArray(demoInspector.data.events), "Demo inspector did not return events");
    const invalidDemoPresetStatus = await requestStatus("/api/demo/preset", {
      method: "POST",
      body: JSON.stringify({ scenario: "unsupported" }),
    });
    assert(invalidDemoPresetStatus === 400, "Invalid demo preset did not return 400");
    const demoPreset = await requestJson<{ data: { scenario: string; counts: { profiles: number } } }>("/api/demo/preset", {
      method: "POST",
      body: JSON.stringify({ scenario: "fresh-user" }),
    });
    assert(demoPreset.data.scenario === "fresh-user", "Demo preset did not echo the applied scenario");
    assert(typeof demoPreset.data.counts.profiles === "number", "Demo preset did not return counts");

    console.log(JSON.stringify({
      status: "ok",
      baseUrl,
      profiles: profiles.profiles.length,
      categories: categories.categories.length,
      providers: providers.providers.length,
      events: events.events.length,
      authUserId: login.user.id,
      postId: post.postId,
      feedPostId: feedPost.data.id,
      mediaOnlyFeedPostId,
      serviceId: service.provider.id,
      authOwnedServiceId: authOwnedService.data.id,
      registeredServiceId,
      questionId: question.data.id,
      createdEventId: createdEvent.data.id,
      storyId,
      messageId: message.messageId,
      sharedEventMessageId,
      sharedLegacyEventMessageId,
      sharedServiceMessageId,
      sharedProfileMessageId,
      sharedPostMessageId,
    }, null, 2));
  } finally {
    try {
      await cleanupSmokeArtifacts({ postId, feedPostId, mediaOnlyFeedPostId, storyId, messageId, sharedEventMessageId, sharedLegacyEventMessageId, sharedServiceMessageId, sharedProfileMessageId, sharedPostMessageId, messageRequestId, serviceId, authOwnedServiceId, questionId, createdEventId, rsvpEventId, authUserId, registeredUserId, publicAdminProbeId, previousFollow, previousConnection, previousEventRsvp, previousMembership, previousSettingsCity, previousHiddenProfileIds, previousBlockedProfileIds, previousCurrentUserProfile });
    } finally {
      if (smokeServer) {
        await closeServer(smokeServer);
      }
    }
  }
}

async function cleanupSmokeArtifacts({
  postId,
  feedPostId,
  mediaOnlyFeedPostId,
  storyId,
  messageId,
  sharedEventMessageId,
  sharedLegacyEventMessageId,
  sharedServiceMessageId,
  sharedProfileMessageId,
  sharedPostMessageId,
  messageRequestId,
  serviceId,
  authOwnedServiceId,
  questionId,
  createdEventId,
  rsvpEventId,
  authUserId,
  registeredUserId,
  publicAdminProbeId,
  previousFollow,
  previousConnection,
  previousEventRsvp,
  previousMembership,
  previousSettingsCity,
  previousHiddenProfileIds,
  previousBlockedProfileIds,
  previousCurrentUserProfile
}: {
  postId?: string;
  feedPostId?: string;
  mediaOnlyFeedPostId?: string;
  storyId?: string;
  messageId?: string;
  sharedEventMessageId?: string;
  sharedLegacyEventMessageId?: string;
  sharedServiceMessageId?: string;
  sharedProfileMessageId?: string;
  sharedPostMessageId?: string;
  messageRequestId?: string;
  serviceId?: string;
  authOwnedServiceId?: string;
  questionId?: string;
  createdEventId?: string;
  rsvpEventId?: string;
  authUserId?: string;
  registeredUserId?: string;
  publicAdminProbeId?: string;
  previousFollow?: boolean;
  previousConnection?: boolean;
  previousEventRsvp?: boolean;
  previousMembership?: { plan: string; status: string; renewsAt: Date | null } | null;
  previousSettingsCity?: string | null;
  previousHiddenProfileIds?: string[];
  previousBlockedProfileIds?: string[];
  previousCurrentUserProfile?: PreviousCurrentUserProfile;
}) {
  await requestJson("/api/dev/cleanup-smoke", { method: "POST", body: JSON.stringify({}) }).catch(() => null);

  const db = getSmokePrisma();

  if (db) {
    try {
    if (authUserId) {
      await db.mediaAsset.deleteMany({
        where: {
          ownerId: authUserId,
          storageKey: { not: null }
        }
      });
      await db.paymentTransaction.deleteMany({
        where: {
          userId: authUserId,
          provider: "preview",
          OR: [
            { providerRef: { startsWith: "preview-checkout-" } },
            { providerRef: { startsWith: "preview-restore-" } },
            { providerRef: { startsWith: "preview-service-listing-" } }
          ]
        }
      });
      await db.block.deleteMany({
        where: {
          blockerId: authUserId,
          blockedId: "u2",
          reason: null
        }
      });
      await db.adminAction.deleteMany({
        where: {
          actorId: authUserId,
          action: { in: ["service.feature", "service.review", "moderation.resolve"] }
        }
      });
      const adminActionEntityFilters = [
        serviceId ? { entityId: serviceId } : undefined,
        authOwnedServiceId ? { entityId: authOwnedServiceId } : undefined,
        createdEventId ? { entityId: createdEventId } : undefined,
        registeredUserId ? { entityId: registeredUserId } : undefined
      ].filter((item): item is NonNullable<typeof item> => Boolean(item));
      if (adminActionEntityFilters.length > 0) {
        await db.adminAction.deleteMany({
          where: {
            actorId: authUserId,
            OR: adminActionEntityFilters
          }
        });
      }
    }
    await db.postCommentLike.deleteMany({
      where: {
        OR: [
          postId ? { comment: { postId } } : undefined,
          feedPostId ? { comment: { postId: feedPostId } } : undefined,
          mediaOnlyFeedPostId ? { comment: { postId: mediaOnlyFeedPostId } } : undefined,
          { comment: { body: { contains: "Smoke test" } } }
        ].filter((item): item is NonNullable<typeof item> => Boolean(item))
      }
    });
    await db.postComment.deleteMany({
      where: {
        OR: [
          postId ? { postId } : undefined,
          feedPostId ? { postId: feedPostId } : undefined,
          mediaOnlyFeedPostId ? { postId: mediaOnlyFeedPostId } : undefined,
          { body: { contains: "Smoke test" } }
        ].filter((item): item is NonNullable<typeof item> => Boolean(item))
      }
    });
    await db.postLike.deleteMany({
      where: {
        OR: [
          postId ? { postId } : undefined,
          feedPostId ? { postId: feedPostId } : undefined,
          mediaOnlyFeedPostId ? { postId: mediaOnlyFeedPostId } : undefined
        ].filter((item): item is NonNullable<typeof item> => Boolean(item))
      }
    });
    await db.post.deleteMany({
      where: {
        OR: [
          postId ? { id: postId } : undefined,
          feedPostId ? { id: feedPostId } : undefined,
          mediaOnlyFeedPostId ? { id: mediaOnlyFeedPostId } : undefined,
          { mediaUrl: "https://example.com/smoke-media-only.jpg" },
          { caption: { contains: "Smoke test post" } }
        ].filter((item): item is NonNullable<typeof item> => Boolean(item))
      }
    });
    await db.storyLike.deleteMany({
      where: {
        OR: [
          storyId ? { storyId } : undefined,
          { story: { caption: { contains: "Smoke test story" } } }
        ].filter((item): item is NonNullable<typeof item> => Boolean(item))
      }
    });
    await db.story.deleteMany({
      where: {
        OR: [
          storyId ? { id: storyId } : undefined,
          { caption: { contains: "Smoke test story" } }
        ].filter((item): item is NonNullable<typeof item> => Boolean(item))
      }
    });
    await db.notification.deleteMany({
      where: {
        OR: [
          { title: { contains: "Smoke test" } },
          { body: { contains: "Smoke test" } },
          { title: { contains: "QA message smoke" } },
          { body: { contains: "QA message smoke" } },
          { title: { contains: "API chat smoke" } },
          { body: { contains: "API chat smoke" } },
          { title: { contains: "API message scan" } },
          { body: { contains: "API message scan" } },
          { AND: [{ userId: "u2" }, { entityType: "profile" }, { entityId: "u1" }, { body: "Roshna Amin followed you." }] }
        ]
      }
    });
    await db.message.deleteMany({
      where: {
        OR: [
          messageId ? { id: messageId } : undefined,
          sharedEventMessageId ? { id: sharedEventMessageId } : undefined,
          sharedLegacyEventMessageId ? { id: sharedLegacyEventMessageId } : undefined,
          sharedServiceMessageId ? { id: sharedServiceMessageId } : undefined,
          sharedProfileMessageId ? { id: sharedProfileMessageId } : undefined,
          sharedPostMessageId ? { id: sharedPostMessageId } : undefined,
          { text: { contains: "Smoke test message" } },
          { text: { contains: "Smoke test shared event" } },
          { text: { contains: "Smoke test shared service" } },
          { text: { contains: "Smoke test shared profile" } },
          { text: { contains: "Smoke test shared post" } },
          { text: { contains: "Smoke test message request" } }
        ].filter((item): item is NonNullable<typeof item> => Boolean(item))
      }
    });
    await db.messageRequest.deleteMany({
      where: {
        OR: [
          messageRequestId ? { id: messageRequestId } : undefined,
          { message: { contains: "Smoke test message request" } },
          { name: { contains: "Smoke test message request" } }
        ].filter((item): item is NonNullable<typeof item> => Boolean(item))
      }
    });
    await db.serviceReview.deleteMany({
      where: {
        OR: [
          { serviceId: { in: [serviceId, authOwnedServiceId].filter((id): id is string => Boolean(id)) } },
          { body: { contains: "Smoke test" } }
        ]
      }
    });
    const smokeServices = await db.service.findMany({
      where: {
        OR: [
          serviceId ? { id: serviceId } : undefined,
          authOwnedServiceId ? { id: authOwnedServiceId } : undefined,
          { name: { contains: "Smoke test" } }
        ].filter((item): item is NonNullable<typeof item> => Boolean(item))
      },
      select: { providerId: true }
    });
    const smokeServiceProviderIds = smokeServices.map((service) => service.providerId).filter((id): id is string => Boolean(id));
    await db.mediaAsset.deleteMany({
      where: {
        OR: [
          { entityType: "post", entityId: { in: [postId, feedPostId, mediaOnlyFeedPostId].filter((id): id is string => Boolean(id)) } },
          storyId ? { entityType: "story", entityId: storyId } : undefined,
          createdEventId ? { entityType: "event", entityId: createdEventId } : undefined,
          { entityType: "service", entityId: { in: [serviceId, authOwnedServiceId].filter((id): id is string => Boolean(id)) } },
          { url: { contains: "smoke", mode: "insensitive" as const } }
        ].filter((item): item is NonNullable<typeof item> => Boolean(item))
      }
    });
    await db.service.deleteMany({
      where: {
        OR: [
          serviceId ? { id: serviceId } : undefined,
          authOwnedServiceId ? { id: authOwnedServiceId } : undefined,
          { name: { contains: "Smoke test" } }
        ].filter((item): item is NonNullable<typeof item> => Boolean(item))
      }
    });
    await db.serviceProvider.deleteMany({
      where: {
        OR: [
          { id: { in: smokeServiceProviderIds } },
          { businessName: { contains: "Smoke test" } },
          { bio: { contains: "Smoke test" } }
        ]
      }
    });
    if (authUserId && previousFollow !== undefined) {
      if (previousFollow) {
        await db.profileFollow.upsert({
          where: { followerId_followingId: { followerId: authUserId, followingId: "u2" } },
          create: { followerId: authUserId, followingId: "u2" },
          update: {}
        });
      } else {
        await db.profileFollow.deleteMany({ where: { followerId: authUserId, followingId: "u2" } });
      }
    }
    if (authUserId && previousConnection !== undefined) {
      if (previousConnection) {
        await db.profileConnection.upsert({
          where: { actorId_targetId: { actorId: authUserId, targetId: "u2" } },
          create: { actorId: authUserId, targetId: "u2" },
          update: {}
        });
      } else {
        await db.profileConnection.deleteMany({ where: { actorId: authUserId, targetId: "u2" } });
      }
    }
    await db.answer.deleteMany({
      where: {
        questionId: questionId ?? ""
      }
    });
    await db.question.deleteMany({
      where: {
        OR: [
          questionId ? { id: questionId } : undefined,
          { title: { contains: "Smoke test" } },
          { body: { contains: "Smoke test" } }
        ].filter((item): item is NonNullable<typeof item> => Boolean(item))
      }
    });
    await db.eventAttendee.deleteMany({
      where: {
        eventId: createdEventId ?? ""
      }
    });
    if (authUserId && rsvpEventId && previousEventRsvp !== undefined) {
      if (previousEventRsvp) {
        await db.eventAttendee.upsert({
          where: { eventId_userId: { eventId: rsvpEventId, userId: authUserId } },
          create: { eventId: rsvpEventId, userId: authUserId, status: "going" },
          update: { status: "going" }
        });
      } else {
        await db.eventAttendee.deleteMany({ where: { eventId: rsvpEventId, userId: authUserId } });
      }
    }
    await db.event.deleteMany({
      where: {
        OR: [
          createdEventId ? { id: createdEventId } : undefined,
          { title: { contains: "Smoke test" } },
          { description: { contains: "Smoke test" } }
        ].filter((item): item is NonNullable<typeof item> => Boolean(item))
      }
    });
    if (publicAdminProbeId) {
      await db.user.deleteMany({ where: { id: publicAdminProbeId } });
    }
    if (registeredUserId) {
      await db.report.deleteMany({ where: { reporterId: registeredUserId } });
      await db.notification.deleteMany({ where: { userId: registeredUserId } });
      await db.savedItem.deleteMany({ where: { userId: registeredUserId } });
      await db.membership.deleteMany({ where: { userId: registeredUserId } });
      await db.userSettings.deleteMany({ where: { userId: registeredUserId } });
      await db.serviceReview.deleteMany({ where: { authorId: registeredUserId } });
      await db.service.deleteMany({ where: { ownerId: registeredUserId } });
      await db.eventAttendee.deleteMany({ where: { userId: registeredUserId } });
      await db.event.deleteMany({ where: { organizerId: registeredUserId } });
      await db.answer.deleteMany({ where: { authorId: registeredUserId } });
      await db.question.deleteMany({ where: { authorId: registeredUserId } });
      await db.postLike.deleteMany({ where: { userId: registeredUserId } });
      await db.postComment.deleteMany({ where: { authorId: registeredUserId } });
      await db.post.deleteMany({ where: { authorId: registeredUserId } });
      await db.storyLike.deleteMany({ where: { userId: registeredUserId } });
      await db.story.deleteMany({ where: { authorId: registeredUserId } });
      await db.profile.deleteMany({ where: { userId: registeredUserId } });
      await db.user.deleteMany({ where: { id: registeredUserId } });
    }
    const seedConversationLastMessageAt = new Date();
    const seedConversation = await db.conversation.upsert({
      where: {
        participantAId_participantBId: {
          participantAId: "u1",
          participantBId: "u4"
        }
      },
      create: {
        id: "conversation-u1-u4",
        participantAId: "u1",
        participantBId: "u4",
        status: "active",
        lastMessageAt: seedConversationLastMessageAt
      },
      update: {
        status: "active",
        lastMessageAt: seedConversationLastMessageAt
      }
    });
    await db.message.updateMany({
      where: { id: { in: ["msg-live-1", "msg-live-2"] } },
      data: { conversationId: seedConversation.id }
    });
    if (authUserId && previousMembership !== undefined) {
      if (previousMembership) {
        await db.membership.upsert({
          where: { userId: authUserId },
          create: {
            userId: authUserId,
            plan: previousMembership.plan,
            status: previousMembership.status,
            renewsAt: previousMembership.renewsAt
          },
          update: {
            plan: previousMembership.plan,
            status: previousMembership.status,
            renewsAt: previousMembership.renewsAt
          }
        });
      } else {
        await db.membership.deleteMany({ where: { userId: authUserId } });
      }
    }
    if (authUserId && previousSettingsCity !== undefined) {
      await db.userSettings.updateMany({
        where: { userId: authUserId },
        data: {
          city: previousSettingsCity,
          hiddenProfileIds: previousHiddenProfileIds ?? [],
          blockedProfileIds: previousBlockedProfileIds ?? []
        }
      });
    }
    if (authUserId && previousCurrentUserProfile !== undefined) {
      await db.user.update({
        where: { id: authUserId },
        data: { displayName: previousCurrentUserProfile.displayName }
      });
      if (previousCurrentUserProfile.profile) {
        await db.profile.upsert({
          where: { userId: authUserId },
          create: {
            userId: authUserId,
            ...previousCurrentUserProfile.profile
          },
          update: previousCurrentUserProfile.profile
        });
      } else {
        await db.profile.deleteMany({ where: { userId: authUserId } });
      }
    }
    await db.postLike.upsert({
      where: { postId_userId: { postId: "p1", userId: "u1" } },
      create: { postId: "p1", userId: "u1" },
      update: {}
    });
    await db.postCommentLike.upsert({
      where: { commentId_userId: { commentId: "pc2", userId: "u1" } },
      create: { commentId: "pc2", userId: "u1" },
      update: {}
    });
    await db.profileFollow.upsert({
      where: { followerId_followingId: { followerId: "u1", followingId: "u2" } },
      create: { followerId: "u1", followingId: "u2" },
      update: {}
    });
    await db.profileConnection.upsert({
      where: { actorId_targetId: { actorId: "u1", targetId: "u3" } },
      create: { actorId: "u1", targetId: "u3" },
      update: {}
    });
    await db.datingAction.upsert({
      where: { userId_targetId: { userId: "u1", targetId: "u4" } },
      create: { userId: "u1", targetId: "u4", action: "like" },
      update: { action: "like" }
    });
    } catch (error) {
      markSmokeDatabaseUnavailable(error, "cleanup");
    }
  }

  mutateDemoStore((store) => {
    const testTextPatterns = [
      "Smoke test",
      "smoke",
      "Media contract",
      "QA ",
      "API scan",
      "API comment scan",
      "comment scan",
      "API message scan",
      "Codex live metrics",
      "Should fail",
      "Automated QA",
      "Automated",
      "Codex Remaining QA",
      "Codex Service QA",
      "Codex Profile Flow",
      "Profile Scan",
      "Scan User",
      "feedback QA",
      "backend normalization check",
      "Shared an image",
      "Voice message",
      "I found something you might like.",
      "Useful community note",
      "Premium self-care services for dates, events and everyday confidence.",
      "Community dinner planning for this weekend with music and food"
    ];
    const isTestText = (value?: string | null) => {
      const normalized = value?.toLowerCase() ?? "";
      return testTextPatterns.some((pattern) => normalized.includes(pattern.toLowerCase()));
    };

    store.feedPosts = store.feedPosts.filter((post) => post.id !== postId && !isTestText(post.caption));
    store.authUsers = store.authUsers.filter((user) => user.id !== registeredUserId);
    store.profiles = store.profiles.filter((profile) => profile.id !== registeredUserId);
    store.userPreferences = store.userPreferences.filter((preferences) => preferences.userId !== registeredUserId);
    store.profileFollows = store.profileFollows.filter((follow) => (
      follow.id !== `follow-${authUserId}-u2`
      && follow.followerId !== registeredUserId
      && follow.followingId !== registeredUserId
      && !isTestText(follow.id)
    ));
    store.profileConnections = store.profileConnections.filter((connection) => (
      connection.id !== `connection-${authUserId}-u2`
      && connection.actorId !== registeredUserId
      && connection.targetId !== registeredUserId
      && !isTestText(connection.id)
    ));
    store.services = store.services.filter((service) => service.id !== serviceId && service.id !== authOwnedServiceId && !isTestText(service.name) && !isTestText(service.description));
    store.answers = store.answers.filter((answer) => answer.questionId !== questionId && !isTestText(answer.body));
    store.questions = store.questions.filter((question) => question.id !== questionId && !isTestText(question.title) && !isTestText(question.body));
    store.events = store.events.filter((event) => event.id !== createdEventId && !isTestText(event.title) && !isTestText(event.description));
    const smokeMessageTexts = new Set(["Smoke test message", "Smoke test shared event", "Smoke test shared service", "Smoke test shared profile", "Smoke test shared post", "Smoke test message request", "QA message smoke", "API chat smoke", "API message scan"]);
    store.messages = store.messages.filter((message) => message.id !== messageId && message.id !== sharedEventMessageId && message.id !== sharedServiceMessageId && message.id !== sharedProfileMessageId && message.id !== sharedPostMessageId && !smokeMessageTexts.has(message.text));
    store.notifications = store.notifications.filter((notification) => !isTestText(notification.title) && !isTestText(notification.body));
    store.postComments = store.postComments.filter((comment) => !isTestText(comment.body));
    store.feedPosts.forEach((post) => {
      post.comments = store.postComments.filter((comment) => comment.postId === post.id).length;
    });
  });
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });
