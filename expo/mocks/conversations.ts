export interface Conversation {
  id: string;
  userId: string;
  userName: string;
  userAvatar: string;
  lastMessage: string;
  lastMessageTime: string;
  unreadCount: number;
  online: boolean;
  isTyping: boolean;
  muted: boolean;
  verified: boolean;
  category: "match" | "marketplace";
  categoryLabel: string;
}

export const mockConversations: Conversation[] = [
  {
    id: 'c1',
    userId: '4',
    userName: 'Naz Barzani',
    userAvatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&h=200&fit=crop&crop=face',
    lastMessage: 'That sounds amazing! When should we meet?',
    lastMessageTime: '2m',
    unreadCount: 3,
    online: true,
    isTyping: false,
    muted: false,
    verified: true,
    category: "match",
    categoryLabel: "Match",
  },
  {
    id: 'c2',
    userId: '1',
    userName: 'Dara Hawrami',
    userAvatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=200&h=200&fit=crop&crop=face',
    lastMessage: 'Check out this new track I just made!',
    lastMessageTime: '15m',
    unreadCount: 1,
    online: true,
    isTyping: true,
    muted: false,
    verified: true,
    category: "match",
    categoryLabel: "Match",
  },
  {
    id: 'c3',
    userId: '2',
    userName: 'Lana Barwari',
    userAvatar: 'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=200&h=200&fit=crop&crop=face',
    lastMessage: 'The photos from the citadel turned out great!',
    lastMessageTime: '1h',
    unreadCount: 0,
    online: false,
    isTyping: false,
    muted: false,
    verified: true,
    category: "match",
    categoryLabel: "Match",
  },
  {
    id: 'c4',
    userId: '5',
    userName: 'Karwan Soran',
    userAvatar: 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=200&h=200&fit=crop&crop=face',
    lastMessage: 'You have to try the new kubba recipe!',
    lastMessageTime: '3h',
    unreadCount: 0,
    online: false,
    isTyping: false,
    muted: true,
    verified: true,
    category: "marketplace",
    categoryLabel: "Marketplace",
  },
  {
    id: 'c5',
    userId: '3',
    userName: 'Rezan Khalid',
    userAvatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200&h=200&fit=crop&crop=face',
    lastMessage: 'Would love to collaborate on a documentary',
    lastMessageTime: '1d',
    unreadCount: 0,
    online: true,
    isTyping: false,
    muted: false,
    verified: false,
    category: "marketplace",
    categoryLabel: "Marketplace",
  },
  {
    id: 'c6',
    userId: '2',
    userName: 'Lana Barwari',
    userAvatar: 'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=200&h=200&fit=crop&crop=face',
    lastMessage: 'Still available? I can pick it up today.',
    lastMessageTime: '25m',
    unreadCount: 2,
    online: true,
    isTyping: false,
    muted: false,
    verified: true,
    category: "marketplace",
    categoryLabel: "Marketplace",
  },
];
