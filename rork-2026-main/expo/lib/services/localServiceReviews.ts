import AsyncStorage from "@react-native-async-storage/async-storage";
import { isLocalQaArtifactText } from "@/lib/dev/localQaArtifacts";

const LOCAL_SERVICE_REVIEWS_STORAGE_KEY = "kurdlove_local_service_reviews";

export interface LocalServiceReview {
  id: string;
  providerId: string;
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
  return typeof item.id === "string"
    && typeof item.providerId === "string"
    && typeof item.author === "string"
    && typeof item.rating === "number"
    && typeof item.body === "string"
    && typeof item.date === "string"
    && typeof item.createdAt === "string";
}

function normalizeDedupeText(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function getLocalServiceReviewDedupeKey(review: LocalServiceReview) {
  return [
    review.providerId,
    normalizeDedupeText(review.author),
    review.rating,
    normalizeDedupeText(review.body),
  ].join("|");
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

async function readStoredReviewsRaw() {
  const rawValue = await AsyncStorage.getItem(LOCAL_SERVICE_REVIEWS_STORAGE_KEY);
  if (!rawValue) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (Array.isArray(parsed)) {
      return dedupeLocalServiceReviews(parsed.filter(isLocalServiceReview));
    }
  } catch {
    return [];
  }

  return [];
}

async function readVisibleStoredReviews() {
  const reviews = await readStoredReviewsRaw();
  return reviews.filter((review) => !isLocalQaArtifactText(review.id, review.body));
}

async function saveStoredReviews(reviews: LocalServiceReview[]) {
  await AsyncStorage.setItem(LOCAL_SERVICE_REVIEWS_STORAGE_KEY, JSON.stringify(dedupeLocalServiceReviews(reviews)));
}

export async function fetchLocalServiceReviews(providerId: string): Promise<LocalServiceReview[]> {
  const reviews = await readVisibleStoredReviews();
  return reviews.filter((review) => review.providerId === providerId);
}

export async function prependLocalServiceReview(providerId: string, review: Omit<LocalServiceReview, "providerId">) {
  const reviews = (await readStoredReviewsRaw()).filter((item) => !isLocalQaArtifactText(item.id, item.body));
  const nextReview = { ...review, providerId };
  const reviewDedupeKey = getLocalServiceReviewDedupeKey(nextReview);
  const nextReviews = isLocalQaArtifactText(nextReview.id, nextReview.body)
    ? reviews
    : [
      nextReview,
      ...reviews.filter((item) => item.id !== review.id && getLocalServiceReviewDedupeKey(item) !== reviewDedupeKey),
    ];
  await saveStoredReviews(nextReviews);
  return nextReviews.filter((item) => item.providerId === providerId && !isLocalQaArtifactText(item.id, item.body));
}
