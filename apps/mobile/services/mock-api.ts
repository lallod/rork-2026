import { communityQuestions, events, feedPosts, getAnswersForQuestionId, getCommentsForPostId, getEventById, getPersonById, getPostById, getQuestionById, getRecentISOString, getServiceById, homePayload, peopleCards, questionCategories, services } from "@/constants/mock-data";
import {
  createFeedPostInApi,
  createPostCommentInApi,
  createAnswerInApi,
  createEventInApi,
  createQuestionInApi,
  createServiceInApi,
  createServiceMessageInApi,
  createServiceReviewInApi,
  likePostInApi,
  followProfileInApi,
  connectProfileInApi,
  createReportInApi,
  saveItemInApi,
  resetDemoDataInApi,
  toggleEventRsvpInApi,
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
  fetchServiceReviewsFromApi,
  fetchServicesFromApi,
  getCurrentFilters,
  markNotificationsReadInApi,
  normalizeUserProfile,
  uploadMediaInApi
} from "@/services/api";
import { getAuthToken } from "@/services/auth-token";
import { useAppStore } from "@/store/app-store";
import { ALLOW_LOCAL_DATA_FALLBACK } from "@/lib/demo-access";
import { sortEventsForDemo, sortFeedForDemo, sortPeopleForDemo, sortQuestionsForDemo, sortServicesForDemo } from "@/lib/demo-relevance";
import { resolveNotification, resolveSavedEntry } from "@/lib/entity-resolution";
import type { CommunityAnswer, CommunityQuestion, EventItem, FeedPost, PersonCard, PostComment, SavedEntry, ServiceItem, ServiceReview } from "@/types";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const localServiceReviews: ServiceReview[] = [
  {
    id: "local-sr-1",
    serviceId: "s1",
    authorId: "u1",
    rating: 5,
    body: "Clear communication and fast document translation.",
    createdAt: getRecentISOString(1, 12, 10),
    status: "published"
  },
  {
    id: "local-sr-2",
    serviceId: "s2",
    authorId: "u2",
    rating: 5,
    body: "Clean cut and easy to arrange through chat.",
    createdAt: getRecentISOString(1, 12, 40),
    status: "published"
  }
];

async function canUseAuthenticatedApi() {
  return hasConfiguredApi() && Boolean(await getAuthToken());
}

async function shouldUseLocalAuthFallback() {
  return ALLOW_LOCAL_DATA_FALLBACK && !(hasConfiguredApi() && Boolean(await getAuthToken()));
}

async function shouldUseLocalReadFallback() {
  return ALLOW_LOCAL_DATA_FALLBACK && !(hasConfiguredApi() && Boolean(await getAuthToken()));
}

async function ensureLocalWriteFallback(error: unknown) {
  if (!(await shouldUseLocalAuthFallback())) {
    throw error;
  }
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
  } catch (error) {
    if (!(await shouldUseLocalReadFallback())) {
      throw error;
    }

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
  } catch (error) {
    if (!(await shouldUseLocalReadFallback())) {
      throw error;
    }

    return sortFeedForDemo(feedPosts, city, country);
  }
}

export async function fetchQuestions() {
  await delay(120);
  const { city, language } = getCurrentFilters();
  try {
    return await fetchQuestionsFromApi(city, language);
  } catch (error) {
    if (!(await shouldUseLocalReadFallback())) {
      throw error;
    }

    return sortQuestionsForDemo(communityQuestions, city, language);
  }
}

export async function fetchServices() {
  await delay(120);
  const { city } = getCurrentFilters();
  try {
    return await fetchServicesFromApi(city);
  } catch (error) {
    if (!(await shouldUseLocalReadFallback())) {
      throw error;
    }

    return sortServicesForDemo(services, city);
  }
}

export async function fetchEvents() {
  await delay(120);
  const { city } = getCurrentFilters();
  try {
    return await fetchEventsFromApi(city);
  } catch (error) {
    if (!(await shouldUseLocalReadFallback())) {
      throw error;
    }

    return sortEventsForDemo(events, city);
  }
}

export async function fetchPeople() {
  await delay(120);
  const { city, language } = getCurrentFilters();
  try {
    return await fetchPeopleFromApi(city, language);
  } catch (error) {
    if (!(await shouldUseLocalReadFallback())) {
      throw error;
    }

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
  } catch (error) {
    if (!(await shouldUseLocalAuthFallback())) {
      throw error;
    }

    return [
      resolveNotification({
        id: "n1",
        type: "answer",
        entityType: "question",
        entityId: "q1",
        title: "Sara answered your question",
        body: "A new answer was added to your Oslo restaurant question.",
        createdAt: getRecentISOString(0, 11, 20),
        read: false
      }),
      resolveNotification({
        id: "n2",
        type: "event",
        entityType: "event",
        entityId: "e3",
        title: "New event near you",
        body: "A Kurdish family picnic was added in Copenhagen.",
        createdAt: getRecentISOString(0, 12),
        read: true
      })
    ];
  }
}

export async function markNotificationReadAction(notificationId?: string) {
  await delay(50);
  try {
    if (!(await canUseAuthenticatedApi())) {
      if (!(await shouldUseLocalAuthFallback())) {
        throw new Error("Missing authenticated API session");
      }
      return;
    }
    await markNotificationsReadInApi(useAppStore.getState().profile.id, notificationId);
  } catch (error) {
    await ensureLocalWriteFallback(error);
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
  } catch (error) {
    if (!(await shouldUseLocalAuthFallback())) {
      throw error;
    }

    return [
      resolveSavedEntry({ id: "save-1", userId: "self", entityType: "event", entityId: "e1", createdAt: getRecentISOString(1, 10) }),
      resolveSavedEntry({ id: "save-2", userId: "self", entityType: "service", entityId: "s1", createdAt: getRecentISOString(1, 10, 10) })
    ];
  }
}

function isFallbackSavedEntry(entry: Pick<SavedEntry, "entityType" | "entityId">) {
  return (entry.entityType === "event" && entry.entityId === "e1") || (entry.entityType === "service" && entry.entityId === "s1");
}

function getSavedEntryKey(entry: Pick<SavedEntry, "entityType" | "entityId">) {
  return `${entry.entityType}:${entry.entityId}`;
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

function formatEventTimeLabel(startsAt: string) {
  const date = new Date(startsAt);
  if (Number.isNaN(date.getTime())) {
    return "7:00 PM";
  }

  return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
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
  } catch (error) {
    if (!(await shouldUseLocalAuthFallback())) {
      throw error;
    }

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
  mediaBase64?: string;
  mediaMimeType?: string;
}): Promise<FeedPost> {
  await delay(120);
  const state = useAppStore.getState();

  try {
    if (!(await canUseAuthenticatedApi())) {
      throw new Error("Missing authenticated API session");
    }
    let normalizedMediaUrl = input.mediaUrl?.trim();
    if (input.mediaBase64) {
      const uploadedMedia = await uploadMediaInApi({
        base64: input.mediaBase64,
        mimeType: input.mediaMimeType
      });
      normalizedMediaUrl = uploadedMedia.url;
    }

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
  } catch (error) {
    if (!(await shouldUseLocalAuthFallback())) {
      throw error;
    }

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
  startsAt?: string;
  coverImageUrl?: string;
  coverImageBase64?: string;
  coverImageMimeType?: string;
}): Promise<EventItem> {
  await delay(120);
  const state = useAppStore.getState();
  const startsAt = input.startsAt ?? getDefaultEventStartsAt();

  try {
    if (!(await canUseAuthenticatedApi())) {
      throw new Error("Missing authenticated API session");
    }
    let normalizedCoverImageUrl = input.coverImageUrl?.trim();
    if (input.coverImageBase64) {
      const uploadedCoverImage = await uploadMediaInApi({
        base64: input.coverImageBase64,
        mimeType: input.coverImageMimeType
      });
      normalizedCoverImageUrl = uploadedCoverImage.url;
    }

    const data = await createEventInApi({
      userId: state.profile.id,
      title: input.title,
      description: input.description,
      category: input.category,
      city: state.city,
      country: state.country,
      language: state.language,
      startsAt,
      coverImageUrl: normalizedCoverImageUrl
    });

    const dateLabel = data.dateLabel ?? formatEventDateLabel(startsAt);
    return {
      id: data.id,
      title: data.title,
      description: data.description,
      city: data.city,
      country: data.country,
      dateLabel,
      startsAt: data.startsAt ?? startsAt,
      timeLabel: data.timeLabel ?? data.time ?? formatEventTimeLabel(startsAt),
      attendees: data.attendees ?? 1,
      coverImage: data.coverImage ?? input.coverImageUrl ?? events[0]?.coverImage ?? "",
      category: data.category ?? input.category,
      isRsvp: Boolean(data.isRsvp),
      ...toEventDateParts(dateLabel)
    };
  } catch (error) {
    if (!(await shouldUseLocalAuthFallback())) {
      throw error;
    }

    return {
      id: `draft-event-${Date.now()}`,
      title: input.title,
      description: input.description,
      city: state.city,
      country: state.country,
      dateLabel: formatEventDateLabel(startsAt),
      startsAt,
      timeLabel: formatEventTimeLabel(startsAt),
      ...toEventDateParts(formatEventDateLabel(startsAt)),
      attendees: 1,
      coverImage: input.coverImageUrl || events[0]?.coverImage || "",
      category: input.category,
      isRsvp: false
    };
  }
}

export async function createService(input: {
  name: string;
  serviceName?: string;
  description: string;
  category: string;
  profileImageUrl?: string;
  profileImageBase64?: string;
  profileImageMimeType?: string;
  coverImageUrl?: string;
  coverImageBase64?: string;
  coverImageMimeType?: string;
  priceIndication?: string;
  duration?: string;
  listingPeriod?: "day" | "week" | "month" | "year";
}): Promise<ServiceItem> {
  await delay(120);
  const state = useAppStore.getState();

  try {
    if (!(await canUseAuthenticatedApi())) {
      throw new Error("Missing authenticated API session");
    }
    let normalizedProfileImageUrl = input.profileImageUrl?.trim();
    if (input.profileImageBase64) {
      const uploadedProfileImage = await uploadMediaInApi({
        base64: input.profileImageBase64,
        mimeType: input.profileImageMimeType
      });
      normalizedProfileImageUrl = uploadedProfileImage.url;
    }

    let normalizedCoverImageUrl = input.coverImageUrl?.trim();
    if (input.coverImageBase64) {
      const uploadedCoverImage = await uploadMediaInApi({
        base64: input.coverImageBase64,
        mimeType: input.coverImageMimeType
      });
      normalizedCoverImageUrl = uploadedCoverImage.url;
    }

    const data = await createServiceInApi({
      userId: state.profile.id,
      name: input.name,
      serviceName: input.serviceName,
      description: input.description,
      category: input.category,
      city: state.city,
      country: state.country,
      language: state.language,
      profileImageUrl: normalizedProfileImageUrl,
      coverImageUrl: normalizedCoverImageUrl,
      priceIndication: input.priceIndication,
      duration: input.duration,
      listingPeriod: input.listingPeriod
    });

    return data;
  } catch (error) {
    if (!(await shouldUseLocalAuthFallback())) {
      throw error;
    }

    return {
      id: `draft-service-${Date.now()}`,
      ownerId: state.profile.id,
      name: input.name,
      description: input.description,
      category: input.category,
      city: state.city,
      country: state.country,
      rating: 5,
      reviews: 0,
      verified: false,
      profileImage: input.profileImageUrl,
      coverImage: input.coverImageUrl,
      priceIndication: input.priceIndication,
      listingPeriod: input.listingPeriod,
      listingStatus: "pending_payment",
      subcategories: [input.category],
      tags: [input.category],
      servicesOffered: [
        {
          name: input.serviceName || input.name,
          price: input.priceIndication || "Contact provider",
          duration: input.duration || undefined
        }
      ]
    };
  }
}

export async function fetchQuestionAnswers(questionId: string): Promise<CommunityAnswer[]> {
  await delay(120);
  const allowLocalReadFallback = await shouldUseLocalReadFallback();
  if (!(await canUseAuthenticatedApi()) && getQuestionById(questionId)) {
    if (!allowLocalReadFallback) {
      throw new Error("Missing authenticated API session");
    }
    return getAnswersForQuestionId(questionId);
  }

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
  } catch (error) {
    if (!allowLocalReadFallback) {
      throw error;
    }

    return getAnswersForQuestionId(questionId);
  }
}

function normalizeApiPost(data: Record<string, unknown>, profile: ReturnType<typeof useAppStore.getState>["profile"]): FeedPost {
  const media = typeof data.media === "string" ? data.media : typeof data.mediaUrl === "string" ? data.mediaUrl : undefined;

  return {
    id: String(data.id),
    author: normalizeUserProfile(data.author, profile),
    media,
    caption: String(data.caption ?? ""),
    createdAt: String(data.createdAt ?? new Date().toISOString()),
    likes: Number(data.likes ?? 0),
    comments: Number(data.comments ?? 0),
    type: data.type === "status" ? "text" : "image"
  };
}

export async function fetchFeedPostDetail(postId: string): Promise<FeedPost | undefined> {
  await delay(120);
  const state = useAppStore.getState();
  const allowLocalReadFallback = await shouldUseLocalReadFallback();
  if (allowLocalReadFallback) {
    const local = state.draftedPosts.find((item) => item.id === postId);
    if (local) {
      return local;
    }
  }

  if (!(await canUseAuthenticatedApi())) {
    if (!allowLocalReadFallback) {
      throw new Error("Missing authenticated API session");
    }
    return getPostById(postId);
  }

  try {
    const data = await fetchFeedPostFromApi(postId);
    return normalizeApiPost(data, state.profile);
  } catch (error) {
    if (!allowLocalReadFallback) {
      throw error;
    }

    return getPostById(postId);
  }
}

export async function fetchFeedPostComments(postId: string): Promise<PostComment[]> {
  await delay(120);
  const allowLocalReadFallback = await shouldUseLocalReadFallback();
  if (!(await canUseAuthenticatedApi()) && getPostById(postId)) {
    if (!allowLocalReadFallback) {
      throw new Error("Missing authenticated API session");
    }
    return getCommentsForPostId(postId);
  }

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
  } catch (error) {
    if (!allowLocalReadFallback) {
      throw error;
    }

    return getCommentsForPostId(postId);
  }
}

export async function fetchQuestionDetail(questionId: string): Promise<CommunityQuestion | undefined> {
  await delay(120);
  const state = useAppStore.getState();
  const allowLocalReadFallback = await shouldUseLocalReadFallback();
  if (allowLocalReadFallback) {
    const local = state.draftedQuestions.find((item) => item.id === questionId);
    if (local) {
      return local;
    }
  }

  if (!(await canUseAuthenticatedApi())) {
    if (!allowLocalReadFallback) {
      throw new Error("Missing authenticated API session");
    }
    return getQuestionById(questionId);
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
  } catch (error) {
    if (!allowLocalReadFallback) {
      throw error;
    }

    return getQuestionById(questionId);
  }
}

export async function fetchServiceDetail(serviceId: string): Promise<ServiceItem | undefined> {
  await delay(120);
  const state = useAppStore.getState();
  const allowLocalReadFallback = await shouldUseLocalReadFallback();
  if (allowLocalReadFallback) {
    const local = state.draftedServices.find((item) => item.id === serviceId);
    if (local) {
      return local;
    }
  }

  if (!(await canUseAuthenticatedApi())) {
    if (!allowLocalReadFallback) {
      throw new Error("Missing authenticated API session");
    }
    return getServiceById(serviceId);
  }

  try {
    const data = await fetchServiceFromApi(serviceId);
    return data;
  } catch (error) {
    if (!allowLocalReadFallback) {
      throw error;
    }

    return getServiceById(serviceId);
  }
}

export async function fetchServiceReviews(serviceId: string): Promise<ServiceReview[]> {
  await delay(120);

  try {
    return await fetchServiceReviewsFromApi(serviceId);
  } catch (error) {
    if (!(await shouldUseLocalReadFallback())) {
      throw error;
    }

    return localServiceReviews.filter((review) => review.serviceId === serviceId);
  }
}

export async function createServiceReview(serviceId: string, input: { rating: number; body: string }): Promise<ServiceReview> {
  await delay(120);
  const state = useAppStore.getState();
  const rating = Math.min(Math.max(Math.round(input.rating), 1), 5);
  const body = input.body.trim();

  try {
    if (!(await canUseAuthenticatedApi())) {
      throw new Error("Missing authenticated API session");
    }

    return await createServiceReviewInApi(serviceId, {
      rating,
      body,
      userId: state.profile.id
    });
  } catch (error) {
    if (!(await shouldUseLocalAuthFallback())) {
      throw error;
    }

    const review: ServiceReview = {
      id: `draft-service-review-${Date.now()}`,
      serviceId,
      authorId: state.profile.id,
      author: state.profile,
      rating,
      body,
      createdAt: new Date().toISOString(),
      status: "published"
    };
    localServiceReviews.unshift(review);
    return review;
  }
}

export async function sendServiceContactMessage(service: ServiceItem, text: string) {
  await delay(120);
  const body = text.trim();
  if (!body || !service.ownerId) {
    if (!(await shouldUseLocalAuthFallback())) {
      throw new Error(!body ? "Message body is required" : "Service provider is missing");
    }
    return { messageId: `local-service-message-${Date.now()}`, local: true };
  }

  try {
    if (!(await canUseAuthenticatedApi())) {
      throw new Error("Missing authenticated API session");
    }

    return await createServiceMessageInApi({
      recipientId: service.ownerId,
      text: body,
      sharedServiceId: service.id,
      sharedServiceName: service.name,
      sharedServiceImage: service.coverImage
    });
  } catch (error) {
    if (!(await shouldUseLocalAuthFallback())) {
      throw error;
    }

    return { messageId: `local-service-message-${Date.now()}`, local: true };
  }
}

export async function fetchEventDetail(eventId: string): Promise<EventItem | undefined> {
  await delay(120);
  const state = useAppStore.getState();
  const allowLocalReadFallback = await shouldUseLocalReadFallback();
  if (allowLocalReadFallback) {
    const local = state.draftedEvents.find((item) => item.id === eventId);
    if (local) {
      return { ...local, isRsvp: local.isRsvp || state.rsvpedEventIds.includes(local.id) };
    }
  }

  if (!(await canUseAuthenticatedApi())) {
    if (!allowLocalReadFallback) {
      throw new Error("Missing authenticated API session");
    }
    const seededEvent = getEventById(eventId);
    return seededEvent ? { ...seededEvent, isRsvp: state.rsvpedEventIds.includes(seededEvent.id) } : undefined;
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
      startsAt: data.startsAt,
      timeLabel: data.timeLabel,
      attendees: data.attendees ?? 1,
      coverImage: data.coverImage ?? events[0]?.coverImage ?? "",
      category: data.category,
      isRsvp: Boolean(data.isRsvp),
      ...toEventDateParts(dateLabel)
    };
  } catch (error) {
    if (!allowLocalReadFallback) {
      throw error;
    }

    const seededEvent = getEventById(eventId);
    return seededEvent ? { ...seededEvent, isRsvp: state.rsvpedEventIds.includes(seededEvent.id) } : undefined;
  }
}

export async function toggleEventRsvpAction(eventId: string, isRsvp: boolean): Promise<EventItem | undefined> {
  await delay(80);
  try {
    if (!(await canUseAuthenticatedApi())) {
      throw new Error("Missing authenticated API session");
    }
    const event = await toggleEventRsvpInApi(eventId, isRsvp);
    return event;
  } catch (error) {
    await ensureLocalWriteFallback(error);
    const current = await fetchEventDetail(eventId);
    if (!current) {
      return undefined;
    }
    useAppStore.getState().toggleEventRsvp(current.id, isRsvp);
    const attendees = current.isRsvp === isRsvp ? current.attendees : isRsvp ? current.attendees + 1 : Math.max(0, current.attendees - 1);
    return { ...current, isRsvp, attendees };
  }
}

export async function fetchPersonDetail(personId: string): Promise<PersonCard | undefined> {
  await delay(120);
  const state = useAppStore.getState();
  const allowLocalReadFallback = await shouldUseLocalReadFallback();
  if (!(await canUseAuthenticatedApi())) {
    if (!allowLocalReadFallback) {
      throw new Error("Missing authenticated API session");
    }
    return getPersonById(personId);
  }

  try {
    const profile = await fetchProfileFromApi(personId.replace(/^api-person-/, ""));
    const normalizedProfile = normalizeUserProfile(profile, state.profile);
    return {
      id: personId.startsWith("api-person-") ? personId : `api-person-${normalizedProfile.id}`,
      profile: normalizedProfile,
      distanceLabel: normalizedProfile.city === state.city ? `Nearby in ${normalizedProfile.city}` : "Community member",
      sharedReason: normalizedProfile.languages.includes(state.language) ? `Speaks ${state.language}` : "Shared community interests"
    };
  } catch (error) {
    if (!allowLocalReadFallback) {
      throw error;
    }

    return getPersonById(personId);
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
  } catch (error) {
    await ensureLocalWriteFallback(error);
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
  } catch (error) {
    await ensureLocalWriteFallback(error);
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
  } catch (error) {
    await ensureLocalWriteFallback(error);
    // Local-first fallback stays in the app store.
    useAppStore.getState().toggleLikedPost(postId);
  }
}

export async function toggleProfileFollowAction(profileId: string) {
  await delay(80);
  const state = useAppStore.getState();
  const nextFollowing = !state.followedProfileIds.includes(profileId);
  let resolvedFollowing = nextFollowing;
  try {
    if (!(await canUseAuthenticatedApi())) {
      throw new Error("Missing authenticated API session");
    }
    const result = await followProfileInApi(profileId, state.profile.id, nextFollowing);
    resolvedFollowing = typeof result?.following === "boolean" ? result.following : nextFollowing;
  } catch (error) {
    await ensureLocalWriteFallback(error);
    // Local-first fallback stays in the app store.
    useAppStore.getState().setFollowProfileState(profileId, resolvedFollowing);
  }
}

export async function toggleProfileConnectAction(profileId: string) {
  await delay(80);
  const state = useAppStore.getState();
  const nextConnected = !state.connectedProfileIds.includes(profileId);
  let resolvedConnected = nextConnected;
  try {
    if (!(await canUseAuthenticatedApi())) {
      throw new Error("Missing authenticated API session");
    }
    const result = await connectProfileInApi(profileId, state.profile.id, nextConnected);
    resolvedConnected = typeof result?.connected === "boolean" ? result.connected : nextConnected;
  } catch (error) {
    await ensureLocalWriteFallback(error);
    // Local-first fallback stays in the app store.
    useAppStore.getState().setConnectProfileState(profileId, resolvedConnected);
  }
}

export async function saveEntityAction(entry: Omit<SavedEntry, "id" | "createdAt">): Promise<{ saved: boolean }> {
  await delay(80);
  const state = useAppStore.getState();
  const person = entry.entityType === "person" || entry.entityType === "profile" ? getPersonById(entry.entityId) : undefined;
  const normalizedTarget = person ? { ...entry, entityType: "person" as const, entityId: person.profile.id } : entry;
  const normalizedEntry = { ...normalizedTarget, userId: state.profile.id };
  const entryKey = getSavedEntryKey(normalizedEntry);
  const localExists = state.savedEntries.some(
    (item) => item.userId === normalizedEntry.userId && item.entityType === normalizedEntry.entityType && item.entityId === normalizedEntry.entityId
  );
  const fallbackSaved = isFallbackSavedEntry(normalizedEntry) && !state.hiddenSavedEntryKeys.includes(entryKey);
  const visibleSaved = localExists || fallbackSaved;
  let nextSaved = !visibleSaved;

  try {
    if (!(await canUseAuthenticatedApi())) {
      throw new Error("Missing authenticated API session");
    }
    const result = await saveItemInApi(normalizedEntry);
    nextSaved = !Boolean(result?.removed);
  } catch (error) {
    await ensureLocalWriteFallback(error);
    // Local-first fallback stays in the app store.
    useAppStore.getState().setSavedEntryState(normalizedEntry, nextSaved);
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
    await ensureLocalWriteFallback(error);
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
    const summary = await fetchDemoSummaryInApi().catch(() => null);
    return {
      configured: true,
      reachable: true,
      service: health.service,
      modeLabel: "API connected with device sync",
      timestamp: health.timestamp,
      demoStoreFile: health.demoStoreFile,
      counts: summary?.counts ?? null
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
          createdAt: getRecentISOString(0, 11, 20)
        }),
        resolveNotification({
          id: "n2",
          type: "event",
          entityType: "event",
          entityId: "e3",
          title: "New event near you",
          body: "A Kurdish family picnic was added in Copenhagen.",
          read: true,
          createdAt: getRecentISOString(0, 12)
        })
      ],
      savedItems: [
        resolveSavedEntry({
          id: "save-1",
          userId: "self",
          entityType: "event",
          entityId: "e1",
          createdAt: getRecentISOString(1, 10)
        }),
        resolveSavedEntry({
          id: "save-2",
          userId: "self",
          entityType: "service",
          entityId: "s1",
          createdAt: getRecentISOString(1, 10, 10)
        })
      ]
    };
  }
}
