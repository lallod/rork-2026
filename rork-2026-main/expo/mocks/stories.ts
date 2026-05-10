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
  },
  {
    id: 's1',
    userId: '4',
    userName: 'Naz',
    userAvatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&h=200&fit=crop&crop=face',
    seen: false,
    hasNew: true,
    isOwn: false,
  },
  {
    id: 's2',
    userId: '2',
    userName: 'Lana',
    userAvatar: 'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=200&h=200&fit=crop&crop=face',
    seen: false,
    hasNew: true,
    isOwn: false,
  },
  {
    id: 's3',
    userId: '1',
    userName: 'Dara',
    userAvatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=200&h=200&fit=crop&crop=face',
    seen: true,
    hasNew: true,
    isOwn: false,
  },
  {
    id: 's4',
    userId: '3',
    userName: 'Rezan',
    userAvatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200&h=200&fit=crop&crop=face',
    seen: true,
    hasNew: false,
    isOwn: false,
  },
  {
    id: 's5',
    userId: '5',
    userName: 'Karwan',
    userAvatar: 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=200&h=200&fit=crop&crop=face',
    seen: false,
    hasNew: true,
    isOwn: false,
  },
];
