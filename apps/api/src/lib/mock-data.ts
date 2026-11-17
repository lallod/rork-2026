import type { Answer, Event, FeedPost, Membership, Message, MessageRequest, NotificationItem, PostComment, Profile, Question, Report, SavedItem, Service, ServiceReview, UserPreference } from "@kurdlove/shared";

export type DemoAuthUser = {
  id: string;
  email: string;
  passwordHash: string;
  displayName: string;
  createdAt: string;
};

export type DemoProfileFollow = {
  id: string;
  followerId: string;
  followingId: string;
  createdAt: string;
};

export type DemoProfileConnection = {
  id: string;
  actorId: string;
  targetId: string;
  createdAt: string;
};

export type DemoStore = {
  authUsers: DemoAuthUser[];
  profiles: Profile[];
  feedPosts: FeedPost[];
  postComments: PostComment[];
  messages: Message[];
  messageRequests: MessageRequest[];
  userPreferences: UserPreference[];
  questions: Question[];
  answers: Answer[];
  services: Service[];
  serviceReviews: ServiceReview[];
  memberships: Membership[];
  events: Event[];
  savedItems: SavedItem[];
  notifications: NotificationItem[];
  reports: Report[];
  profileFollows: DemoProfileFollow[];
  profileConnections: DemoProfileConnection[];
};

function getFutureEventDate(daysFromNow: number, hour: number) {
  const date = new Date();
  date.setDate(date.getDate() + daysFromNow);
  date.setHours(hour, 0, 0, 0);
  return date;
}

function getRecentISOString(daysAgo: number, hour: number, minute = 0) {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

function getEventDateLabel(date: Date) {
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "long" });
}

const summerFestivalStartsAt = getFutureEventDate(14, 17);
const foundersNightStartsAt = getFutureEventDate(21, 18);

export const initialProfiles: Profile[] = [
  {
    id: "u1",
    name: "Roshna Amin",
    city: "Oslo",
    country: "Norway",
    origin: "Sulaymaniyah",
    languages: ["sorani", "norwegian", "english"],
    bio: "Building warmer Kurdish community spaces in Oslo through events, food, and practical support.",
    interests: ["Culture", "Events", "Language", "Community"],
    role: "member",
    avatar: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=800&q=80",
    verified: true,
    profileVisibility: "everyone"
  },
  {
    id: "u2",
    name: "Azad Karim",
    city: "Stockholm",
    country: "Sweden",
    origin: "Duhok",
    languages: ["kurmanji", "swedish", "english"],
    bio: "Helping organize Kurdish business and culture events across Stockholm.",
    interests: ["Business", "Events", "Community"],
    role: "member",
    avatar: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=800&q=80",
    verified: true,
    profileVisibility: "everyone"
  },
  {
    id: "u3",
    name: "Rojin Collective",
    city: "Stockholm",
    country: "Sweden",
    origin: "Diaspora",
    languages: ["kurmanji", "english"],
    bio: "Verified Kurdish cultural organization spotlighting public gatherings, film, and language nights.",
    interests: ["Culture", "Events", "Art"],
    role: "organization",
    avatar: "https://images.unsplash.com/photo-1515169067868-5387ec356754?auto=format&fit=crop&w=800&q=80",
    verified: true,
    profileVisibility: "everyone"
  },
  {
    id: "u4",
    name: "Naz Barzani",
    city: "Oslo",
    country: "Norway",
    origin: "Erbil",
    languages: ["kurmanji", "norwegian", "english"],
    bio: "Architect dreaming in curves and light. Kurdish roots, Nordic soul.",
    interests: ["Architecture", "Design", "Art", "Yoga", "Nature"],
    role: "member",
    avatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&h=200&fit=crop&crop=face",
    verified: true,
    profileVisibility: "everyone"
  },
  {
    id: "u5",
    name: "Karwan Soran",
    city: "London",
    country: "UK",
    origin: "Sulaymaniyah",
    languages: ["sorani", "english", "norwegian"],
    bio: "Chef specializing in Kurdish fusion cuisine. The way to my heart is through food.",
    interests: ["Cooking", "Food", "Travel", "Culture", "Business"],
    role: "member",
    avatar: "https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=200&h=200&fit=crop&crop=face",
    verified: true,
    profileVisibility: "everyone"
  }
];

export const initialFeedPosts: FeedPost[] = [
  {
    id: "p1",
    authorId: "u2",
    caption: "Sharing plans for our next Newroz celebration in Stockholm. Everyone is welcome. Bring your families.\n\n#Newroz #Kurdistan #Stockholm #Community",
    mediaUrl: "https://images.unsplash.com/photo-1511795409834-ef04bbd61622?auto=format&fit=crop&w=1200&q=80",
    likes: 128,
    comments: 32,
    createdAt: getRecentISOString(2, 18, 40),
    type: "image",
    city: "Stockholm",
    country: "Sweden",
    language: "kurmanji"
  },
  {
    id: "p2",
    authorId: "u3",
    caption: "Language night this Friday: Sorani conversation tables and a short Kurdish film screening.\n\n#KurdishLanguage #Sorani #Film #Stockholm",
    likes: 84,
    comments: 14,
    createdAt: getRecentISOString(1, 9, 20),
    type: "status",
    city: "Stockholm",
    country: "Sweden",
    language: "english"
  }
];

export const initialPostComments: PostComment[] = [
  {
    id: "pc1",
    postId: "p1",
    authorId: "u1",
    body: "This looks beautiful. Please share the final program when it is ready.",
    likes: 16,
    createdAt: getRecentISOString(2, 19, 10),
    status: "published"
  },
  {
    id: "pc2",
    postId: "p1",
    authorId: "u3",
    body: "We can help spread this through our cultural calendar as well.",
    likes: 9,
    createdAt: getRecentISOString(2, 19, 22),
    status: "published"
  },
  {
    id: "pc3",
    postId: "p2",
    authorId: "u2",
    body: "Love this format. Language nights always bring in a good mix of new and familiar faces.",
    likes: 7,
    createdAt: getRecentISOString(1, 10),
    status: "published"
  }
];

export const initialMessages: Message[] = [
  {
    id: "msg-live-1",
    senderId: "u4",
    recipientId: "u1",
    text: "Hey! I saw you like architecture too.",
    createdAt: getRecentISOString(0, 10, 24),
    read: true,
    type: "text"
  },
  {
    id: "msg-live-2",
    senderId: "u1",
    recipientId: "u4",
    text: "Yes, the blend of Kurdish patterns and modern materials is beautiful.",
    createdAt: getRecentISOString(0, 10, 26),
    read: true,
    type: "text"
  }
];

export const initialMessageRequests: MessageRequest[] = [
  {
    id: "req-1",
    userId: "u3",
    recipientId: "u1",
    name: "Rezan Khalid",
    avatar: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200&h=200&fit=crop&crop=face",
    message: "Hi, I saw your post about Newroz. Would love to connect.",
    createdAt: getRecentISOString(0, 0, 40),
    status: "pending"
  },
  {
    id: "req-2",
    userId: "u5",
    recipientId: "u1",
    name: "Karwan Soran",
    avatar: "https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=200&h=200&fit=crop&crop=face",
    message: "Your culture photos are beautiful. Can I ask where they were taken?",
    createdAt: getRecentISOString(1, 23, 58),
    status: "pending"
  }
];

export const initialUserPreferences: UserPreference[] = [
  {
    userId: "u1",
    language: "English",
    city: "Oslo, Norway",
    profileVisibility: "everyone",
    ageRange: "24-34",
    distance: "Worldwide",
    genderPreference: "Everyone",
    intent: "Any",
    notifications: {
      Push: true,
      Email: false,
      Sounds: true,
      "Read receipts": true
    },
    hiddenProfileIds: [],
    blockedProfileIds: [],
    updatedAt: getRecentISOString(0, 10)
  }
];

export const initialQuestions: Question[] = [
  {
    id: "q1",
    authorId: "u1",
    title: "Best Kurdish restaurants in Oslo?",
    body: "Just moved to Oslo and looking for authentic Kurdish food. Any recommendations near Gronland or Toyen?",
    category: "Housing",
    city: "Oslo",
    country: "Norway",
    language: "english",
    answersCount: 18,
    createdAt: getRecentISOString(0, 9, 20),
    status: "published"
  },
  {
    id: "q2",
    authorId: "u2",
    title: "Any Kurdish founders in Stockholm looking to network?",
    body: "Planning a small breakfast next month for Kurdish builders and freelancers.",
    category: "Business",
    city: "Stockholm",
    country: "Sweden",
    language: "english",
    answersCount: 9,
    createdAt: getRecentISOString(0, 8),
    status: "published"
  }
];

export const initialAnswers: Answer[] = [
  {
    id: "a1",
    questionId: "q1",
    authorId: "u2",
    body: "Check the Kurdish spots around Gronland first. The smaller family-run places there usually have the best rice dishes and stews.",
    likes: 22,
    createdAt: getRecentISOString(0, 10, 40),
    isBestAnswer: true,
    status: "published"
  },
  {
    id: "a2",
    questionId: "q1",
    authorId: "u3",
    body: "If you want something more social, try a place that also hosts community dinners. Those often have the warmest atmosphere for newcomers.",
    likes: 11,
    createdAt: getRecentISOString(0, 11, 5),
    status: "published"
  },
  {
    id: "a3",
    questionId: "q2",
    authorId: "u1",
    body: "A breakfast format is a strong idea. If you set the date early, I think you will get a good mix of freelancers and founders.",
    likes: 8,
    createdAt: getRecentISOString(0, 9, 30),
    status: "published"
  }
];

export const initialServices: Service[] = [
  {
    id: "s1",
    ownerId: "u3",
    name: "Kurdish-Norwegian Translation",
    category: "online",
    description: "Certified translator for official documents, legal papers, and family immigration forms.",
    city: "Oslo",
    country: "Norway",
    language: "norwegian",
    rating: 4.9,
    reviews: 47,
    subcategories: ["Coaching", "Design", "Consulting", "Lessons"],
    priceIndication: "450 - 1200 NOK",
    listingPeriod: "month",
    profileImageUrl: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=240&h=240&fit=crop&crop=face",
    coverImageUrl: "https://images.unsplash.com/photo-1552664730-d307ca884978?w=900&h=540&fit=crop",
    galleryImageUrls: [
      "https://images.unsplash.com/photo-1552664730-d307ca884978?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1517245386807-bb43f82c33c4?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1515377905703-c4788e51af15?w=500&h=500&fit=crop"
    ],
    servicesOffered: [
      { name: "Document translation", price: "From 450 NOK", duration: "48h" },
      { name: "Profile design review", price: "From 500 NOK", duration: "45 min" },
      { name: "Certified form review", price: "From 800 NOK", duration: "24h" }
    ],
    tags: ["#translation", "#online", "#oslo"],
    verified: true,
    status: "published"
  },
  {
    id: "s2",
    ownerId: "u5",
    name: "Azad Barber Lounge",
    category: "barber",
    description: "Premium Kurdish barber with classic and modern cuts near the city center.",
    city: "Stockholm",
    country: "Sweden",
    language: "swedish",
    rating: 4.8,
    reviews: 123,
    subcategories: ["Haircut", "Beard trim", "Fade", "Grooming"],
    priceIndication: "450 - 1200 NOK",
    listingPeriod: "month",
    profileImageUrl: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=240&h=240&fit=crop&crop=face",
    coverImageUrl: "https://images.unsplash.com/photo-1503951914875-452162b0f3f1?w=900&h=540&fit=crop",
    galleryImageUrls: [
      "https://images.unsplash.com/photo-1503951914875-452162b0f3f1?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1621605815971-fbc98d665033?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1599351431202-1e0f0137899a?w=500&h=500&fit=crop"
    ],
    servicesOffered: [
      { name: "Haircut and fade", price: "From 450 NOK", duration: "45 min" },
      { name: "Haircut and beard", price: "From 650 NOK", duration: "60 min" }
    ],
    tags: ["#barber", "#fade", "#stockholm"],
    verified: true,
    status: "published"
  },
  {
    id: "s3",
    ownerId: "u4",
    name: "Narin Glow Studio",
    category: "wellness",
    description: "Soft luxury facial treatments, deep cleanse and calm self-care rituals for dates, events and everyday life.",
    city: "Oslo",
    country: "Norway",
    language: "norwegian",
    rating: 4.9,
    reviews: 86,
    subcategories: ["Facial cleanse", "Skin glow", "Self-care", "Self-care packages", "Relaxation", "Skin care"],
    priceIndication: "650 - 1200 NOK",
    listingPeriod: "month",
    profileImageUrl: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=240&h=240&fit=crop&crop=face",
    coverImageUrl: "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=900&h=540&fit=crop",
    galleryImageUrls: [
      "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1598440947619-2c35fc9aa908?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1515377905703-c4788e51af15?w=500&h=500&fit=crop"
    ],
    servicesOffered: [
      { name: "Deep facial cleanse", price: "From 650 NOK", duration: "60 min" },
      { name: "Relaxation skin care", price: "From 850 NOK", duration: "75 min" },
      { name: "Glow care package", price: "From 950 NOK", duration: "90 min" }
    ],
    tags: ["#facial", "#cleanse", "#wellness", "#oslo"],
    verified: true,
    status: "published"
  },
  {
    id: "s4",
    ownerId: "u4",
    name: "Lana Hair & Lashes",
    category: "hair",
    description: "Hair styling, lashes and soft glam for weddings, dinners and special nights.",
    city: "Berlin",
    country: "Germany",
    language: "english",
    rating: 4.8,
    reviews: 42,
    subcategories: ["Haircut", "Coloring", "Styling", "Extensions", "Keratin", "Lash extensions", "Lash refill"],
    priceIndication: "900 - 1800 NOK",
    listingPeriod: "month",
    profileImageUrl: "https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=240&h=240&fit=crop&crop=face",
    coverImageUrl: "https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=900&h=540&fit=crop",
    galleryImageUrls: [
      "https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1560066984-138dadb4c035?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1487412947147-5cebf100ffc2?w=500&h=500&fit=crop"
    ],
    servicesOffered: [
      { name: "Women's haircut", price: "From 700 NOK", duration: "60 min" },
      { name: "Color refresh", price: "From 1200 NOK", duration: "120 min" },
      { name: "Event hair styling", price: "From 900 NOK", duration: "75 min" },
      { name: "Keratin smoothing", price: "From 1600 NOK", duration: "150 min" },
      { name: "Lash extensions", price: "From 1100 NOK", duration: "120 min" }
    ],
    tags: ["#hair", "#lashes", "#beauty"],
    verified: true,
    status: "published"
  },
  {
    id: "s5",
    ownerId: "u3",
    name: "Rezan Photo Stories",
    category: "photographers",
    description: "Portrait, couple and engagement photography with warm editorial feeling.",
    city: "Stockholm",
    country: "Sweden",
    language: "swedish",
    rating: 4.9,
    reviews: 51,
    subcategories: ["Portraits", "Couples", "Engagement", "Events"],
    priceIndication: "1800 - 6000 NOK",
    listingPeriod: "month",
    profileImageUrl: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=240&h=240&fit=crop&crop=face",
    coverImageUrl: "https://images.unsplash.com/photo-1519741497674-611481863552?w=900&h=540&fit=crop",
    galleryImageUrls: [
      "https://images.unsplash.com/photo-1519741497674-611481863552?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1529634806980-85c3dd6d34ac?w=500&h=500&fit=crop"
    ],
    servicesOffered: [
      { name: "Couple shoot", price: "From 1800 NOK", duration: "90 min" },
      { name: "Engagement photos", price: "From 3500 NOK" }
    ],
    tags: ["#photographer", "#couples", "#wedding"],
    verified: true,
    status: "published"
  },
  {
    id: "s6",
    ownerId: "u5",
    name: "Nordic Date Ideas",
    category: "date_ideas",
    description: "Curated date ideas and local experiences to share with your match.",
    city: "Oslo",
    country: "Norway",
    language: "english",
    rating: 4.7,
    reviews: 33,
    subcategories: ["Romantic cafes", "Dinner spots", "Activity dates", "Weekend ideas"],
    priceIndication: "250 - 600 NOK",
    listingPeriod: "week",
    profileImageUrl: "https://images.unsplash.com/photo-1520975954732-35dd22299614?w=240&h=240&fit=crop",
    coverImageUrl: "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=900&h=540&fit=crop",
    galleryImageUrls: [
      "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1528605248644-14dd04022da1?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1514933651103-005eec06c04b?w=500&h=500&fit=crop"
    ],
    servicesOffered: [
      { name: "Custom date plan", price: "From 250 NOK" },
      { name: "Dinner spot shortlist", price: "From 300 NOK" },
      { name: "Weekend date guide", price: "From 450 NOK" }
    ],
    tags: ["#dateideas", "#oslo", "#romantic"],
    status: "published"
  },
  {
    id: "s7",
    ownerId: "u4",
    name: "Sora Nail Atelier",
    category: "nails",
    description: "Clean gel sets, soft glam nails and detailed manicures for everyday style and date nights.",
    city: "Oslo",
    country: "Norway",
    language: "norwegian",
    rating: 4.8,
    reviews: 39,
    subcategories: ["Gel nails", "Acrylic nails", "Manicure", "Pedicure"],
    priceIndication: "450 - 1100 NOK",
    listingPeriod: "month",
    profileImageUrl: "https://images.unsplash.com/photo-1491349174775-aaafddd81942?w=240&h=240&fit=crop&crop=face",
    coverImageUrl: "https://images.unsplash.com/photo-1604654894610-df63bc536371?w=900&h=540&fit=crop",
    galleryImageUrls: [
      "https://images.unsplash.com/photo-1604654894610-df63bc536371?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1610992015732-2449b76344bc?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1607779097040-26e80aa78e66?w=500&h=500&fit=crop"
    ],
    servicesOffered: [
      { name: "Gel nails", price: "From 700 NOK", duration: "75 min" },
      { name: "Classic manicure", price: "From 450 NOK", duration: "45 min" }
    ],
    tags: ["#nails", "#gelnails", "#manicure"],
    verified: true,
    status: "published"
  },
  {
    id: "s8",
    ownerId: "u4",
    name: "Roya Brow Bar",
    category: "brows",
    description: "Brow shaping, threading and soft brow lift treatments with a natural finish.",
    city: "Oslo",
    country: "Norway",
    language: "norwegian",
    rating: 4.7,
    reviews: 58,
    subcategories: ["Brow lift", "Microblading", "Henna brows", "Threading"],
    priceIndication: "250 - 1200 NOK",
    listingPeriod: "month",
    profileImageUrl: "https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=240&h=240&fit=crop&crop=face",
    coverImageUrl: "https://images.unsplash.com/photo-1598440947619-2c35fc9aa908?w=900&h=540&fit=crop",
    galleryImageUrls: [
      "https://images.unsplash.com/photo-1598440947619-2c35fc9aa908?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1515377905703-c4788e51af15?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1522337660859-02fbefca4702?w=500&h=500&fit=crop"
    ],
    servicesOffered: [
      { name: "Brow lift", price: "From 600 NOK", duration: "50 min" },
      { name: "Threading", price: "From 250 NOK", duration: "20 min" }
    ],
    tags: ["#brows", "#threading", "#browlift"],
    verified: true,
    status: "published"
  },
  {
    id: "s9",
    ownerId: "u4",
    name: "Mira Lash Room",
    category: "lashes",
    description: "Soft lash extensions, refills and lash lifts for a fresh but natural look.",
    city: "Berlin",
    country: "Germany",
    language: "english",
    rating: 4.9,
    reviews: 44,
    subcategories: ["Lash extensions", "Lash refill", "Lash lift"],
    priceIndication: "650 - 1500 NOK",
    listingPeriod: "month",
    profileImageUrl: "https://images.unsplash.com/photo-1548142813-c348350df52b?w=240&h=240&fit=crop&crop=face",
    coverImageUrl: "https://images.unsplash.com/photo-1487412947147-5cebf100ffc2?w=900&h=540&fit=crop",
    galleryImageUrls: [
      "https://images.unsplash.com/photo-1487412947147-5cebf100ffc2?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1560066984-138dadb4c035?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=500&h=500&fit=crop"
    ],
    servicesOffered: [
      { name: "Lash extensions", price: "From 1100 NOK", duration: "120 min" },
      { name: "Lash refill", price: "From 650 NOK", duration: "60 min" }
    ],
    tags: ["#lashes", "#lashlift", "#beauty"],
    verified: true,
    status: "published"
  },
  {
    id: "s10",
    ownerId: "u5",
    name: "Calm Hands Massage",
    category: "massage",
    description: "Relaxing and therapeutic massage services for stress relief, recovery and couples.",
    city: "Oslo",
    country: "Norway",
    language: "norwegian",
    rating: 4.8,
    reviews: 71,
    subcategories: ["Sports massage", "Deep tissue", "Hot stone", "Couples massage"],
    priceIndication: "850 - 1900 NOK",
    listingPeriod: "month",
    profileImageUrl: "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=240&h=240&fit=crop&crop=face",
    coverImageUrl: "https://images.unsplash.com/photo-1544161515-4ab6ce6db874?w=900&h=540&fit=crop",
    galleryImageUrls: [
      "https://images.unsplash.com/photo-1544161515-4ab6ce6db874?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1519823551278-64ac92734fb1?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1600334129128-685c5582fd35?w=500&h=500&fit=crop"
    ],
    servicesOffered: [
      { name: "Deep tissue", price: "From 850 NOK", duration: "60 min" },
      { name: "Couples massage", price: "From 1700 NOK", duration: "75 min" }
    ],
    tags: ["#massage", "#wellness", "#couples"],
    verified: true,
    status: "published"
  },
  {
    id: "s11",
    ownerId: "u3",
    name: "Avin Wedding Studio",
    category: "wedding",
    description: "Wedding styling, makeup, photography and decoration packages for intimate celebrations.",
    city: "Stockholm",
    country: "Sweden",
    language: "swedish",
    rating: 4.9,
    reviews: 36,
    subcategories: ["Hair", "Makeup", "Photography", "Decoration"],
    priceIndication: "1800 - 12000 NOK",
    listingPeriod: "month",
    profileImageUrl: "https://images.unsplash.com/photo-1524504388940-b1c1722653e1?w=240&h=240&fit=crop&crop=face",
    coverImageUrl: "https://images.unsplash.com/photo-1511285560929-80b456fea0bc?w=900&h=540&fit=crop",
    galleryImageUrls: [
      "https://images.unsplash.com/photo-1511285560929-80b456fea0bc?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1519741497674-611481863552?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1520854221256-17451cc331bf?w=500&h=500&fit=crop"
    ],
    servicesOffered: [
      { name: "Wedding makeup", price: "From 1800 NOK" },
      { name: "Photo and decoration package", price: "From 8500 NOK" }
    ],
    tags: ["#wedding", "#makeup", "#photography"],
    verified: true,
    status: "published"
  },
  {
    id: "s12",
    ownerId: "u3",
    name: "Roj Event Collective",
    category: "events",
    description: "Decor, planning and music support for birthdays, engagement parties and cultural events.",
    city: "Oslo",
    country: "Norway",
    language: "norwegian",
    rating: 4.6,
    reviews: 29,
    subcategories: ["Decor", "DJ", "Catering", "Planning"],
    priceIndication: "2500 - 15000 NOK",
    listingPeriod: "month",
    profileImageUrl: "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=240&h=240&fit=crop&crop=face",
    coverImageUrl: "https://images.unsplash.com/photo-1511795409834-ef04bbd61622?w=900&h=540&fit=crop",
    galleryImageUrls: [
      "https://images.unsplash.com/photo-1511795409834-ef04bbd61622?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1492684223066-81342ee5ff30?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1505236858219-8359eb29e329?w=500&h=500&fit=crop"
    ],
    servicesOffered: [
      { name: "Event decor", price: "From 2500 NOK" },
      { name: "Planning support", price: "From 4000 NOK" }
    ],
    tags: ["#events", "#decor", "#planning"],
    status: "published"
  },
  {
    id: "s13",
    ownerId: "u4",
    name: "Dilan Makeup House",
    category: "makeup",
    description: "Soft glam, wedding makeup and event looks with warm skin-focused styling.",
    city: "Oslo",
    country: "Norway",
    language: "norwegian",
    rating: 4.8,
    reviews: 62,
    subcategories: ["Daily glam", "Wedding makeup", "Event makeup"],
    priceIndication: "750 - 1800 NOK",
    listingPeriod: "month",
    profileImageUrl: "https://images.unsplash.com/photo-1531123897727-8f129e1688ce?w=240&h=240&fit=crop&crop=face",
    coverImageUrl: "https://images.unsplash.com/photo-1487412947147-5cebf100ffc2?w=900&h=540&fit=crop",
    galleryImageUrls: [
      "https://images.unsplash.com/photo-1487412947147-5cebf100ffc2?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1516975080664-ed2fc6a32937?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1522337660859-02fbefca4702?w=500&h=500&fit=crop"
    ],
    servicesOffered: [
      { name: "Daily glam", price: "From 750 NOK", duration: "60 min" },
      { name: "Event makeup", price: "From 1200 NOK", duration: "90 min" }
    ],
    tags: ["#makeup", "#glam", "#eventmakeup"],
    verified: true,
    status: "published"
  },
  {
    id: "s14",
    ownerId: "u4",
    name: "Ava Aesthetic Clinic",
    category: "aesthetic",
    description: "Aesthetic beauty treatments with clean consultation-first presentation and verified care.",
    city: "Berlin",
    country: "Germany",
    language: "english",
    rating: 4.7,
    reviews: 48,
    subcategories: ["Fillers", "Botox", "Teeth whitening", "Permanent makeup"],
    priceIndication: "550 - 3200 NOK",
    listingPeriod: "month",
    profileImageUrl: "https://images.unsplash.com/photo-1551836022-deb4988cc6c0?w=240&h=240&fit=crop",
    coverImageUrl: "https://images.unsplash.com/photo-1598300188904-6287d52746ad?w=900&h=540&fit=crop",
    galleryImageUrls: [
      "https://images.unsplash.com/photo-1598300188904-6287d52746ad?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1522337660859-02fbefca4702?w=500&h=500&fit=crop"
    ],
    servicesOffered: [
      { name: "Teeth whitening", price: "From 1400 NOK", duration: "60 min" },
      { name: "Consultation", price: "From 550 NOK", duration: "30 min" }
    ],
    tags: ["#aesthetic", "#beauty", "#clinic"],
    verified: true,
    status: "published"
  },
  {
    id: "s15",
    ownerId: "u4",
    name: "Silk Hair Removal",
    category: "hair_removal",
    description: "Waxing, threading and laser consultations for smooth skin care routines.",
    city: "Oslo",
    country: "Norway",
    language: "norwegian",
    rating: 4.7,
    reviews: 34,
    subcategories: ["Waxing", "Threading", "Laser"],
    priceIndication: "350 - 1800 NOK",
    listingPeriod: "month",
    profileImageUrl: "https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=240&h=240&fit=crop&crop=face",
    coverImageUrl: "https://images.unsplash.com/photo-1522337660859-02fbefca4702?w=900&h=540&fit=crop",
    galleryImageUrls: [
      "https://images.unsplash.com/photo-1522337660859-02fbefca4702?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1515377905703-c4788e51af15?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=500&h=500&fit=crop"
    ],
    servicesOffered: [
      { name: "Waxing", price: "From 350 NOK", duration: "30 min" },
      { name: "Laser consultation", price: "From 650 NOK", duration: "30 min" }
    ],
    tags: ["#waxing", "#threading", "#hairremoval"],
    verified: true,
    status: "published"
  },
  {
    id: "s16",
    ownerId: "u4",
    name: "Sipan Foot Care",
    category: "feet",
    description: "Pedicure, foot care and spa treatments for simple everyday wellbeing.",
    city: "Oslo",
    country: "Norway",
    language: "norwegian",
    rating: 4.6,
    reviews: 28,
    subcategories: ["Pedicure", "Foot care", "Spa treatment"],
    priceIndication: "450 - 1200 NOK",
    listingPeriod: "month",
    profileImageUrl: "https://images.unsplash.com/photo-1491349174775-aaafddd81942?w=240&h=240&fit=crop&crop=face",
    coverImageUrl: "https://images.unsplash.com/photo-1519014816548-bf5fe059798b?w=900&h=540&fit=crop",
    galleryImageUrls: [
      "https://images.unsplash.com/photo-1519014816548-bf5fe059798b?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1604654894610-df63bc536371?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1610992015732-2449b76344bc?w=500&h=500&fit=crop"
    ],
    servicesOffered: [
      { name: "Pedicure", price: "From 550 NOK", duration: "50 min" },
      { name: "Foot care", price: "From 450 NOK", duration: "40 min" }
    ],
    tags: ["#feet", "#pedicure", "#footcare"],
    status: "published"
  },
  {
    id: "s17",
    ownerId: "u4",
    name: "Zerin Face Studio",
    category: "face",
    description: "Face-focused skin care, cleanse and glow treatments for everyday confidence.",
    city: "Oslo",
    country: "Norway",
    language: "norwegian",
    rating: 4.8,
    reviews: 31,
    subcategories: ["Facial", "Skin care", "Cleanse", "Glow treatment"],
    priceIndication: "550 - 1400 NOK",
    listingPeriod: "month",
    profileImageUrl: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=240&h=240&fit=crop&crop=face",
    coverImageUrl: "https://images.unsplash.com/photo-1515377905703-c4788e51af15?w=900&h=540&fit=crop",
    galleryImageUrls: [
      "https://images.unsplash.com/photo-1515377905703-c4788e51af15?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1598440947619-2c35fc9aa908?w=500&h=500&fit=crop"
    ],
    servicesOffered: [
      { name: "Face cleanse", price: "From 550 NOK", duration: "45 min" },
      { name: "Glow treatment", price: "From 950 NOK", duration: "75 min" }
    ],
    tags: ["#face", "#skincare", "#glow"],
    verified: true,
    status: "published"
  },
  {
    id: "s18",
    ownerId: "u5",
    name: "Zagros Coaching",
    category: "coaching",
    description: "Online coaching for confidence, profile presentation, dating habits and fitness routines.",
    city: "Online",
    country: "Remote",
    language: "english",
    rating: 4.6,
    reviews: 27,
    subcategories: ["Dating coaching", "Fitness coaching", "Confidence"],
    priceIndication: "500 - 1200 NOK",
    listingPeriod: "month",
    profileImageUrl: "https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=240&h=240&fit=crop&crop=face",
    coverImageUrl: "https://images.unsplash.com/photo-1543269865-cbf427effbad?w=900&h=540&fit=crop",
    galleryImageUrls: [
      "https://images.unsplash.com/photo-1543269865-cbf427effbad?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1552664730-d307ca884978?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1517245386807-bb43f82c33c4?w=500&h=500&fit=crop"
    ],
    servicesOffered: [
      { name: "Profile coaching", price: "From 500 NOK", duration: "45 min" },
      { name: "Confidence session", price: "From 800 NOK", duration: "60 min" }
    ],
    tags: ["#coaching", "#online", "#dating"],
    verified: true,
    status: "published"
  },
  {
    id: "s19",
    ownerId: "u4",
    name: "Hana Self-care Lounge",
    category: "beauty_selfcare",
    description: "Beauty and self-care packages with facial cleanse, skin glow and calm appointment flow.",
    city: "Oslo",
    country: "Norway",
    language: "norwegian",
    rating: 4.8,
    reviews: 52,
    subcategories: ["Facial cleanse", "Skin glow", "Self-care packages"],
    priceIndication: "600 - 1600 NOK",
    listingPeriod: "month",
    profileImageUrl: "https://images.unsplash.com/photo-1548142813-c348350df52b?w=240&h=240&fit=crop&crop=face",
    coverImageUrl: "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=900&h=540&fit=crop",
    galleryImageUrls: [
      "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1515377905703-c4788e51af15?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1598440947619-2c35fc9aa908?w=500&h=500&fit=crop"
    ],
    servicesOffered: [
      { name: "Skin glow", price: "From 750 NOK", duration: "60 min" },
      { name: "Self-care package", price: "From 1300 NOK", duration: "90 min" }
    ],
    tags: ["#beauty", "#selfcare", "#skinglow"],
    verified: true,
    status: "published"
  }
];

export const initialEvents: Event[] = [
  {
    id: "e1",
    organizerId: "u3",
    title: "Kurdish Summer Festival",
    description: "A full evening of music, dance, family activities, and Kurdish food stands.",
    category: "Cultural",
    city: "Oslo",
    country: "Norway",
    language: "norwegian",
    dateLabel: getEventDateLabel(summerFestivalStartsAt),
    startsAt: summerFestivalStartsAt.toISOString(),
    attendees: 342,
    coverImage: "https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?auto=format&fit=crop&w=1200&q=80",
    status: "published"
  },
  {
    id: "e2",
    organizerId: "u2",
    title: "Kurdish Founders Networking Night",
    description: "An evening for Kurdish founders, creatives, and professionals in Stockholm.",
    category: "Business",
    city: "Stockholm",
    country: "Sweden",
    language: "english",
    dateLabel: getEventDateLabel(foundersNightStartsAt),
    startsAt: foundersNightStartsAt.toISOString(),
    attendees: 56,
    coverImage: "https://images.unsplash.com/photo-1511578314322-379afb476865?auto=format&fit=crop&w=1200&q=80",
    status: "published"
  }
];

export const initialServiceReviews: ServiceReview[] = [
  {
    id: "sr1",
    serviceId: "s1",
    authorId: "u1",
    rating: 5,
    body: "Clear communication and fast document translation.",
    createdAt: getRecentISOString(1, 12, 10),
    status: "published"
  },
  {
    id: "sr2",
    serviceId: "s2",
    authorId: "u2",
    rating: 5,
    body: "Clean cut and easy to arrange through chat.",
    createdAt: getRecentISOString(1, 12, 40),
    status: "published"
  }
];

export const initialMemberships: Membership[] = [
  {
    id: "membership-u1",
    userId: "u1",
    plan: "free",
    status: "inactive",
    createdAt: getRecentISOString(0, 10),
    updatedAt: getRecentISOString(0, 10)
  }
];

export const initialSavedItems: SavedItem[] = [
  { id: "save-1", userId: "u1", entityType: "event", entityId: "e1", createdAt: getRecentISOString(1, 10) },
  { id: "save-2", userId: "u1", entityType: "service", entityId: "s1", createdAt: getRecentISOString(1, 10, 10) }
];

export const initialNotifications: NotificationItem[] = [
  {
    id: "n1",
    userId: "u1",
    type: "answer",
    entityType: "question",
    entityId: "q1",
    title: "Sara answered your question",
    body: "A new answer was added to your Oslo restaurant question.",
    createdAt: getRecentISOString(0, 11, 20),
    read: false
  },
  {
    id: "n2",
    userId: "u1",
    type: "event",
    entityType: "event",
    entityId: "e1",
    title: "Kurdish Summer Festival is trending near you",
    body: "The Oslo community is saving this event quickly.",
    createdAt: getRecentISOString(0, 13),
    read: true
  }
];

export const initialReports: Report[] = [
  {
    id: "r1",
    reporterId: "u1",
    entityType: "profile",
    entityId: "u2",
    reason: "spam",
    status: "open"
  }
];

export const initialDemoStore: DemoStore = {
  authUsers: [],
  profiles: initialProfiles,
  feedPosts: initialFeedPosts,
  postComments: initialPostComments,
  messages: initialMessages,
  messageRequests: initialMessageRequests,
  userPreferences: initialUserPreferences,
  questions: initialQuestions,
  answers: initialAnswers,
  services: initialServices,
  serviceReviews: initialServiceReviews,
  memberships: initialMemberships,
  events: initialEvents,
  savedItems: initialSavedItems,
  notifications: initialNotifications,
  reports: initialReports,
  profileFollows: [],
  profileConnections: []
};
