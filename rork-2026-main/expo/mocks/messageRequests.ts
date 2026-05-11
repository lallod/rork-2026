export interface MockMessageRequest {
  id: string;
  requesterId: string;
  name: string;
  avatar: string;
  message: string;
  time: string;
}

export const mockMessageRequests: MockMessageRequest[] = [
  {
    id: "req-1",
    requesterId: "3",
    name: "Rezan Khalid",
    avatar: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200&h=200&fit=crop&crop=face",
    message: "Hi, I saw your post about Newroz. Would love to connect.",
    time: "18m ago",
  },
  {
    id: "req-2",
    requesterId: "5",
    name: "Karwan Soran",
    avatar: "https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=200&h=200&fit=crop&crop=face",
    message: "Your culture photos are beautiful. Can I ask where they were taken?",
    time: "1h ago",
  },
];
