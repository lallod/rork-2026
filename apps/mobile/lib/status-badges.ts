import type { CommunityQuestion, EventItem, FeedPost, PersonCard, ServiceItem, StatusBadge } from "@/types";

type BaseStatusContext = {
  city: string;
  country?: string;
};

type QuestionStatusContext = BaseStatusContext & {
  draftedQuestionIds?: string[];
  savedQuestionIds?: string[];
};

type FeedStatusContext = BaseStatusContext & {
  draftedPostIds?: string[];
  likedPostIds?: string[];
};

type EventStatusContext = BaseStatusContext & {
  savedEventIds?: string[];
  draftedEventIds?: string[];
  featuredEventId?: string;
};

type ServiceStatusContext = BaseStatusContext & {
  savedServiceIds?: string[];
  draftedServiceIds?: string[];
};

type PersonStatusContext = BaseStatusContext & {
  language?: string;
  followedProfileIds?: string[];
  connectedProfileIds?: string[];
  savedProfileIds?: string[];
};

function matchesLocation(itemCity: string, itemCountry: string, context: BaseStatusContext) {
  return itemCity === context.city || (!!context.country && itemCountry === context.country);
}

function wasCreatedRecently(createdAt: string, days = 7) {
  const createdAtTime = new Date(createdAt).getTime();
  if (Number.isNaN(createdAtTime)) {
    return false;
  }

  const ageInDays = (Date.now() - createdAtTime) / (1000 * 60 * 60 * 24);
  return ageInDays <= days;
}

export function getQuestionStatusBadges(question: CommunityQuestion, context: QuestionStatusContext): StatusBadge[] {
  const badges: StatusBadge[] = [];

  if (matchesLocation(question.city, question.country, context)) {
    badges.push({ label: "Local", tone: "accent" });
  }

  if (question.featured) {
    badges.push({ label: "Featured", tone: "neutral" });
  }

  if (context.draftedQuestionIds?.includes(question.id)) {
    badges.push({ label: "Draft", tone: "success" });
  } else if (context.savedQuestionIds?.includes(question.id)) {
    badges.push({ label: "Saved", tone: "success" });
  }

  return badges;
}

export function getFeedPostStatusBadges(post: FeedPost, context: FeedStatusContext): StatusBadge[] {
  const badges: StatusBadge[] = [];

  if (matchesLocation(post.author.city, post.author.country, context)) {
    badges.push({ label: "Local", tone: "accent" });
  }

  if (context.draftedPostIds?.includes(post.id)) {
    badges.push({ label: "Draft", tone: "success" });
  }

  if (context.likedPostIds?.includes(post.id)) {
    badges.push({ label: "Liked", tone: "neutral" });
  }

  if (wasCreatedRecently(post.createdAt, 5)) {
    badges.push({ label: "Fresh", tone: "neutral" });
  }

  return badges;
}

export function getEventStatusBadges(event: EventItem, context: EventStatusContext): StatusBadge[] {
  const badges: StatusBadge[] = [];

  if (event.id === context.featuredEventId) {
    badges.push({ label: "Featured", tone: "accent" });
  }

  if (matchesLocation(event.city, event.country, context)) {
    badges.push({ label: "Local", tone: "neutral" });
  }

  if (context.draftedEventIds?.includes(event.id)) {
    badges.push({ label: "Draft", tone: "success" });
  } else if (context.savedEventIds?.includes(event.id)) {
    badges.push({ label: "Saved", tone: "success" });
  }

  if (event.isRsvp) {
    badges.push({ label: "Going", tone: "success" });
  }

  return badges;
}

export function getServiceStatusBadges(service: ServiceItem, context: ServiceStatusContext): StatusBadge[] {
  const badges: StatusBadge[] = [];

  if (matchesLocation(service.city, service.country, context)) {
    badges.push({ label: "Local", tone: "accent" });
  }

  if (service.rating >= 4.8 || service.verified) {
    badges.push({ label: "Recommended", tone: "neutral" });
  }

  if (context.draftedServiceIds?.includes(service.id)) {
    badges.push({ label: "Draft", tone: "success" });
  } else if (context.savedServiceIds?.includes(service.id)) {
    badges.push({ label: "Saved", tone: "success" });
  }

  return badges;
}

export function getPersonStatusBadges(person: PersonCard, context: PersonStatusContext): StatusBadge[] {
  const badges: StatusBadge[] = [];

  if (matchesLocation(person.profile.city, person.profile.country, context)) {
    badges.push({ label: "Local", tone: "accent" });
  }

  if (context.language && person.profile.languages.includes(context.language as typeof person.profile.languages[number])) {
    badges.push({ label: "Language match", tone: "neutral" });
  }

  if (context.connectedProfileIds?.includes(person.profile.id)) {
    badges.push({ label: "Connected", tone: "success" });
  } else if (context.followedProfileIds?.includes(person.profile.id)) {
    badges.push({ label: "Following", tone: "success" });
  }

  if (context.savedProfileIds?.includes(person.profile.id)) {
    badges.push({ label: "Saved", tone: "neutral" });
  }

  return badges;
}
