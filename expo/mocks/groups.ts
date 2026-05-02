export interface Group {
  id: string;
  name: string;
  description: string;
  avatar: string;
  cover: string;
  members: number;
  posts: number;
  category: string;
  isJoined: boolean;
  isPrivate: boolean;
}

export const mockGroups: Group[] = [
  {
    id: "g1",
    name: "Kurdish Artists Collective",
    description: "A space for Kurdish artists across all mediums to share their work, collaborate, and inspire each other.",
    avatar: "https://images.unsplash.com/photo-1513364776144-60967b0f800f?w=200&h=200&fit=crop",
    cover: "https://images.unsplash.com/photo-1513364776144-60967b0f800f?w=800&h=400&fit=crop",
    members: 2134,
    posts: 456,
    category: "Art & Culture",
    isJoined: true,
    isPrivate: false,
  },
  {
    id: "g2",
    name: "Newroz Planning Committee",
    description: "Organizing Newroz celebrations in the diaspora. Events, traditions, and community planning.",
    avatar: "https://images.unsplash.com/photo-1533174072545-7a4b6ad7a6c3?w=200&h=200&fit=crop",
    cover: "https://images.unsplash.com/photo-1533174072545-7a4b6ad7a6c3?w=800&h=400&fit=crop",
    members: 856,
    posts: 128,
    category: "Events",
    isJoined: false,
    isPrivate: false,
  },
  {
    id: "g3",
    name: "Kurdish Tech Network",
    description: "Kurdish professionals in technology sharing knowledge, job opportunities, and mentorship.",
    avatar: "https://images.unsplash.com/photo-1518770660439-4636190af475?w=200&h=200&fit=crop",
    cover: "https://images.unsplash.com/photo-1518770660439-4636190af475?w=800&h=400&fit=crop",
    members: 1543,
    posts: 312,
    category: "Technology",
    isJoined: true,
    isPrivate: false,
  },
  {
    id: "g4",
    name: "Kurdish Foodies",
    description: "Share recipes, restaurant reviews, and food photography celebrating Kurdish cuisine worldwide.",
    avatar: "https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=200&h=200&fit=crop",
    cover: "https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=800&h=400&fit=crop",
    members: 3210,
    posts: 891,
    category: "Food",
    isJoined: false,
    isPrivate: false,
  },
  {
    id: "g5",
    name: "Kurdish Language Learning",
    description: "Resources and practice for Sorani, Kurmanji, and other Kurdish dialects.",
    avatar: "https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?w=200&h=200&fit=crop",
    cover: "https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?w=800&h=400&fit=crop",
    members: 980,
    posts: 234,
    category: "Education",
    isJoined: false,
    isPrivate: false,
  },
  {
    id: "g6",
    name: "Kurdish Singles Oslo",
    description: "Private group for Kurdish singles in Oslo. Meetups, events, and connections.",
    avatar: "https://images.unsplash.com/photo-1496843916299-590492c751f4?w=200&h=200&fit=crop",
    cover: "https://images.unsplash.com/photo-1496843916299-590492c751f4?w=800&h=400&fit=crop",
    members: 432,
    posts: 89,
    category: "Dating",
    isJoined: true,
    isPrivate: true,
  },
];
