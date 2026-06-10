export const metrics = [
  { value: "4", label: "Core surfaces" },
  { value: "4", label: "Languages at launch" },
  { value: "1", label: "Unified identity layer" }
];

export const swipeCards = [
  {
    name: "Avin",
    age: 27,
    city: "Oslo",
    origin: "Duhok",
    bio: "Language circles, mountain trails, and warm hosting.",
    tags: ["Kurmanji", "Travel", "Music"]
  },
  {
    name: "Baran",
    age: 30,
    city: "Berlin",
    origin: "Erbil",
    bio: "Designing spaces where diaspora friendships can turn into something deeper.",
    tags: ["Sorani", "Startups", "Photography"]
  }
];

export const feedPosts = [
  {
    author: "Rojin Collective",
    role: "Verified organization",
    caption: "Newroz night is open for registrations. Film, dance, and a Kurdish food pop-up in one evening.",
    meta: "128 likes - 22 comments"
  },
  {
    author: "Avin",
    role: "Community member",
    caption: "Starting a Wednesday language table in Oslo. Bring one poem, one song, or just curiosity.",
    meta: "84 likes - 14 comments"
  }
];

export const serviceHighlights = [
  {
    name: "Beauty and self-care",
    type: "Provider profiles",
    detail: "Hair, lashes, nails, brows, massage, wellness, and aesthetic beauty can be filtered by subcategory."
  },
  {
    name: "Date places and ideas",
    type: "Lifestyle discovery",
    detail: "Users can find experiences by location or hashtag and share them directly in dating chats."
  },
  {
    name: "Events and weddings",
    type: "Service marketplace",
    detail: "Photographers, wedding services, and event providers can show portfolios, reviews, and price indication."
  }
];

export const endpointSections = [
  {
    title: "Auth",
    items: ["POST /api/auth/register", "POST /api/auth/login"]
  },
  {
    title: "Dating",
    items: ["GET /api/profiles/discover", "POST /api/profiles/:id/follow", "POST /api/profiles/:id/connect"]
  },
  {
    title: "Social",
    items: ["GET /api/feed", "POST /api/feed", "GET /api/profiles/:id"]
  },
  {
    title: "Services and safety",
    items: ["GET /api/services/providers", "POST /api/services/providers", "POST /api/reports", "PATCH /api/admin/moderation/:id"]
  }
];
