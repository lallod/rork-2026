import type { CommunityQuestion, EventItem, FeedPost, PersonCard, ServiceItem } from "@/types";

function safeTime(value: string) {
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? 0 : time;
}

export function sortQuestionsForDemo(items: CommunityQuestion[], city?: string, language?: string) {
  return [...items].sort((a, b) => {
    const scoreA =
      (city && a.city === city ? 6 : 0) +
      (language && a.author.languages.includes(language as typeof a.author.languages[number]) ? 3 : 0) +
      a.answersCount +
      (a.featured ? 2 : 0);
    const scoreB =
      (city && b.city === city ? 6 : 0) +
      (language && b.author.languages.includes(language as typeof b.author.languages[number]) ? 3 : 0) +
      b.answersCount +
      (b.featured ? 2 : 0);
    return scoreB - scoreA;
  });
}

export function sortServicesForDemo(items: ServiceItem[], city?: string) {
  return [...items].sort((a, b) => {
    const scoreA = (city && a.city === city ? 6 : 0) + (a.verified ? 4 : 0) + a.rating + a.reviews / 100;
    const scoreB = (city && b.city === city ? 6 : 0) + (b.verified ? 4 : 0) + b.rating + b.reviews / 100;
    return scoreB - scoreA;
  });
}

export function sortEventsForDemo(items: EventItem[], city?: string) {
  return [...items].sort((a, b) => {
    const scoreA = (city && a.city === city ? 6 : 0) + a.attendees / 10;
    const scoreB = (city && b.city === city ? 6 : 0) + b.attendees / 10;
    return scoreB - scoreA;
  });
}

export function sortPeopleForDemo(items: PersonCard[], city?: string, language?: string) {
  return [...items].sort((a, b) => {
    const scoreA =
      (city && a.profile.city === city ? 6 : 0) +
      (language && a.profile.languages.includes(language as typeof a.profile.languages[number]) ? 4 : 0) +
      (a.profile.verified ? 2 : 0);
    const scoreB =
      (city && b.profile.city === city ? 6 : 0) +
      (language && b.profile.languages.includes(language as typeof b.profile.languages[number]) ? 4 : 0) +
      (b.profile.verified ? 2 : 0);
    return scoreB - scoreA;
  });
}

export function sortFeedForDemo(items: FeedPost[], city?: string, country?: string) {
  return [...items].sort((a, b) => {
    const scoreA =
      (city && a.author.city === city ? 6 : 0) +
      (country && a.author.country === country ? 3 : 0) +
      a.likes / 10 +
      a.comments;
    const scoreB =
      (city && b.author.city === city ? 6 : 0) +
      (country && b.author.country === country ? 3 : 0) +
      b.likes / 10 +
      b.comments;

    if (scoreA !== scoreB) {
      return scoreB - scoreA;
    }

    return safeTime(b.createdAt) - safeTime(a.createdAt);
  });
}
