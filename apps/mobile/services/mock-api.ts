import { communityQuestions, events, feedPosts, getAnswersForQuestionId, getCommentsForPostId, getPersonById, getPostById, homePayload, peopleCards, questionCategories, services } from "@/constants/mock-data";
import {
  createFeedPostInApi,
  createPostCommentInApi,
  createAnswerInApi,
  createEventInApi,
  createQuestionInApi,
  createServiceInApi,
  likePostInApi,
  followProfileInApi,
  connectProfileInApi,
  createReportInApi,
  saveItemInApi,
  resetDemoDataInApi,
  fetchApiHealth,
  fetchDemoSummaryInApi,
  fetchDemoInspectorInApi,
  applyDemoPresetInApi,
  hasConfiguredApi,
  fetchEventFromApi,
  fetchEventsFromApi,
  fetchFeedFromApi,
  fetchFeedPostFromApi,
  fetchHomeFromApi,
  fetchNotificationsFromApi,
  fetchPostCommentsFromApi,
  fetchProfileFromApi,
  fetchQuestionAnswersFromApi,
  fetchQuestionFromApi,
  fetchPeopleFromApi,
  fetchQuestionsFromApi,
  fetchSavedFromApi,
  fetchServiceFromApi,
  fetchServicesFromApi,
  getCurrentFilters,
  markNotificationsReadInApi,
  normalizeUserProfile
} from "@/services/api";
import { getAuthToken } from "@/services/auth-token";
import { useAppStore } from "@/store/app-store";
import { sortEventsForDemo, sortFeedForDemo, sortPeopleForDemo, sortQuestionsForDemo, sortServicesForDemo } from "@/lib/demo-relevance";
import { resolveNotification, resolveSavedEntry } from "@/lib/entity-resolution";
import type { CommunityAnswer, CommunityQuestion, EventItem, FeedPost, PersonCard, PostComment, SavedEntry, ServiceItem } from "@/types";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function canUseAuthenticatedApi() {
  return hasConfiguredApi() && Boolean(await getAuthToken());
}

function localReportTargetExists(target: { entityType: string; entityId: string }) {
  const state = useAppStore.getState();
  const entityType = target.entityType === "person" ? "profile" : target.entityType;
  const entityId = target.entityId;

  if (entityType === "profile") {
    return peopleCards.some((person) => person.id === entityId || person.profile.id === entityId || person.profile.id.replace(/^u/, "") === entityId);
  }
  if (entityType === "post") {
    return feedPosts.some((post) => post.id === entityId) || state.draftedPosts.some((post) => post.id === entityId);
  }
  if (entityType === "question") {
    return communityQuestions.some((question) => question.id === entityId) || state.draftedQuestions.some((question) => question.id === entityId);
  }
  if (entityType === "event") {
    return events.some((event) => event.id === entityId) || state.draftedEvents.some((event) => event.id === entityId);
  }
  if (entityType === "service") {
    return services.some((service) => service.id === entityId) || state.draftedServices.some((service) => service.id === entityId);
  }

  return false;
}

export async function fetchHome() {
  await delay(120);
  const { city, country } = getCurrentFilters();
  try {
    return await fetchHomeFromApi(city, country);
  } catch {
    return {
      ...homePayload,
      nearYouQuestion: sortQuestionsForDemo(communityQuestions, city)[0] ?? homePayload.nearYouQuestion,
      recommendedServices: sortServicesForDemo(services, city).slice(0, homePayload.recommendedServices.length),
      upcomingEvents: sortEventsForDemo(events, city).slice(0, homePayload.upcomingEvents.length),
      communityFeed: sortFeedForDemo(feedPosts, city, country).slice(0, homePayload.communityFeed.length)
    };
  }
}

export async function fetchFeed() {
  await delay(120);
  const { city, country } = getCurrentFilters();
  try {
    return sortFeedForDemo(await fetchFeedFromApi(city, country), city, country);
  } catch {
    return sortFeedForDemo(feedPosts, city, country);
  }
}

export async function fetchQuestions() {
  await delay(120);
  const { city, language } = getCurrentFilters();
  try {
    return await fetchQuestionsFromApi(city, language);
  } catch {
    return sortQuestionsForDemo(communityQuestions, city, language);
  }
}

export async function fetchServices() {
  await delay(120);
  const { city } = getCurrentFilters();
  try {
    return await fetchServicesFromApi(city);
  } catch {
    return sortServicesForDemo(services, city);
  }
}

export async function fetchEvents() {
  await delay(120);
  const { city } = getCurrentFilters();
  try {
    return await fetchEventsFromApi(city);
  } catch {
    return sortEventsForDemo(events, city);
  }
}

export async function fetchPeople() {
  await delay(120);
  const { city, language } = getCurrentFilters();
  try {
    return await fetchPeopleFromApi(city, language);
  } catch {
    return sortPeopleForDemo(peopleCards, city, language);
  }
}

export async function fetchNotifications() {
  await delay(120);
  const { profile } = useAppStore.getState();
  try {
    if (!(await canUseAuthenticatedApi())) {
      throw new Error("Missing authenticated API session");
    }
    return (await fetchNotificationsFromApi(profile.id)).map(resolveNotification);
  } catch {
    return [
      resolveNotification({
        id: "n1",
        type: "answer",
        entityType: "question",
        entityId: "q1",
        title: "Sara answered your question",
        body: "A new answer was added to your Oslo restaurant question.",
        createdAt: "2026-03-31T11:20:00.000Z",
        read: false
      }),
      resolveNotification({
        id: "n2",
        type: "event",
        entityType: "event",
        entityId: "e3",
        title: "New event near you",
        body: "A Kurdish family picnic was added in Copenhagen.",
        createdAt: "2026-03-31T12:00:00.000Z",
        read: true
      })
    ];
  }
}

export async function markNotificationReadAction(notificationId?: string) {
  await delay(50);
  try {
    if (!(await canUseAuthenticatedApi())) {
      return;
    }
    await markNotificationsReadInApi(useAppStore.getState().profile.id, notificationId);
  } catch {
    // Local read state remains the fallback.
  }
}

export async function fetchSavedItems() {
  await delay(120);
  const { profile } = useAppStore.getState();
  try {
    if (!(await canUseAuthenticatedApi())) {
      throw new Error("Missing authenticated API session");
    }
    return (await fetchSavedFromApi(profile.id)).map(resolveSavedEntry);
  } catch {
    return [
      resolveSavedEntry({ id: "save-1", userId: "self", entityType: "event", entityId: "e1", createdAt: "2026-03-31T10:00:00.000Z" }),
      resolveSavedEntry({ id: "save-2", userId: "self", entityType: "service", entityId: "s1", createdAt: "2026-03-31T10:10:00.000Z" })
    ];
  }
}

function toCategory(label: string) {
  const existing = questionCategories.find((item) => item.label.toLowerCase() === label.toLowerCase() || item.id === label.toLowerCase());
  return existing ?? { id: label.toLowerCase().replace(/\s+/g, "-"), label };
}

function toEventDateParts(dateLabel: string) {
  const [day, month] = dateLabel.split(" ");
  if (!day || !month) {
    return { dayLabel: "--", monthLabel: "NOW" };
  }

  return {
    dayLabel: day,
    monthLabel: month.slice(0, 3).toUpperCase()
  };
}

function getDefaultEventStartsAt() {
  const date = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  date.setHours(19, 0, 0, 0);
  return date.toISOString();
}

function formatEventDateLabel(startsAt: string) {
  const date = new Date(startsAt);
  if (Number.isNaN(date.getTime())) {
    return "Date pending";
  }

  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "long" });
}

export async function createQuestion(input: {
  title: string;
  body: string;
  categoryLabel: string;
}): Promise<CommunityQuestion> {
  await delay(120);
  const state = useAppStore.getState();

  try {
    if (!(await canUseAuthenticatedApi())) {
      throw new Error("Missing authenticated API session");
    }
    const data = await createQuestionInApi({
      userId: state.profile.id,
      title: input.title,
      body: input.body,
      category: input.categoryLabel,
      city: state.city,
      country: state.country,
      language: state.language
    });

    return {
      id: data.id,
      author: state.profile,
      title: data.title,
      body: data.body,
      category: toCategory(data.category),
      city: data.city,
      country: data.country,
      createdAtLabel: "Just now",
      answersCount: data.answersCount ?? 0
    };
  } catch {
    return {
      id: `draft-question-${Date.now()}`,
      author: state.profile,
      title: input.title,
      body: input.body,
      category: toCategory(input.categoryLabel),
      city: state.city,
      country: state.country,
      createdAtLabel: "Just now",
      answersCount: 0
    };
  }
}

export async function createPost(input: {
  caption: string;
  mediaUrl?: string;
}): Promise<FeedPost> {
  await delay(120);
  const state = useAppStore.getState();

  try {
    if (!(await canUseAuthenticatedApi())) {
      throw new Error("Missing authenticated API session");
    }
    const normalizedMediaUrl = input.mediaUrl?.trim();
    const data = await createFeedPostInApi({
      userId: state.profile.id,
      caption: input.caption,
      ...(normalizedMediaUrl ? { mediaUrl: normalizedMediaUrl } : {}),
      type: normalizedMediaUrl ? "image" : "status",
      city: state.city,
      country: state.country,
      language: state.language
    });

    return {
      id: data.id,
      author: state.profile,
      media: data.mediaUrl ?? undefined,
      caption: data.caption,
      createdAt: data.createdAt ?? new Date().toISOString(),
      likes: data.likes ?? 0,
      comments: data.comments ?? 0,
      type: data.type === "status" ? "text" : "image"
    };
  } catch {
    return {
      id: `draft-post-${Date.now()}`,
      author: state.profile,
      media: input.mediaUrl,
      caption: input.caption,
      createdAt: new Date().toISOString(),
      likes: 0,
      comments: 0,
      type: input.mediaUrl ? "image" : "text"
    };
  }
}

export async function createEvent(input: {
  title: string;
  description: string;
  category: string;
}): Promise<EventItem> {
  await delay(120);
  const state = useAppStore.getState();
  const startsAt = getDefaultEventStartsAt();

  try {
    if (!(await canUseAuthenticatedApi())) {
      throw new Error("Missing authenticated API session");
    }
    const data = await createEventInApi({
      userId: state.profile.id,
      title: input.title,
      description: input.description,
      category: input.category,
      city: state.city,
      country: state.country,
      language: state.language,
      startsAt
    });

    const dateLabel = data.dateLabel ?? formatEventDateLabel(startsAt);
    return {
      id: data.id,
      title: data.title,
      description: data.description,
      city: data.city,
      country: data.country,
      dateLabel,
      attendees: data.attendees ?? 1,
      coverImage: data.coverImage ?? events[0]?.coverImage ?? "",
      category: data.category ?? input.category,
      ...toEventDateParts(dateLabel)
    };
  } catch {
    return {
      id: `draft-event-${Date.now()}`,
      title: input.title,
      description: input.description,
      city: state.city,
      country: state.country,
      dateLabel: formatEventDateLabel(startsAt),
      ...toEventDateParts(formatEventDateLabel(startsAt)),
      attendees: 1,
      coverImage: events[0]?.coverImage ?? "",
      category: input.category
    };
  }
}

export async function createService(input: {
  name: string;
  description: string;
  category: string;
}): Promise<ServiceItem> {
  await delay(120);
  const state = useAppStore.getState();

  try {
    if (!(await canUseAuthenticatedApi())) {
      throw new Error("Missing authenticated API session");
    }
    const data = await createServiceInApi({
      userId: state.profile.id,
      name: input.name,
      description: input.description,
      category: input.category,
      city: state.city,
      country: state.country,
      language: state.language
    });

    return {
      id: data.id,
      name: data.name,
      description: data.description,
      category: data.category,
      city: data.city,
      country: data.country,
      rating: data.rating ?? 5,
      reviews: data.reviews ?? 0,
      verified: data.verified ?? false
    };
  } catch {
    return {
      id: `draft-service-${Date.now()}`,
      name: input.name,
      description: input.description,
      category: input.category,
      city: state.city,
      country: state.country,
      rating: 5,
      reviews: 0,
      verified: false
    };
  }
}

export async function fetchQuestionAnswers(questionId: string): Promise<CommunityAnswer[]> {
  await delay(120);
  try {
    const data = await fetchQuestionAnswersFromApi(questionId);
    const profile = useAppStore.getState().profile;
    return data.map((answer) => ({
      id: answer.id,
      questionId,
      author: normalizeUserProfile(answer.author ?? getPersonById((answer as { authorId?: string }).authorId ?? "")?.profile, profile),
      body: answer.body,
      createdAtLabel: "Just now",
      likes: answer.likes ?? 0,
      isBestAnswer: answer.isBestAnswer
    }));
  } catch {
    return getAnswersForQuestionId(questionId);
  }
}

export async function fetchFeedPostDetail(postId: string): Promise<FeedPost | undefined> {
  await delay(120);
  const state = useAppStore.getState();
  const local = state.draftedPosts.find((item) => item.id === postId);
  if (local) {
    return local;
  }

  try {
    const data = await fetchFeedPostFromApi(postId);
    return {
      id: data.id,
      author: normalizeUserProfile(data.author, state.profile),
      media: data.media ?? data.mediaUrl ?? undefined,
      caption: data.caption,
      createdAt: data.createdAt,
      likes: data.likes ?? 0,
      comments: data.comments ?? 0,
      type: data.type === "status" ? "text" : "image"
    };
  } catch {
    return getPostById(postId);
  }
}

export async function fetchFeedPostComments(postId: string): Promise<PostComment[]> {
  await delay(120);
  try {
    const data = await fetchPostCommentsFromApi(postId);
    const profile = useAppStore.getState().profile;
    return data.map((comment) => ({
      id: comment.id,
      postId,
      author: normalizeUserProfile(comment.author ?? getPersonById((comment as { authorId?: string }).authorId ?? "")?.profile, profile),
      body: comment.body,
      likes: comment.likes ?? 0,
      createdAtLabel: "Just now"
    }));
  } catch {
    return getCommentsForPostId(postId);
  }
}

export async function fetchQuestionDetail(questionId: string): Promise<CommunityQuestion | undefined> {
  await delay(120);
  const state = useAppStore.getState();
  const local = state.draftedQuestions.find((item) => item.id === questionId);
  if (local) {
    return local;
  }

  try {
    const data = await fetchQuestionFromApi(questionId);
    return {
      id: data.id,
      author: normalizeUserProfile(data.author, state.profile),
      title: data.title,
      body: data.body,
      category: toCategory(data.category),
      city: data.city,
      country: data.country,
      createdAtLabel: "Just now",
      answersCount: data.answersCount ?? 0
    };
  } catch {
    return communityQuestions.find((item) => item.id === questionId);
  }
}

export async function fetchServiceDetail(serviceId: string): Promise<ServiceItem | undefined> {
  await delay(120);
  const state = useAppStore.getState();
  const local = state.draftedServices.find((item) => item.id === serviceId);
  if (local) {
    return local;
  }

  try {
    const data = await fetchServiceFromApi(serviceId);
    return {
      id: data.id,
      name: data.name,
      description: data.description,
      category: data.category,
      city: data.city,
      country: data.country,
      rating: data.rating ?? 5,
      reviews: data.reviews ?? 0,
      verified: data.verified ?? false
    };
  } catch {
    return services.find((item) => item.id === serviceId);
  }
}

export async function fetchEventDetail(eventId: string): Promise<EventItem | undefined> {
  await delay(120);
  const state = useAppStore.getState();
  const local = state.draftedEvents.find((item) => item.id === eventId);
  if (local) {
    return local;
  }

  try {
    const data = await fetchEventFromApi(eventId);
    const dateLabel = data.dateLabel ?? "Date pending";
    return {
      id: data.id,
      title: data.title,
      description: data.description,
      city: data.city,
      country: data.country,
      dateLabel,
      attendees: data.attendees ?? 1,
      coverImage: data.coverImage ?? events[0]?.coverImage ?? "",
      category: data.category,
      ...toEventDateParts(dateLabel)
    };
  } catch {
    return events.find((item) => item.id === eventId);
  }
}

export async function fetchPersonDetail(personId: string): Promise<PersonCard | undefined> {
  await delay(120);
  const local = getPersonById(personId);
  if (local) {
    return local;
  }

  const state = useAppStore.getState();
  try {
    const profile = await fetchProfileFromApi(personId.replace(/^api-person-/, ""));
    const normalizedProfile = normalizeUserProfile(profile, state.profile);
    return {
      id: personId.startsWith("api-person-") ? personId : `api-person-${normalizedProfile.id}`,
      profile: normalizedProfile,
      distanceLabel: normalizedProfile.city === state.city ? `Nearby in ${normalizedProfile.city}` : "Community member",
      sharedReason: normalizedProfile.languages.includes(state.language) ? `Speaks ${state.language}` : "Shared community interests"
    };
  } catch {
    return undefined;
  }
}

export async function createQuestionAnswer(questionId: string, body: string): Promise<CommunityAnswer> {
  await delay(120);
  const state = useAppStore.getState();

  try {
    if (!(await canUseAuthenticatedApi())) {
      throw new Error("Missing authenticated API session");
    }
    const data = await createAnswerInApi(questionId, { body, userId: state.profile.id });
    return {
      id: data.id,
      questionId,
      author: state.profile,
      body: data.body,
      createdAtLabel: "Just now",
      likes: data.likes ?? 0,
      isBestAnswer: false
    };
  } catch {
    return {
      id: `draft-answer-${Date.now()}`,
      questionId,
      author: state.profile,
      body,
      createdAtLabel: "Just now",
      likes: 0,
      isBestAnswer: false
    };
  }
}

export async function createFeedPostComment(postId: string, body: string): Promise<PostComment> {
  await delay(120);
  const state = useAppStore.getState();

  try {
    if (!(await canUseAuthenticatedApi())) {
      throw new Error("Missing authenticated API session");
    }
    const data = await createPostCommentInApi(postId, { body, userId: state.profile.id });
    return {
      id: data.id,
      postId,
      author: state.profile,
      body: data.body,
      likes: data.likes ?? 0,
      createdAtLabel: "Just now"
    };
  } catch {
    return {
      id: `draft-post-comment-${Date.now()}`,
      postId,
      author: state.profile,
      body,
      likes: 0,
      createdAtLabel: "Just now"
    };
  }
}

export async function togglePostLikeAction(postId: string) {
  await delay(80);
  const state = useAppStore.getState();
  const nextLiked = !state.likedPostIds.includes(postId);
  try {
    if (!(await canUseAuthenticatedApi())) {
      throw new Error("Missing authenticated API session");
    }
    await likePostInApi(postId, state.profile.id, nextLiked);
  } catch {
    // Local-first fallback stays in the app store.
  }

  useAppStore.getState().toggleLikedPost(postId);
}

export async function toggleProfileFollowAction(profileId: string) {
  await delay(80);
  const state = useAppStore.getState();
  const nextFollowing = !state.followedProfileIds.includes(profileId);
  try {
    if (!(await canUseAuthenticatedApi())) {
      throw new Error("Missing authenticated API session");
    }
    await followProfileInApi(profileId, state.profile.id, nextFollowing);
  } catch {
    // Local-first fallback stays in the app store.
  }

  useAppStore.getState().toggleFollowProfile(profileId);
}

export async function toggleProfileConnectAction(profileId: string) {
  await delay(80);
  const state = useAppStore.getState();
  try {
    if (!(await canUseAuthenticatedApi())) {
      throw new Error("Missing authenticated API session");
    }
    await connectProfileInApi(profileId, state.profile.id);
  } catch {
    // Local-first fallback stays in the app store.
  }

  useAppStore.getState().toggleConnectProfile(profileId);
}

export async function saveEntityAction(entry: Omit<SavedEntry, "id" | "createdAt">): Promise<{ saved: boolean }> {
  await delay(80);
  const state = useAppStore.getState();
  const person = entry.entityType === "person" || entry.entityType === "profile" ? getPersonById(entry.entityId) : undefined;
  const normalizedTarget = person ? { ...entry, entityType: "person" as const, entityId: person.profile.id } : entry;
  const normalizedEntry = { ...normalizedTarget, userId: state.profile.id };
  const localExists = state.savedEntries.some(
    (item) => item.userId === normalizedEntry.userId && item.entityType === normalizedEntry.entityType && item.entityId === normalizedEntry.entityId
  );
  const desiredSaved = !localExists;
  let nextSaved = desiredSaved;

  try {
    if (!(await canUseAuthenticatedApi())) {
      throw new Error("Missing authenticated API session");
    }
    const result = await saveItemInApi(normalizedEntry);
    const apiSaved = !Boolean(result?.removed);
    if (apiSaved !== desiredSaved) {
      const retryResult = await saveItemInApi(normalizedEntry);
      nextSaved = !Boolean(retryResult?.removed);
    } else {
      nextSaved = apiSaved;
    }
  } catch {
    // Local-first fallback stays in the app store.
  }

  const latestState = useAppStore.getState();
  const isLocallySaved = latestState.savedEntries.some(
    (item) => item.userId === normalizedEntry.userId && item.entityType === normalizedEntry.entityType && item.entityId === normalizedEntry.entityId
  );
  if (isLocallySaved !== nextSaved) {
    latestState.toggleSavedEntry(normalizedEntry);
  }

  return { saved: nextSaved };
}

export async function submitReportAction(target: { entityType: string; entityId: string }, reason: string) {
  await delay(80);
  const state = useAppStore.getState();
  let usedAuthenticatedApi = false;
  try {
    if (!(await canUseAuthenticatedApi())) {
      throw new Error("Missing authenticated API session");
    }
    usedAuthenticatedApi = true;
    await createReportInApi({
      reporterId: state.profile.id,
      entityType: target.entityType,
      entityId: target.entityId,
      reason
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const canUseLocalFallback =
      !usedAuthenticatedApi ||
      /missing authenticated api session|failed to fetch|network request failed|load failed|aborted/i.test(message) ||
      (/report target not found/i.test(message) && localReportTargetExists(target));
    if (!canUseLocalFallback) {
      throw error;
    }
  }

  useAppStore.getState().reportUser(target.entityId, reason);
}

export async function resetDemoData() {
  await delay(80);
  try {
    await resetDemoDataInApi();
  } catch {
    // Local reset in settings remains the primary fallback.
  }
}

export async function getApiStatus() {
  await delay(80);

  if (!hasConfiguredApi()) {
    return {
      configured: false,
      reachable: false,
      service: "KurdLove-api",
      modeLabel: "Device data mode",
      counts: null
    };
  }

  try {
    const health = await fetchApiHealth();
    const summary = await fetchDemoSummaryInApi();
    return {
      configured: true,
      reachable: true,
      service: health.service,
      modeLabel: "API connected with device sync",
      timestamp: health.timestamp,
      demoStoreFile: health.demoStoreFile,
      counts: summary.counts
    };
  } catch {
    return {
      configured: true,
      reachable: false,
      service: "KurdLove-api",
      modeLabel: "API configured, device sync active",
      counts: null
    };
  }
}

export async function applyDemoPreset(scenario: "fresh-user" | "busy-community" | "events-heavy" | "services-heavy") {
  await delay(80);
  try {
    await applyDemoPresetInApi(scenario);
  } catch {
    // Local scenario application in the app store remains the fallback.
  }
}

export async function fetchDemoInspector() {
  await delay(80);
  try {
    const inspector = await fetchDemoInspectorInApi();
    return {
      ...inspector,
      notifications: inspector.notifications.map(resolveNotification),
      savedItems: inspector.savedItems.map(resolveSavedEntry)
    };
  } catch {
    return {
      feedPosts: feedPosts.slice(0, 6).map((item) => ({
        id: item.id,
        caption: item.caption,
        city: "Oslo",
        country: "Norway",
        likes: item.likes,
        comments: item.comments,
        createdAt: item.createdAt
      })),
      questions: communityQuestions.slice(0, 6).map((item) => ({
        id: item.id,
        title: item.title,
        category: item.category.label,
        city: item.city,
        country: item.country,
        answersCount: item.answersCount,
        createdAt: item.createdAtLabel
      })),
      events: events.slice(0, 6).map((item) => ({
        id: item.id,
        title: item.title,
        category: item.category,
        city: item.city,
        country: item.country,
        attendees: item.attendees,
        dateLabel: item.dateLabel
      })),
      services: services.slice(0, 6).map((item) => ({
        id: item.id,
        name: item.name,
        category: item.category,
        city: item.city,
        country: item.country,
        rating: item.rating,
        reviews: item.reviews,
        verified: item.verified
      })),
      notifications: [
        resolveNotification({
          id: "n1",
          type: "answer",
          entityType: "question",
          entityId: "q1",
          title: "Sara answered your question",
          body: "A new answer was added to your Oslo restaurant question.",
          read: false,
          createdAt: "2026-03-31T11:20:00.000Z"
        }),
        resolveNotification({
          id: "n2",
          type: "event",
          entityType: "event",
          entityId: "e3",
          title: "New event near you",
          body: "A Kurdish family picnic was added in Copenhagen.",
          read: true,
          createdAt: "2026-03-31T12:00:00.000Z"
        })
      ],
      savedItems: [
        resolveSavedEntry({
          id: "save-1",
          userId: "self",
          entityType: "event",
          entityId: "e1",
          createdAt: "2026-03-31T10:00:00.000Z"
        }),
        resolveSavedEntry({
          id: "save-2",
          userId: "self",
          entityType: "service",
          entityId: "s1",
          createdAt: "2026-03-31T10:10:00.000Z"
        })
      ]
    };
  }
}
