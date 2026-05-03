export interface Event {
  id: string;
  status?: "approved" | "pending";
  title: string;
  description: string;
  cover: string;
  date: string;
  time: string;
  location: string;
  city: string;
  attendees: number;
  maxAttendees: number;
  organizer: string;
  organizerAvatar: string;
  category: string;
  isRsvp: boolean;
  price: string;
  images?: string[];
  country?: string;
  region?: string;
  joined?: boolean;
  saved?: boolean;
  createdByUserId?: string;
}

export const mockEvents: Event[] = [
  {
    id: "e1",
    status: "approved",
    title: "Kurdish Film Night",
    description: "A curated evening of independent Kurdish films followed by a Q&A with the directors. Featuring works from Kurdistan and the diaspora.",
    cover: "https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?w=800&h=400&fit=crop",
    date: "Mar 8, 2026",
    time: "7:00 PM",
    location: "Cinemateket Oslo",
    city: "Oslo",
    attendees: 67,
    maxAttendees: 120,
    organizer: "Rezan Khalid",
    organizerAvatar: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200&h=200&fit=crop&crop=face",
    category: "Film",
    isRsvp: false,
    price: "Free",
    country: "Norway",
    region: "Oslo",
  },
  {
    id: "e2",
    status: "approved",
    title: "Newroz Celebration 2026",
    description: "The biggest Newroz celebration in Berlin! Traditional music, dance, food, and fire-jumping ceremony.",
    cover: "https://images.unsplash.com/photo-1533174072545-7a4b6ad7a6c3?w=800&h=400&fit=crop",
    date: "Mar 21, 2026",
    time: "4:00 PM",
    location: "Tempelhofer Feld",
    city: "Berlin",
    attendees: 342,
    maxAttendees: 1000,
    organizer: "Dara Hawrami",
    organizerAvatar: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=200&h=200&fit=crop&crop=face",
    category: "Cultural",
    isRsvp: true,
    price: "Free",
    country: "Germany",
    region: "Berlin",
  },
  {
    id: "e3",
    status: "approved",
    title: "Kurdish Cooking Workshop",
    description: "Learn to make authentic Kurdish dolma and kubba with chef Karwan. All ingredients provided.",
    cover: "https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=800&h=400&fit=crop",
    date: "Mar 15, 2026",
    time: "2:00 PM",
    location: "Community Kitchen",
    city: "London",
    attendees: 18,
    maxAttendees: 25,
    organizer: "Karwan Soran",
    organizerAvatar: "https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=200&h=200&fit=crop&crop=face",
    category: "Food",
    isRsvp: false,
    price: "£25",
    country: "UK",
    region: "London",
  },
  {
    id: "e4",
    status: "approved",
    title: "Kurdish Music Jam Session",
    description: "Open jam session for musicians. Bring your instruments and join us for an evening of Kurdish melodies.",
    cover: "https://images.unsplash.com/photo-1511379938547-c1f69419868d?w=800&h=400&fit=crop",
    date: "Apr 5, 2026",
    time: "6:30 PM",
    location: "Kulturhuset",
    city: "Stockholm",
    attendees: 23,
    maxAttendees: 50,
    organizer: "Dara Hawrami",
    organizerAvatar: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=200&h=200&fit=crop&crop=face",
    category: "Music",
    isRsvp: false,
    price: "Free",
    country: "Sweden",
    region: "Stockholm",
  },
  {
    id: "e5",
    status: "approved",
    title: "Kurdish Art Exhibition",
    description: "Featuring 20 Kurdish artists from around the world. Paintings, sculptures, and digital art.",
    cover: "https://images.unsplash.com/photo-1513364776144-60967b0f800f?w=800&h=400&fit=crop",
    date: "Apr 12, 2026",
    time: "11:00 AM",
    location: "Erbil Citadel Gallery",
    city: "Erbil",
    attendees: 156,
    maxAttendees: 300,
    organizer: "Naz Barzani",
    organizerAvatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&h=200&fit=crop&crop=face",
    category: "Art",
    isRsvp: true,
    price: "Free",
    country: "Iraq",
    region: "Erbil",
  },
];
