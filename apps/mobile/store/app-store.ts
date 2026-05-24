import AsyncStorage from "@react-native-async-storage/async-storage";
import { currentUser, getEventById, getPersonById, getPostById, getQuestionById, getServiceById, interests, peopleCards } from "@/constants/mock-data";
import { isNotificationEnabled } from "@/lib/user-preferences";
import { create, createJSONStorage, persist } from "@/lib/zustand-runtime";
import type {
  AppLanguage,
  AppNotification,
  CommunityAnswer,
  CommunityQuestion,
  DemoGuideFlow,
  DemoScenario,
  DemoSessionSummary,
  EventItem,
  FeedbackEntry,
  FeedPost,
  NotificationPreferences,
  PostComment,
  PrivacySettings,
  SavedEntry,
  ServiceItem,
  ThemeMode,
  UserProfile
} from "@/types";

function createLocalNotification(input: Omit<AppNotification, "id" | "createdAt" | "read">): AppNotification {
  return {
    ...input,
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
    read: false
  };
}

function appendLocalNotification(
  localNotifications: AppNotification[],
  notificationPreferences: NotificationPreferences,
  notification: Omit<AppNotification, "id" | "createdAt" | "read">
) {
  const previewNotification: AppNotification = {
    ...notification,
    id: "preview",
    createdAt: "",
    read: false
  };

  if (!isNotificationEnabled(previewNotification, notificationPreferences)) {
    return localNotifications;
  }

  return [createLocalNotification(notification), ...localNotifications].slice(0, 40);
}

function pruneLocalNotifications(localNotifications: AppNotification[], notificationPreferences: NotificationPreferences) {
  return localNotifications.filter((notification) => isNotificationEnabled(notification, notificationPreferences));
}

function getPostCaption(state: Pick<AppState, "draftedPosts">, postId: string) {
  return state.draftedPosts.find((item) => item.id === postId)?.caption ?? getPostById(postId)?.caption ?? "this community update";
}

function getProfileName(profileId: string) {
  return getPersonById(profileId)?.profile.name ?? "this community member";
}

function resolveBlockedIdentity(userId: string) {
  const personByCardId = getPersonById(userId);
  if (personByCardId) {
    return {
      personId: personByCardId.id,
      profileId: personByCardId.profile.id
    };
  }

  const personByProfileId = peopleCards.find((item) => item.profile.id === userId);
  if (personByProfileId) {
    return {
      personId: personByProfileId.id,
      profileId: personByProfileId.profile.id
    };
  }

  return {
    personId: userId,
    profileId: userId
  };
}

type AppState = {
  language: AppLanguage;
  themeMode: ThemeMode;
  activeDemoScenario: DemoScenario;
  activeDemoGuide: DemoGuideFlow;
  presenterMode: boolean;
  lastDemoSummary: DemoSessionSummary | null;
  notificationPreferences: NotificationPreferences;
  privacySettings: PrivacySettings;
  profile: UserProfile;
  city: string;
  country: string;
  selectedInterestIds: string[];
  onboardingPurpose: string | null;
  recentSearches: string[];
  readNotificationIds: string[];
  localNotifications: AppNotification[];
  likedPostIds: string[];
  followedProfileIds: string[];
  connectedProfileIds: string[];
  draftedPosts: FeedPost[];
  draftedPostComments: PostComment[];
  draftedQuestions: CommunityQuestion[];
  draftedAnswers: CommunityAnswer[];
  draftedEvents: EventItem[];
  draftedServices: ServiceItem[];
  savedEntries: SavedEntry[];
  feedbackEntries: FeedbackEntry[];
  qaCompletedIds: string[];
  moderationTarget: { entityType: string; entityId: string; label: string } | null;
  blockedUserIds: string[];
  reports: { targetId: string; reason: string }[];
  setLanguage: (language: AppLanguage) => void;
  setThemeMode: (mode: ThemeMode) => void;
  setNotificationPreference: (key: keyof NotificationPreferences, value: boolean) => void;
  setPrivacySetting: (key: keyof PrivacySettings, value: boolean) => void;
  updateProfile: (patch: Partial<UserProfile>) => void;
  setLocation: (city: string, country: string) => void;
  toggleInterest: (interestId: string) => void;
  setOnboardingPurpose: (purpose: string) => void;
  addRecentSearch: (query: string) => void;
  markNotificationRead: (notificationId: string) => void;
  markAllNotificationsRead: (notifications: AppNotification[]) => void;
  pushLocalNotification: (notification: Omit<AppNotification, "id" | "createdAt" | "read">) => void;
  toggleLikedPost: (postId: string) => void;
  toggleFollowProfile: (profileId: string) => void;
  toggleConnectProfile: (profileId: string) => void;
  addDraftPost: (post: FeedPost) => void;
  addDraftPostComment: (comment: PostComment) => void;
  addDraftQuestion: (question: CommunityQuestion) => void;
  addDraftAnswer: (answer: CommunityAnswer) => void;
  addDraftEvent: (event: EventItem) => void;
  addDraftService: (service: ServiceItem) => void;
  toggleSavedEntry: (entry: Omit<SavedEntry, "id" | "createdAt">) => void;
  addFeedbackEntry: (entry: Omit<FeedbackEntry, "id" | "createdAt" | "reviewed">) => void;
  toggleFeedbackReviewed: (id: string) => void;
  removeFeedbackEntry: (id: string) => void;
  clearReviewedFeedbackEntries: () => void;
  toggleQaCompleted: (id: string) => void;
  resetQaChecklist: () => void;
  setModerationTarget: (target: { entityType: string; entityId: string; label: string } | null) => void;
  blockUser: (userId: string) => void;
  unblockUser: (userId: string) => void;
  reportUser: (targetId: string, reason: string) => void;
  startDemoGuide: (flow: Exclude<DemoGuideFlow, null>) => void;
  dismissDemoGuide: () => void;
  setPresenterMode: (value: boolean) => void;
  setLastDemoSummary: (summary: DemoSessionSummary | null) => void;
  resetDemoState: () => void;
  clearLocalDemoActivity: () => void;
  applyDemoScenario: (scenario: Exclude<DemoScenario, null>) => void;
};

const defaultAppState = {
  language: "english" as AppLanguage,
  themeMode: "system" as ThemeMode,
  activeDemoScenario: null as DemoScenario,
  activeDemoGuide: null as DemoGuideFlow,
  presenterMode: false,
  lastDemoSummary: null as DemoSessionSummary | null,
  notificationPreferences: {
    answers: true,
    follows: true,
    connections: true,
    events: true,
    services: true
  } as NotificationPreferences,
  privacySettings: {
    publicProfile: true,
    showCity: true,
    showLanguages: true
  } as PrivacySettings,
  profile: currentUser,
  city: "Oslo",
  country: "Norway",
  selectedInterestIds: [] as string[],
  onboardingPurpose: null as string | null,
  recentSearches: [] as string[],
  readNotificationIds: [] as string[],
  localNotifications: [] as AppNotification[],
  likedPostIds: [] as string[],
  followedProfileIds: [] as string[],
  connectedProfileIds: [] as string[],
  draftedPosts: [] as FeedPost[],
  draftedPostComments: [] as PostComment[],
  draftedQuestions: [] as CommunityQuestion[],
  draftedAnswers: [] as CommunityAnswer[],
  draftedEvents: [] as EventItem[],
  draftedServices: [] as ServiceItem[],
  savedEntries: [] as SavedEntry[],
  feedbackEntries: [] as FeedbackEntry[],
  qaCompletedIds: [] as string[],
  moderationTarget: null as { entityType: string; entityId: string; label: string } | null,
  blockedUserIds: [] as string[],
  reports: [] as { targetId: string; reason: string }[]
};

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      ...defaultAppState,
      setLanguage(language) {
        set({ language, activeDemoScenario: null });
      },
      setThemeMode(themeMode) {
        set({ themeMode });
      },
      setNotificationPreference(key, value) {
        set((state) => {
          const nextPreferences = {
            ...state.notificationPreferences,
            [key]: value
          };

          return {
            activeDemoScenario: null,
            notificationPreferences: nextPreferences,
            localNotifications: pruneLocalNotifications(state.localNotifications, nextPreferences)
          };
        });
      },
      setPrivacySetting(key, value) {
        set((state) => ({
          activeDemoScenario: null,
          privacySettings: {
            ...state.privacySettings,
            [key]: value
          }
        }));
      },
      setPresenterMode(presenterMode) {
        set({ presenterMode });
      },
      setLastDemoSummary(lastDemoSummary) {
        set({ lastDemoSummary });
      },
      updateProfile(patch) {
        set((state) => ({ profile: { ...state.profile, ...patch }, activeDemoScenario: null }));
      },
      setLocation(city, country) {
        set((state) => ({
          city,
          country,
          activeDemoScenario: null,
          profile: {
            ...state.profile,
            city,
            country
          }
        }));
      },
      toggleInterest(interestId) {
        set((state) => ({
          activeDemoScenario: null,
          selectedInterestIds: state.selectedInterestIds.includes(interestId)
            ? state.selectedInterestIds.filter((id) => id !== interestId)
            : [...state.selectedInterestIds, interestId]
        }));
      },
      setOnboardingPurpose(onboardingPurpose) {
        set({ onboardingPurpose, activeDemoScenario: null });
      },
      addRecentSearch(query) {
        const trimmed = query.trim();
        if (!trimmed) {
          return;
        }

        set((state) => ({
          activeDemoScenario: null,
          recentSearches: [trimmed, ...state.recentSearches.filter((item) => item.toLowerCase() !== trimmed.toLowerCase())].slice(0, 6)
        }));
      },
      markNotificationRead(notificationId) {
        set((state) => ({
          readNotificationIds: state.readNotificationIds.includes(notificationId)
            ? state.readNotificationIds
            : [...state.readNotificationIds, notificationId]
        }));
      },
      markAllNotificationsRead(notifications) {
        set((state) => ({
          readNotificationIds: [...new Set([...state.readNotificationIds, ...notifications.map((item) => item.id)])]
        }));
      },
      pushLocalNotification(notification) {
        set((state) => ({
          activeDemoScenario: null,
          localNotifications: appendLocalNotification(state.localNotifications, state.notificationPreferences, notification)
        }));
      },
      toggleLikedPost(postId) {
        set((state) => {
          const alreadyLiked = state.likedPostIds.includes(postId);
          const caption = getPostCaption(state, postId);

          return {
            activeDemoScenario: null,
            likedPostIds: alreadyLiked ? state.likedPostIds.filter((item) => item !== postId) : [...state.likedPostIds, postId],
            localNotifications: alreadyLiked
              ? state.localNotifications
              : appendLocalNotification(state.localNotifications, state.notificationPreferences, {
                  type: "like",
                  entityType: "post",
                  entityId: postId,
                  title: "Post liked",
                  body: `You reacted to "${caption.slice(0, 56)}${caption.length > 56 ? "..." : ""}".`
                })
          };
        });
      },
      toggleFollowProfile(profileId) {
        set((state) => {
          const alreadyFollowing = state.followedProfileIds.includes(profileId);
          const name = getProfileName(profileId);

          return {
            activeDemoScenario: null,
            followedProfileIds: alreadyFollowing
              ? state.followedProfileIds.filter((item) => item !== profileId)
              : [...state.followedProfileIds, profileId],
            localNotifications: alreadyFollowing
              ? state.localNotifications
              : appendLocalNotification(state.localNotifications, state.notificationPreferences, {
                  type: "follow",
                  entityType: "profile",
                  entityId: profileId,
                  title: "Following updated",
                  body: `You are now following ${name}.`
                })
          };
        });
      },
      toggleConnectProfile(profileId) {
        set((state) => {
          const alreadyConnected = state.connectedProfileIds.includes(profileId);
          const name = getProfileName(profileId);

          return {
            activeDemoScenario: null,
            connectedProfileIds: alreadyConnected
              ? state.connectedProfileIds.filter((item) => item !== profileId)
              : [...state.connectedProfileIds, profileId],
            localNotifications: alreadyConnected
              ? state.localNotifications
              : appendLocalNotification(state.localNotifications, state.notificationPreferences, {
                  type: "connect",
                  entityType: "profile",
                  entityId: profileId,
                  title: "Connection request sent",
                  body: `You started a closer connection with ${name}.`
                })
          };
        });
      },
      addDraftPost(post) {
        set((state) => ({
          activeDemoScenario: null,
          draftedPosts: [post, ...state.draftedPosts],
          localNotifications: appendLocalNotification(state.localNotifications, state.notificationPreferences, {
            type: "post",
            entityType: "post",
            entityId: post.id,
            title: "Post published",
            body: "Your community update is now live in the Home feed."
          })
        }));
      },
      addDraftPostComment(comment) {
        const postCaption = getPostCaption(useAppStore.getState(), comment.postId);
        set((state) => ({
          activeDemoScenario: null,
          draftedPostComments: [comment, ...state.draftedPostComments],
          localNotifications: appendLocalNotification(state.localNotifications, state.notificationPreferences, {
            type: "comment",
            entityType: "post",
            entityId: comment.postId,
            title: "Comment published",
            body: `Your reply is now part of "${postCaption.slice(0, 56)}${postCaption.length > 56 ? "..." : ""}".`
          })
        }));
      },
      addDraftQuestion(question) {
        set((state) => ({
          activeDemoScenario: null,
          draftedQuestions: [question, ...state.draftedQuestions],
          localNotifications: appendLocalNotification(state.localNotifications, state.notificationPreferences, {
            type: "question",
            entityType: "question",
            entityId: question.id,
            title: "Question published",
            body: `Your question is now live for ${question.city} and nearby community members.`
          })
        }));
      },
      addDraftAnswer(answer) {
        set((state) => ({
          activeDemoScenario: null,
          draftedAnswers: [answer, ...state.draftedAnswers],
          localNotifications: appendLocalNotification(state.localNotifications, state.notificationPreferences, {
            type: "answer",
            entityType: "question",
            entityId: answer.questionId,
            title: "Answer published",
            body: "Your reply is now visible in the Ask community."
          })
        }));
      },
      addDraftEvent(event) {
        set((state) => ({
          activeDemoScenario: null,
          draftedEvents: [event, ...state.draftedEvents],
          localNotifications: appendLocalNotification(state.localNotifications, state.notificationPreferences, {
            type: "event",
            entityType: "event",
            entityId: event.id,
            title: "Event published",
            body: `${event.title} is now visible in your local events flow.`
          })
        }));
      },
      addDraftService(service) {
        set((state) => ({
          activeDemoScenario: null,
          draftedServices: [service, ...state.draftedServices],
          localNotifications: appendLocalNotification(state.localNotifications, state.notificationPreferences, {
            type: "service",
            entityType: "service",
            entityId: service.id,
            title: "Service published",
            body: `${service.name} is now listed for your community.`
          })
        }));
      },
      toggleSavedEntry(entry) {
        set((state) => {
          const existing = state.savedEntries.find(
            (item) => item.userId === entry.userId && item.entityType === entry.entityType && item.entityId === entry.entityId
          );
          if (existing) {
            return {
              activeDemoScenario: null,
              savedEntries: state.savedEntries.filter((item) => item.id !== existing.id)
            };
          }

          return {
            activeDemoScenario: null,
            savedEntries: [
              {
                ...entry,
                id: `saved-${Date.now()}`,
                createdAt: new Date().toISOString()
              },
              ...state.savedEntries
            ]
          };
        });
      },
      addFeedbackEntry(entry) {
        set((state) => ({
          activeDemoScenario: null,
          feedbackEntries: [
            {
              ...entry,
              id: `feedback-${Date.now()}`,
              createdAt: new Date().toISOString(),
              reviewed: false
            },
            ...state.feedbackEntries
          ]
        }));
      },
      toggleFeedbackReviewed(id) {
        set((state) => ({
          activeDemoScenario: null,
          feedbackEntries: state.feedbackEntries.map((item) =>
            item.id === id
              ? {
                  ...item,
                  reviewed: !item.reviewed
                }
              : item
          )
        }));
      },
      removeFeedbackEntry(id) {
        set((state) => ({
          activeDemoScenario: null,
          feedbackEntries: state.feedbackEntries.filter((item) => item.id !== id)
        }));
      },
      clearReviewedFeedbackEntries() {
        set((state) => ({
          activeDemoScenario: null,
          feedbackEntries: state.feedbackEntries.filter((item) => !item.reviewed)
        }));
      },
      toggleQaCompleted(id) {
        set((state) => ({
          qaCompletedIds: state.qaCompletedIds.includes(id)
            ? state.qaCompletedIds.filter((item) => item !== id)
            : [...state.qaCompletedIds, id]
        }));
      },
      resetQaChecklist() {
        set({ qaCompletedIds: [] });
      },
      setModerationTarget(moderationTarget) {
        set({ moderationTarget });
      },
      blockUser(userId) {
        set((state) => {
          const blockedIdentity = resolveBlockedIdentity(userId);
          const nextBlockedIds = [...new Set([...state.blockedUserIds, blockedIdentity.personId, blockedIdentity.profileId])];

          return {
            activeDemoScenario: null,
            blockedUserIds: nextBlockedIds,
            followedProfileIds: state.followedProfileIds.filter((item) => item !== blockedIdentity.profileId),
            connectedProfileIds: state.connectedProfileIds.filter((item) => item !== blockedIdentity.profileId),
            savedEntries: state.savedEntries.filter(
              (item) => !(item.entityType === "person" && (item.entityId === blockedIdentity.personId || item.entityId === blockedIdentity.profileId))
            ),
            localNotifications: state.localNotifications.filter(
              (item) => !(item.entityType === "profile" && (item.entityId === blockedIdentity.personId || item.entityId === blockedIdentity.profileId))
            )
          };
        });
      },
      unblockUser(userId) {
        set((state) => {
          const blockedIdentity = resolveBlockedIdentity(userId);

          return {
            activeDemoScenario: null,
            blockedUserIds: state.blockedUserIds.filter(
              (item) => item !== blockedIdentity.personId && item !== blockedIdentity.profileId
            )
          };
        });
      },
      reportUser(targetId, reason) {
        set((state) => ({ reports: [...state.reports, { targetId, reason }], activeDemoScenario: null }));
      },
      startDemoGuide(activeDemoGuide) {
        set({ activeDemoGuide });
      },
      dismissDemoGuide() {
        set({ activeDemoGuide: null });
      },
      resetDemoState() {
        set((state) => ({ ...defaultAppState, lastDemoSummary: state.lastDemoSummary }));
      },
      clearLocalDemoActivity() {
        set({
          recentSearches: [],
          readNotificationIds: [],
          localNotifications: [],
          likedPostIds: [],
          followedProfileIds: [],
          connectedProfileIds: [],
          draftedPosts: [],
          draftedPostComments: [],
          draftedQuestions: [],
          draftedAnswers: [],
          draftedEvents: [],
          draftedServices: [],
          savedEntries: [],
          feedbackEntries: [],
          qaCompletedIds: [],
          moderationTarget: null,
          blockedUserIds: [],
          reports: [],
          activeDemoScenario: null
        });
      },
      applyDemoScenario(scenario) {
        const baseProfile = {
          ...currentUser
        };

        const scenarios = {
          "fresh-user": {
            language: "english" as AppLanguage,
            city: "Oslo",
            country: "Norway",
            onboardingPurpose: "Community discovery",
            selectedInterestIds: ["culture", "language"],
            profile: {
              ...baseProfile,
              city: "Oslo",
              country: "Norway",
              bio: "New to KurdLove and exploring people, questions, and local Kurdish life in Oslo."
            },
            localNotifications: [] as AppNotification[],
            draftedPosts: [] as FeedPost[],
            draftedPostComments: [] as PostComment[],
            draftedQuestions: [] as CommunityQuestion[],
            draftedAnswers: [] as CommunityAnswer[],
            draftedEvents: [] as EventItem[],
            draftedServices: [] as ServiceItem[],
            savedEntries: [] as SavedEntry[],
            likedPostIds: [] as string[],
            followedProfileIds: [] as string[],
            connectedProfileIds: [] as string[],
            recentSearches: [] as string[],
            readNotificationIds: [] as string[],
            blockedUserIds: [] as string[],
            reports: [] as { targetId: string; reason: string }[]
          },
          "busy-community": {
            language: "english" as AppLanguage,
            city: "Stockholm",
            country: "Sweden",
            onboardingPurpose: "Build connections",
            selectedInterestIds: ["business", "events", "community"],
            profile: {
              ...baseProfile,
              city: "Stockholm",
              country: "Sweden",
              bio: "Using KurdLove daily to coordinate founder meetups, events, and stronger Kurdish networks in Stockholm.",
              interests: [interests[2], interests[5], interests[6], interests[7]]
            },
            localNotifications: [
              createLocalNotification({
                type: "event",
                entityType: "event",
                entityId: "e2",
                title: "Networking night is filling up",
                body: "Your Stockholm business event is getting strong attention."
              }),
              createLocalNotification({
                type: "follow",
                entityType: "profile",
                entityId: "person-1",
                title: "New follow",
                body: "A new member followed your profile after seeing your community activity."
              })
            ],
            draftedPosts: [
              {
                id: `scenario-post-${Date.now()}`,
                author: {
                  ...baseProfile,
                  city: "Stockholm",
                  country: "Sweden"
                },
                caption: "Quick update: founder breakfast next week is almost full. Message me if you want the final seat list.",
                createdAt: new Date().toISOString(),
                likes: 19,
                comments: 6,
                type: "text"
              }
            ],
            draftedPostComments: [] as PostComment[],
            draftedQuestions: [
              {
                id: `scenario-question-${Date.now()}`,
                author: {
                  ...baseProfile,
                  city: "Stockholm",
                  country: "Sweden"
                },
                title: "Who is building Kurdish community tools in Stockholm right now?",
                body: "I want to gather builders, organizers, and creatives for a small working session next week.",
                category: { id: "business", label: "Business" },
                city: "Stockholm",
                country: "Sweden",
                createdAtLabel: "Just now",
                answersCount: 4
              }
            ],
            draftedAnswers: [] as CommunityAnswer[],
            draftedEvents: [] as EventItem[],
            draftedServices: [] as ServiceItem[],
            savedEntries: [
              {
                id: `saved-${Date.now()}-busy-event`,
                userId: "self",
                entityType: "event",
                entityId: "e2",
                createdAt: new Date().toISOString()
              },
              {
                id: `saved-${Date.now()}-busy-service`,
                userId: "self",
                entityType: "service",
                entityId: "s2",
                createdAt: new Date().toISOString()
              }
            ],
            likedPostIds: ["p1"],
            followedProfileIds: ["person-1"],
            connectedProfileIds: ["person-1"],
            recentSearches: ["Stockholm founders", "networking", "barber"],
            readNotificationIds: [] as string[],
            blockedUserIds: [] as string[],
            reports: [] as { targetId: string; reason: string }[]
          },
          "events-heavy": {
            language: "norwegian" as AppLanguage,
            city: "Oslo",
            country: "Norway",
            onboardingPurpose: "Find events",
            selectedInterestIds: ["events", "culture", "family"],
            profile: {
              ...baseProfile,
              city: "Oslo",
              country: "Norway",
              bio: "Planning my month around Kurdish events, family gatherings, and cultural nights in Oslo."
            },
            localNotifications: [
              createLocalNotification({
                type: "event",
                entityType: "event",
                entityId: "e1",
                title: "New event wave",
                body: "Oslo is packed with fresh Kurdish events this week."
              })
            ],
            draftedPosts: [] as FeedPost[],
            draftedPostComments: [] as PostComment[],
            draftedQuestions: [] as CommunityQuestion[],
            draftedAnswers: [] as CommunityAnswer[],
            draftedEvents: [
              {
                id: `scenario-event-${Date.now()}-1`,
                title: "Women in Community Dinner",
                description: "An intimate dinner and conversation night for Kurdish women organizers and builders.",
                city: "Oslo",
                country: "Norway",
                dateLabel: "12 April",
                dayLabel: "12",
                monthLabel: "APR",
                attendees: 42,
                coverImage: getEventById("e1")?.coverImage ?? "",
                category: "Community"
              },
              {
                id: `scenario-event-${Date.now()}-2`,
                title: "Sunday Family Picnic",
                description: "Food, games, and relaxed conversation for Kurdish families by the water.",
                city: "Oslo",
                country: "Norway",
                dateLabel: "20 April",
                dayLabel: "20",
                monthLabel: "APR",
                attendees: 73,
                coverImage: getEventById("e1")?.coverImage ?? "",
                category: "Family"
              }
            ],
            draftedServices: [] as ServiceItem[],
            savedEntries: [
              {
                id: `saved-${Date.now()}-events`,
                userId: "self",
                entityType: "event",
                entityId: "e1",
                createdAt: new Date().toISOString()
              }
            ],
            likedPostIds: [] as string[],
            followedProfileIds: [] as string[],
            connectedProfileIds: [] as string[],
            recentSearches: ["newroz", "oslo events", "family picnic"],
            readNotificationIds: [] as string[],
            blockedUserIds: [] as string[],
            reports: [] as { targetId: string; reason: string }[]
          },
          "services-heavy": {
            language: "english" as AppLanguage,
            city: "Copenhagen",
            country: "Denmark",
            onboardingPurpose: "Discover services",
            selectedInterestIds: ["business", "family", "language"],
            profile: {
              ...baseProfile,
              city: "Copenhagen",
              country: "Denmark",
              bio: "Using KurdLove mainly to discover trusted Kurdish services and practical help in Copenhagen."
            },
            localNotifications: [
              createLocalNotification({
                type: "service",
                entityType: "service",
                entityId: "s3",
                title: "Trusted service spotlight",
                body: "A verified legal advisory service is trending in Copenhagen."
              })
            ],
            draftedPosts: [] as FeedPost[],
            draftedPostComments: [] as PostComment[],
            draftedQuestions: [] as CommunityQuestion[],
            draftedAnswers: [] as CommunityAnswer[],
            draftedEvents: [] as EventItem[],
            draftedServices: [
              {
                id: `scenario-service-${Date.now()}`,
                name: "KurdLove Family Support Desk",
                description: "Practical help with documents, translation, and local systems for new families in Copenhagen.",
                category: "Translator",
                city: "Copenhagen",
                country: "Denmark",
                rating: 4.8,
                reviews: 12,
                verified: true
              }
            ],
            savedEntries: [
              {
                id: `saved-${Date.now()}-services`,
                userId: "self",
                entityType: "service",
                entityId: "s3",
                createdAt: new Date().toISOString()
              },
              {
                id: `saved-${Date.now()}-question`,
                userId: "self",
                entityType: "question",
                entityId: "q2",
                createdAt: new Date().toISOString()
              }
            ],
            likedPostIds: [] as string[],
            followedProfileIds: [] as string[],
            connectedProfileIds: [] as string[],
            recentSearches: ["translator", "lawyer", "family help"],
            readNotificationIds: [] as string[],
            blockedUserIds: [] as string[],
            reports: [] as { targetId: string; reason: string }[]
          }
        } satisfies Record<string, Partial<typeof defaultAppState>>;

        const nextScenario = scenarios[scenario];

        set({
          ...defaultAppState,
          ...nextScenario,
          activeDemoScenario: scenario,
          moderationTarget: null
        });
      }
    }),
    {
      name: "KurdLove-app-store",
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        language: state.language,
        themeMode: state.themeMode,
        activeDemoScenario: state.activeDemoScenario,
        activeDemoGuide: state.activeDemoGuide,
        presenterMode: state.presenterMode,
        lastDemoSummary: state.lastDemoSummary,
        notificationPreferences: state.notificationPreferences,
        privacySettings: state.privacySettings,
        profile: state.profile,
        city: state.city,
        country: state.country,
        selectedInterestIds: state.selectedInterestIds,
        onboardingPurpose: state.onboardingPurpose,
        recentSearches: state.recentSearches,
        readNotificationIds: state.readNotificationIds,
        localNotifications: state.localNotifications,
        likedPostIds: state.likedPostIds,
        followedProfileIds: state.followedProfileIds,
        connectedProfileIds: state.connectedProfileIds,
        draftedPosts: state.draftedPosts,
        draftedPostComments: state.draftedPostComments,
        draftedQuestions: state.draftedQuestions,
        draftedAnswers: state.draftedAnswers,
        draftedEvents: state.draftedEvents,
        draftedServices: state.draftedServices,
        savedEntries: state.savedEntries,
        feedbackEntries: state.feedbackEntries,
        qaCompletedIds: state.qaCompletedIds,
        blockedUserIds: state.blockedUserIds,
        reports: state.reports
      })
    }
  )
);
