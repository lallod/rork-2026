export interface Story {
  id: string;
  userId: string;
  userName: string;
  userAvatar: string;
  seen: boolean;
  hasNew: boolean;
  isOwn: boolean;
  imageUrl?: string;
  caption?: string;
}

export const mockStories: Story[] = [
  {
    id: 's0',
    userId: 'me',
    userName: 'Your Story',
    userAvatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200&h=200&fit=crop&crop=face',
    seen: false,
    hasNew: false,
    isOwn: true,
    imageUrl: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=800&h=1200&fit=crop&crop=face',
    caption: 'Share a quick update from your day.',
  },
  {
    id: 's1',
    userId: '4',
    userName: 'Naz',
    userAvatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&h=200&fit=crop&crop=face',
    seen: false,
    hasNew: true,
    isOwn: false,
    imageUrl: 'https://images.unsplash.com/photo-1487958449943-2429e8be8625?w=800&h=1200&fit=crop',
    caption: 'Architecture walk after class. The old stone details still inspire every sketch.',
  },
  {
    id: 's2',
    userId: '2',
    userName: 'Lana',
    userAvatar: 'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=200&h=200&fit=crop&crop=face',
    seen: false,
    hasNew: true,
    isOwn: false,
    imageUrl: 'https://images.unsplash.com/photo-1570168007204-dfb528c6958f?w=800&h=1200&fit=crop',
    caption: 'Golden hour in Erbil. This city makes ordinary evenings feel cinematic.',
  },
  {
    id: 's3',
    userId: '1',
    userName: 'Dara',
    userAvatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=200&h=200&fit=crop&crop=face',
    seen: true,
    hasNew: true,
    isOwn: false,
    imageUrl: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=800&h=1200&fit=crop',
    caption: 'Studio night. Tanbur samples, warm synths, and too much coffee.',
  },
  {
    id: 's4',
    userId: '3',
    userName: 'Rezan',
    userAvatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200&h=200&fit=crop&crop=face',
    seen: true,
    hasNew: false,
    isOwn: false,
    imageUrl: 'https://images.unsplash.com/photo-1513364776144-60967b0f800f?w=800&h=1200&fit=crop',
    caption: 'Opening a small art wall for Kurdish calligraphy this weekend.',
  },
  {
    id: 's5',
    userId: '5',
    userName: 'Karwan',
    userAvatar: 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=200&h=200&fit=crop&crop=face',
    seen: false,
    hasNew: true,
    isOwn: false,
    imageUrl: 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=800&h=1200&fit=crop',
    caption: 'Testing a new kubba plate tonight. Feedback from friends is mandatory.',
  },
];
