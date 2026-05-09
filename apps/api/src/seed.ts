import { PrismaClient } from "@prisma/client";
import { initialAnswers, initialEvents, initialFeedPosts, initialPostComments, initialProfiles, initialQuestions, initialSavedItems, initialServices } from "./lib/mock-data.js";
import { hashPassword } from "./lib/auth.js";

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

function getSeedEmail(profileId: string) {
  return profileId === "u1" ? "demo@hevra.app" : `${profileId}@demo.hevra.app`;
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
              avatarUrl: profile.avatar,
              city: profile.city,
              country: profile.country,
              origin: profile.origin,
              isVerified: Boolean(profile.verified)
            },
            update: {
              bio: profile.bio,
              avatarUrl: profile.avatar,
              city: profile.city,
              country: profile.country,
              origin: profile.origin,
              isVerified: Boolean(profile.verified)
            }
          }
        },
        settings: {
          upsert: {
            create: {
              preferredLanguage: profile.languages[0] ?? "english",
              secondaryLanguages: profile.languages.slice(1)
            },
            update: {
              preferredLanguage: profile.languages[0] ?? "english",
              secondaryLanguages: profile.languages.slice(1)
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
            avatarUrl: profile.avatar,
            city: profile.city,
            country: profile.country,
            origin: profile.origin,
            isVerified: Boolean(profile.verified)
          }
        },
        settings: {
          create: {
            preferredLanguage: profile.languages[0] ?? "english",
            secondaryLanguages: profile.languages.slice(1)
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
        name: service.name,
        category: service.category,
        description: service.description,
        city: service.city,
        country: service.country,
        language: service.language,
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
        isVerified: Boolean(service.verified),
        status: toStatus(service.status)
      }
    });
  }

  for (const event of initialEvents) {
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
        startsAt: new Date("2026-03-21T18:00:00.000Z"),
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
    await prisma.report.upsert({
      where: { id: `seed-comment-shadow-${comment.id}` },
      update: {},
      create: {
        id: `seed-comment-shadow-${comment.id}`,
        reporterId: comment.authorId,
        entityType: "post-comment",
        entityId: comment.postId,
        reason: "Seed comment preserved in demo store until comment table is added",
        status: "resolved",
        createdAt: new Date(comment.createdAt)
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
