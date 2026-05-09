export type AppLanguage = "kurmanji" | "sorani" | "english" | "norwegian" | "swedish";
export type ThemeMode = "light" | "dark" | "system";
export type GroupPrivacy = "public" | "private";
export type UserKind = "member" | "organization" | "business";
export type DemoScenario = "fresh-user" | "busy-community" | "events-heavy" | "services-heavy" | null;
export type DemoGuideFlow = "community" | "events" | "services" | null;
export type StatusBadgeTone = "accent" | "neutral" | "success";

export interface NotificationPreferences {
  answers: boolean;
  follows: boolean;
  connections: boolean;
  events: boolean;
  services: boolean;
}

export interface PrivacySettings {
  publicProfile: boolean;
  showCity: boolean;
  showLanguages: boolean;
}

export interface FeedbackEntry {
  id: string;
  category: "bug" | "idea" | "safety" | "content";
  message: string;
  createdAt: string;
  reviewed: boolean;
}

export interface DemoSessionSummary {
  scenario: Exclude<DemoScenario, null> | "custom";
  guideFlow: Exclude<DemoGuideFlow, null> | null;
  presenterMode: boolean;
  city: string;
  country: string;
  lastRoute: "/(tabs)" | "/(tabs)/events" | "/(tabs)/services";
  localOverrideCount: number;
  createdItemsCount: number;
  notificationsCount: number;
  endedAt: string;
}

export interface InterestTag {
  id: string;
  label: string;
}

export interface StatusBadge {
  label: string;
  tone?: StatusBadgeTone;
}

export interface UserProfile {
  id: string;
  name: string;
  age?: number;
  city: string;
  country: string;
  origin: string;
  bio: string;
  avatar: string;
  languages: AppLanguage[];
  interests: InterestTag[];
  kind: UserKind;
  verified?: boolean;
}

export interface FeedPost {
  id: string;
  author: UserProfile;
  media?: string;
  caption: string;
  createdAt: string;
  likes: number;
  comments: number;
  type: "image" | "text" | "video";
}

export interface PostComment {
  id: string;
  postId: string;
  author: UserProfile;
  body: string;
  likes: number;
  createdAtLabel: string;
}

export interface Group {
  id: string;
  name: string;
  description: string;
  privacy: GroupPrivacy;
  category: string;
  membersCount: number;
  coverColor: string;
}

export interface DatingProfile extends UserProfile {
  age: number;
  matchIntent: "relationship" | "friendship" | "community";
  distanceKm: number;
}

export interface MatchThread {
  id: string;
  withUser: UserProfile;
  lastMessage: string;
  lastSeenAt: string;
  unreadCount: number;
}

export interface AuthUser {
  uid: string;
  email: string;
  displayName: string;
  onboardingComplete: boolean;
  token?: string;
}

export interface HomeQuickAction {
  id: string;
  label: string;
  icon: string;
  tint: string;
  iconColor: string;
}

export interface HomeFilter {
  id: string;
  label: string;
  active?: boolean;
}

export interface QuestionCategory {
  id: string;
  label: string;
}

export interface CommunityQuestion {
  id: string;
  author: UserProfile;
  title: string;
  body: string;
  category: QuestionCategory;
  city: string;
  country: string;
  createdAtLabel: string;
  answersCount: number;
  isAnonymous?: boolean;
  featured?: boolean;
}

export interface CommunityAnswer {
  id: string;
  questionId: string;
  author: UserProfile;
  body: string;
  createdAtLabel: string;
  likes: number;
  isBestAnswer?: boolean;
}

export interface ServiceCategory {
  id: string;
  label: string;
  icon: string;
  tint: string;
  iconColor: string;
}

export interface ServiceItem {
  id: string;
  name: string;
  description: string;
  category: string;
  city: string;
  country: string;
  rating: number;
  reviews: number;
  verified?: boolean;
}

export interface EventItem {
  id: string;
  title: string;
  description: string;
  city: string;
  country: string;
  dateLabel: string;
  dayLabel: string;
  monthLabel: string;
  attendees: number;
  coverImage: string;
  category: string;
}

export interface PersonCard {
  id: string;
  profile: UserProfile;
  distanceLabel: string;
  sharedReason: string;
}

export interface HomePayload {
  quickActions: HomeQuickAction[];
  filters: HomeFilter[];
  nearYouQuestion: CommunityQuestion;
  recommendedServices: ServiceItem[];
  upcomingEvents: EventItem[];
  communityFeed: FeedPost[];
}

export interface SavedEntry {
  id: string;
  userId: string;
  entityType: "question" | "service" | "event" | "person";
  entityId: string;
  createdAt: string;
}

export type EntityRoute = "/question/[id]" | "/service/[id]" | "/event/[id]" | "/person/[id]" | "/post/[id]";

export interface ResolvedSavedEntry extends SavedEntry {
  entityTitle?: string;
  entityMeta?: string;
  route?: EntityRoute;
}

export interface AppNotification {
  id: string;
  type: "answer" | "follow" | "connect" | "event" | "service" | "like" | "comment" | "question" | "post";
  entityType?: "question" | "event" | "service" | "profile" | "post";
  entityId?: string;
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
}

export interface ResolvedAppNotification extends AppNotification {
  entityTitle?: string;
  entityMeta?: string;
  route?: EntityRoute;
}
