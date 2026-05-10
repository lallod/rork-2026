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

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

async function main() {
  let postId: string | undefined;
  let messageId: string | undefined;

  try {
    const health = await requestJson<{ status: string }>("/api/health");
    assert(health.status === "ok", "Health endpoint did not return ok");

    const login = await requestJson<{ token: string; user: { id: string } }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "demo@hevra.app", password: "password123" }),
    });
    assert(login.token, "Login response is missing token");
    assert(login.user.id, "Login response is missing user id");

    const authMe = await requestJson<{ user: { id: string; email: string } }>("/api/auth/me", {
      headers: {
        Authorization: `Bearer ${login.token}`,
      },
    });
    assert(authMe.user.id === login.user.id, "Authenticated user does not match login user");

    const authHeaders = {
      Authorization: `Bearer ${login.token}`,
    };

    const currentUser = await requestJson<{ user: { id: string; name: string } }>("/api/current-user", {
      headers: authHeaders,
    });
    assert(currentUser.user.id, "Current user is missing id");

    const profiles = await requestJson<{ profiles: unknown[] }>("/api/profiles");
    assert(Array.isArray(profiles.profiles), "Profiles payload is invalid");

    const categories = await requestJson<{ categories: unknown[] }>("/api/services/categories");
    assert(categories.categories.length > 0, "Service categories are empty");

    const providers = await requestJson<{ providers: unknown[] }>("/api/services/providers");
    assert(Array.isArray(providers.providers), "Service providers payload is invalid");

    const events = await requestJson<{ events: { id: string; title: string }[] }>("/api/events");
    assert(events.events.length > 0, "Events payload is empty");

    const profileUpdate = await requestJson<{ user: { name: string } }>("/api/current-user", {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ name: currentUser.user.name }),
    });
    assert(profileUpdate.user.name === currentUser.user.name, "Profile update response is invalid");

    const post = await requestJson<{ postId: string }>("/api/posts", {
      method: "POST",
      body: JSON.stringify({ content: "Smoke test post", tags: ["Smoke"], visibility: "Public", mood: "Happy" }),
    });
    assert(post.postId, "Create post response is missing postId");
    postId = post.postId;

    const message = await requestJson<{ messageId: string }>("/api/messages", {
      method: "POST",
      body: JSON.stringify({ senderId: login.user.id, recipientId: "u2", text: "Smoke test message" }),
    });
    assert(message.messageId, "Send message response is missing messageId");
    messageId = message.messageId;

    const eventId = events.events[0]?.id;
    assert(eventId, "No event id available for RSVP smoke");

    const rsvp = await requestJson<{ event: { id: string } }>(`/api/events/${eventId}/rsvp`, {
      method: "PATCH",
      body: JSON.stringify({ isRsvp: true }),
    });
    assert(rsvp.event.id === eventId, "RSVP response event id does not match");

    const adminEvent = await requestJson<{ event: { id: string } }>(`/api/admin/events/${eventId}`, {
      method: "PATCH",
      body: JSON.stringify({ action: "publish" }),
    });
    assert(adminEvent.event.id === eventId, "Admin event response id does not match");

    console.log(JSON.stringify({
      status: "ok",
      baseUrl,
      profiles: profiles.profiles.length,
      categories: categories.categories.length,
      providers: providers.providers.length,
      events: events.events.length,
      authUserId: login.user.id,
      postId: post.postId,
      messageId: message.messageId,
    }, null, 2));
  } finally {
    await cleanupSmokeArtifacts({ postId, messageId });
  }
}

async function cleanupSmokeArtifacts({ postId, messageId }: { postId?: string; messageId?: string }) {
  await requestJson("/api/dev/cleanup-smoke", { method: "POST", body: JSON.stringify({}) }).catch(() => null);

  const db = getPrisma();

  if (db && postId) {
    await db.post.deleteMany({
      where: {
        OR: [
          { id: postId },
          { caption: { contains: "Smoke test post" } }
        ]
      }
    });
  }

  mutateDemoStore((store) => {
    const testTextPatterns = [
      "Smoke test",
      "QA ",
      "API scan",
      "API message scan",
      "Codex live metrics",
      "Should fail",
      "Automated QA",
      "Profile Scan",
      "Scan User",
      "feedback QA",
      "Useful community note"
    ];
    const isTestText = (value?: string | null) => testTextPatterns.some((pattern) => value?.includes(pattern));

    store.feedPosts = store.feedPosts.filter((post) => post.id !== postId && !isTestText(post.caption));
    const smokeMessageTexts = new Set(["Smoke test message", "QA message smoke", "API chat smoke", "API message scan"]);
    store.messages = store.messages.filter((message) => message.id !== messageId && !smokeMessageTexts.has(message.text));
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
