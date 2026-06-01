export interface ChatMessage {
  id: string;
  senderId: string;
  text: string;
  timestamp: string;
  read: boolean;
  type: 'text' | 'voice' | 'image' | 'gif';
  mediaUri?: string;
  replyTo?: string;
  sharedServiceId?: string;
  sharedServiceName?: string;
  sharedServiceImage?: string;
  sharedEventId?: string;
  sharedEventName?: string;
  sharedEventImage?: string;
  sharedProfileId?: string;
  sharedProfileName?: string;
  sharedProfileImage?: string;
  sharedPostId?: string;
  sharedPostName?: string;
  sharedPostImage?: string;
}

export const mockChatMessages: ChatMessage[] = [
  {
    id: 'msg1',
    senderId: '4',
    text: 'Hey! I saw you like architecture too. What do you think about the new Kurdish cultural center designs?',
    timestamp: '10:24 AM',
    read: true,
    type: 'text',
  },
  {
    id: 'msg2',
    senderId: 'me',
    text: 'Oh yes! I love how they blend traditional patterns with modern materials. The Erbil one is stunning.',
    timestamp: '10:26 AM',
    read: true,
    type: 'text',
  },
  {
    id: 'msg3',
    senderId: '4',
    text: 'Exactly! The way they used geometric patterns from traditional Kurdish rugs as structural elements is genius.',
    timestamp: '10:28 AM',
    read: true,
    type: 'text',
  },
  {
    id: 'msg4',
    senderId: 'me',
    text: 'I actually went there last summer. The light that comes through the lattice screens is incredible during golden hour.',
    timestamp: '10:30 AM',
    read: true,
    type: 'text',
  },
  {
    id: 'msg5',
    senderId: '4',
    text: 'No way! I\'m so jealous. I\'ve only seen photos. Did you take any pictures?',
    timestamp: '10:31 AM',
    read: true,
    type: 'text',
  },
  {
    id: 'msg6',
    senderId: 'me',
    text: 'I have tons! Let me find the best ones. The sunset views from the rooftop terrace are something else.',
    timestamp: '10:33 AM',
    read: true,
    type: 'text',
  },
  {
    id: 'msg7',
    senderId: '4',
    text: 'That sounds amazing! When should we meet? Maybe we could visit the architecture exhibit at the gallery this weekend?',
    timestamp: '10:35 AM',
    read: false,
    type: 'text',
  },
];
