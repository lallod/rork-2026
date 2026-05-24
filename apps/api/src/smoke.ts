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

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

async function main() {
  let postId: string | undefined;
  let feedPostId: string | undefined;
  let messageId: string | undefined;
  let sharedEventMessageId: string | undefined;
  let serviceId: string | undefined;
  let authOwnedServiceId: string | undefined;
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

  try {
    const health = await requestJson<{ status: string }>("/api/health");
    assert(health.status === "ok", "Health endpoint did not return ok");

    const login = await requestJson<{ token: string; user: { id: string } }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "demo@kurdlove.app", password: "password123" }),
    });
    assert(login.token, "Login response is missing token");
    assert(login.user.id, "Login response is missing user id");
    authUserId = login.user.id;

    const authMe = await requestJson<{ user: { id: string; email: string } }>("/api/auth/me", {
      headers: {
        Authorization: `Bearer ${login.token}`,
      },
    });
    assert(authMe.user.id === login.user.id, "Authenticated user does not match login user");

    const unauthenticatedMutationStatuses = await Promise.all([
      requestStatus("/api/feed", {
        method: "POST",
        body: JSON.stringify({ userId: login.user.id, caption: "Smoke test unauthenticated feed post" }),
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
          startsAt: "2026-06-14T21:00:00"
        }),
      }),
    ]);
    assert(
      unauthenticatedMutationStatuses.every((status) => status === 401),
      `Unauthenticated mutations should return 401, got ${unauthenticatedMutationStatuses.join(", ")}`
    );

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
    const registeredCurrentUser = await requestJson<{ user: { id: string; interests: string[] } }>("/api/current-user", {
      headers: {
        Authorization: `Bearer ${registration.token}`,
      },
    });
    assert(registeredCurrentUser.user.id === registeredUserId, "Registered current user does not match session");
    assert(registeredCurrentUser.user.interests.length >= 3, "Registered user should start with enough profile interests to save onboarding");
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

    const authHeaders = {
      Authorization: `Bearer ${login.token}`,
    };
    const db = getPrisma();
    if (db) {
      const [membershipSnapshot, settingsSnapshot, followSnapshot, connectionSnapshot] = await Promise.all([
        db.membership.findUnique({ where: { userId: login.user.id }, select: { plan: true, status: true, renewsAt: true } }),
        db.userSettings.findUnique({ where: { userId: login.user.id }, select: { city: true } }),
        db.profileFollow.findUnique({ where: { followerId_followingId: { followerId: login.user.id, followingId: "u2" } }, select: { id: true } }),
        db.profileConnection.findUnique({ where: { actorId_targetId: { actorId: login.user.id, targetId: "u2" } }, select: { id: true } })
      ]);
      previousMembership = membershipSnapshot;
      previousSettingsCity = settingsSnapshot?.city ?? null;
      previousFollow = Boolean(followSnapshot);
      previousConnection = Boolean(connectionSnapshot);
    }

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

    const lowercaseCityQuestions = await requestJson<{ data: { id: string; title: string }[] }>("/api/questions?city=oslo&language=english");
    assert(lowercaseCityQuestions.data.length > 0, "Questions city/language filters should be case-insensitive");

    const lowercaseCityServices = await requestJson<{ data: { id: string; name: string }[] }>("/api/services?city=oslo");
    assert(lowercaseCityServices.data.length > 0, "Services city filter should be case-insensitive");

    const lowercaseCityEvents = await requestJson<{ data: { id: string; title: string }[] }>("/api/events?city=oslo");
    assert(lowercaseCityEvents.data.length > 0, "Events city filter should be case-insensitive");

    const lowercaseCityProfiles = await requestJson<{ data: { id: string; name: string }[] }>("/api/profiles/discover?city=oslo&language=english");
    assert(lowercaseCityProfiles.data.length > 0, "Profile discovery city/language filters should be case-insensitive");

    const profileUpdate = await requestJson<{ user: { name: string; age: number; aboutMe?: string; hometown?: string; region?: string } }>("/api/current-user", {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({
        name: currentUser.user.name,
        age: 31,
        aboutMe: "Smoke profile about text",
        region: "Smoke Region",
        hometown: "Smoke Hometown"
      }),
    });
    assert(profileUpdate.user.name === currentUser.user.name, "Profile update response is invalid");
    assert(profileUpdate.user.age === 31, "Profile update did not persist age");
    assert(profileUpdate.user.aboutMe === "Smoke profile about text", "Profile update did not persist aboutMe");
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

    const connection = await requestJson<{ data: { actorId: string; profileId: string; connected: boolean } }>("/api/profiles/u2/connect", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof" }),
    });
    assert(connection.data.actorId === login.user.id, "Profile connect trusted body userId over auth user");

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

    const like = await requestJson<{ data: { actorId: string } }>(`/api/feed/${feedPost.data.id}/like`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", liked: true }),
    });
    assert(like.data.actorId === login.user.id, "Feed like trusted body userId over auth user");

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

    const serviceReview = await requestJson<{ review: { authorId: string } }>(`/api/services/providers/${service.provider.id}/reviews`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        userId: "u-body-spoof",
        rating: 5,
        body: "Smoke test auth-owned service review"
      }),
    });
    assert(serviceReview.review.authorId === login.user.id, "Service review trusted body userId over auth user");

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
    const createdEvent = await requestJson<{ data: { id: string; organizerId: string; dateLabel: string; timeLabel?: string; coverImage?: string }; event: { time?: string; cover?: string } }>("/api/events", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        userId: "u-body-spoof",
        title: "Smoke test auth-owned event",
        description: "Smoke test event description",
        category: "Community",
        city: "Oslo",
        coverImageUrl: smokeEventCoverImageUrl,
        startsAt: "2026-06-14T21:00:00"
      }),
    });
    assert(createdEvent.data.id, "Create event response is missing id");
    assert(createdEvent.data.organizerId === login.user.id, "Event creation trusted body userId over auth user");
    assert(createdEvent.data.dateLabel !== "Coming soon", "Event creation returned placeholder date label");
    assert(createdEvent.data.timeLabel === "9:00 PM", "Event creation did not preserve the startsAt time label");
    assert(createdEvent.event.time === "9:00 PM", "Rork event response did not preserve the startsAt time");
    assert(createdEvent.data.coverImage === smokeEventCoverImageUrl, "Event creation did not preserve the submitted cover image");
    assert(createdEvent.event.cover === smokeEventCoverImageUrl, "Rork event response did not preserve the submitted cover image");
    createdEventId = createdEvent.data.id;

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
        startsAt: "2026-06-14T21:00:00"
      }),
    });
    assert(invalidEventCoverStatus === 400, "Invalid event cover image URL did not return 400");

    const smokeMediaUri = "file:///smoke/voice-message.m4a";
    const message = await requestJson<{ messageId: string; data?: { type?: string; mediaUri?: string } }>("/api/messages", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ senderId: "u-body-spoof", recipientId: "u2", text: "Smoke test message", type: "voice", mediaUri: smokeMediaUri }),
    });
    assert(message.messageId, "Send message response is missing messageId");
    assert(message.data?.type === "voice", "Send message response did not preserve message type");
    assert(message.data?.mediaUri === smokeMediaUri, "Send message response did not preserve mediaUri");
    messageId = message.messageId;

    const messageThread = await requestJson<{ data: { id: string; mediaUri?: string; type?: string }[] }>(
      `/api/messages/u2?userId=${encodeURIComponent(login.user.id)}`,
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
        recipientId: "u2",
        text: "Smoke test shared event",
        sharedEventId: createdEvent.data.id
      }),
    });
    assert(sharedEventMessage.messageId, "Shared event message response is missing messageId");
    assert(sharedEventMessage.data?.sharedEventId === createdEvent.data.id, "Shared event message did not preserve sharedEventId");
    sharedEventMessageId = sharedEventMessage.messageId;

    const recipientNotifications = await requestJson<{
      data: { userId: string; type: string; entityType?: string; entityId?: string; body: string }[];
    }>("/api/notifications?userId=u2");
    const messageNotification = recipientNotifications.data.find((notification) => notification.body === "Smoke test message");
    assert(messageNotification, "Recipient did not receive a message notification");
    assert(messageNotification.userId === "u2", "Message notification was assigned to the wrong user");
    assert(messageNotification.type === "connect", "Message notification did not use connect type");
    assert(messageNotification.entityType === "profile", "Message notification did not point to a profile");
    assert(messageNotification.entityId === login.user.id, "Message notification did not point to the sender profile");
    const sharedEventNotification = recipientNotifications.data.find((notification) => notification.body === "Smoke test shared event");
    assert(sharedEventNotification, "Recipient did not receive a shared event notification");
    assert(sharedEventNotification.type === "event", "Shared event notification did not use event type");
    assert(sharedEventNotification.entityType === "event", "Shared event notification did not point to an event");
    assert(sharedEventNotification.entityId === createdEvent.data.id, "Shared event notification did not point to the shared event");

    const missingNotificationStatus = await requestStatus("/api/notifications/read", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", notificationId: "missing-smoke-notification" }),
    });
    assert(missingNotificationStatus === 404, "Missing notification read did not return 404");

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

    const rsvp = await requestJson<{ event: { id: string; isRsvp?: boolean } }>(`/api/events/${eventId}/rsvp`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ userId: "u-body-spoof", isRsvp: true }),
    });
    assert(rsvp.event.id === eventId, "RSVP response event id does not match");
    assert(rsvp.event.isRsvp === true, "RSVP response did not return authenticated user's RSVP state");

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
      questionId: question.data.id,
      createdEventId: createdEvent.data.id,
      messageId: message.messageId,
      sharedEventMessageId,
    }, null, 2));
  } finally {
    await cleanupSmokeArtifacts({ postId, feedPostId, messageId, sharedEventMessageId, serviceId, authOwnedServiceId, questionId, createdEventId, rsvpEventId, authUserId, registeredUserId, previousFollow, previousConnection, previousEventRsvp, previousMembership, previousSettingsCity });
  }
}

async function cleanupSmokeArtifacts({
  postId,
  feedPostId,
  messageId,
  sharedEventMessageId,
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
  previousSettingsCity
}: {
  postId?: string;
  feedPostId?: string;
  messageId?: string;
  sharedEventMessageId?: string;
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
}) {
  await requestJson("/api/dev/cleanup-smoke", { method: "POST", body: JSON.stringify({}) }).catch(() => null);

  const db = getPrisma();

  if (db) {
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
          { text: { contains: "Smoke test message" } },
          { text: { contains: "Smoke test shared event" } }
        ].filter((item): item is NonNullable<typeof item> => Boolean(item))
      }
    });
    await db.serviceReview.deleteMany({
      where: {
        serviceId: { in: [serviceId, authOwnedServiceId].filter((id): id is string => Boolean(id)) }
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
  }

  mutateDemoStore((store) => {
    const testTextPatterns = [
      "Smoke test",
      "smoke",
      "Media contract",
      "QA ",
      "API scan",
      "API message scan",
      "Codex live metrics",
      "Should fail",
      "Automated QA",
      "Automated",
      "Profile Scan",
      "Scan User",
      "feedback QA",
      "backend normalization check",
      "Shared an image",
      "Voice message",
      "I found something you might like.",
      "Useful community note",
      "Premium self-care services for dates, events and everyday confidence."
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
    const smokeMessageTexts = new Set(["Smoke test message", "Smoke test shared event", "QA message smoke", "API chat smoke", "API message scan"]);
    store.messages = store.messages.filter((message) => message.id !== messageId && message.id !== sharedEventMessageId && !smokeMessageTexts.has(message.text));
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
