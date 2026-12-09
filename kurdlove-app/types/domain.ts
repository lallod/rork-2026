import type { ProviderAudience, ServiceCategoryId } from "@/constants/serviceCategories";

export type ProfileVisibility = "everyone" | "premium" | "none";

export interface KurdishCultureInfo {
  dialect: string;
  tribe?: string;
  traditionalDance: string[];
  favoriteKurdishFood: string[];
  favoriteKurdishMusic: string[];
  kurdishValues: string[];
  newrozCelebration?: string;
  kurdishHeroes?: string[];
  motherTongueLevel: "native" | "fluent" | "conversational" | "basic" | "learning";
  otherLanguages: string[];
  diasporaGeneration?: "1st" | "2nd" | "3rd" | "homeland";
  connectionToHomeland?: string;
}

export interface DatingInfo {
  lookingFor: "serious" | "casual" | "friendship" | "marriage" | "open";
  relationshipStatus: "single" | "divorced" | "widowed";
  height?: string;
  bodyType?: string;
  smoking: "never" | "occasionally" | "regularly";
  drinking: "never" | "socially" | "regularly";
  religion: string;
  religiousLevel: "very_religious" | "moderate" | "cultural" | "secular";
  wantsChildren: "yes" | "no" | "maybe" | "have_and_want_more" | "have_and_done";
  familyOriented: boolean;
  loveLanguage: string;
  dealbreakers?: string[];
  idealDate?: string;
  greenFlags?: string[];
  preferredMinAge?: number;
  preferredMaxAge?: number;
  preferredMaxDistanceKm?: number;
  genderPreferences?: string[];
  regionPreferences?: string[];
}

export interface UserProfile {
  id: string;
  name: string;
  age: number;
  birthDate?: string;
  gender: "male" | "female" | "non-binary";
  location: string;
  latitude?: number;
  longitude?: number;
  region: string;
  hometown?: string;
  bio: string;
  avatar: string;
  photos: string[];
  verified: boolean;
  premium: boolean;
  online: boolean;
  lastActive: string;
  interests: string[];
  distance: string;
  compatibility: number;
  occupation: string;
  education: string;
  aboutMe?: string;
  zodiacSign?: string;
  personalityType?: string;
  profileVisibility: ProfileVisibility;
  role?: "member" | "organization" | "business" | "admin";
  accountStatus?: "active" | "incomplete" | "suspended";
  isSynthetic?: boolean;
  syntheticDisclosure?: string;
  photoAccessLevel?: "full" | "blur";
  canRequestPhotoAccess?: boolean;
  kurdishCulture: KurdishCultureInfo;
  dating: DatingInfo;
}

export interface Post {
  id: string;
  visibility?: string;
  city?: string;
  country?: string;
  source?: "live" | "local";
  userId: string;
  userName: string;
  userAvatar: string;
  userVerified: boolean;
  userPremium: boolean;
  content: string;
  mood?: string | null;
  locationLabel?: string | null;
  translationBody?: string;
  isSynthetic?: boolean;
  media?: string;
  mediaUrls?: string[];
  hashtags: string[];
  likes: number;
  comments: number;
  shares: number;
  reactions: { type: string; count: number }[];
  timeAgo: string;
  saved: boolean;
  liked: boolean;
  reactionType?: string | null;
}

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
  createdAt?: string;
  expiresAt?: string;
}

export interface Event {
  id: string;
  title: string;
  description: string;
  cover: string;
  startsAt?: string;
  date: string;
  time: string;
  location: string;
  city: string;
  country?: string;
  attendees: number;
  maxAttendees: number;
  organizerId?: string;
  organizer: string;
  organizerAvatar: string;
  category: string;
  isRsvp: boolean;
  saved?: boolean;
  price: string;
  status?: "published" | "pending" | "hidden" | "reported";
  isSynthetic?: boolean;
  syntheticDisclosure?: string;
}

export interface Conversation {
  id: string;
  userId: string;
  userName: string;
  userAvatar: string;
  lastMessage: string;
  lastMessageIsSystem?: boolean;
  lastMessageTime: string;
  unreadCount: number;
  online: boolean;
  isTyping: boolean;
  muted: boolean;
  verified: boolean;
}

export interface ChatMessage {
  id: string;
  conversationId?: string;
  senderId: string;
  text: string;
  timestamp: string;
  read: boolean;
  type: "text" | "voice" | "image" | "gif";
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
  sharedPostRestricted?: boolean;
}

export interface MessageRequest {
  id: string;
  requesterId: string;
  name: string;
  avatar: string;
  message: string;
  time: string;
}

export interface AppNotification {
  id: string;
  type: "like" | "comment" | "match" | "message" | "follow" | "mention" | "superlike" | "event" | "service";
  userId: string;
  userName: string;
  userAvatar: string;
  message: string;
  timeAgo: string;
  createdAt?: string;
  read: boolean;
  entityType?: "question" | "event" | "service" | "profile" | "post";
  entityId?: string;
  entityTitle?: string;
  entityMeta?: string;
  eventUpdateId?: string;
}

export type ModerationStatus = "open" | "in_review" | "resolved" | "dismissed";
export type ModerationCategory = "profile" | "post" | "comment" | "question" | "answer" | "event" | "message" | "conversation" | "service" | "service_review" | "story";
export type ModerationSeverity = "low" | "medium" | "high";

export interface ModerationItem {
  id: string;
  category: ModerationCategory;
  title: string;
  reason: string;
  reportedBy: string;
  reportedAt: string;
  severity: ModerationSeverity;
  status: ModerationStatus;
  target: string;
}

export interface ServiceProvider {
  moderationStatus?: "pending" | "approved" | "rejected" | "hidden";
  id: string;
  ownerId?: string;
  translationSource?: { id: string; ownerId: string };
  businessName: string;
  category: ServiceCategoryId;
  subcategories: string[];
  location: string;
  city?: string;
  country?: string;
  bio: string;
  profileImage: string;
  coverImage: string;
  gallery: string[];
  servicesOffered: { name: string; price: string; duration?: string;
    translationSource?: { id: string; providerId: string } & (
      { kind: "service-offering"; field: "name" } | { kind: "service"; field: "title" }
    );
  }[];
  reviewHighlights?: { id: string; author: string; rating: number; body: string; date: string }[];
  priceIndication: string;
  listingPeriod?: "day" | "week" | "month" | "year";
  listingStatus?: "active_preview" | "pending_payment" | "pending_review" | "draft" | "active" | "rejected" | "expired" | "cancelled" | "scheduled" | "unavailable";
  listingStoredStatus?: ServiceProvider["listingStatus"];
  listingStartsAt?: string | null;
  listingExpiresAt?: string | null;
  rating: number;
  reviews: number;
  verified: boolean;
  featured?: boolean;
  trending?: boolean;
  saved?: boolean;
  adminReviewed?: boolean;
  tags: string[];
  audience: ProviderAudience;
  isSynthetic?: boolean;
  syntheticDisclosure?: string;
}
