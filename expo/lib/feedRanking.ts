import { mockEvents } from "@/mocks/events";
import { mockPosts, Post } from "@/mocks/posts";

export type FeedContentType = "post" | "marketplace" | "event" | "trending" | "premium";

export type FeedItem = {
  id: string;
  type: FeedContentType;
  author: {
    id: string;
    name: string;
    avatar: string;
    verified?: boolean;
    premium?: boolean;
  };
  image?: string;
  video?: string;
  title: string;
  text: string;
  location: string;
  createdAt: string;
  likes: number;
  comments: number;
  saves: number;
  views: number;
  hashtags: string[];
  languageTags: string[];
  premiumBoost: boolean;
  country?: string;
  city?: string;
  relationship?: "local" | "mutual" | "interest";
  mutualFollowers?: number;
};

export type FeedContext = {
  country: string;
  city: string;
  interests: string[];
  languageTags: string[];
  hashtagSignals: string[];
};

const KEYWORDS = ["kurdish", "kurdistan", "newroz", "erbil", "sulaymaniyah", "duhok", "hawrami", "sorani", "kurmanji"];

export function scoreFeedItem(item: FeedItem, context: FeedContext) {
  const recencyHours = parseHoursAgo(item.createdAt);
  const recencyBonus = Math.max(0, 22 - recencyHours * 1.7);
  const locationBonus = item.country === context.country ? 18 : item.city === context.city ? 10 : 0;
  const languageBonus = item.languageTags.some((tag) => context.languageTags.includes(tag)) ? 12 : 0;
  const hashtagBonus = item.hashtags.some((tag) => context.hashtagSignals.some((signal) => signal.toLowerCase() === tag.toLowerCase() || signal.toLowerCase() === `#${tag.toLowerCase()}`)) ? 10 : 0;
  const interestBonus = item.hashtags.some((tag) => context.interests.includes(tag.toLowerCase())) ? 8 : 0;
  const premiumBonus = item.premiumBoost ? 16 : 0;
  const oldPenalty = Math.max(0, recencyHours - 36) * 0.8;
  return (item.likes * 2) + (item.comments * 3) + (item.saves * 4) + (item.views * 0.5) + recencyBonus + locationBonus + languageBonus + hashtagBonus + interestBonus + premiumBonus - oldPenalty;
}

function parseHoursAgo(createdAt: string) {
  const match = createdAt.match(/(\d+(?:\.\d+)?)/);
  if (!match) return 24;
  return Number(match[1]);
}

function toFeedPost(post: Post): FeedItem {
  return {
    id: `post-${post.id}`,
    type: "post",
    author: { id: post.userId, name: post.userName, avatar: post.userAvatar, verified: post.userVerified, premium: post.userPremium },
    image: post.media,
    title: post.userName,
    text: post.content,
    location: `${post.city}, ${post.country}`,
    createdAt: post.timeAgo,
    likes: post.likes,
    comments: post.comments,
    saves: post.saved ? 1 : 0,
    views: post.likes * 5,
    hashtags: post.hashtags,
    languageTags: post.relationship === "local" ? ["kurdish", "sorani"] : post.relationship === "mutual" ? ["kurdish", "kurmanji"] : ["kurdish", "hawrami"],
    premiumBoost: post.userPremium,
    country: post.country,
    city: post.city,
    relationship: post.relationship,
    mutualFollowers: post.mutualFollowers,
  };
}

function toFeedEvent(event: (typeof mockEvents)[number]): FeedItem {
  return {
    id: `event-${event.id}`,
    type: "event",
    author: { id: event.organizer, name: event.organizer, avatar: event.organizerAvatar, verified: true, premium: false },
    image: event.cover,
    title: event.title,
    text: event.description,
    location: `${event.city} · ${event.location}`,
    createdAt: event.date,
    likes: event.attendees * 2,
    comments: Math.max(8, Math.floor(event.attendees / 3)),
    saves: Math.max(4, Math.floor(event.attendees / 5)),
    views: event.attendees * 18,
    hashtags: [event.category, event.city, "Events"],
    languageTags: ["kurdish"],
    premiumBoost: event.isRsvp,
    country: event.city === "Berlin" ? "Germany" : event.city === "Oslo" ? "Norway" : "Iraq",
    city: event.city,
  };
}

function buildMarketplaceItem(index: number): FeedItem {
  return {
    id: `market-${index}`,
    type: "marketplace",
    author: { id: `market-${index}`, name: ["Roj Threads", "Sivan Ceramics", "Ava Market"][index % 3], avatar: "https://images.unsplash.com/photo-1521334884684-d80222895322?w=200&h=200&fit=crop&crop=face", premium: true },
    image: "https://images.unsplash.com/photo-1523275335684-37898b9f6c8d?w=900&h=700&fit=crop",
    title: ["Handwoven Kurdish scarf", "Ceramic tea set", "Vintage Kurdish print"][index % 3],
    text: ["Premium wool, hand-finished.", "Limited drop, ships today.", "Collector piece, locally sourced."][index % 3],
    location: ["Erbil", "Duhok", "Berlin"][index % 3],
    createdAt: `${3 + index}h ago`,
    likes: 98 + index * 10,
    comments: 12 + index,
    saves: 22 + index * 2,
    views: 640 + index * 120,
    hashtags: ["Marketplace", "KurdishDesign", "Handmade"],
    languageTags: ["kurdish"],
    premiumBoost: index % 2 === 0,
  };
}

function buildTrendingItem(index: number): FeedItem {
  return {
    id: `trend-${index}`,
    type: "trending",
    author: { id: `trend-${index}`, name: "KurdLove Trending", avatar: "https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=200&h=200&fit=crop&crop=face" },
    image: "https://images.unsplash.com/photo-1517048676732-d65bc937f952?w=900&h=700&fit=crop",
    title: ["#Newroz is exploding", "#KurdishMusic is rising", "#ErbilFood is hot"][index % 3],
    text: ["Live buzz across the diaspora.", "High engagement across mutual networks.", "Fresh hashtag momentum right now." ][index % 3],
    location: "Across KurdLove",
    createdAt: `${1 + index}h ago`,
    likes: 220 + index * 30,
    comments: 40 + index * 7,
    saves: 18 + index * 3,
    views: 1200 + index * 250,
    hashtags: ["Trending", "Kurdistan", "Explore"],
    languageTags: ["kurdish"],
    premiumBoost: false,
  };
}

function buildPremiumItem(index: number): FeedItem {
  return {
    id: `premium-${index}`,
    type: "premium",
    author: { id: `premium-${index}`, name: ["Narin Studio", "Dilan Club", "Roj Media"][index % 3], avatar: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200&h=200&fit=crop&crop=face", verified: true, premium: true },
    image: "https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?w=900&h=700&fit=crop",
    title: ["Premium spotlight: fashion drop", "Premium spotlight: creator story", "Premium spotlight: local brand"][index % 3],
    text: ["Boosted content with strong engagement.", "Priority placement for premium accounts.", "Naturally mixed into the main stream." ][index % 3],
    location: ["Iraq", "Germany", "Norway"][index % 3],
    createdAt: `${2 + index}h ago`,
    likes: 180 + index * 25,
    comments: 24 + index * 4,
    saves: 30 + index * 5,
    views: 900 + index * 180,
    hashtags: ["Premium", "Kurdish", "Creator"],
    languageTags: ["kurdish", "sorani"],
    premiumBoost: true,
  };
}

export function getRankedFeedItems(page: number, context: FeedContext) {
  const baseItems: FeedItem[] = [
    ...mockPosts.map(toFeedPost),
    ...mockEvents.map(toFeedEvent),
    buildMarketplaceItem(0),
    buildMarketplaceItem(1),
    buildTrendingItem(0),
    buildTrendingItem(1),
    buildPremiumItem(0),
    buildPremiumItem(1),
  ];

  const scored = baseItems
    .filter((item) => item.hashtags.length > 0 || item.type !== "post")
    .map((item) => ({ item, score: scoreFeedItem(item, context) }))
    .sort((a, b) => b.score - a.score)
    .map(({ item }) => item);

  const expanded: FeedItem[] = [];
  const repeats = Math.max(1, page);
  for (let round = 0; round < repeats; round += 1) {
    scored.forEach((item, index) => {
      const copy = { ...item, id: `${item.id}-${round}-${index}` };
      if (round > 0) {
        copy.createdAt = `${parseHoursAgo(item.createdAt) + round * 6}h ago`;
      }
      expanded.push(copy);
    });
  }

  const mixed: FeedItem[] = [];
  const typeCounts: Record<FeedContentType, number> = { post: 0, marketplace: 0, event: 0, trending: 0, premium: 0 };
  const authorCounts = new Map<string, number>();
  for (const item of expanded) {
    if (mixed.some((existing) => existing.title === item.title && existing.author.id === item.author.id)) continue;
    const authorCount = authorCounts.get(item.author.id) ?? 0;
    if (authorCount >= 3) continue;
    const lastType = mixed[mixed.length - 1]?.type;
    const lastTwoType = mixed[mixed.length - 2]?.type;
    if (lastType === item.type && lastTwoType === item.type) continue;
    mixed.push(item);
    authorCounts.set(item.author.id, authorCount + 1);
    typeCounts[item.type] += 1;
  }

  return mixed;
}