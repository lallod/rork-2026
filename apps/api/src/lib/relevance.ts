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

export function sortServicesByRelevance(items: Service[], city?: string) {
  return [...items].sort((a, b) => {
    const scoreA = (city && sameText(a.city, city) ? 6 : 0) + (a.verified ? 4 : 0) + a.rating + a.reviews / 100;
    const scoreB = (city && sameText(b.city, city) ? 6 : 0) + (b.verified ? 4 : 0) + b.rating + b.reviews / 100;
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
