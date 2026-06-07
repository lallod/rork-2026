import { PrismaClient } from "@prisma/client";
import {
  initialAnswers,
  initialEvents,
  initialFeedPosts,
  initialMemberships,
  initialMessageRequests,
  initialMessages,
  initialNotifications,
  initialPostComments,
  initialProfiles,
  initialQuestions,
  initialReports,
  initialSavedItems,
  initialServiceReviews,
  initialServices
} from "./lib/mock-data.js";
import { hashPassword } from "./lib/auth.js";

function assertDemoSeedAllowed() {
  if (process.env.NODE_ENV !== "production") {
    return;
  }

  if (process.env.ALLOW_PRODUCTION_DEMO_SEED === "true") {
    return;
  }

  throw new Error("Refusing to seed demo users in production. Set ALLOW_PRODUCTION_DEMO_SEED=true only for an intentional production demo reset.");
}

assertDemoSeedAllowed();

const prisma = new PrismaClient();

function toRole(role: string) {
  if (role === "organization") return "ORGANIZATION";
  if (role === "business") return "BUSINESS";
  if (role === "admin") return "ADMIN";
  return "MEMBER";
}

function toStatus(status: string) {
  if (status === "hidden") return "HIDDEN";
  if (status === "reported") return "REPORTED";
  return "PUBLISHED";
}

function toNotificationType(type: string) {
  if (type === "answer") return "ANSWER";
  if (type === "follow") return "FOLLOW";
  if (type === "connect") return "CONNECT";
  if (type === "event") return "EVENT";
  if (type === "service") return "SERVICE";
  if (type === "like") return "LIKE";
  if (type === "comment") return "COMMENT";
  if (type === "question") return "QUESTION";
  return "POST";
}

function getSeedEmail(profileId: string) {
  return profileId === "u1" ? "demo@kurdlove.app" : `${profileId}@demo.kurdlove.app`;
}

async function main() {
  for (const profile of initialProfiles) {
    await prisma.user.upsert({
      where: { id: profile.id },
      update: {
        email: getSeedEmail(profile.id),
        passwordHash: hashPassword("password123"),
        displayName: profile.name,
        role: toRole(profile.role),
        profile: {
          upsert: {
            create: {
              bio: profile.bio,
              age: null,
              aboutMe: null,
              avatarUrl: profile.avatar,
              city: profile.city,
              country: profile.country,
              origin: profile.origin,
              hometown: null,
              gender: null,
              occupation: profile.occupation ?? null,
              education: profile.education ?? null,
              interests: profile.interests,
              photos: profile.photos ?? [],
              isVerified: Boolean(profile.verified)
            },
            update: {
              bio: profile.bio,
              age: null,
              aboutMe: null,
              avatarUrl: profile.avatar,
              city: profile.city,
              country: profile.country,
              origin: profile.origin,
              hometown: null,
              gender: null,
              occupation: profile.occupation ?? null,
              education: profile.education ?? null,
              interests: profile.interests,
              photos: profile.photos ?? [],
              isVerified: Boolean(profile.verified)
            }
          }
        },
        settings: {
          upsert: {
            create: {
              preferredLanguage: profile.languages[0] ?? "English",
              secondaryLanguages: profile.languages.slice(1),
              profileVisibility: "everyone"
            },
            update: {
              preferredLanguage: profile.languages[0] ?? "English",
              secondaryLanguages: profile.languages.slice(1),
              profileVisibility: "everyone"
            }
          }
        }
      },
      create: {
        id: profile.id,
        email: getSeedEmail(profile.id),
        passwordHash: hashPassword("password123"),
        displayName: profile.name,
        role: toRole(profile.role),
        profile: {
          create: {
            bio: profile.bio,
            age: null,
            aboutMe: null,
            avatarUrl: profile.avatar,
            city: profile.city,
            country: profile.country,
            origin: profile.origin,
            hometown: null,
            gender: null,
            occupation: profile.occupation ?? null,
            education: profile.education ?? null,
            interests: profile.interests,
            photos: profile.photos ?? [],
            isVerified: Boolean(profile.verified)
          }
        },
        settings: {
          create: {
            preferredLanguage: profile.languages[0] ?? "English",
            secondaryLanguages: profile.languages.slice(1),
            profileVisibility: "everyone"
          }
        }
      }
    });
  }

  for (const post of initialFeedPosts) {
    await prisma.post.upsert({
      where: { id: post.id },
      update: {
        caption: post.caption,
        mediaUrl: post.mediaUrl,
        mediaType: post.type,
        city: post.city,
        country: post.country,
        language: post.language
      },
      create: {
        id: post.id,
        authorId: post.authorId,
        caption: post.caption,
        mediaUrl: post.mediaUrl,
        mediaType: post.type,
        city: post.city,
        country: post.country,
        language: post.language,
        status: "PUBLISHED",
        createdAt: new Date(post.createdAt)
      }
    });
  }

  for (const question of initialQuestions) {
    await prisma.question.upsert({
      where: { id: question.id },
      update: {
        title: question.title,
        body: question.body,
        category: question.category,
        city: question.city,
        country: question.country,
        language: question.language,
        status: toStatus(question.status)
      },
      create: {
        id: question.id,
        authorId: question.authorId,
        title: question.title,
        body: question.body,
        category: question.category,
        city: question.city,
        country: question.country,
        language: question.language,
        isAnonymous: Boolean(question.isAnonymous),
        status: toStatus(question.status),
        createdAt: new Date(question.createdAt)
      }
    });
  }

  for (const answer of initialAnswers) {
    await prisma.answer.upsert({
      where: { id: answer.id },
      update: {
        body: answer.body,
        isBest: Boolean(answer.isBestAnswer),
        status: toStatus(answer.status)
      },
      create: {
        id: answer.id,
        questionId: answer.questionId,
        authorId: answer.authorId,
        body: answer.body,
        isBest: Boolean(answer.isBestAnswer),
        status: toStatus(answer.status),
        createdAt: new Date(answer.createdAt)
      }
    });
  }

  for (const service of initialServices) {
    await prisma.service.upsert({
      where: { id: service.id },
      update: {
        ownerId: service.ownerId ?? "u1",
        name: service.name,
        category: service.category,
        description: service.description,
        city: service.city,
        country: service.country,
        language: service.language,
        profileImageUrl: service.profileImageUrl,
        coverImageUrl: service.coverImageUrl,
        galleryImageUrls: service.galleryImageUrls ?? [],
        servicesOffered: service.servicesOffered ?? undefined,
        tags: service.tags ?? [],
        subcategories: service.subcategories ?? [],
        priceIndication: service.priceIndication,
        listingPeriod: service.listingPeriod,
        listingStatus: service.listingStatus ?? "active_preview",
        isVerified: Boolean(service.verified),
        status: toStatus(service.status)
      },
      create: {
        id: service.id,
        ownerId: service.ownerId ?? "u1",
        name: service.name,
        category: service.category,
        description: service.description,
        city: service.city,
        country: service.country,
        language: service.language,
        profileImageUrl: service.profileImageUrl,
        coverImageUrl: service.coverImageUrl,
        galleryImageUrls: service.galleryImageUrls ?? [],
        servicesOffered: service.servicesOffered ?? undefined,
        tags: service.tags ?? [],
        subcategories: service.subcategories ?? [],
        priceIndication: service.priceIndication,
        listingPeriod: service.listingPeriod,
        listingStatus: service.listingStatus ?? "active_preview",
        isVerified: Boolean(service.verified),
        status: toStatus(service.status)
      }
    });
  }

  for (const event of initialEvents) {
    const startsAt = new Date(event.startsAt ?? "2026-06-21T18:00:00.000Z");
    await prisma.event.upsert({
      where: { id: event.id },
      update: {
        title: event.title,
        description: event.description,
        category: event.category,
        city: event.city,
        country: event.country,
        language: event.language,
        coverImageUrl: event.coverImage,
        startsAt,
        status: toStatus(event.status)
      },
      create: {
        id: event.id,
        organizerId: event.organizerId ?? "u1",
        title: event.title,
        description: event.description,
        category: event.category,
        city: event.city,
        country: event.country,
        language: event.language,
        coverImageUrl: event.coverImage,
        startsAt,
        status: toStatus(event.status)
      }
    });
  }

  for (const saved of initialSavedItems) {
    await prisma.savedItem.upsert({
      where: { id: saved.id },
      update: {
        entityType: saved.entityType.toUpperCase() as "POST" | "QUESTION" | "SERVICE" | "EVENT",
        entityId: saved.entityId
      },
      create: {
        id: saved.id,
        userId: saved.userId,
        entityType: saved.entityType.toUpperCase() as "POST" | "QUESTION" | "SERVICE" | "EVENT",
        entityId: saved.entityId,
        createdAt: new Date(saved.createdAt)
      }
    });
  }

  for (const comment of initialPostComments) {
    await prisma.postComment.upsert({
      where: { id: comment.id },
      update: {
        body: comment.body,
        likes: comment.likes,
        status: toStatus(comment.status)
      },
      create: {
        id: comment.id,
        postId: comment.postId,
        authorId: comment.authorId,
        body: comment.body,
        likes: comment.likes,
        status: toStatus(comment.status),
        createdAt: new Date(comment.createdAt)
      }
    });
  }

  await prisma.report.deleteMany({ where: { id: { startsWith: "seed-comment-shadow-" } } });

  for (const message of initialMessages) {
    await prisma.message.upsert({
      where: { id: message.id },
      update: {
        senderId: message.senderId,
        recipientId: message.recipientId,
        text: message.text,
        sharedServiceId: message.sharedServiceId,
        sharedServiceName: message.sharedServiceName,
        sharedServiceImage: message.sharedServiceImage,
        sharedEventId: message.sharedEventId,
        sharedEventName: message.sharedEventName,
        sharedEventImage: message.sharedEventImage,
        sharedProfileId: message.sharedProfileId,
        sharedProfileName: message.sharedProfileName,
        sharedProfileImage: message.sharedProfileImage,
        sharedPostId: message.sharedPostId,
        sharedPostName: message.sharedPostName,
        sharedPostImage: message.sharedPostImage,
        type: message.type,
        isRead: Boolean(message.read)
      },
      create: {
        id: message.id,
        senderId: message.senderId,
        recipientId: message.recipientId,
        text: message.text,
        sharedServiceId: message.sharedServiceId,
        sharedServiceName: message.sharedServiceName,
        sharedServiceImage: message.sharedServiceImage,
        sharedEventId: message.sharedEventId,
        sharedEventName: message.sharedEventName,
        sharedEventImage: message.sharedEventImage,
        sharedProfileId: message.sharedProfileId,
        sharedProfileName: message.sharedProfileName,
        sharedProfileImage: message.sharedProfileImage,
        sharedPostId: message.sharedPostId,
        sharedPostName: message.sharedPostName,
        sharedPostImage: message.sharedPostImage,
        type: message.type,
        isRead: Boolean(message.read),
        createdAt: new Date(message.createdAt)
      }
    });
  }

  for (const request of initialMessageRequests) {
    await prisma.messageRequest.upsert({
      where: { id: request.id },
      update: {
        userId: request.userId,
        recipientId: request.recipientId,
        name: request.name,
        avatar: request.avatar,
        message: request.message,
        status: request.status
      },
      create: {
        id: request.id,
        userId: request.userId,
        recipientId: request.recipientId,
        name: request.name,
        avatar: request.avatar,
        message: request.message,
        status: request.status,
        createdAt: new Date(request.createdAt)
      }
    });
  }

  for (const review of initialServiceReviews) {
    await prisma.serviceReview.upsert({
      where: { id: review.id },
      update: {
        rating: review.rating,
        body: review.body,
        status: toStatus(review.status)
      },
      create: {
        id: review.id,
        serviceId: review.serviceId,
        authorId: review.authorId,
        rating: review.rating,
        body: review.body,
        status: toStatus(review.status),
        createdAt: new Date(review.createdAt)
      }
    });
  }

  for (const membership of initialMemberships) {
    await prisma.membership.upsert({
      where: { id: membership.id },
      update: {
        plan: membership.plan,
        status: membership.status,
        renewsAt: membership.renewsAt ? new Date(membership.renewsAt) : null
      },
      create: {
        id: membership.id,
        userId: membership.userId,
        plan: membership.plan,
        status: membership.status,
        renewsAt: membership.renewsAt ? new Date(membership.renewsAt) : null,
        createdAt: new Date(membership.createdAt),
        updatedAt: new Date(membership.updatedAt)
      }
    });
  }

  for (const notification of initialNotifications) {
    await prisma.notification.upsert({
      where: { id: notification.id },
      update: {
        type: toNotificationType(notification.type),
        entityType: notification.entityType,
        entityId: notification.entityId,
        title: notification.title,
        body: notification.body,
        isRead: Boolean(notification.read)
      },
      create: {
        id: notification.id,
        userId: notification.userId,
        type: toNotificationType(notification.type),
        entityType: notification.entityType,
        entityId: notification.entityId,
        title: notification.title,
        body: notification.body,
        isRead: Boolean(notification.read),
        createdAt: new Date(notification.createdAt)
      }
    });
  }

  for (const report of initialReports) {
    await prisma.report.upsert({
      where: { id: report.id },
      update: {
        entityType: report.entityType,
        entityId: report.entityId,
        reason: report.reason,
        status: report.status
      },
      create: {
        id: report.id,
        reporterId: report.reporterId,
        entityType: report.entityType,
        entityId: report.entityId,
        reason: report.reason,
        status: report.status
      }
    });
  }
}

main()
  .then(async () => {
    await prisma.$disconnect();
    console.log("Database seed complete");
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
