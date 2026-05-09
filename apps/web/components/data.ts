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
    meta: "128 likes · 22 comments"
  },
  {
    author: "Avin",
    role: "Community member",
    caption: "Starting a Wednesday language table in Oslo. Bring one poem, one song, or just curiosity.",
    meta: "84 likes · 14 comments"
  }
];

export const groups = [
  {
    name: "Kurdish Creators Europe",
    type: "Public",
    detail: "Photo, film, writing, and portfolio feedback across the diaspora."
  },
  {
    name: "Kurmanji Daily Practice",
    type: "Private",
    detail: "Voice notes, accountability, and gentle correction every day."
  },
  {
    name: "Diaspora Founders",
    type: "Public",
    detail: "Co-founders, hiring, product feedback, and event discovery."
  }
];

export const endpointGroups = [
  {
    title: "Auth",
    items: ["POST /api/auth/register", "POST /api/auth/login"]
  },
  {
    title: "Dating",
    items: ["GET /api/profiles/discover", "POST /api/dating/swipe", "GET /api/dating/matches"]
  },
  {
    title: "Social",
    items: ["GET /api/feed", "POST /api/feed", "GET /api/profiles/:id"]
  },
  {
    title: "Groups & safety",
    items: ["GET /api/groups", "POST /api/groups", "POST /api/reports", "POST /api/moderation/check-text"]
  }
];

