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

async function readStoredReviews() {
  const rawValue = await AsyncStorage.getItem(LOCAL_SERVICE_REVIEWS_STORAGE_KEY);
  if (!rawValue) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter(isLocalServiceReview).filter((review) => !isLocalQaArtifactText(review.id, review.body));
    }
  } catch {
    return [];
  }

  return [];
}

async function saveStoredReviews(reviews: LocalServiceReview[]) {
  await AsyncStorage.setItem(LOCAL_SERVICE_REVIEWS_STORAGE_KEY, JSON.stringify(reviews));
}

export async function fetchLocalServiceReviews(providerId: string): Promise<LocalServiceReview[]> {
  const reviews = await readStoredReviews();
  return reviews.filter((review) => review.providerId === providerId);
}

export async function prependLocalServiceReview(providerId: string, review: Omit<LocalServiceReview, "providerId">) {
  const reviews = await readStoredReviews();
  const nextReviews = [
    { ...review, providerId },
    ...reviews.filter((item) => item.id !== review.id),
  ];
  await saveStoredReviews(nextReviews);
  return nextReviews.filter((item) => item.providerId === providerId);
}
