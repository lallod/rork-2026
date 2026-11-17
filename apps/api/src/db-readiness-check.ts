import "./lib/env.js";
import { PrismaClient } from "@prisma/client";
import { env } from "./lib/env.js";

const prisma = new PrismaClient();
const strictMode = process.argv.includes("--strict");
const ALLOWED_PROFILE_VISIBILITY_VALUES = ["everyone", "premium", "none"] as const;
const ALLOWED_MEMBERSHIP_STATUSES = ["inactive", "active", "restored", "cancelled"] as const;
const ALLOWED_SERVICE_LISTING_STATUSES = ["active_preview", "pending_payment", "removed"] as const;
const ALLOWED_PAYMENT_TRANSACTION_STATUSES = ["pending", "succeeded"] as const;
const ALLOWED_CONVERSATION_STATUSES = ["active"] as const;
const ALLOWED_MESSAGE_REQUEST_STATUSES = ["pending", "accepted", "declined"] as const;
const ALLOWED_EVENT_ATTENDEE_STATUSES = ["interested", "going"] as const;
const ALLOWED_REPORT_STATUSES = ["open", "reviewing", "dismissed", "resolved"] as const;

const REQUIRED_MINIMUMS: Record<string, number> = {
  users: 1,
  profiles: 1,
  profilePhotos: 1,
  mediaAssets: 1,
  memberships: 1,
  paymentTransactions: 1,
  userSettings: 1,
  posts: 1,
  postComments: 1,
  postLikes: 1,
  stories: 1,
  storyLikes: 1,
  postCommentLikes: 1,
  services: 1,
  serviceProviders: 1,
  serviceReviews: 1,
  events: 1,
  eventAttendees: 1,
  conversations: 1,
  serviceListings: 1,
  questions: 1,
  answers: 1,
  messages: 1,
  messageRequests: 1,
  notifications: 1,
  serviceCategories: 1,
  savedItems: 1,
  reports: 1,
  profileFollows: 1,
  profileConnections: 1,
  datingActions: 1,
};

async function collectCounts() {
  const [
    users,
    profiles,
    profilePhotos,
    mediaAssets,
    kurdishCultureInfo,
    datingPreferences,
    memberships,
    paymentTransactions,
    userSettings,
    posts,
    postComments,
    postLikes,
    postHides,
    stories,
    storyLikes,
    postCommentLikes,
    questions,
    answers,
    services,
    serviceProviders,
    serviceCategories,
    serviceListings,
    serviceReviews,
    events,
    eventAttendees,
    conversations,
    messages,
    messageRequests,
    notifications,
    reports,
    blocks,
    adminActions,
    savedItems,
    profileFollows,
    profileConnections,
    datingActions,
    pushDevices,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.profile.count(),
    prisma.profilePhoto.count(),
    prisma.mediaAsset.count(),
    prisma.kurdishCultureInfo.count(),
    prisma.datingPreference.count(),
    prisma.membership.count(),
    prisma.paymentTransaction.count(),
    prisma.userSettings.count(),
    prisma.post.count(),
    prisma.postComment.count(),
    prisma.postLike.count(),
    prisma.postHide.count(),
    prisma.story.count(),
    prisma.storyLike.count(),
    prisma.postCommentLike.count(),
    prisma.question.count(),
    prisma.answer.count(),
    prisma.service.count(),
    prisma.serviceProvider.count(),
    prisma.serviceCategory.count(),
    prisma.serviceListing.count(),
    prisma.serviceReview.count(),
    prisma.event.count(),
    prisma.eventAttendee.count(),
    prisma.conversation.count(),
    prisma.message.count(),
    prisma.messageRequest.count(),
    prisma.notification.count(),
    prisma.report.count(),
    prisma.block.count(),
    prisma.adminAction.count(),
    prisma.savedItem.count(),
    prisma.profileFollow.count(),
    prisma.profileConnection.count(),
    prisma.datingAction.count(),
    prisma.pushDevice.count(),
  ]);

  return {
    users,
    profiles,
    profilePhotos,
    mediaAssets,
    kurdishCultureInfo,
    datingPreferences,
    memberships,
    paymentTransactions,
    userSettings,
    posts,
    postComments,
    postLikes,
    postHides,
    stories,
    storyLikes,
    postCommentLikes,
    questions,
    answers,
    services,
    serviceProviders,
    serviceCategories,
    serviceListings,
    serviceReviews,
    events,
    eventAttendees,
    conversations,
    messages,
    messageRequests,
    notifications,
    reports,
    blocks,
    adminActions,
    savedItems,
    profileFollows,
    profileConnections,
    datingActions,
    pushDevices,
  };
}

type CountRow = { count: bigint | number | string };

function readCount(rows: CountRow[]) {
  return Number(rows[0]?.count ?? 0);
}

async function countMessagesWithMismatchedConversations() {
  const rows = await prisma.$queryRaw<CountRow[]>`
    SELECT COUNT(*)::bigint AS count
    FROM "Message" message
    LEFT JOIN "Conversation" conversation
      ON conversation."id" = message."conversationId"
    WHERE message."conversationId" IS NOT NULL
      AND (
        conversation."id" IS NULL
        OR LEAST(message."senderId", message."recipientId") <> LEAST(conversation."participantAId", conversation."participantBId")
        OR GREATEST(message."senderId", message."recipientId") <> GREATEST(conversation."participantAId", conversation."participantBId")
      )
  `;

  return readCount(rows);
}

async function countSelfConversations() {
  const rows = await prisma.$queryRaw<CountRow[]>`
    SELECT COUNT(*)::bigint AS count
    FROM "Conversation"
    WHERE "participantAId" = "participantBId"
  `;

  return readCount(rows);
}

async function countEmptyConversations() {
  const rows = await prisma.$queryRaw<CountRow[]>`
    SELECT COUNT(*)::bigint AS count
    FROM "Conversation" conversation
    WHERE NOT EXISTS (
      SELECT 1
      FROM "Message" message
      WHERE message."conversationId" = conversation."id"
    )
  `;

  return readCount(rows);
}

async function countOrphanSavedItems() {
  const rows = await prisma.$queryRaw<CountRow[]>`
    SELECT COUNT(*)::bigint AS count
    FROM "SavedItem" saved
    LEFT JOIN "Post" post
      ON saved."entityType" = 'POST'
      AND saved."entityId" = post."id"
      AND post."status" = 'PUBLISHED'
    LEFT JOIN "Question" question
      ON saved."entityType" = 'QUESTION'
      AND saved."entityId" = question."id"
      AND question."status" = 'PUBLISHED'
    LEFT JOIN "Service" service
      ON saved."entityType" = 'SERVICE'
      AND saved."entityId" = service."id"
      AND service."status" = 'PUBLISHED'
    LEFT JOIN "Event" event
      ON saved."entityType" = 'EVENT'
      AND saved."entityId" = event."id"
      AND event."status" = 'PUBLISHED'
    LEFT JOIN "User" profile_user
      ON saved."entityType" = 'PROFILE'
      AND saved."entityId" = profile_user."id"
      AND profile_user."accountStatus" = 'ACTIVE'
      AND profile_user."deletedAt" IS NULL
    LEFT JOIN "Profile" profile
      ON saved."entityType" = 'PROFILE'
      AND saved."entityId" = profile."id"
    LEFT JOIN "User" profile_owner
      ON profile."userId" = profile_owner."id"
      AND profile_owner."accountStatus" = 'ACTIVE'
      AND profile_owner."deletedAt" IS NULL
    WHERE (saved."entityType" = 'POST' AND post."id" IS NULL)
      OR (saved."entityType" = 'QUESTION' AND question."id" IS NULL)
      OR (saved."entityType" = 'SERVICE' AND service."id" IS NULL)
      OR (saved."entityType" = 'EVENT' AND event."id" IS NULL)
      OR (saved."entityType" = 'PROFILE' AND profile_user."id" IS NULL AND profile_owner."id" IS NULL)
  `;

  return readCount(rows);
}

async function countOrphanOpenReports() {
  const rows = await prisma.$queryRaw<CountRow[]>`
    SELECT COUNT(*)::bigint AS count
    FROM "Report" report
    LEFT JOIN "Post" post
      ON report."entityType" = 'post'
      AND report."entityId" = post."id"
      AND post."status" = 'PUBLISHED'
    LEFT JOIN "Question" question
      ON report."entityType" = 'question'
      AND report."entityId" = question."id"
      AND question."status" = 'PUBLISHED'
    LEFT JOIN "Service" service
      ON report."entityType" = 'service'
      AND report."entityId" = service."id"
      AND service."status" = 'PUBLISHED'
    LEFT JOIN "Event" event
      ON report."entityType" = 'event'
      AND report."entityId" = event."id"
      AND event."status" = 'PUBLISHED'
    LEFT JOIN "User" profile_user
      ON report."entityType" = 'profile'
      AND report."entityId" = profile_user."id"
      AND profile_user."accountStatus" = 'ACTIVE'
      AND profile_user."deletedAt" IS NULL
    LEFT JOIN "Profile" profile
      ON report."entityType" = 'profile'
      AND report."entityId" = profile."id"
    LEFT JOIN "User" profile_owner
      ON profile."userId" = profile_owner."id"
      AND profile_owner."accountStatus" = 'ACTIVE'
      AND profile_owner."deletedAt" IS NULL
    WHERE report."status" IN ('open', 'reviewing')
      AND (
        (report."entityType" = 'post' AND post."id" IS NULL)
        OR (report."entityType" = 'question' AND question."id" IS NULL)
        OR (report."entityType" = 'service' AND service."id" IS NULL)
        OR (report."entityType" = 'event' AND event."id" IS NULL)
        OR (report."entityType" = 'profile' AND profile_user."id" IS NULL AND profile_owner."id" IS NULL)
      )
  `;

  return readCount(rows);
}

async function countOrphanNotifications() {
  const rows = await prisma.$queryRaw<CountRow[]>`
    SELECT COUNT(*)::bigint AS count
    FROM "Notification" notification
    LEFT JOIN "Post" post
      ON notification."entityType" = 'post'
      AND notification."entityId" = post."id"
      AND post."status" = 'PUBLISHED'
    LEFT JOIN "Question" question
      ON notification."entityType" = 'question'
      AND notification."entityId" = question."id"
      AND question."status" = 'PUBLISHED'
    LEFT JOIN "Service" service
      ON notification."entityType" = 'service'
      AND notification."entityId" = service."id"
      AND service."status" = 'PUBLISHED'
    LEFT JOIN "Event" event
      ON notification."entityType" = 'event'
      AND notification."entityId" = event."id"
      AND event."status" = 'PUBLISHED'
    LEFT JOIN "User" profile_user
      ON notification."entityType" = 'profile'
      AND notification."entityId" = profile_user."id"
      AND profile_user."accountStatus" = 'ACTIVE'
      AND profile_user."deletedAt" IS NULL
    LEFT JOIN "Profile" profile
      ON notification."entityType" = 'profile'
      AND notification."entityId" = profile."id"
    LEFT JOIN "User" profile_owner
      ON profile."userId" = profile_owner."id"
      AND profile_owner."accountStatus" = 'ACTIVE'
      AND profile_owner."deletedAt" IS NULL
    WHERE notification."entityType" IS NOT NULL
      AND notification."entityId" IS NOT NULL
      AND (
        (notification."entityType" = 'post' AND post."id" IS NULL)
        OR (notification."entityType" = 'question' AND question."id" IS NULL)
        OR (notification."entityType" = 'service' AND service."id" IS NULL)
        OR (notification."entityType" = 'event' AND event."id" IS NULL)
        OR (notification."entityType" = 'profile' AND profile_user."id" IS NULL AND profile_owner."id" IS NULL)
        OR notification."entityType" NOT IN ('post', 'question', 'service', 'event', 'profile')
      )
  `;

  return readCount(rows);
}

async function countOrphanActiveMediaAssets() {
  const rows = await prisma.$queryRaw<CountRow[]>`
    SELECT COUNT(*)::bigint AS count
    FROM "MediaAsset" media
    LEFT JOIN "Post" post
      ON media."entityType" = 'post'
      AND media."entityId" = post."id"
      AND post."status" = 'PUBLISHED'
    LEFT JOIN "Story" story
      ON media."entityType" = 'story'
      AND media."entityId" = story."id"
      AND story."status" = 'PUBLISHED'
    LEFT JOIN "ServiceProvider" service_provider
      ON media."entityType" = 'service_provider'
      AND media."entityId" = service_provider."id"
      AND service_provider."status" = 'PUBLISHED'
      AND service_provider."deletedAt" IS NULL
    LEFT JOIN "Service" service
      ON media."entityType" = 'service'
      AND media."entityId" = service."id"
      AND service."status" = 'PUBLISHED'
    LEFT JOIN "Event" event
      ON media."entityType" = 'event'
      AND media."entityId" = event."id"
      AND event."status" = 'PUBLISHED'
    LEFT JOIN "User" profile_user
      ON media."entityType" = 'profile'
      AND media."entityId" = profile_user."id"
      AND profile_user."accountStatus" = 'ACTIVE'
      AND profile_user."deletedAt" IS NULL
    LEFT JOIN "Profile" profile
      ON media."entityType" = 'profile'
      AND media."entityId" = profile."id"
    LEFT JOIN "User" profile_owner
      ON profile."userId" = profile_owner."id"
      AND profile_owner."accountStatus" = 'ACTIVE'
      AND profile_owner."deletedAt" IS NULL
    WHERE media."status" = 'PUBLISHED'
      AND media."deletedAt" IS NULL
      AND media."entityType" IS NOT NULL
      AND media."entityId" IS NOT NULL
      AND (
        (media."entityType" = 'post' AND post."id" IS NULL)
        OR (media."entityType" = 'story' AND story."id" IS NULL)
        OR (media."entityType" = 'service_provider' AND service_provider."id" IS NULL)
        OR (media."entityType" = 'service' AND service."id" IS NULL)
        OR (media."entityType" = 'event' AND event."id" IS NULL)
        OR (media."entityType" = 'profile' AND profile_user."id" IS NULL AND profile_owner."id" IS NULL)
        OR media."entityType" NOT IN ('profile', 'post', 'story', 'service_provider', 'service', 'event')
      )
  `;

  return readCount(rows);
}

async function countEngagementRowsWithUnavailableParents() {
  const rows = await prisma.$queryRaw<CountRow[]>`
    SELECT (
      (SELECT COUNT(*) FROM "PostComment" comment
        INNER JOIN "Post" post ON comment."postId" = post."id"
        INNER JOIN "User" author ON comment."authorId" = author."id"
        WHERE comment."status" = 'PUBLISHED'
          AND (post."status" <> 'PUBLISHED' OR author."accountStatus" <> 'ACTIVE' OR author."deletedAt" IS NOT NULL))
      + (SELECT COUNT(*) FROM "PostLike" post_like
        INNER JOIN "Post" post ON post_like."postId" = post."id"
        INNER JOIN "User" liker ON post_like."userId" = liker."id"
        WHERE post."status" <> 'PUBLISHED' OR liker."accountStatus" <> 'ACTIVE' OR liker."deletedAt" IS NOT NULL)
      + (SELECT COUNT(*) FROM "PostCommentLike" comment_like
        INNER JOIN "PostComment" comment ON comment_like."commentId" = comment."id"
        INNER JOIN "Post" post ON comment."postId" = post."id"
        INNER JOIN "User" liker ON comment_like."userId" = liker."id"
        WHERE comment."status" <> 'PUBLISHED' OR post."status" <> 'PUBLISHED' OR liker."accountStatus" <> 'ACTIVE' OR liker."deletedAt" IS NOT NULL)
      + (SELECT COUNT(*) FROM "StoryLike" story_like
        INNER JOIN "Story" story ON story_like."storyId" = story."id"
        INNER JOIN "User" liker ON story_like."userId" = liker."id"
        WHERE story."status" <> 'PUBLISHED' OR liker."accountStatus" <> 'ACTIVE' OR liker."deletedAt" IS NOT NULL)
      + (SELECT COUNT(*) FROM "Answer" answer
        INNER JOIN "Question" question ON answer."questionId" = question."id"
        INNER JOIN "User" author ON answer."authorId" = author."id"
        WHERE answer."status" = 'PUBLISHED'
          AND (question."status" <> 'PUBLISHED' OR author."accountStatus" <> 'ACTIVE' OR author."deletedAt" IS NOT NULL))
      + (SELECT COUNT(*) FROM "ServiceReview" review
        INNER JOIN "Service" service ON review."serviceId" = service."id"
        INNER JOIN "User" author ON review."authorId" = author."id"
        WHERE review."status" = 'PUBLISHED'
          AND (service."status" <> 'PUBLISHED' OR author."accountStatus" <> 'ACTIVE' OR author."deletedAt" IS NOT NULL))
      + (SELECT COUNT(*) FROM "EventAttendee" attendee
        INNER JOIN "Event" event ON attendee."eventId" = event."id"
        INNER JOIN "User" user_account ON attendee."userId" = user_account."id"
        WHERE event."status" <> 'PUBLISHED' OR user_account."accountStatus" <> 'ACTIVE' OR user_account."deletedAt" IS NOT NULL)
    )::bigint AS count
  `;

  return readCount(rows);
}

async function countMessagesWithUnavailableSharedEntities() {
  const rows = await prisma.$queryRaw<CountRow[]>`
    SELECT COUNT(*)::bigint AS count
    FROM "Message" message
    LEFT JOIN "Service" service
      ON message."sharedServiceId" = service."id"
      AND service."status" = 'PUBLISHED'
    LEFT JOIN "Event" event
      ON message."sharedEventId" = event."id"
      AND event."status" = 'PUBLISHED'
    LEFT JOIN "Post" post
      ON message."sharedPostId" = post."id"
      AND post."status" = 'PUBLISHED'
    LEFT JOIN "User" shared_profile_user
      ON message."sharedProfileId" = shared_profile_user."id"
      AND shared_profile_user."accountStatus" = 'ACTIVE'
      AND shared_profile_user."deletedAt" IS NULL
    LEFT JOIN "Profile" shared_profile
      ON message."sharedProfileId" = shared_profile."id"
    LEFT JOIN "User" shared_profile_owner
      ON shared_profile."userId" = shared_profile_owner."id"
      AND shared_profile_owner."accountStatus" = 'ACTIVE'
      AND shared_profile_owner."deletedAt" IS NULL
    WHERE (message."sharedServiceId" IS NOT NULL AND service."id" IS NULL)
      OR (message."sharedEventId" IS NOT NULL AND event."id" IS NULL)
      OR (message."sharedPostId" IS NOT NULL AND post."id" IS NULL)
      OR (message."sharedProfileId" IS NOT NULL AND shared_profile_user."id" IS NULL AND shared_profile_owner."id" IS NULL)
  `;

  return readCount(rows);
}

async function countUsersWithDuplicateActivePrimaryPhotos() {
  const rows = await prisma.$queryRaw<CountRow[]>`
    SELECT COUNT(*)::bigint AS count
    FROM (
      SELECT photo."userId"
      FROM "ProfilePhoto" photo
      INNER JOIN "User" user_account ON photo."userId" = user_account."id"
      WHERE photo."status" = 'ACTIVE'
        AND photo."deletedAt" IS NULL
        AND photo."isPrimary" = true
        AND user_account."accountStatus" = 'ACTIVE'
        AND user_account."deletedAt" IS NULL
      GROUP BY photo."userId"
      HAVING COUNT(*) > 1
    ) duplicate_primary_photos
  `;

  return readCount(rows);
}

async function collectSeedSignals() {
  const hiddenAccountIds = (await prisma.user.findMany({
    where: { accountStatus: { in: ["BANNED", "DELETED"] } },
    select: { id: true },
  })).map((user) => user.id);

  const [
    demoUser,
    adminUsers,
    publicAdminUsers,
    publicContentOwnedByHiddenAccounts,
    invalidProfileVisibilitySettings,
    staleProfileReferenceSettings,
    activeBlocksWithHiddenAccounts,
    invalidMembershipStatuses,
    invalidServiceListingStatuses,
    invalidServiceListingPeriods,
    invalidPaymentTransactionStatuses,
    invalidServiceCategoryLinks,
    invalidConversationStatuses,
    invalidMessageRequestStatuses,
    invalidEventAttendeeStatuses,
    invalidReportStatuses,
    commercialRowsWithUnavailableOwners,
    expiredCommercialRows,
    invalidActiveProfilePhotos,
    usersWithDuplicateActivePrimaryPhotos,
    invalidActiveMediaUrls,
    orphanActiveMediaAssets,
    orphanSavedItems,
    orphanOpenReports,
    orphanNotifications,
    socialEdgesWithHiddenAccounts,
    engagementRowsWithUnavailableParents,
    chatRowsWithHiddenAccounts,
    messagesWithUnavailableSharedEntities,
    messagesMissingConversations,
    messagesWithMismatchedConversations,
    selfConversations,
    emptyConversations,
    publicServices,
    publicServiceProviders,
    publishedPosts,
    publishedEvents,
    publishedPastEvents,
    publishedQuestions,
    previewPaymentTransactions,
  ] = await Promise.all([
    prisma.user.findUnique({
      where: { email: "demo@kurdlove.app" },
      select: { id: true, email: true, accountStatus: true },
    }),
    prisma.user.count({ where: { role: "ADMIN", deletedAt: null } }),
    prisma.user.count({
      where: {
        role: "ADMIN",
        deletedAt: null,
        OR: [
          { settings: { is: null } },
          { settings: { is: { peopleDiscoveryOn: true } } },
          { settings: { is: { profileVisibility: { not: "none" } } } },
        ],
      },
    }),
    hiddenAccountIds.length > 0
      ? Promise.all([
        prisma.post.count({ where: { status: "PUBLISHED", authorId: { in: hiddenAccountIds } } }),
        prisma.story.count({ where: { status: "PUBLISHED", authorId: { in: hiddenAccountIds } } }),
        prisma.question.count({ where: { status: "PUBLISHED", authorId: { in: hiddenAccountIds } } }),
        prisma.answer.count({ where: { status: "PUBLISHED", authorId: { in: hiddenAccountIds } } }),
        prisma.serviceProvider.count({ where: { status: "PUBLISHED", ownerId: { in: hiddenAccountIds } } }),
        prisma.service.count({ where: { status: "PUBLISHED", ownerId: { in: hiddenAccountIds } } }),
        prisma.serviceReview.count({ where: { status: "PUBLISHED", authorId: { in: hiddenAccountIds } } }),
        prisma.event.count({ where: { status: "PUBLISHED", organizerId: { in: hiddenAccountIds } } }),
        prisma.postComment.count({ where: { status: "PUBLISHED", authorId: { in: hiddenAccountIds } } }),
      ]).then((counts) => counts.reduce((sum, count) => sum + count, 0))
      : Promise.resolve(0),
    prisma.userSettings.count({
      where: {
        profileVisibility: { notIn: [...ALLOWED_PROFILE_VISIBILITY_VALUES] },
      },
    }),
    hiddenAccountIds.length > 0
      ? prisma.userSettings.count({
        where: {
          OR: [
            { hiddenProfileIds: { hasSome: hiddenAccountIds } },
            { blockedProfileIds: { hasSome: hiddenAccountIds } },
          ],
        },
      })
      : Promise.resolve(0),
    hiddenAccountIds.length > 0
      ? prisma.block.count({
        where: {
          status: "ACTIVE",
          OR: [
            { blockerId: { in: hiddenAccountIds } },
            { blockedId: { in: hiddenAccountIds } },
          ],
        },
      })
      : Promise.resolve(0),
    prisma.membership.count({
      where: { status: { notIn: [...ALLOWED_MEMBERSHIP_STATUSES] } },
    }),
    prisma.serviceListing.count({
      where: { status: { notIn: [...ALLOWED_SERVICE_LISTING_STATUSES] } },
    }),
    prisma.serviceListing.count({
      where: { period: { notIn: ["day", "week", "month", "year"] } },
    }),
    prisma.paymentTransaction.count({
      where: { status: { notIn: [...ALLOWED_PAYMENT_TRANSACTION_STATUSES] } },
    }),
    Promise.all([
      prisma.service.count({
        where: {
          status: "PUBLISHED",
          categoryRef: { is: { isActive: false } },
        },
      }),
      prisma.serviceCategory.count({
        where: {
          isActive: true,
          parent: { is: { isActive: false } },
        },
      }),
    ]).then(([publishedServicesWithInactiveCategories, activeCategoriesWithInactiveParents]) => publishedServicesWithInactiveCategories + activeCategoriesWithInactiveParents),
    Promise.all([
      prisma.membership.count({
        where: {
          status: { in: ["active", "restored"] },
          user: {
            OR: [
              { accountStatus: { not: "ACTIVE" } },
              { deletedAt: { not: null } },
            ],
          },
        },
      }),
      prisma.serviceListing.count({
        where: {
          status: { in: ["active_preview", "pending_payment"] },
          OR: [
            { owner: { accountStatus: { not: "ACTIVE" } } },
            { owner: { deletedAt: { not: null } } },
            { service: { status: { not: "PUBLISHED" } } },
          ],
        },
      }),
      prisma.paymentTransaction.count({
        where: {
          OR: [
            { user: { accountStatus: { not: "ACTIVE" } } },
            { user: { deletedAt: { not: null } } },
            { service: { is: { status: { not: "PUBLISHED" } } } },
            { serviceListing: { is: { status: "removed" } } },
          ],
        },
      }),
    ]).then(([memberships, serviceListings, paymentTransactions]) => memberships + serviceListings + paymentTransactions),
    Promise.all([
      prisma.membership.count({
        where: {
          status: { in: ["active", "restored"] },
          renewsAt: { not: null, lt: new Date() },
        },
      }),
      prisma.serviceListing.count({
        where: {
          status: "active_preview",
          expiresAt: { not: null, lt: new Date() },
        },
      }),
    ]).then(([memberships, serviceListings]) => memberships + serviceListings),
    prisma.conversation.count({
      where: { status: { notIn: [...ALLOWED_CONVERSATION_STATUSES] } },
    }),
    prisma.messageRequest.count({
      where: { status: { notIn: [...ALLOWED_MESSAGE_REQUEST_STATUSES] } },
    }),
    prisma.eventAttendee.count({
      where: { status: { notIn: [...ALLOWED_EVENT_ATTENDEE_STATUSES] } },
    }),
    prisma.report.count({
      where: { status: { notIn: [...ALLOWED_REPORT_STATUSES] } },
    }),
    prisma.profilePhoto.count({
      where: {
        status: "ACTIVE",
        deletedAt: null,
        OR: [
          { user: { accountStatus: { not: "ACTIVE" } } },
          { user: { deletedAt: { not: null } } },
          {
            NOT: [{
              OR: [
                { url: { startsWith: "http://" } },
                { url: { startsWith: "https://" } },
              ],
            }],
          },
        ],
      },
    }),
    countUsersWithDuplicateActivePrimaryPhotos(),
    prisma.mediaAsset.count({
      where: {
        status: "PUBLISHED",
        deletedAt: null,
        NOT: [{
          OR: [
            { url: { startsWith: "http://" } },
            { url: { startsWith: "https://" } },
          ],
        }],
      },
    }),
    countOrphanActiveMediaAssets(),
    countOrphanSavedItems(),
    countOrphanOpenReports(),
    countOrphanNotifications(),
    hiddenAccountIds.length > 0
      ? Promise.all([
        prisma.profileFollow.count({
          where: {
            OR: [
              { followerId: { in: hiddenAccountIds } },
              { followingId: { in: hiddenAccountIds } },
            ],
          },
        }),
        prisma.profileConnection.count({
          where: {
            OR: [
              { actorId: { in: hiddenAccountIds } },
              { targetId: { in: hiddenAccountIds } },
            ],
          },
        }),
        prisma.datingAction.count({
          where: {
            OR: [
              { userId: { in: hiddenAccountIds } },
              { targetId: { in: hiddenAccountIds } },
            ],
          },
        }),
      ]).then(([follows, connections, datingActions]) => follows + connections + datingActions)
      : Promise.resolve(0),
    countEngagementRowsWithUnavailableParents(),
    hiddenAccountIds.length > 0
      ? Promise.all([
        prisma.conversation.count({
          where: {
            OR: [
              { participantAId: { in: hiddenAccountIds } },
              { participantBId: { in: hiddenAccountIds } },
            ],
          },
        }),
        prisma.messageRequest.count({
          where: {
            OR: [
              { userId: { in: hiddenAccountIds } },
              { recipientId: { in: hiddenAccountIds } },
            ],
          },
        }),
        prisma.message.count({
          where: {
            OR: [
              { senderId: { in: hiddenAccountIds } },
              { recipientId: { in: hiddenAccountIds } },
            ],
          },
        }),
      ]).then(([conversations, messageRequests, messages]) => conversations + messageRequests + messages)
      : Promise.resolve(0),
    countMessagesWithUnavailableSharedEntities(),
    prisma.message.count({
      where: { conversationId: null },
    }),
    countMessagesWithMismatchedConversations(),
    countSelfConversations(),
    countEmptyConversations(),
    prisma.service.count({ where: { status: "PUBLISHED" } }),
    prisma.serviceProvider.count({ where: { status: "PUBLISHED", deletedAt: null } }),
    prisma.post.count({ where: { status: "PUBLISHED" } }),
    prisma.event.count({ where: { status: "PUBLISHED" } }),
    prisma.event.count({ where: { status: "PUBLISHED", startsAt: { lt: new Date() } } }),
    prisma.question.count({ where: { status: "PUBLISHED" } }),
    prisma.paymentTransaction.count({ where: { provider: "preview" } }),
  ]);

  return {
    hasDemoUser: Boolean(demoUser),
    demoUserStatus: demoUser?.accountStatus ?? null,
    adminUsers,
    publicAdminUsers,
    publicContentOwnedByHiddenAccounts,
    invalidProfileVisibilitySettings,
    staleProfileReferenceSettings,
    activeBlocksWithHiddenAccounts,
    invalidMembershipStatuses,
    invalidServiceListingStatuses,
    invalidServiceListingPeriods,
    invalidPaymentTransactionStatuses,
    invalidServiceCategoryLinks,
    invalidConversationStatuses,
    invalidMessageRequestStatuses,
    invalidEventAttendeeStatuses,
    invalidReportStatuses,
    commercialRowsWithUnavailableOwners,
    expiredCommercialRows,
    invalidActiveProfilePhotos,
    usersWithDuplicateActivePrimaryPhotos,
    invalidActiveMediaUrls,
    orphanActiveMediaAssets,
    orphanSavedItems,
    orphanOpenReports,
    orphanNotifications,
    socialEdgesWithHiddenAccounts,
    engagementRowsWithUnavailableParents,
    chatRowsWithHiddenAccounts,
    messagesWithUnavailableSharedEntities,
    messagesMissingConversations,
    messagesWithMismatchedConversations,
    selfConversations,
    emptyConversations,
    publicServices,
    publicServiceProviders,
    publishedPosts,
    publishedEvents,
    publishedPastEvents,
    publishedQuestions,
    previewMembershipCheckoutAllowed: env.allowPreviewMembershipCheckout,
    previewPaymentTransactions,
  };
}

function findFailures(counts: Record<string, number>, seedSignals: Awaited<ReturnType<typeof collectSeedSignals>>) {
  const failures = [];

  for (const [key, minimum] of Object.entries(REQUIRED_MINIMUMS)) {
    if ((counts[key] ?? 0) < minimum) {
      failures.push(`${key} has ${counts[key] ?? 0}; expected at least ${minimum}. Run pnpm api:db:seed after schema sync if this is a fresh database.`);
    }
  }

  if (!seedSignals.hasDemoUser) {
    failures.push("Seed login user demo@kurdlove.app is missing.");
  }

  if (seedSignals.hasDemoUser && seedSignals.demoUserStatus !== "ACTIVE") {
    failures.push(`Seed login user demo@kurdlove.app has status ${seedSignals.demoUserStatus}; expected ACTIVE. Run pnpm api:db:seed to restore seeded user state.`);
  }

  if (seedSignals.publicServices < 1) {
    failures.push("No published services found; services marketplace will look empty.");
  }

  if (seedSignals.publicServiceProviders < 1) {
    failures.push("No published service providers found; provider profile pages cannot be backed by the database.");
  }

  return failures;
}

function findWarnings(counts: Record<string, number>, seedSignals: Awaited<ReturnType<typeof collectSeedSignals>>) {
  const warnings = [];

  if (seedSignals.adminUsers < 1) {
    warnings.push("No admin users found. Admin/moderation UI will require an admin account before real operations. Run pnpm api:admin:bootstrap with BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD.");
  }

  if (seedSignals.publicAdminUsers > 0) {
    warnings.push(`${seedSignals.publicAdminUsers} admin user(s) are visible in public discovery. Admin accounts must have peopleDiscoveryOn=false and profileVisibility=none.`);
  }

  if (seedSignals.publicContentOwnedByHiddenAccounts > 0) {
    warnings.push(`${seedSignals.publicContentOwnedByHiddenAccounts} published content row(s) are owned by deleted or banned accounts.`);
  }

  if (seedSignals.invalidProfileVisibilitySettings > 0) {
    warnings.push(`${seedSignals.invalidProfileVisibilitySettings} user settings row(s) have unsupported profileVisibility values. Allowed values are everyone, premium, and none.`);
  }

  if (seedSignals.staleProfileReferenceSettings > 0) {
    warnings.push(`${seedSignals.staleProfileReferenceSettings} user settings row(s) still reference deleted or banned profiles in hiddenProfileIds/blockedProfileIds.`);
  }

  if (seedSignals.activeBlocksWithHiddenAccounts > 0) {
    warnings.push(`${seedSignals.activeBlocksWithHiddenAccounts} active block row(s) involve deleted or banned accounts and should be removed before production.`);
  }

  if (seedSignals.previewMembershipCheckoutAllowed) {
    warnings.push("Preview membership checkout is enabled. Keep ALLOW_PREVIEW_MEMBERSHIP_CHECKOUT=false before production launch.");
  }

  if (seedSignals.invalidMembershipStatuses > 0) {
    warnings.push(`${seedSignals.invalidMembershipStatuses} membership row(s) have unsupported status values.`);
  }

  if (seedSignals.invalidServiceListingStatuses > 0 || seedSignals.invalidServiceListingPeriods > 0) {
    warnings.push(`${seedSignals.invalidServiceListingStatuses} service listing row(s) have unsupported status values and ${seedSignals.invalidServiceListingPeriods} have unsupported period values.`);
  }

  if (seedSignals.invalidPaymentTransactionStatuses > 0) {
    warnings.push(`${seedSignals.invalidPaymentTransactionStatuses} payment transaction row(s) have unsupported status values.`);
  }

  if (seedSignals.invalidServiceCategoryLinks > 0) {
    warnings.push(`${seedSignals.invalidServiceCategoryLinks} service category link row(s) point to inactive categories or inactive parents.`);
  }

  if (seedSignals.commercialRowsWithUnavailableOwners > 0) {
    warnings.push(`${seedSignals.commercialRowsWithUnavailableOwners} membership, service listing, or payment row(s) involve deleted/banned accounts or hidden services/listings.`);
  }

  if (seedSignals.expiredCommercialRows > 0) {
    warnings.push(`${seedSignals.expiredCommercialRows} active membership or active service listing row(s) are past their renewal or expiration date.`);
  }

  if (seedSignals.invalidConversationStatuses > 0 || seedSignals.invalidMessageRequestStatuses > 0 || seedSignals.invalidEventAttendeeStatuses > 0 || seedSignals.invalidReportStatuses > 0) {
    warnings.push(`${seedSignals.invalidConversationStatuses} conversation, ${seedSignals.invalidMessageRequestStatuses} message request, ${seedSignals.invalidEventAttendeeStatuses} event attendee, and ${seedSignals.invalidReportStatuses} report row(s) have unsupported status values.`);
  }

  if (seedSignals.invalidActiveProfilePhotos > 0) {
    warnings.push(`${seedSignals.invalidActiveProfilePhotos} active profile photo row(s) have invalid URLs or belong to deleted or banned accounts.`);
  }

  if (seedSignals.usersWithDuplicateActivePrimaryPhotos > 0) {
    warnings.push(`${seedSignals.usersWithDuplicateActivePrimaryPhotos} active user profile(s) have more than one active primary photo.`);
  }

  if (seedSignals.invalidActiveMediaUrls > 0) {
    warnings.push(`${seedSignals.invalidActiveMediaUrls} published media asset row(s) have non-http(s) URLs.`);
  }

  if (seedSignals.orphanActiveMediaAssets > 0) {
    warnings.push(`${seedSignals.orphanActiveMediaAssets} published media asset row(s) point to missing, hidden, or deleted parent entities.`);
  }

  if (seedSignals.orphanSavedItems > 0) {
    warnings.push(`${seedSignals.orphanSavedItems} saved item row(s) point to missing, hidden, or unpublished entities.`);
  }

  if (seedSignals.orphanOpenReports > 0) {
    warnings.push(`${seedSignals.orphanOpenReports} open or reviewing report row(s) point to missing, hidden, or unpublished entities.`);
  }

  if (seedSignals.orphanNotifications > 0) {
    warnings.push(`${seedSignals.orphanNotifications} notification row(s) point to missing, hidden, or unpublished entities.`);
  }

  if (seedSignals.socialEdgesWithHiddenAccounts > 0) {
    warnings.push(`${seedSignals.socialEdgesWithHiddenAccounts} follow, connection, or dating action row(s) involve deleted or banned accounts.`);
  }

  if (seedSignals.engagementRowsWithUnavailableParents > 0) {
    warnings.push(`${seedSignals.engagementRowsWithUnavailableParents} engagement row(s) point to hidden content or involve deleted or banned accounts.`);
  }

  if (seedSignals.chatRowsWithHiddenAccounts > 0) {
    warnings.push(`${seedSignals.chatRowsWithHiddenAccounts} conversation, message request, or message row(s) involve deleted or banned accounts.`);
  }

  if (seedSignals.messagesWithUnavailableSharedEntities > 0) {
    warnings.push(`${seedSignals.messagesWithUnavailableSharedEntities} message row(s) share missing, hidden, deleted, or unpublished entities.`);
  }

  if (seedSignals.messagesMissingConversations > 0 || seedSignals.messagesWithMismatchedConversations > 0 || seedSignals.selfConversations > 0 || seedSignals.emptyConversations > 0) {
    warnings.push(`${seedSignals.messagesMissingConversations} message row(s) are missing conversations, ${seedSignals.messagesWithMismatchedConversations} message row(s) point to mismatched conversations, ${seedSignals.selfConversations} conversation row(s) have the same user as both participants, and ${seedSignals.emptyConversations} conversation row(s) have no messages.`);
  }

  if (seedSignals.publishedPastEvents > 0) {
    warnings.push(`${seedSignals.publishedPastEvents} published event row(s) have start dates in the past.`);
  }

  if ((counts.pushDevices ?? 0) < 1) {
    warnings.push(env.expoPushDeliveryEnabled
      ? "Push delivery is enabled but no push devices are registered. Disable EXPO_PUSH_DELIVERY_ENABLED until native app clients register Expo push tokens."
      : "No push devices registered yet. Keep EXPO_PUSH_DELIVERY_ENABLED=false until native app clients register Expo push tokens.");
  }

  return warnings;
}

function findManualActions(counts: Record<string, number>, seedSignals: Awaited<ReturnType<typeof collectSeedSignals>>) {
  const actions = [];

  if (seedSignals.adminUsers < 1) {
    actions.push({
      priority: "high",
      area: "admin",
      action: "Create the first admin account with pnpm api:admin:bootstrap after setting BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD.",
      blocksProduction: true,
    });
  }

  if (seedSignals.publicAdminUsers > 0) {
    actions.push({
      priority: "high",
      area: "admin",
      action: "Hide all admin accounts from public discovery by setting peopleDiscoveryOn=false and profileVisibility=none.",
      blocksProduction: true,
    });
  }

  if (seedSignals.publicContentOwnedByHiddenAccounts > 0) {
    actions.push({
      priority: "high",
      area: "moderation",
      action: "Hide or reassign published posts, stories, questions, answers, services, service reviews, events, and comments owned by deleted or banned accounts.",
      blocksProduction: true,
    });
  }

  if (seedSignals.invalidProfileVisibilitySettings > 0) {
    actions.push({
      priority: "high",
      area: "privacy",
      action: "Normalize unsupported profileVisibility values to one of: everyone, premium, none.",
      blocksProduction: true,
    });
  }

  if (seedSignals.staleProfileReferenceSettings > 0) {
    actions.push({
      priority: "high",
      area: "privacy",
      action: "Remove deleted or banned profile ids from hiddenProfileIds and blockedProfileIds before production launch.",
      blocksProduction: true,
    });
  }

  if (seedSignals.activeBlocksWithHiddenAccounts > 0) {
    actions.push({
      priority: "high",
      area: "privacy",
      action: "Mark active Block rows involving deleted or banned accounts as REMOVED before production launch.",
      blocksProduction: true,
    });
  }

  if (seedSignals.previewMembershipCheckoutAllowed) {
    actions.push({
      priority: "high",
      area: "payment",
      action: "Set ALLOW_PREVIEW_MEMBERSHIP_CHECKOUT=false and connect a real payment provider before activating paid plans.",
      blocksProduction: true,
    });
  }

  if (seedSignals.invalidMembershipStatuses > 0) {
    actions.push({
      priority: "high",
      area: "payment",
      action: "Normalize membership status values to one of: inactive, active, restored, cancelled.",
      blocksProduction: true,
    });
  }

  if (seedSignals.invalidServiceListingStatuses > 0 || seedSignals.invalidServiceListingPeriods > 0) {
    actions.push({
      priority: "high",
      area: "services",
      action: "Normalize service listing statuses to active_preview, pending_payment, or removed, and periods to day, week, month, or year.",
      blocksProduction: true,
    });
  }

  if (seedSignals.invalidPaymentTransactionStatuses > 0) {
    actions.push({
      priority: "high",
      area: "payment",
      action: "Normalize payment transaction statuses to one of: pending, succeeded.",
      blocksProduction: true,
    });
  }

  if (seedSignals.invalidServiceCategoryLinks > 0) {
    actions.push({
      priority: "high",
      area: "services",
      action: "Move published services away from inactive categories and either activate or hide active subcategories with inactive parents before production launch.",
      blocksProduction: true,
    });
  }

  if (seedSignals.commercialRowsWithUnavailableOwners > 0) {
    actions.push({
      priority: "high",
      area: "payment",
      action: "Cancel, remove, or retarget memberships, service listings, and payment rows that involve deleted/banned accounts or hidden services/listings before production launch.",
      blocksProduction: true,
    });
  }

  if (seedSignals.expiredCommercialRows > 0) {
    actions.push({
      priority: "high",
      area: "payment",
      action: "Expire, renew, or downgrade active memberships and active service listings whose renewal or expiration date is in the past before production launch.",
      blocksProduction: true,
    });
  }

  if (seedSignals.invalidConversationStatuses > 0 || seedSignals.invalidMessageRequestStatuses > 0 || seedSignals.invalidEventAttendeeStatuses > 0 || seedSignals.invalidReportStatuses > 0) {
    actions.push({
      priority: "high",
      area: "data-integrity",
      action: "Normalize conversation, message request, event attendee, and report status values to the current API-supported sets.",
      blocksProduction: true,
    });
  }

  if (seedSignals.invalidActiveProfilePhotos > 0) {
    actions.push({
      priority: "high",
      area: "profile",
      action: "Hide active profile photos with invalid URLs or deleted/banned owners before production launch.",
      blocksProduction: true,
    });
  }

  if (seedSignals.usersWithDuplicateActivePrimaryPhotos > 0) {
    actions.push({
      priority: "high",
      area: "profile",
      action: "Normalize profile photos so each active user has at most one ACTIVE primary photo before production launch.",
      blocksProduction: true,
    });
  }

  if (seedSignals.invalidActiveMediaUrls > 0) {
    actions.push({
      priority: "high",
      area: "storage",
      action: "Replace or hide published media assets with non-http(s) URLs before production launch.",
      blocksProduction: true,
    });
  }

  if (seedSignals.orphanActiveMediaAssets > 0) {
    actions.push({
      priority: "high",
      area: "storage",
      action: "Hide or retarget published media assets that point to missing, hidden, deleted, or unsupported parent entities before production launch.",
      blocksProduction: true,
    });
  }

  if (seedSignals.orphanSavedItems > 0) {
    actions.push({
      priority: "high",
      area: "saved-items",
      action: "Remove saved items that point to missing, hidden, deleted, or unpublished entities before production launch.",
      blocksProduction: true,
    });
  }

  if (seedSignals.orphanOpenReports > 0) {
    actions.push({
      priority: "high",
      area: "moderation",
      action: "Resolve, dismiss, or retarget open reports that point to missing, hidden, deleted, or unpublished entities before production launch.",
      blocksProduction: true,
    });
  }

  if (seedSignals.orphanNotifications > 0) {
    actions.push({
      priority: "high",
      area: "notifications",
      action: "Remove or retarget notifications that point to missing, hidden, deleted, or unpublished entities before production launch.",
      blocksProduction: true,
    });
  }

  if (seedSignals.socialEdgesWithHiddenAccounts > 0) {
    actions.push({
      priority: "high",
      area: "dating",
      action: "Remove profile follows, profile connections, and dating actions that involve deleted or banned accounts before production launch.",
      blocksProduction: true,
    });
  }

  if (seedSignals.engagementRowsWithUnavailableParents > 0) {
    actions.push({
      priority: "high",
      area: "engagement",
      action: "Remove or hide comments, likes, answers, reviews, and event attendees tied to hidden content or deleted/banned accounts before production launch.",
      blocksProduction: true,
    });
  }

  if (seedSignals.chatRowsWithHiddenAccounts > 0) {
    actions.push({
      priority: "high",
      area: "chat",
      action: "Remove or archive conversations, message requests, and messages that involve deleted or banned accounts before production launch.",
      blocksProduction: true,
    });
  }

  if (seedSignals.messagesWithUnavailableSharedEntities > 0) {
    actions.push({
      priority: "high",
      area: "chat",
      action: "Remove or retarget shared service, event, profile, and post references in messages that point to missing, hidden, deleted, or unpublished entities.",
      blocksProduction: true,
    });
  }

  if (seedSignals.messagesMissingConversations > 0 || seedSignals.messagesWithMismatchedConversations > 0 || seedSignals.selfConversations > 0 || seedSignals.emptyConversations > 0) {
    actions.push({
      priority: "high",
      area: "chat",
      action: "Backfill message conversationId values, fix mismatched message/conversation participant pairs, and remove any self-conversation or empty conversation rows before production launch.",
      blocksProduction: true,
    });
  }

  if (seedSignals.publishedPastEvents > 0) {
    actions.push({
      priority: "high",
      area: "events",
      action: "Update, archive, or hide published events whose startsAt date is already in the past before showing Upcoming Events in production.",
      blocksProduction: true,
    });
  }

  if (env.mediaStorageProvider === "supabase" && !env.supabaseServiceRoleKey.trim()) {
    actions.push({
      priority: "high",
      area: "storage",
      action: "Set SUPABASE_SERVICE_ROLE_KEY server-side and run pnpm api:supabase:full-check before enabling real media uploads.",
      blocksProduction: true,
    });
  }

  if ((counts.pushDevices ?? 0) < 1) {
    const pushDeliveryEnabled = env.expoPushDeliveryEnabled;
    actions.push({
      priority: pushDeliveryEnabled ? "high" : "medium",
      area: "push",
      action: pushDeliveryEnabled
        ? "Disable EXPO_PUSH_DELIVERY_ENABLED or register native push device tokens before production launch."
        : "Keep EXPO_PUSH_DELIVERY_ENABLED=false until native clients register push device tokens.",
      blocksProduction: pushDeliveryEnabled,
    });
  }

  return actions;
}

async function main() {
  const counts = await collectCounts();
  const seedSignals = await collectSeedSignals();
  const failures = findFailures(counts, seedSignals);
  const warnings = findWarnings(counts, seedSignals);
  const manualActions = findManualActions(counts, seedSignals);
  const productionBlockingActions = manualActions.filter((action) => action.blocksProduction);

  if (failures.length > 0 || (strictMode && productionBlockingActions.length > 0)) {
    console.error(JSON.stringify({
      status: failures.length > 0 ? "failed" : "blocked",
      failures,
      warnings,
      manualActions,
      strictMode,
      counts,
      seedSignals,
    }, null, 2));
    process.exit(1);
  }

  console.log(JSON.stringify({
    status: "ok",
    warnings,
    manualActions,
    strictMode,
    counts,
    seedSignals,
  }, null, 2));
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
