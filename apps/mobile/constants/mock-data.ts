import type {
  AppLanguage,
  CommunityAnswer,
  CommunityQuestion,
  EventItem,
  FeedPost,
  HomeFilter,
  HomePayload,
  HomeQuickAction,
  InterestTag,
  PersonCard,
  PostComment,
  QuestionCategory,
  ServiceCategory,
  ServiceItem,
  UserProfile
} from "@/types";

export const APP_NAME = "KurdLove";
export const APP_VERSION = "1.0.0";
export const APP_CHANNEL = "Community release";

export const supportedLanguages: { code: AppLanguage; label: string }[] = [
  { code: "kurmanji", label: "Kurmanji" },
  { code: "sorani", label: "Sorani" },
  { code: "norwegian", label: "Norwegian" },
  { code: "swedish", label: "Swedish" },
  { code: "english", label: "English" }
];

export const onboardingLocationOptions = [
  { city: "Oslo", country: "Norway" },
  { city: "Stockholm", country: "Sweden" },
  { city: "Copenhagen", country: "Denmark" }
];

export const onboardingPurposeOptions = [
  "Meet people",
  "Find events",
  "Ask the community",
  "Discover services",
  "Build connections"
];

export const interests: InterestTag[] = [
  { id: "culture", label: "Culture" },
  { id: "food", label: "Food" },
  { id: "business", label: "Business" },
  { id: "family", label: "Family" },
  { id: "language", label: "Language" },
  { id: "events", label: "Events" },
  { id: "community", label: "Community" },
  { id: "music", label: "Music" }
];

function getFutureEventDate(daysFromNow: number, hour: number) {
  const date = new Date();
  date.setDate(date.getDate() + daysFromNow);
  date.setHours(hour, 0, 0, 0);
  return date;
}

export function getRecentISOString(daysAgo: number, hour: number, minute = 0) {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

function getEventDateDisplay(date: Date) {
  const dayLabel = date.toLocaleDateString("en-GB", { day: "2-digit" });
  const monthLabel = date.toLocaleDateString("en-GB", { month: "short" }).toUpperCase();
  return {
    dateLabel: date.toLocaleDateString("en-GB", { day: "2-digit", month: "long" }),
    startsAt: date.toISOString(),
    timeLabel: date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false }),
    dayLabel,
    monthLabel
  };
}

export const currentUser: UserProfile = {
  id: "self",
  name: "Roshna Amin",
  age: 28,
  city: "Oslo",
  country: "Norway",
  origin: "Sulaymaniyah",
  bio: "Building warm Kurdish spaces in Oslo. I use KurdLove for community questions, events, and discovering people nearby.",
  avatar: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=900&q=80",
  languages: ["sorani", "norwegian", "english"],
  interests: [interests[0], interests[4], interests[5], interests[6]],
  kind: "member",
  verified: true
};

const azad: UserProfile = {
  id: "u-azad",
  name: "Azad Karim",
  city: "Stockholm",
  country: "Sweden",
  origin: "Duhok",
  bio: "Helping organize Kurdish business and culture events across Stockholm.",
  avatar: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=900&q=80",
  languages: ["kurmanji", "swedish", "english"],
  interests: [interests[2], interests[5], interests[7]],
  kind: "member",
  verified: true
};

const sara: UserProfile = {
  id: "u-sara",
  name: "Sara Hassan",
  city: "Copenhagen",
  country: "Denmark",
  origin: "Erbil",
  bio: "Community volunteer sharing practical help around language, family life, and local events.",
  avatar: "https://images.unsplash.com/photo-1488426862026-3ee34a7d66df?auto=format&fit=crop&w=900&q=80",
  languages: ["sorani", "english"],
  interests: [interests[3], interests[4], interests[6]],
  kind: "member"
};

const rojinCollective: UserProfile = {
  id: "org-rojin",
  name: "Rojin Collective",
  city: "Stockholm",
  country: "Sweden",
  origin: "Diaspora",
  bio: "Verified Kurdish cultural organization spotlighting public gatherings, art, and language nights.",
  avatar: "https://images.unsplash.com/photo-1515169067868-5387ec356754?auto=format&fit=crop&w=900&q=80",
  languages: ["kurmanji", "english"],
  interests: [interests[0], interests[5]],
  kind: "organization",
  verified: true
};

export const homeQuickActions: HomeQuickAction[] = [
  { id: "ask", label: "Ask", icon: "help-circle-outline", tint: "#E9EEFF", iconColor: "#4F6EF7" },
  { id: "services", label: "Services", icon: "storefront-outline", tint: "#E4F6EE", iconColor: "#1EA672" },
  { id: "events", label: "Events", icon: "calendar-outline", tint: "#F2E9FF", iconColor: "#7B57E8" },
  { id: "people", label: "People", icon: "people-outline", tint: "#FFE8F1", iconColor: "#D75A8B" }
];

export const homeFilters: HomeFilter[] = [
  { id: "for-you", label: "For You", active: true },
  { id: "nearby", label: "Nearby" },
  { id: "questions", label: "Questions" },
  { id: "services", label: "Services" },
  { id: "events", label: "Events" }
];

export const questionCategories: QuestionCategory[] = [
  { id: "immigration", label: "Immigration" },
  { id: "jobs", label: "Jobs" },
  { id: "language", label: "Language" },
  { id: "housing", label: "Housing" },
  { id: "family", label: "Family" },
  { id: "business", label: "Business" }
];

export const communityQuestions: CommunityQuestion[] = [
  {
    id: "q1",
    author: currentUser,
    title: "Best Kurdish restaurants in Oslo?",
    body: "Just moved to Oslo and looking for authentic Kurdish food. Any recommendations near Gronland or Toyen?",
    category: questionCategories[3],
    city: "Oslo",
    country: "Norway",
    createdAtLabel: "Recently",
    answersCount: 18,
    featured: true
  },
  {
    id: "q2",
    author: sara,
    title: "How do I apply for Danish citizenship?",
    body: "I have been in Denmark for 8 years. Can someone explain the naturalization process and language requirements?",
    category: questionCategories[0],
    city: "Copenhagen",
    country: "Denmark",
    createdAtLabel: "3h ago",
    answersCount: 32
  },
  {
    id: "q3",
    author: azad,
    title: "Any Kurdish founders in Stockholm looking to network?",
    body: "I am planning a small business breakfast next month and would love to gather Kurdish builders and freelancers.",
    category: questionCategories[5],
    city: "Stockholm",
    country: "Sweden",
    createdAtLabel: "Today",
    answersCount: 9
  }
];

export const communityAnswers: CommunityAnswer[] = [
  {
    id: "a1",
    questionId: "q1",
    author: sara,
    body: "For a warm family-style meal, try the Kurdish kitchens around Gronland first. A few places there have stronger homemade dishes than the bigger chains.",
    createdAtLabel: "45m ago",
    likes: 22,
    isBestAnswer: true
  },
  {
    id: "a2",
    questionId: "q1",
    author: {
      id: "u-dilan",
      name: "Dilan Saeed",
      age: 27,
      city: "Oslo",
      country: "Norway",
      origin: "Kirkuk",
      bio: "Love food guides, community dinners, and helping new people settle into Oslo.",
      avatar: "https://images.unsplash.com/photo-1438761681033-6461ffad8d80?auto=format&fit=crop&w=900&q=80",
      languages: ["sorani", "english", "norwegian"],
      interests: [interests[1], interests[5], interests[6]],
      kind: "member"
    },
    body: "If you want somewhere more casual, look near Toyen and ask for the Kurdish grill spots locals already use. The quality is usually better than the places aimed only at tourists.",
    createdAtLabel: "28m ago",
    likes: 11
  },
  {
    id: "a3",
    questionId: "q2",
    author: currentUser,
    body: "Start with the official citizenship requirements, then check language proof and residence history. It helps a lot to prepare your document timeline before you submit anything.",
    createdAtLabel: "1h ago",
    likes: 9,
    isBestAnswer: true
  },
  {
    id: "a4",
    questionId: "q3",
    author: rojinCollective,
    body: "We can share your breakfast event in our Stockholm community calendar. Send the date and a short description, and we will help you get the word out.",
    createdAtLabel: "Just now",
    likes: 4
  }
];

export const serviceCategories: ServiceCategory[] = [
  { id: "date_ideas", label: "Date Ideas", icon: "heart-outline", tint: "#FFF1F5", iconColor: "#FF6B7A" },
  { id: "beauty_selfcare", label: "Beauty", icon: "sparkles-outline", tint: "#FFF0F8", iconColor: "#CE5A8A" },
  { id: "photographers", label: "Photo", icon: "camera-outline", tint: "#EEF3FF", iconColor: "#5872FF" },
  { id: "wedding", label: "Wedding", icon: "diamond-outline", tint: "#FFF7E8", iconColor: "#D88A00" },
  { id: "events", label: "Events", icon: "calendar-outline", tint: "#F0F7FF", iconColor: "#2F80ED" },
  { id: "online", label: "Online", icon: "laptop-outline", tint: "#F1F0FF", iconColor: "#6E5AE8" },
  { id: "hair", label: "Hair", icon: "cut-outline", tint: "#FFEFE8", iconColor: "#D86B37" },
  { id: "brows", label: "Brows", icon: "eye-outline", tint: "#FFF3E6", iconColor: "#C97834" },
  { id: "lashes", label: "Lashes", icon: "eye-outline", tint: "#F8F0FF", iconColor: "#8B5AC8" },
  { id: "nails", label: "Nails", icon: "hand-left-outline", tint: "#FDEEFF", iconColor: "#B84FB8" },
  { id: "barber", label: "Barber", icon: "cut-outline", tint: "#E8F7EF", iconColor: "#22A36D" },
  { id: "feet", label: "Feet", icon: "walk-outline", tint: "#EEF9F1", iconColor: "#2E9F61" },
  { id: "face", label: "Face", icon: "happy-outline", tint: "#EAF8FF", iconColor: "#2C9FD6" },
  { id: "wellness", label: "Wellness", icon: "leaf-outline", tint: "#ECF9EE", iconColor: "#3A9A57" },
  { id: "makeup", label: "Makeup", icon: "color-palette-outline", tint: "#FFF0F0", iconColor: "#E05C67" },
  { id: "hair_removal", label: "Removal", icon: "water-outline", tint: "#EEF7FF", iconColor: "#4596D8" },
  { id: "massage", label: "Massage", icon: "body-outline", tint: "#FFF6E8", iconColor: "#D98A23" },
  { id: "aesthetic", label: "Aesthetic", icon: "medkit-outline", tint: "#F4F0FF", iconColor: "#7B61D1" },
  { id: "coaching", label: "Coaching", icon: "fitness-outline", tint: "#EEF8F6", iconColor: "#209E8A" },
  { id: "translator", label: "Translate", icon: "language-outline", tint: "#F4F8FF", iconColor: "#4A7BE8" },
  { id: "lawyer", label: "Legal", icon: "document-text-outline", tint: "#EDF0FF", iconColor: "#5872FF" }
];

export const services: ServiceItem[] = [
  {
    id: "s1",
    name: "Kurdish-Norwegian Translation",
    description: "Certified translator for official documents, legal papers, and family immigration forms.",
    category: "Translator",
    city: "Oslo",
    country: "Norway",
    rating: 4.9,
    reviews: 47,
    verified: true
  },
  {
    id: "s2",
    name: "Amed Barber Studio",
    description: "Premium Kurdish barber with classic and modern cuts near the city center.",
    category: "Barber",
    city: "Stockholm",
    country: "Sweden",
    rating: 4.8,
    reviews: 123
  },
  {
    id: "s3",
    name: "Roj Legal Advisory",
    description: "Support with family immigration, citizenship applications, and business registration.",
    category: "Lawyer",
    city: "Copenhagen",
    country: "Denmark",
    rating: 4.7,
    reviews: 31,
    verified: true
  },
  {
    id: "s4",
    name: "Hana Self-care Lounge",
    description: "Facial cleanse, skin glow, and calm self-care packages for everyday reset.",
    category: "beauty_selfcare",
    city: "Oslo",
    country: "Norway",
    rating: 4.9,
    reviews: 64,
    verified: true,
    priceIndication: "750 - 1300 NOK",
    listingPeriod: "month",
    subcategories: ["Facial cleanse", "Skin glow", "Self-care packages"],
    servicesOffered: [
      { name: "Skin glow", price: "From 750 NOK", duration: "60 min" },
      { name: "Self-care package", price: "From 1300 NOK", duration: "90 min" }
    ]
  },
  {
    id: "s5",
    name: "Lana Hair Studio",
    description: "Haircuts, color refresh, extensions, and event styling for women.",
    category: "hair",
    city: "Oslo",
    country: "Norway",
    rating: 4.8,
    reviews: 96,
    verified: true,
    priceIndication: "700 - 1800 NOK",
    listingPeriod: "month",
    subcategories: ["Haircut", "Coloring", "Styling", "Extensions"]
  },
  {
    id: "s6",
    name: "Sora Nail Atelier",
    description: "Gel nails, acrylic sets, manicure, and clean pedicure work.",
    category: "nails",
    city: "Oslo",
    country: "Norway",
    rating: 4.7,
    reviews: 88,
    priceIndication: "450 - 1100 NOK",
    listingPeriod: "week",
    subcategories: ["Gel nails", "Acrylic nails", "Manicure", "Pedicure"]
  },
  {
    id: "s7",
    name: "Roya Brow Bar",
    description: "Brow lift, threading, henna brows, and soft microblading consultation.",
    category: "brows",
    city: "Stockholm",
    country: "Sweden",
    rating: 4.8,
    reviews: 52,
    priceIndication: "250 - 1200 NOK",
    listingPeriod: "month",
    subcategories: ["Brow lift", "Threading", "Henna brows", "Microblading"]
  },
  {
    id: "s8",
    name: "Mira Lash Room",
    description: "Lash extensions, refills, and lash lifts with a soft beauty studio feel.",
    category: "lashes",
    city: "Copenhagen",
    country: "Denmark",
    rating: 4.9,
    reviews: 73,
    verified: true,
    priceIndication: "650 - 1500 NOK",
    listingPeriod: "month",
    subcategories: ["Lash extensions", "Lash refill", "Lash lift"]
  },
  {
    id: "s9",
    name: "Calm Hands Massage",
    description: "Deep tissue, sports massage, hot stone, and couples massage options.",
    category: "massage",
    city: "Oslo",
    country: "Norway",
    rating: 4.8,
    reviews: 41,
    priceIndication: "850 - 1700 NOK",
    listingPeriod: "month",
    subcategories: ["Deep tissue", "Sports massage", "Hot stone", "Couples massage"]
  },
  {
    id: "s10",
    name: "Avin Wedding Studio",
    description: "Wedding styling, photography, makeup, and decoration packages.",
    category: "wedding",
    city: "Stockholm",
    country: "Sweden",
    rating: 4.9,
    reviews: 38,
    verified: true,
    priceIndication: "1800 - 12000 NOK",
    listingPeriod: "month",
    subcategories: ["Wedding makeup", "Photography", "Decoration", "Styling"]
  },
  {
    id: "s11",
    name: "Renas Photo Studio",
    description: "Portraits, couple shoots, family photos, and event photography.",
    category: "photographers",
    city: "Oslo",
    country: "Norway",
    rating: 4.8,
    reviews: 57,
    priceIndication: "1800 - 6000 NOK",
    listingPeriod: "month",
    subcategories: ["Portraits", "Couple shoot", "Event photography"]
  },
  {
    id: "s12",
    name: "Nordic Date Ideas",
    description: "Curated date places, private dinner ideas, and local experience planning.",
    category: "date_ideas",
    city: "Oslo",
    country: "Norway",
    rating: 4.6,
    reviews: 29,
    priceIndication: "250 - 600 NOK",
    listingPeriod: "week",
    subcategories: ["Date places", "Dinner ideas", "Activity planning"]
  },
  {
    id: "s13",
    name: "Silk Hair Removal",
    description: "Waxing, threading, and laser consultation with clear pricing.",
    category: "hair_removal",
    city: "Copenhagen",
    country: "Denmark",
    rating: 4.7,
    reviews: 34,
    priceIndication: "350 - 1800 NOK",
    listingPeriod: "month",
    subcategories: ["Waxing", "Threading", "Laser consultation"]
  }
];

export const events: EventItem[] = [
  {
    id: "e1",
    title: "Kurdish Summer Festival",
    description: "A full evening of music, dance, family activities, and Kurdish food stands.",
    city: "Oslo",
    country: "Norway",
    ...getEventDateDisplay(getFutureEventDate(14, 17)),
    attendees: 342,
    coverImage: "https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?auto=format&fit=crop&w=1200&q=80",
    category: "Cultural"
  },
  {
    id: "e2",
    title: "Kurdish Founders Networking Night",
    description: "An evening for Kurdish founders, creatives, and professionals in Stockholm.",
    city: "Stockholm",
    country: "Sweden",
    ...getEventDateDisplay(getFutureEventDate(21, 18)),
    attendees: 56,
    coverImage: "https://images.unsplash.com/photo-1511578314322-379afb476865?auto=format&fit=crop&w=1200&q=80",
    category: "Business"
  },
  {
    id: "e3",
    title: "Family Picnic by the Water",
    description: "Relaxed outdoor gathering with food, games, and music for families.",
    city: "Copenhagen",
    country: "Denmark",
    ...getEventDateDisplay(getFutureEventDate(28, 12)),
    attendees: 88,
    coverImage: "https://images.unsplash.com/photo-1529156069898-49953e39b3ac?auto=format&fit=crop&w=1200&q=80",
    category: "Family"
  }
];

export const peopleCards: PersonCard[] = [
  {
    id: "person-1",
    profile: {
      ...azad,
      age: 30
    },
    distanceLabel: "Nearby in Stockholm",
    sharedReason: "Shared interest: business"
  },
  {
    id: "person-2",
    profile: {
      ...sara,
      age: 29
    },
    distanceLabel: "Recently active",
    sharedReason: "Speaks Sorani"
  },
  {
    id: "person-3",
    profile: {
      id: "u-hemin",
      name: "Hemin Jalal",
      age: 31,
      city: "Oslo",
      country: "Norway",
      origin: "Hawler",
      bio: "Interested in food, local events, and meeting more Kurdish families in Oslo.",
      avatar: "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&w=900&q=80",
      languages: ["sorani", "norwegian"],
      interests: [interests[1], interests[3], interests[5]],
      kind: "member"
    },
    distanceLabel: "2 km away",
    sharedReason: "Shared interest: events"
  }
];

export const feedPosts: FeedPost[] = [
  {
    id: "p1",
    author: azad,
    media: "https://images.unsplash.com/photo-1511795409834-ef04bbd61622?auto=format&fit=crop&w=1200&q=80",
    caption: "Sharing plans for our next Newroz celebration in Stockholm. Everyone is welcome. Bring your families.",
    createdAt: getRecentISOString(2, 18, 40),
    likes: 128,
    comments: 32,
    type: "image"
  },
  {
    id: "p2",
    author: rojinCollective,
    caption: "Language night this Friday: Sorani conversation tables and a short Kurdish film screening.",
    createdAt: getRecentISOString(1, 9, 20),
    likes: 84,
    comments: 14,
    type: "text"
  }
];

export const postComments: PostComment[] = [
  {
    id: "pc1",
    postId: "p1",
    author: currentUser,
    body: "This looks beautiful. Please share the final program when it is ready.",
    likes: 16,
    createdAtLabel: "18m ago"
  },
  {
    id: "pc2",
    postId: "p1",
    author: rojinCollective,
    body: "We can help spread this through our cultural calendar too.",
    likes: 9,
    createdAtLabel: "10m ago"
  },
  {
    id: "pc3",
    postId: "p2",
    author: azad,
    body: "Language nights like this usually create a really good atmosphere for newcomers.",
    likes: 7,
    createdAtLabel: "Yesterday"
  }
];

export const homePayload: HomePayload = {
  quickActions: homeQuickActions,
  filters: homeFilters,
  nearYouQuestion: communityQuestions[0],
  recommendedServices: services,
  upcomingEvents: events,
  communityFeed: feedPosts
};

function getLegacyLookupIds(id: string, prefix: string) {
  const trimmed = id.trim();
  const numeric = trimmed.match(/^\d+$/) ? `${prefix}${trimmed}` : null;
  const dashedNumeric = trimmed.match(/^\d+$/) ? `${prefix}-${trimmed}` : null;
  return Array.from(new Set([trimmed, numeric, dashedNumeric].filter(Boolean))) as string[];
}

export function getQuestionById(id: string) {
  const ids = getLegacyLookupIds(id, "q");
  return communityQuestions.find((item) => ids.includes(item.id));
}

export function getAnswersForQuestionId(questionId: string) {
  const normalizedQuestionId = getQuestionById(questionId)?.id ?? questionId;
  return communityAnswers.filter((item) => item.questionId === normalizedQuestionId);
}

export function getServiceById(id: string) {
  const ids = getLegacyLookupIds(id, "s");
  return services.find((item) => ids.includes(item.id));
}

export function getEventById(id: string) {
  const ids = getLegacyLookupIds(id, "e");
  return events.find((item) => ids.includes(item.id));
}

export function getPersonById(id: string) {
  const ids = getLegacyLookupIds(id, "person");
  return peopleCards.find((item) => ids.includes(item.id) || ids.includes(item.profile.id));
}

export function getPostById(id: string) {
  const ids = getLegacyLookupIds(id, "p");
  return feedPosts.find((item) => ids.includes(item.id));
}

export function getCommentsForPostId(postId: string) {
  const normalizedPostId = getPostById(postId)?.id ?? postId;
  return postComments.filter((item) => item.postId === normalizedPostId);
}
