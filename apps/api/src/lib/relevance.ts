import type { Event, FeedPost, Profile, Question, Service } from "@kurdlove/shared";

function safeTime(value: string) {
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? 0 : time;
}

function normalized(value?: string) {
  return value?.trim().toLocaleLowerCase();
}

function sameText(left?: string, right?: string) {
  if (!left || !right) {
    return false;
  }

  return normalized(left) === normalized(right);
}

type ServiceRecommendationContext = {
  gender?: string | null;
  interests?: string[] | null;
};

const SERVICE_AUDIENCE_KEYWORDS: Record<string, string[]> = {
  male: ["barber", "photographer", "photography", "coaching", "date", "date places", "date ideas"],
  female: ["hair", "lashes", "nails", "brows", "beauty", "self-care", "wellness", "makeup", "photographer", "photography"]
};

function normalizedWords(values: Array<string | undefined>) {
  return values
    .flatMap((value) => normalized(value)?.split(/[^a-z0-9#]+/i) ?? [])
    .map((value) => value.replace(/^#+/, ""))
    .filter(Boolean);
}

function getServiceSearchWords(service: Service) {
  return normalizedWords([
    service.name,
    service.description,
    service.category,
    ...(service.subcategories ?? []),
    ...(service.tags ?? []),
    ...(service.servicesOffered ?? []).flatMap((item) => [item.name, item.price, item.duration])
  ]);
}

function getPersonalizedServiceScore(service: Service, context?: ServiceRecommendationContext) {
  if (!context) {
    return 0;
  }

  const words = getServiceSearchWords(service);
  const gender = normalized(context.gender ?? undefined);
  const genderKeywords = gender ? SERVICE_AUDIENCE_KEYWORDS[gender] ?? [] : [];
  const genderScore = genderKeywords.some((keyword) => words.includes(keyword) || words.includes(keyword.replace(/\s+/g, ""))) ? 3 : 0;
  const interestScore = (context.interests ?? [])
    .map((interest) => normalizedWords([interest]))
    .filter((tokens) => tokens.some((token) => words.includes(token)))
    .slice(0, 3)
    .length * 2;

  return genderScore + interestScore;
}

export function sortQuestionsByRelevance(items: Question[], city?: string, language?: string) {
  return [...items].sort((a, b) => {
    const scoreA =
      (city && sameText(a.city, city) ? 6 : 0) +
      (language && sameText(a.language, language) ? 4 : 0) +
      a.answersCount;
    const scoreB =
      (city && sameText(b.city, city) ? 6 : 0) +
      (language && sameText(b.language, language) ? 4 : 0) +
      b.answersCount;

    if (scoreA !== scoreB) {
      return scoreB - scoreA;
    }

    return safeTime(b.createdAt) - safeTime(a.createdAt);
  });
}

export function sortServicesByRelevance(items: Service[], city?: string, context?: ServiceRecommendationContext) {
  return [...items].sort((a, b) => {
    const scoreA = (city && sameText(a.city, city) ? 6 : 0) + getPersonalizedServiceScore(a, context) + (a.verified ? 4 : 0) + a.rating + a.reviews / 100;
    const scoreB = (city && sameText(b.city, city) ? 6 : 0) + getPersonalizedServiceScore(b, context) + (b.verified ? 4 : 0) + b.rating + b.reviews / 100;
    return scoreB - scoreA;
  });
}

export function sortEventsByRelevance(items: Event[], city?: string) {
  return [...items].sort((a, b) => {
    const scoreA = (city && sameText(a.city, city) ? 6 : 0) + a.attendees / 10;
    const scoreB = (city && sameText(b.city, city) ? 6 : 0) + b.attendees / 10;
    return scoreB - scoreA;
  });
}

export function sortProfilesByRelevance(items: Profile[], city?: string, language?: string) {
  return [...items].sort((a, b) => {
    const scoreA =
      (city && sameText(a.city, city) ? 6 : 0) +
      (language && a.languages.some((item) => sameText(item, language)) ? 4 : 0) +
      (a.verified ? 2 : 0);
    const scoreB =
      (city && sameText(b.city, city) ? 6 : 0) +
      (language && b.languages.some((item) => sameText(item, language)) ? 4 : 0) +
      (b.verified ? 2 : 0);
    return scoreB - scoreA;
  });
}

export function sortFeedByRelevance(items: FeedPost[], city?: string, country?: string) {
  return [...items].sort((a, b) => {
    const scoreA =
      (city && sameText(a.city, city) ? 6 : 0) +
      (country && sameText(a.country, country) ? 3 : 0) +
      a.likes / 10 +
      a.comments;
    const scoreB =
      (city && sameText(b.city, city) ? 6 : 0) +
      (country && sameText(b.country, country) ? 3 : 0) +
      b.likes / 10 +
      b.comments;

    if (scoreA !== scoreB) {
      return scoreB - scoreA;
    }

    return safeTime(b.createdAt) - safeTime(a.createdAt);
  });
}
