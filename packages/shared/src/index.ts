export type Locale = "kurmanji" | "sorani" | "english" | "norwegian" | "swedish";
export type UserRole = "member" | "organization" | "business" | "admin";
export type Visibility = "public" | "private";
export type ContentStatus = "published" | "hidden" | "reported";

export interface Profile {
  id: string;
  name: string;
  city: string;
  country: string;
  latitude?: number;
  longitude?: number;
  origin: string;
  gender?: "male" | "female" | "non-binary";
  languages: Locale[];
  bio: string;
  age?: number;
  birthDate?: string;
  aboutMe?: string;
  hometown?: string;
  interests: string[];
  role: UserRole;
  avatar: string;
  photos?: string[];
  occupation?: string | null;
  education?: string | null;
  verified?: boolean;
  profileVisibility?: "everyone" | "premium" | "none";
  accountStatus?: "active" | "incomplete" | "suspended";
}

export interface FeedPost {
  id: string;
  authorId: string;
  caption: string;
  mediaUrl?: string;
  likes: number;
  comments: number;
  createdAt: string;
  type: "image" | "video" | "status";
  city: string;
  country: string;
  language: Locale;
}

export interface PostComment {
  id: string;
  postId: string;
  authorId: string;
  body: string;
  likes: number;
  createdAt: string;
  status: ContentStatus;
}

export interface Question {
  id: string;
  authorId: string;
  title: string;
  body: string;
  category: string;
  city: string;
  country: string;
  language: Locale;
  answersCount: number;
  createdAt: string;
  isAnonymous?: boolean;
  status: ContentStatus;
}

export interface Answer {
  id: string;
  questionId: string;
  authorId: string;
  body: string;
  likes: number;
  createdAt: string;
  isBestAnswer?: boolean;
  status: ContentStatus;
}

export interface Service {
  id: string;
  ownerId?: string;
  name: string;
  category: string;
  description: string;
  city: string;
  country: string;
  language: Locale;
  rating: number;
  reviews: number;
  subcategories?: string[];
  priceIndication?: string;
  listingPeriod?: "day" | "week" | "month" | "year";
  listingStatus?: "active_preview" | "pending_payment";
  profileImageUrl?: string;
  coverImageUrl?: string;
  galleryImageUrls?: string[];
  servicesOffered?: { name: string; price: string; duration?: string }[];
  tags?: string[];
  verified?: boolean;
  status: ContentStatus;
}

export interface Event {
  id: string;
  organizerId?: string;
  title: string;
  description: string;
  category: string;
  city: string;
  country: string;
  language: Locale;
  dateLabel: string;
  attendees: number;
  coverImage: string;
  status: ContentStatus;
  isRsvp?: boolean;
}

export interface SavedItem {
  id: string;
  userId: string;
  entityType: "post" | "question" | "service" | "event" | "person" | "profile";
  entityId: string;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  userId: string;
  type: "answer" | "follow" | "connect" | "event" | "service" | "like" | "comment" | "question" | "post";
  entityType?: "question" | "event" | "service" | "profile" | "post";
  entityId?: string;
  entityTitle?: string;
  entityMeta?: string;
  entityAvatar?: string;
  route?: "/question-detail" | "/service-profile" | "/event-detail" | "/user-profile" | "/post-detail";
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
}

export interface Report {
  id: string;
  reporterId: string;
  entityType: "post" | "question" | "service" | "event" | "profile";
  entityId: string;
  reason: string;
  status: "open" | "reviewing" | "resolved" | "dismissed";
}

export interface UserPreference {
  userId: string;
  language: string;
  city: string;
  profileVisibility: "everyone" | "premium" | "none";
  ageRange: string;
  distance: string;
  genderPreference?: string;
  intent: string;
  region?: string;
  verifiedOnly?: boolean;
  onlineOnly?: boolean;
  withPhotosOnly?: boolean;
  notifications: Record<string, boolean>;
  hiddenProfileIds?: string[];
  blockedProfileIds?: string[];
  updatedAt: string;
}

export interface Membership {
  id: string;
  userId: string;
  plan: "free" | "premium" | "gold";
  status: "inactive" | "active" | "restored" | "cancelled";
  renewsAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Message {
  id: string;
  senderId: string;
  recipientId: string;
  text: string;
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
  createdAt: string;
  read: boolean;
  type: "text" | "voice" | "image" | "gif";
  mediaUri?: string;
}

export interface MessageRequest {
  id: string;
  userId: string;
  recipientId: string;
  name: string;
  avatar: string;
  message: string;
  createdAt: string;
  status: "pending" | "accepted" | "declined";
}
