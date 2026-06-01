import { mutateDemoStore } from "./lib/demo-store.js";
import { getPrisma } from "./lib/prisma.js";

const baseUrl = process.env.API_BASE_URL ?? "http://localhost:4000";

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...init?.headers,
    },
  });

  if (!response.ok) {
    throw new Error(`${init?.method ?? "GET"} ${path} failed with ${response.status}`);
  }

  return response.json() as Promise<T>;
}

async function requestStatus(path: string, init?: RequestInit): Promise<number> {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...init?.headers,
    },
  });

  return response.status;
}

async function requestRaw(path: string, init?: RequestInit): Promise<{ status: number; contentType: string; accessControlAllowOrigin: string; text: string }> {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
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
  const response = await fetch(`${baseUrl}${path}`, init);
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
  let postId: string | undefined;
  let feedPostId: string | undefined;
  let messageId: string | undefined;
  let sharedEventMessageId: string | undefined;
  let sharedProfileMessageId: string | undefined;
  let sharedPostMessageId: string | undefined;
  let messageRequestId: string | undefined;
  let serviceId: string | undefined;
  let authOwnedServiceId: string | undefined;
  let registeredServiceId: string | undefined;
  let questionId: string | undefined;
  let createdEventId: string | undefined;
  let rsvpEventId: string | undefined;
  let authUserId: string | undefined;
  let registeredUserId: string | undefined;
  let previousFollow: boolean | undefined;
  let previousConnection: boolean | undefined;
  let previousEventRsvp: boolean | undefined;
  let previousMembership: { plan: string; status: string; renewsAt: Date | null } | null | undefined;
  let previousSettingsCity: string | null | undefined;
  let previousCurrentUserProfile: PreviousCurrentUserProfile | undefined;
  const smokeEventStartsAt = eventIsoFromNow(30);
  const smokeEventYear = new Date(smokeEventStartsAt).getFullYear();
  const smokePastEventStartsAt = eventIsoFromNow(-1);

  try {
    const health = await requestJson<{ status: string }>("/api/health");
    assert(health.status === "ok", "Health endpoint did not return ok");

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
    assert(/^https?:\/\/.+\/uploads\/.+\.png$/i.test(mediaUpload.media.url), "Media upload did not return a public uploads URL");
    const uploadedMedia = await requestRaw(new URL(mediaUpload.media.url).pathname);
    assert(uploadedMedia.status === 200, "Uploaded media was not served publicly");
    assert(uploadedMedia.contentType.startsWith("image/png"), "Uploaded media content type was not image/png");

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
    assert(/^https?:\/\/.+\/uploads\/.+\.wav$/i.test(audioUpload.media.url), "Audio upload did not return a public uploads URL");
    const uploadedAudio = await requestRaw(new URL(audioUpload.media.url).pathname);
    assert(uploadedAudio.status === 200, "Uploaded audio was not served publicly");
    assert(uploadedAudio.contentType.startsWith("audio/"), "Uploaded audio content type was not audio");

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

    const authMe = await requestJson<{ user: { id: string; email: string } }>("/api/auth/me", {
      headers: {
        Authorization: `Bearer ${login.token}`,
      },
    });
    assert(authMe.user.id === login.user.id, "Authenticated user does not match login user");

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
      requestStatus("/api/posts", {
        method: "POST",
        body: JSON.stringify({ userId: login.user.id, content: "Smoke test unauthenticated legacy post" }),
      }),
      requestStatus("/api/messages", {
        method: "POST",
        body: JSON.stringify({ senderId: login.user.id, recipientId: "u2", text: "Smoke test unauthenticated message" }),
      }),
      requestStatus("/api/settings/preferences", {
        method: "PATCH",
        body: JSON.stringify({ userId: login.user.id, city: "Smoke Unauth City" }),
      }),
      requestStatus("/api/saved", {
        method: "POST",
        body: JSON.stringify({ userId: login.user.id, entityType: "post", entityId: "p1" }),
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
    const cleanupEmailLoginStatus = await requestStatus("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: cleanupEmail, password: "password123" }),
    });
    assert(cleanupEmailLoginStatus === 401, "Cleanup by email did not remove registered test user");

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

    const registration = await requestJson<{ token: string; user: { id: string } }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        email: `smoke-register-${Date.now()}@kurdlove.test`,
        password: "password123",
        displayName: "Smoke Register",
        gender: "female"
      }),
    });
    registeredUserId = registration.user.id;
    const registeredCurrentUser = await requestJson<{ user: { id: string; interests: string[]; photos: string[] } }>("/api/current-user", {
      headers: {
        Authorization: `Bearer ${registration.token}`,
      },
    });
    assert(registeredCurrentUser.user.id === registeredUserId, "Registered current user does not match session");
    assert(registeredCurrentUser.user.interests.length >= 3, "Registered user should start with enough profile interests to save onboarding");
    assert(registeredCurrentUser.user.photos.length <= 1, "Registered user should not receive duplicate fallback photos");
    assert(new Set(registeredCurrentUser.user.photos).size === registeredCurrentUser.user.photos.length, "Registered user photos should be unique");
    const registeredAuthHeaders = {
      Authorization: `Bearer ${registration.token}`,
    };
    const registeredProfiles = await requestJson<{ profiles: { id: string }[] }>("/api/profiles", {
      headers: registeredAuthHeaders,
    });
    assert(!registeredProfiles.profiles.some((profile) => profile.id === "me"), "Profiles list leaked a non-current profile as me");
    assert(registeredProfiles.profiles.some((profile) => profile.id === login.user.id), "Profiles list hid the seeded current user for another account");
    const seededProfileForRegisteredUser = await requestJson<{ data: { id: string } }>(`/api/profiles/${encodeURIComponent(login.user.id)}`, {
      headers: registeredAuthHeaders,
    });
    assert(seededProfileForRegisteredUser.data.id === login.user.id, "Profile detail mapped another user as me");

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

    const registeredService = await requestJson<{ provider: { id: string; ownerId?: string; tags?: string[] } }>("/api/services/providers", {
      method: "POST",
      headers: registeredAuthHeaders,
      body: JSON.stringify({
        userId: "u-body-spoof",
        businessName: "Smoke test registered hidden owner service",
        category: "wellness",
        subcategories: ["Wellness"],
        location: "Oslo",
        bio: "Smoke test provider profile that should disappear when owner is suspended",
        tags: ["#smoke-hidden-provider"],
        servicesOffered: [
          { name: "Smoke test registered owner consultation", price: "$12", duration: "30 min" }
        ]
      }),
    });
    assert(registeredService.provider.id, "Registered service provider response is missing id");
    assert(registeredService.provider.ownerId === registeredUserId, "Registered service provider trusted body userId over auth user");
    registeredServiceId = registeredService.provider.id;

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

    const db = getPrisma();
    if (db) {
      const [membershipSnapshot, settingsSnapshot, followSnapshot, connectionSnapshot, currentUserProfileSnapshot] = await Promise.all([
        db.membership.findUnique({ where: { userId: login.user.id }, select: { plan: true, status: true, renewsAt: true } }),
        db.userSettings.findUnique({ where: { userId: login.user.id }, select: { city: true } }),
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
      previousFollow = Boolean(followSnapshot);
      previousConnection = Boolean(connectionSnapshot);
      previousCurrentUserProfile = currentUserProfileSnapshot ?? undefined;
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

    const profileUpdate = await requestJson<{ user: { name: string; age: number; aboutMe?: string; gender?: string; hometown?: string; region?: string } }>("/api/current-user", {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({
        name: currentUser.user.name,
        age: 31,
        aboutMe: "Smoke profile about text",
        gender: "non-binary",
        region: "Smoke Region",
        hometown: "Smoke Hometown"
      }),
    });
    assert(profileUpdate.user.name === currentUser.user.name, "Profile update response is invalid");
    assert(profileUpdate.user.age === 31, "Profile update did not persist age");
    assert(profileUpdate.user.aboutMe === "Smoke profile about text", "Profile update did not persist aboutMe");
    assert(profileUpdate.user.gender === "non-binary", "Profile update did not persist gender");
    assert(profileUpdate.user.hometown === "Smoke Hometown", "Profile update did not persist hometown");
    assert(profileUpdate.user.region === "Smoke Region", "Profile update did not persist region");

    const membership = await requestJson<{ membership: { userId: string; plan: string } }>("/api/membership/checkout", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", plan: "gold" }),
    });
    assert(membership.membership.userId === login.user.id, "Membership checkout trusted body userId over auth user");

    const preferences = await requestJson<{ data: { userId: string; city: string } }>("/api/settings/preferences", {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", city: "Auth Smoke City" }),
    });
    assert(preferences.data.userId === login.user.id, "Settings update trusted body userId over auth user");

    const follow = await requestJson<{ data: { actorId: string; profileId: string; following: boolean } }>("/api/profiles/u2/follow", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", following: true }),
    });
    assert(follow.data.actorId === login.user.id, "Profile follow trusted body userId over auth user");
    const selfFollowStatus = await requestStatus(`/api/profiles/${encodeURIComponent(login.user.id)}/follow`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", following: true }),
    });
    assert(selfFollowStatus === 400, "Profile follow allowed a user to follow themselves");

    const connection = await requestJson<{ data: { actorId: string; profileId: string; connected: boolean } }>("/api/profiles/u2/connect", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof" }),
    });
    assert(connection.data.actorId === login.user.id, "Profile connect trusted body userId over auth user");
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

    const feedPost = await requestJson<{ data: { id: string; authorId: string } }>("/api/feed", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", caption: "Smoke test auth-owned feed post" }),
    });
    assert(feedPost.data.id, "Create feed post response is missing id");
    assert(feedPost.data.authorId === login.user.id, "Feed post creation trusted body userId over auth user");
    feedPostId = feedPost.data.id;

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

    const savedProfile = await requestJson<{ data: { entityType: string; entityId: string; removed?: boolean } }>("/api/saved", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", entityType: "profile", entityId: "api-person-u2" }),
    });
    assert(savedProfile.data.entityType === "person", "Saved profile response was not normalized to person");
    assert(savedProfile.data.entityId === "u2", "Saved profile response target was not canonicalized");
    assert(savedProfile.data.removed !== true, "First saved profile toggle incorrectly returned removed");

    const unsavedProfile = await requestJson<{ data: { entityType: string; entityId: string; removed?: boolean } }>("/api/saved", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", entityType: "person", entityId: "u2" }),
    });
    assert(unsavedProfile.data.entityId === "u2", "Unsave profile response target does not match");
    assert(unsavedProfile.data.removed === true, "Saved profile aliases did not resolve to the same toggle target");

    const savedItemsAfterProfileToggle = await requestJson<{ data: { entityType: string; entityId: string }[] }>(`/api/saved?userId=${encodeURIComponent(login.user.id)}`, {
      headers: authHeaders,
    });
    assert(
      !savedItemsAfterProfileToggle.data.some((item) => (item.entityType === "profile" || item.entityType === "person") && item.entityId === "u2"),
      "Saved items still contained profile after alias unsave toggle"
    );

    const dbForSavedRace = getPrisma();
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

    const service = await requestJson<{ provider: { id: string; ownerId?: string; priceIndication?: string; listingPeriod?: string } }>("/api/services/providers", {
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
        servicesOffered: [
          { name: "Smoke test consultation", price: "$10", duration: "30 min" }
        ]
      }),
    });
    assert(service.provider.id, "Create service provider response is missing id");
    assert(service.provider.ownerId === login.user.id, "Service provider creation trusted body userId over auth user");
    assert(service.provider.priceIndication === "$10", "Service provider did not derive price indication from first listed service");
    assert(service.provider.listingPeriod === "week", "Service provider did not return listing period");
    serviceId = service.provider.id;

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
          { name: "Smoke test consultation", price: "$10", duration: "30 min" }
        ]
      }),
    });
    assert(invalidServiceImageStatus === 400, "Invalid service image URL did not return 400");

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
    const serviceReview = await requestJson<{ review: { authorId: string } }>(`/api/services/providers/${externalReviewTarget.id}/reviews`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        userId: "u-body-spoof",
        rating: 5,
        body: "Smoke test auth-owned external service review"
      }),
    });
    assert(serviceReview.review.authorId === login.user.id, "Service review trusted body userId over auth user");

    const serviceCommentAliasReview = await requestJson<{ review: { authorId: string; body: string } }>(`/api/services/providers/${externalReviewTarget.id}/reviews`, {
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

    const answer = await requestJson<{ data: { authorId: string } }>(`/api/questions/${question.data.id}/answers`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        userId: "u-body-spoof",
        body: "Smoke test auth-owned answer"
      }),
    });
    assert(answer.data.authorId === login.user.id, "Question answer trusted body userId over auth user");

    const smokeEventCoverImageUrl = "https://images.unsplash.com/photo-1511795409834-ef04bbd61622?w=900&h=540&fit=crop";
    const createdEvent = await requestJson<{ data: { id: string; title: string; organizerId: string; dateLabel: string; startsAt?: string; timeLabel?: string; coverImage?: string }; event: { date?: string; time?: string; cover?: string } }>("/api/events", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        userId: "u-body-spoof",
        title: "Smoke test auth-owned event",
        description: "Smoke test event description",
        category: "Community",
        city: "Oslo",
        coverImageUrl: smokeEventCoverImageUrl,
        startsAt: smokeEventStartsAt
      }),
    });
    assert(createdEvent.data.id, "Create event response is missing id");
    assert(createdEvent.data.organizerId === login.user.id, "Event creation trusted body userId over auth user");
    assert(createdEvent.data.dateLabel !== "Coming soon", "Event creation returned placeholder date label");
    assert(createdEvent.data.startsAt === smokeEventStartsAt, "Event creation did not preserve the submitted startsAt timestamp");
    assert(createdEvent.event.date?.includes(String(smokeEventYear)), "Rork event response did not preserve the startsAt year");
    assert(createdEvent.data.timeLabel === "9:00 PM", "Event creation did not preserve the startsAt time label");
    assert(createdEvent.event.time === "9:00 PM", "Rork event response did not preserve the startsAt time");
    assert(createdEvent.data.coverImage === smokeEventCoverImageUrl, "Event creation did not preserve the submitted cover image");
    assert(createdEvent.event.cover === smokeEventCoverImageUrl, "Rork event response did not preserve the submitted cover image");
    createdEventId = createdEvent.data.id;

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

    const smokeMediaUri = "file:///smoke/voice-message.m4a";
    const message = await requestJson<{ messageId: string; data?: { type?: string; mediaUri?: string } }>("/api/messages", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ senderId: "u-body-spoof", recipientId: registeredRecipientId, text: "Smoke test message", type: "voice", mediaUri: smokeMediaUri }),
    });
    assert(message.messageId, "Send message response is missing messageId");
    assert(message.data?.type === "voice", "Send message response did not preserve message type");
    assert(message.data?.mediaUri === smokeMediaUri, "Send message response did not preserve mediaUri");
    messageId = message.messageId;

    const messageThread = await requestJson<{ data: { id: string; mediaUri?: string; type?: string }[] }>(
      `/api/messages/${encodeURIComponent(registeredRecipientId)}?userId=${encodeURIComponent(login.user.id)}`,
      { headers: authHeaders }
    );
    const fetchedMessage = messageThread.data.find((item) => item.id === message.messageId);
    assert(fetchedMessage?.type === "voice", "Fetched message thread did not preserve message type");
    assert(fetchedMessage?.mediaUri === smokeMediaUri, "Fetched message thread did not preserve mediaUri");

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

    const sharedProfileMessage = await requestJson<{ messageId: string; data?: { sharedProfileId?: string; sharedProfileName?: string } }>("/api/messages", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        senderId: "u-body-spoof",
        recipientId: registeredRecipientId,
        text: "Smoke test shared profile",
        sharedProfileId: "u3",
        sharedProfileName: "Rezan Khalid"
      }),
    });
    assert(sharedProfileMessage.messageId, "Shared profile message response is missing messageId");
    assert(sharedProfileMessage.data?.sharedProfileId === "u3", "Shared profile message did not preserve sharedProfileId");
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
    const sharedPostNotification = recipientNotifications.data.find((notification) => notification.body === "Smoke test shared post");
    assert(sharedPostNotification, "Recipient did not receive a shared post notification");
    assert(sharedPostNotification.type === "post", "Shared post notification did not use post type");
    assert(sharedPostNotification.entityType === "post", "Shared post notification did not point to a post");
    assert(sharedPostNotification.entityId === feedPost.data.id, "Shared post notification did not point to the shared post");
    assert(sharedPostNotification.entityTitle, "Shared post notification did not include post preview title");
    assert(sharedPostNotification.route === "/post-detail", "Shared post notification did not include post route");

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

    const selfRoleStatus = await requestStatus(`/api/admin/users/${login.user.id}`, {
      method: "PATCH",
      headers: { ...authHeaders, "X-KurdLove-Preview-Role": "admin" },
      body: JSON.stringify({ action: "role" }),
    });
    assert(selfRoleStatus === 400, "Admin self-role update was not rejected");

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
      serviceId: service.provider.id,
      authOwnedServiceId: authOwnedService.data.id,
      registeredServiceId,
      questionId: question.data.id,
      createdEventId: createdEvent.data.id,
      messageId: message.messageId,
      sharedEventMessageId,
      sharedProfileMessageId,
      sharedPostMessageId,
    }, null, 2));
  } finally {
    await cleanupSmokeArtifacts({ postId, feedPostId, messageId, sharedEventMessageId, sharedProfileMessageId, sharedPostMessageId, messageRequestId, serviceId, authOwnedServiceId, questionId, createdEventId, rsvpEventId, authUserId, registeredUserId, previousFollow, previousConnection, previousEventRsvp, previousMembership, previousSettingsCity, previousCurrentUserProfile });
  }
}

async function cleanupSmokeArtifacts({
  postId,
  feedPostId,
  messageId,
  sharedEventMessageId,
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
  previousFollow,
  previousConnection,
  previousEventRsvp,
  previousMembership,
  previousSettingsCity,
  previousCurrentUserProfile
}: {
  postId?: string;
  feedPostId?: string;
  messageId?: string;
  sharedEventMessageId?: string;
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
  previousFollow?: boolean;
  previousConnection?: boolean;
  previousEventRsvp?: boolean;
  previousMembership?: { plan: string; status: string; renewsAt: Date | null } | null;
  previousSettingsCity?: string | null;
  previousCurrentUserProfile?: PreviousCurrentUserProfile;
}) {
  await requestJson("/api/dev/cleanup-smoke", { method: "POST", body: JSON.stringify({}) }).catch(() => null);

  const db = getPrisma();

  if (db) {
    await db.postCommentLike.deleteMany({
      where: {
        OR: [
          postId ? { comment: { postId } } : undefined,
          feedPostId ? { comment: { postId: feedPostId } } : undefined,
          { comment: { body: { contains: "Smoke test" } } }
        ].filter((item): item is NonNullable<typeof item> => Boolean(item))
      }
    });
    await db.postComment.deleteMany({
      where: {
        OR: [
          postId ? { postId } : undefined,
          feedPostId ? { postId: feedPostId } : undefined,
          { body: { contains: "Smoke test" } }
        ].filter((item): item is NonNullable<typeof item> => Boolean(item))
      }
    });
    await db.postLike.deleteMany({
      where: {
        OR: [
          postId ? { postId } : undefined,
          feedPostId ? { postId: feedPostId } : undefined
        ].filter((item): item is NonNullable<typeof item> => Boolean(item))
      }
    });
    await db.post.deleteMany({
      where: {
        OR: [
          postId ? { id: postId } : undefined,
          feedPostId ? { id: feedPostId } : undefined,
          { caption: { contains: "Smoke test post" } }
        ].filter((item): item is NonNullable<typeof item> => Boolean(item))
      }
    });
    await db.message.deleteMany({
      where: {
        OR: [
          messageId ? { id: messageId } : undefined,
          sharedEventMessageId ? { id: sharedEventMessageId } : undefined,
          sharedProfileMessageId ? { id: sharedProfileMessageId } : undefined,
          sharedPostMessageId ? { id: sharedPostMessageId } : undefined,
          { text: { contains: "Smoke test message" } },
          { text: { contains: "Smoke test shared event" } },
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
    await db.service.deleteMany({
      where: {
        OR: [
          serviceId ? { id: serviceId } : undefined,
          authOwnedServiceId ? { id: authOwnedServiceId } : undefined,
          { name: { contains: "Smoke test" } }
        ].filter((item): item is NonNullable<typeof item> => Boolean(item))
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
      await db.profile.deleteMany({ where: { userId: registeredUserId } });
      await db.user.deleteMany({ where: { id: registeredUserId } });
    }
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
      await db.userSettings.updateMany({ where: { userId: authUserId }, data: { city: previousSettingsCity } });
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
    store.profiles = store.profiles.filter((profile) => profile.id !== registeredUserId);
    store.userPreferences = store.userPreferences.filter((preferences) => preferences.userId !== registeredUserId);
    store.services = store.services.filter((service) => service.id !== serviceId && service.id !== authOwnedServiceId && !isTestText(service.name) && !isTestText(service.description));
    store.answers = store.answers.filter((answer) => answer.questionId !== questionId && !isTestText(answer.body));
    store.questions = store.questions.filter((question) => question.id !== questionId && !isTestText(question.title) && !isTestText(question.body));
    store.events = store.events.filter((event) => event.id !== createdEventId && !isTestText(event.title) && !isTestText(event.description));
    const smokeMessageTexts = new Set(["Smoke test message", "Smoke test shared event", "Smoke test shared profile", "Smoke test shared post", "Smoke test message request", "QA message smoke", "API chat smoke", "API message scan"]);
    store.messages = store.messages.filter((message) => message.id !== messageId && message.id !== sharedEventMessageId && message.id !== sharedProfileMessageId && message.id !== sharedPostMessageId && !smokeMessageTexts.has(message.text));
    store.notifications = store.notifications.filter((notification) => !isTestText(notification.title) && !isTestText(notification.body));
    store.postComments = store.postComments.filter((comment) => !isTestText(comment.body));
    store.feedPosts.forEach((post) => {
      post.comments = store.postComments.filter((comment) => comment.postId === post.id).length;
    });
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
