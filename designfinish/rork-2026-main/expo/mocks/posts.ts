export interface Post {
  id: string;
  source?: "live" | "local" | "mock";
  userId: string;
  userName: string;
  userAvatar: string;
  userVerified: boolean;
  userPremium: boolean;
  content: string;
  media?: string;
  hashtags: string[];
  likes: number;
  comments: number;
  shares: number;
  reactions: { type: string; count: number }[];
  timeAgo: string;
  saved: boolean;
  liked: boolean;
}

export const mockPosts: Post[] = [
  {
    id: 'p1',
    userId: '2',
    userName: 'Lana Barwari',
    userAvatar: 'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=200&h=200&fit=crop&crop=face',
    userVerified: true,
    userPremium: true,
    content: 'The citadel of Erbil at sunset is something else entirely. 6,000 years of history painted in gold light. This is home.',
    media: 'https://images.unsplash.com/photo-1570168007204-dfb528c6958f?w=800&h=600&fit=crop',
    hashtags: ['Kurdistan', 'Erbil', 'Heritage', 'Sunset'],
    likes: 342,
    comments: 28,
    shares: 15,
    reactions: [
      { type: 'love', count: 198 },
      { type: 'fire', count: 87 },
      { type: 'wow', count: 57 },
    ],
    timeAgo: '2h ago',
    saved: false,
    liked: true,
  },
  {
    id: 'p2',
    userId: '1',
    userName: 'Dara Hawrami',
    userAvatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=200&h=200&fit=crop&crop=face',
    userVerified: true,
    userPremium: false,
    content: 'Just finished recording a new track blending traditional Kurdish instruments with electronic beats. The tanbur meets the synthesizer. Stay tuned for the release!',
    hashtags: ['KurdishMusic', 'Fusion', 'Tanbur', 'Electronic'],
    likes: 156,
    comments: 42,
    shares: 8,
    reactions: [
      { type: 'fire', count: 89 },
      { type: 'love', count: 45 },
      { type: 'applause', count: 22 },
    ],
    timeAgo: '5h ago',
    saved: true,
    liked: false,
  },
  {
    id: 'p3',
    userId: '4',
    userName: 'Naz Barzani',
    userAvatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&h=200&fit=crop&crop=face',
    userVerified: true,
    userPremium: true,
    content: 'My thesis project: reimagining Kurdish architecture for modern cities. How do we honor tradition while building for tomorrow?',
    media: 'https://images.unsplash.com/photo-1487958449943-2429e8be8625?w=800&h=600&fit=crop',
    hashtags: ['Architecture', 'Kurdish', 'Design', 'ModernTradition'],
    likes: 278,
    comments: 56,
    shares: 34,
    reactions: [
      { type: 'love', count: 134 },
      { type: 'thoughtful', count: 78 },
      { type: 'applause', count: 66 },
    ],
    timeAgo: '8h ago',
    saved: false,
    liked: false,
  },
  {
    id: 'p4',
    userId: '5',
    userName: 'Karwan Soran',
    userAvatar: 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=200&h=200&fit=crop&crop=face',
    userVerified: true,
    userPremium: false,
    content: 'Tonight\'s special: Kubba Mosul reimagined with saffron foam and pomegranate reduction. Kurdish flavors deserve a spot on the world stage.',
    media: 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=800&h=600&fit=crop',
    hashtags: ['KurdishFood', 'FusionCuisine', 'Kubba', 'ChefLife'],
    likes: 412,
    comments: 67,
    shares: 23,
    reactions: [
      { type: 'love', count: 210 },
      { type: 'fire', count: 132 },
      { type: 'wow', count: 70 },
    ],
    timeAgo: '12h ago',
    saved: true,
    liked: true,
  },
];
