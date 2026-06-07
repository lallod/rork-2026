export interface Event {
  id: string;
  title: string;
  description: string;
  cover: string;
  date: string;
  time: string;
  location: string;
  city: string;
  attendees: number;
  maxAttendees: number;
  organizerId?: string;
  organizer: string;
  organizerAvatar: string;
  category: string;
  isRsvp: boolean;
  price: string;
  status?: 'published' | 'hidden' | 'reported';
}

export const mockEvents: Event[] = [
  {
    id: "e1",
    title: "Kurdish Summer Festival 2026",
    description: "A full evening of music, dance, family activities, and Kurdish food stands.",
    cover: "https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?auto=format&fit=crop&w=1200&q=80",
    date: "Jun 21, 2026",
    time: "7:00 PM",
    location: "Oslo community venue",
    city: "Oslo",
    attendees: 342,
    maxAttendees: 382,
    organizerId: "u3",
    organizer: "Rojin Collective",
    organizerAvatar: "https://images.unsplash.com/photo-1515169067868-5387ec356754?auto=format&fit=crop&w=800&q=80",
    category: "Cultural",
    isRsvp: false,
    price: "Free",
  },
  {
    id: "e2",
    title: "Kurdish Founders Networking Night",
    description: "An evening for Kurdish founders, creatives, and professionals in Stockholm.",
    cover: "https://images.unsplash.com/photo-1511578314322-379afb476865?auto=format&fit=crop&w=1200&q=80",
    date: "Jun 5, 2026",
    time: "8:00 PM",
    location: "Stockholm business hub",
    city: "Stockholm",
    attendees: 56,
    maxAttendees: 96,
    organizerId: "u2",
    organizer: "Awin Network",
    organizerAvatar: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=800&q=80",
    category: "Business",
    isRsvp: true,
    price: "Free",
  },
  {
    id: "e3",
    title: "Kurdish Cooking Workshop",
    description: "Learn to make authentic Kurdish dolma and kubba with chef Karwan. All ingredients provided.",
    cover: "https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=800&h=400&fit=crop",
    date: "Jun 15, 2026",
    time: "2:00 PM",
    location: "Community Kitchen",
    city: "London",
    attendees: 18,
    maxAttendees: 25,
    organizerId: "5",
    organizer: "Karwan Soran",
    organizerAvatar: "https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=200&h=200&fit=crop&crop=face",
    category: "Food",
    isRsvp: false,
    price: "GBP 25",
  },
  {
    id: "e4",
    title: "Kurdish Music Jam Session",
    description: "Open jam session for musicians. Bring your instruments and join us for an evening of Kurdish melodies.",
    cover: "https://images.unsplash.com/photo-1511379938547-c1f69419868d?w=800&h=400&fit=crop",
    date: "Jul 5, 2026",
    time: "6:30 PM",
    location: "Kulturhuset",
    city: "Stockholm",
    attendees: 23,
    maxAttendees: 50,
    organizerId: "1",
    organizer: "Dara Hawrami",
    organizerAvatar: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=200&h=200&fit=crop&crop=face",
    category: "Music",
    isRsvp: false,
    price: "Free",
  },
  {
    id: "e5",
    title: "Kurdish Art Exhibition",
    description: "Featuring 20 Kurdish artists from around the world. Paintings, sculptures, and digital art.",
    cover: "https://images.unsplash.com/photo-1513364776144-60967b0f800f?w=800&h=400&fit=crop",
    date: "Jul 12, 2026",
    time: "11:00 AM",
    location: "Erbil Citadel Gallery",
    city: "Erbil",
    attendees: 156,
    maxAttendees: 300,
    organizerId: "4",
    organizer: "Naz Barzani",
    organizerAvatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&h=200&fit=crop&crop=face",
    category: "Art",
    isRsvp: true,
    price: "Free",
  },
];
