export interface AppNotification {
  id: string;
  type: 'like' | 'comment' | 'match' | 'follow' | 'mention' | 'superlike' | 'event' | 'service';
  userId: string;
  userName: string;
  userAvatar: string;
  message: string;
  timeAgo: string;
  read: boolean;
  entityType?: "question" | "event" | "service" | "profile" | "post";
  entityId?: string;
  entityTitle?: string;
  entityMeta?: string;
}

export const mockNotifications: AppNotification[] = [
  {
    id: 'n1',
    type: 'match',
    userId: '4',
    userName: 'Naz Barzani',
    userAvatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&h=200&fit=crop&crop=face',
    message: 'You matched with Naz! Start a conversation.',
    timeAgo: '5m ago',
    read: false,
  },
  {
    id: 'n2',
    type: 'superlike',
    userId: '1',
    userName: 'Dara Hawrami',
    userAvatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=200&h=200&fit=crop&crop=face',
    message: 'Dara sent you a Super Like!',
    timeAgo: '20m ago',
    read: false,
  },
  {
    id: 'n3',
    type: 'like',
    userId: '2',
    userName: 'Lana Barwari',
    userAvatar: 'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=200&h=200&fit=crop&crop=face',
    message: 'Lana loved your post about Kurdish poetry.',
    timeAgo: '1h ago',
    read: false,
    entityType: "post",
    entityId: "p1",
    entityTitle: "Kurdish poetry",
  },
  {
    id: 'n4',
    type: 'comment',
    userId: '5',
    userName: 'Karwan Soran',
    userAvatar: 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=200&h=200&fit=crop&crop=face',
    message: 'Karwan commented: "Beautiful shot!"',
    timeAgo: '2h ago',
    read: true,
    entityType: "post",
    entityId: "p3",
    entityTitle: "Beautiful shot",
  },
  {
    id: 'n5',
    type: 'follow',
    userId: '3',
    userName: 'Rezan Khalid',
    userAvatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200&h=200&fit=crop&crop=face',
    message: 'Rezan started following you.',
    timeAgo: '4h ago',
    read: true,
  },
  {
    id: 'n6',
    type: 'event',
    userId: '2',
    userName: 'Lana Barwari',
    userAvatar: 'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=200&h=200&fit=crop&crop=face',
    message: 'Kurdish Summer Festival 2026 is coming up!',
    timeAgo: '6h ago',
    read: true,
    entityType: "event",
    entityId: "e1",
  },
  {
    id: 'n7',
    type: 'service',
    userId: '7',
    userName: 'Narin Glow Studio',
    userAvatar: 'https://images.unsplash.com/photo-1512316609839-ce289d3eba0a?w=200&h=200&fit=crop&crop=face',
    message: 'replied to your service inquiry.',
    timeAgo: '1d ago',
    read: true,
    entityType: "service",
    entityId: "p1",
    entityTitle: "Narin Glow Studio",
    entityMeta: "Beauty / Self-care",
  },
];
