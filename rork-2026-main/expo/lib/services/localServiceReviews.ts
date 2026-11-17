import { createPrivateLocalStore, isPrivateLocalId } from "@/lib/storage/privateLocalRecord";
import { isSameLiveUserId } from "@/lib/api/userIds";
import { isLocalQaArtifactText } from "@/lib/dev/localQaArtifacts";

const LOCAL_SERVICE_REVIEWS_STORAGE_KEY = "kurdlove_local_service_reviews";

export interface LocalServiceReview {
  id: string;
  providerId: string;
  authorId?: string;
  author: string;
  rating: number;
  body: string;
  date: string;
  createdAt: string;
}

function isLocalServiceReview(value: unknown): value is LocalServiceReview {
  if (!value || typeof value !== "object") {
    return false;
  }

  const item = value as Partial<LocalServiceReview>;
  return isPrivateLocalId(item.id)
    && isPrivateLocalId(item.providerId)
    && (typeof item.authorId === "undefined" || typeof item.authorId === "string")
    && typeof item.author === "string"
    && typeof item.rating === "number" && Number.isFinite(item.rating) && item.rating >= 0 && item.rating <= 5
    && typeof item.body === "string"
    && typeof item.date === "string"
    && typeof item.createdAt === "string";
}

function normalizeDedupeText(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function getLocalServiceReviewDedupeKey(review: LocalServiceReview) {
  return JSON.stringify([
    review.providerId,
    review.authorId ?? "",
    normalizeDedupeText(review.author),
    review.rating,
    normalizeDedupeText(review.body),
  ]);
}

function dedupeLocalServiceReviews(reviews: LocalServiceReview[]) {
  const seenIds = new Set<string>();
  const seenContentKeys = new Set<string>();
  return reviews.filter((review) => {
    const contentKey = getLocalServiceReviewDedupeKey(review);
    if (seenIds.has(review.id) || seenContentKeys.has(contentKey)) {
      return false;
    }
    seenIds.add(review.id);
    seenContentKeys.add(contentKey);
    return true;
  });
}

function assertReviews(value: unknown): asserts value is LocalServiceReview[] {
  if (!Array.isArray(value) || !value.every(isLocalServiceReview)
    || new Set(value.map(item => item.id)).size !== value.length) {
    throw new Error("LOCAL_SERVICE_REVIEWS_INVALID");
  }
}

const store = createPrivateLocalStore(LOCAL_SERVICE_REVIEWS_STORAGE_KEY, assertReviews, () => []);

function visibleReviews(reviews: LocalServiceReview[], providerId: string) {
  return dedupeLocalServiceReviews(reviews.filter(review => review.providerId === providerId
    && !isLocalQaArtifactText(review.id, review.body)));
}

export async function fetchLocalServiceReviews(providerId: string): Promise<LocalServiceReview[]> {
  if (!isPrivateLocalId(providerId)) throw new Error("LOCAL_SERVICE_REVIEW_TARGET_REQUIRED");
  return store.run(reviews => visibleReviews(reviews, providerId));
}

export async function prependLocalServiceReview(providerId: string, review: Omit<LocalServiceReview, "providerId">) {
  const nextReview = store.snapshot([{ ...review, providerId }])[0];
  if (!isPrivateLocalId(nextReview.authorId)) throw new Error("LOCAL_SERVICE_REVIEW_OWNER_REQUIRED");
  return store.run(async (reviews, save) => {
    const existing = reviews.find(item => item.id === nextReview.id);
    if (existing && (existing.providerId !== providerId || !existing.authorId
      || !isSameLiveUserId(existing.authorId, nextReview.authorId))) {
      throw new Error("LOCAL_SERVICE_REVIEW_OWNER_MISMATCH");
    }
    if (existing && existing.author === nextReview.author && existing.body === nextReview.body
      && existing.rating === nextReview.rating) return visibleReviews(reviews, providerId);
    const next = [{ ...existing, ...nextReview }, ...reviews.filter(item => item.id !== nextReview.id)];
    await save(next);
    return visibleReviews(next, providerId);
  });
}

export async function removeLocalServiceReview(providerId: string, reviewId: string, ownerId?: string): Promise<LocalServiceReview[]> {
  if (!isPrivateLocalId(providerId) || !isPrivateLocalId(reviewId) || !isPrivateLocalId(ownerId)) {
    throw new Error("LOCAL_SERVICE_REVIEW_OWNER_REQUIRED");
  }
  return store.run(async (reviews, save) => {
    const existing = reviews.find(item => item.id === reviewId);
    if (!existing) return visibleReviews(reviews, providerId);
    if (existing.providerId !== providerId || !existing.authorId || !isSameLiveUserId(existing.authorId, ownerId)) {
      throw new Error("LOCAL_SERVICE_REVIEW_OWNER_MISMATCH");
    }
    const next = reviews.filter(item => item.id !== reviewId);
    await save(next);
    return visibleReviews(next, providerId);
  });
}
