import type { Answer, Event, FeedPost, Membership, Message, MessageRequest, NotificationItem, PostComment, Profile, Question, Report, SavedItem, Service, ServiceReview, UserPreference } from "@kurdconnect/shared";

export type DemoStore = {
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
};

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
    caption: "Organizing a Newroz celebration in Stockholm this March. Everyone is welcome. Bring your families.\n\n#Newroz #Kurdistan #Stockholm #Community",
    mediaUrl: "https://images.unsplash.com/photo-1511795409834-ef04bbd61622?auto=format&fit=crop&w=1200&q=80",
    likes: 128,
    comments: 32,
    createdAt: "2026-03-29T18:40:00.000Z",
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
    createdAt: "2026-03-30T09:20:00.000Z",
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
    createdAt: "2026-03-29T19:10:00.000Z",
    status: "published"
  },
  {
    id: "pc2",
    postId: "p1",
    authorId: "u3",
    body: "We can help spread this through our cultural calendar as well.",
    likes: 9,
    createdAt: "2026-03-29T19:22:00.000Z",
    status: "published"
  },
  {
    id: "pc3",
    postId: "p2",
    authorId: "u2",
    body: "Love this format. Language nights always bring in a good mix of new and familiar faces.",
    likes: 7,
    createdAt: "2026-03-30T10:00:00.000Z",
    status: "published"
  }
];

export const initialMessages: Message[] = [
  {
    id: "msg-live-1",
    senderId: "u4",
    recipientId: "u1",
    text: "Hey! I saw you like architecture too.",
    createdAt: "2026-03-31T10:24:00.000Z",
    read: true,
    type: "text"
  },
  {
    id: "msg-live-2",
    senderId: "u1",
    recipientId: "u4",
    text: "Yes, the blend of Kurdish patterns and modern materials is beautiful.",
    createdAt: "2026-03-31T10:26:00.000Z",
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
    createdAt: "2026-05-10T00:40:00.000Z",
    status: "pending"
  },
  {
    id: "req-2",
    userId: "u5",
    recipientId: "u1",
    name: "Karwan Soran",
    avatar: "https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=200&h=200&fit=crop&crop=face",
    message: "Your culture photos are beautiful. Can I ask where they were taken?",
    createdAt: "2026-05-09T23:58:00.000Z",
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
    distance: "50 km",
    intent: "Serious",
    notifications: {
      Push: true,
      Email: false,
      Sounds: true,
      "Read receipts": true
    },
    hiddenProfileIds: [],
    blockedProfileIds: [],
    updatedAt: "2026-03-31T10:00:00.000Z"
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
    createdAt: "2026-03-31T09:20:00.000Z",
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
    createdAt: "2026-03-31T08:00:00.000Z",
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
    createdAt: "2026-03-31T10:40:00.000Z",
    isBestAnswer: true,
    status: "published"
  },
  {
    id: "a2",
    questionId: "q1",
    authorId: "u3",
    body: "If you want something more social, try a place that also hosts community dinners. Those often have the warmest atmosphere for newcomers.",
    likes: 11,
    createdAt: "2026-03-31T11:05:00.000Z",
    status: "published"
  },
  {
    id: "a3",
    questionId: "q2",
    authorId: "u1",
    body: "A breakfast format is a strong idea. If you set the date early, I think you will get a good mix of freelancers and founders.",
    likes: 8,
    createdAt: "2026-03-31T09:30:00.000Z",
    status: "published"
  }
];

export const initialServices: Service[] = [
  {
    id: "s1",
    ownerId: "u3",
    name: "Kurdish-Norwegian Translation",
    category: "Translator",
    description: "Certified translator for official documents, legal papers, and family immigration forms.",
    city: "Oslo",
    country: "Norway",
    language: "norwegian",
    rating: 4.9,
    reviews: 47,
    verified: true,
    status: "published"
  },
  {
    id: "s2",
    name: "Amed Barber Studio",
    category: "Barber",
    description: "Premium Kurdish barber with classic and modern cuts near the city center.",
    city: "Stockholm",
    country: "Sweden",
    language: "swedish",
    rating: 4.8,
    reviews: 123,
    status: "published"
  }
];

export const initialEvents: Event[] = [
  {
    id: "e1",
    organizerId: "u3",
    title: "Newroz Festival 2026",
    description: "A full evening of music, dance, family activities, and Kurdish food stands.",
    category: "Culture",
    city: "Oslo",
    country: "Norway",
    language: "norwegian",
    dateLabel: "21 March",
    attendees: 342,
    coverImage: "https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?auto=format&fit=crop&w=1200&q=80",
    status: "published"
  },
  {
    id: "e2",
    organizerId: "u2",
    title: "Business Networking Night",
    description: "An evening for Kurdish founders, creatives, and professionals in Stockholm.",
    category: "Business",
    city: "Stockholm",
    country: "Sweden",
    language: "english",
    dateLabel: "05 April",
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
    createdAt: "2026-03-31T12:10:00.000Z",
    status: "published"
  },
  {
    id: "sr2",
    serviceId: "s2",
    authorId: "u2",
    rating: 5,
    body: "Clean cut and easy to arrange through chat.",
    createdAt: "2026-03-31T12:40:00.000Z",
    status: "published"
  }
];

export const initialMemberships: Membership[] = [
  {
    id: "membership-u1",
    userId: "u1",
    plan: "free",
    status: "inactive",
    createdAt: "2026-03-31T10:00:00.000Z",
    updatedAt: "2026-03-31T10:00:00.000Z"
  }
];

export const initialSavedItems: SavedItem[] = [
  { id: "save-1", userId: "u1", entityType: "event", entityId: "e1", createdAt: "2026-03-31T10:00:00.000Z" },
  { id: "save-2", userId: "u1", entityType: "service", entityId: "s1", createdAt: "2026-03-31T10:10:00.000Z" }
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
    createdAt: "2026-03-31T11:20:00.000Z",
    read: false
  },
  {
    id: "n2",
    userId: "u1",
    type: "event",
    entityType: "event",
    entityId: "e1",
    title: "Newroz Festival is trending near you",
    body: "The Oslo community is saving this event quickly.",
    createdAt: "2026-03-31T13:00:00.000Z",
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
  reports: initialReports
};
