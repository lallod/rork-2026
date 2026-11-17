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

function uniqueCleanStrings(values?: unknown[] | null) {
  return Array.from(new Set((values ?? [])
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean)));
}

function getSeedProfilePhotos(profile: { avatar: string; photos?: string[] }) {
  return Array.from(new Set([...(profile.photos ?? []), profile.avatar].filter(Boolean)));
}

function getSeedMediaAssetId(entityType: string, entityId: string, purpose: string, index = 0) {
  return `media-${entityType}-${entityId}-${purpose}-${index}`;
}

function getSeedServiceProviderId(ownerId: string) {
  return `provider-${ownerId}`;
}

function getSeedServiceListingId(serviceId: string) {
  return `listing-${serviceId}`;
}

function getSeedServiceListingStartsAt() {
  const startsAt = new Date();
  startsAt.setMilliseconds(0);
  return startsAt;
}

function getSeedEventStartsAt(index: number) {
  const startsAt = new Date();
  startsAt.setDate(startsAt.getDate() + 14 + index * 7);
  startsAt.setHours(index % 2 === 0 ? 17 : 18, 0, 0, 0);
  return startsAt;
}

function getListingExpiresAt(startsAt: Date, period: string) {
  const expiresAt = new Date(startsAt);
  if (period === "day") expiresAt.setDate(expiresAt.getDate() + 1);
  else if (period === "week") expiresAt.setDate(expiresAt.getDate() + 7);
  else if (period === "year") expiresAt.setFullYear(expiresAt.getFullYear() + 1);
  else expiresAt.setMonth(expiresAt.getMonth() + 1);
  return expiresAt;
}

function toSeedSlug(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function formatSeedCategoryName(value: string) {
  return value
    .replace(/[_-]+/g, " ")
    .split(" ")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function getSeedServiceCategoryId(category: string) {
  return `service-category-${toSeedSlug(category)}`;
}

function getSeedServiceSubcategoryId(category: string, subcategory: string) {
  return `service-category-${toSeedSlug(category)}-${toSeedSlug(subcategory)}`;
}

function getSeedServiceCategories() {
  const categories = new Map<string, {
    id: string;
    slug: string;
    name: string;
    parentId?: string;
    sortOrder: number;
  }>();

  for (const service of initialServices) {
    const categorySlug = toSeedSlug(service.category);
    const categoryId = getSeedServiceCategoryId(service.category);

    if (!categories.has(categoryId)) {
      categories.set(categoryId, {
        id: categoryId,
        slug: categorySlug,
        name: formatSeedCategoryName(service.category),
        sortOrder: categories.size
      });
    }

    for (const subcategory of uniqueCleanStrings(service.subcategories ?? [])) {
      const subcategoryId = getSeedServiceSubcategoryId(service.category, subcategory);
      if (!categories.has(subcategoryId)) {
        categories.set(subcategoryId, {
          id: subcategoryId,
          slug: `${categorySlug}-${toSeedSlug(subcategory)}`,
          name: subcategory,
          parentId: categoryId,
          sortOrder: categories.size
        });
      }
    }
  }

  return Array.from(categories.values());
}

function getConversationParticipantIds(firstUserId: string, secondUserId: string) {
  return [firstUserId, secondUserId].sort((a, b) => a.localeCompare(b));
}

function getSeedConversationId(firstUserId: string, secondUserId: string) {
  const [participantAId, participantBId] = getConversationParticipantIds(firstUserId, secondUserId);
  return `conversation-${participantAId}-${participantBId}`;
}

function getSeedConversations() {
  const byConversationId = new Map<string, {
    id: string;
    participantAId: string;
    participantBId: string;
    lastMessageAt: Date;
  }>();

  for (const message of initialMessages) {
    const [participantAId, participantBId] = getConversationParticipantIds(message.senderId, message.recipientId);
    const id = getSeedConversationId(message.senderId, message.recipientId);
    const messageCreatedAt = new Date(message.createdAt);
    const existing = byConversationId.get(id);

    if (!existing || messageCreatedAt > existing.lastMessageAt) {
      byConversationId.set(id, {
        id,
        participantAId,
        participantBId,
        lastMessageAt: messageCreatedAt
      });
    }
  }

  return Array.from(byConversationId.values());
}

function getSeedServiceProviders() {
  const byOwner = new Map<string, typeof initialServices>();

  for (const service of initialServices) {
    const ownerId = service.ownerId ?? "u1";
    byOwner.set(ownerId, [...(byOwner.get(ownerId) ?? []), service]);
  }

  return Array.from(byOwner.entries()).map(([ownerId, services]) => {
    const primaryService = services[0];
    const ownerProfile = initialProfiles.find((profile) => profile.id === ownerId);
    const galleryImageUrls = services.flatMap((service) => service.galleryImageUrls ?? []);
    const tags = services.flatMap((service) => service.tags ?? []);

    return {
      id: getSeedServiceProviderId(ownerId),
      ownerId,
      businessName: ownerProfile?.role === "member"
        ? `${ownerProfile.name} Services`
        : ownerProfile?.name ?? primaryService?.name ?? "KurdLove Provider",
      category: primaryService?.category,
      bio: primaryService?.description,
      city: ownerProfile?.city ?? primaryService?.city,
      country: ownerProfile?.country ?? primaryService?.country,
      profileImageUrl: primaryService?.profileImageUrl ?? ownerProfile?.avatar,
      coverImageUrl: primaryService?.coverImageUrl,
      galleryImageUrls: uniqueCleanStrings(galleryImageUrls),
      tags: uniqueCleanStrings(tags),
      isVerified: services.some((service) => Boolean(service.verified)) || Boolean(ownerProfile?.verified),
      listingStatus: "active_preview",
    };
  });
}

function getSeedKurdishCultureData(profile: unknown) {
  const culture = (profile as { kurdishCulture?: Record<string, unknown> }).kurdishCulture ?? {};
  return {
    dialect: typeof culture.dialect === "string" ? culture.dialect : undefined,
    region: typeof culture.region === "string" ? culture.region : undefined,
    origin: typeof culture.origin === "string" ? culture.origin : undefined,
    hometown: typeof culture.hometown === "string" ? culture.hometown : undefined,
    tribe: typeof culture.tribe === "string" ? culture.tribe : undefined,
    traditionalDance: typeof culture.traditionalDance === "string" ? culture.traditionalDance : undefined,
    favoriteFood: typeof culture.favoriteFood === "string" ? culture.favoriteFood : undefined,
    favoriteMusic: typeof culture.favoriteMusic === "string" ? culture.favoriteMusic : undefined,
    values: uniqueCleanStrings(Array.isArray(culture.values) ? culture.values : []),
    newrozCelebration: typeof culture.newrozCelebration === "string" ? culture.newrozCelebration : undefined,
    heroes: uniqueCleanStrings(Array.isArray(culture.heroes) ? culture.heroes : []),
    motherTongueLevel: typeof culture.motherTongueLevel === "string" ? culture.motherTongueLevel : undefined,
    otherLanguages: uniqueCleanStrings(Array.isArray(culture.otherLanguages) ? culture.otherLanguages : []),
    diasporaGeneration: typeof culture.diasporaGeneration === "string" ? culture.diasporaGeneration : undefined,
    connectionToHomeland: typeof culture.connectionToHomeland === "string" ? culture.connectionToHomeland : undefined
  };
}

function getSeedDatingPreferenceData(profile: unknown) {
  const dating = (profile as { dating?: Record<string, unknown> }).dating ?? {};
  const numberField = (value: unknown) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.round(parsed) : undefined;
  };
  return {
    lookingFor: typeof dating.lookingFor === "string" ? dating.lookingFor : undefined,
    relationshipStatus: typeof dating.relationshipStatus === "string" ? dating.relationshipStatus : undefined,
    minAge: dating.minAge === undefined ? undefined : numberField(dating.minAge),
    maxAge: dating.maxAge === undefined ? undefined : numberField(dating.maxAge),
    maxDistanceKm: dating.maxDistanceKm === undefined ? undefined : numberField(dating.maxDistanceKm),
    genderPreference: typeof dating.genderPreference === "string" ? dating.genderPreference : undefined,
    heightCm: dating.heightCm === undefined ? undefined : numberField(dating.heightCm),
    bodyType: typeof dating.bodyType === "string" ? dating.bodyType : undefined,
    smoking: typeof dating.smoking === "string" ? dating.smoking : undefined,
    drinking: typeof dating.drinking === "string" ? dating.drinking : undefined,
    religion: typeof dating.religion === "string" ? dating.religion : undefined,
    religiousLevel: typeof dating.religiousLevel === "string" ? dating.religiousLevel : undefined,
    wantsChildren: typeof dating.wantsChildren === "string" ? dating.wantsChildren : undefined,
    familyOriented: typeof dating.familyOriented === "string" ? dating.familyOriented : undefined,
    loveLanguage: typeof dating.loveLanguage === "string" ? dating.loveLanguage : undefined,
    dealbreakers: uniqueCleanStrings(Array.isArray(dating.dealbreakers) ? dating.dealbreakers : []),
    idealDate: typeof dating.idealDate === "string" ? dating.idealDate : undefined,
    greenFlags: uniqueCleanStrings(Array.isArray(dating.greenFlags) ? dating.greenFlags : [])
  };
}

async function main() {
  for (const profile of initialProfiles) {
    const seedProfilePhotos = getSeedProfilePhotos(profile);
    const seedKurdishCulture = getSeedKurdishCultureData(profile);
    const seedDatingPreference = getSeedDatingPreferenceData(profile);

    await prisma.user.upsert({
      where: { id: profile.id },
      update: {
        email: getSeedEmail(profile.id),
        passwordHash: hashPassword("password123"),
        displayName: profile.name,
        role: toRole(profile.role),
        accountStatus: "ACTIVE",
        deletedAt: null,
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
        profilePhotos: {
          deleteMany: {},
          create: seedProfilePhotos.map((url, index) => ({
            url,
            sortOrder: index,
            isPrimary: index === 0,
            status: "ACTIVE"
          }))
        },
        kurdishCultureInfo: {
          upsert: {
            create: seedKurdishCulture,
            update: seedKurdishCulture
          }
        },
        datingPreference: {
          upsert: {
            create: seedDatingPreference,
            update: seedDatingPreference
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
        accountStatus: "ACTIVE",
        deletedAt: null,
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
        profilePhotos: {
          create: seedProfilePhotos.map((url, index) => ({
            url,
            sortOrder: index,
            isPrimary: index === 0,
            status: "ACTIVE"
          }))
        },
        kurdishCultureInfo: {
          create: seedKurdishCulture
        },
        datingPreference: {
          create: seedDatingPreference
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

  for (const profile of initialProfiles) {
    const seedProfilePhotos = getSeedProfilePhotos(profile);
    for (const [index, url] of seedProfilePhotos.entries()) {
      await prisma.mediaAsset.upsert({
        where: { id: getSeedMediaAssetId("profile", profile.id, "photo", index) },
        update: {
          ownerId: profile.id,
          url,
          entityType: "profile",
          entityId: profile.id,
          purpose: index === 0 ? "avatar" : "profile_photo",
          status: "PUBLISHED",
          deletedAt: null
        },
        create: {
          id: getSeedMediaAssetId("profile", profile.id, "photo", index),
          ownerId: profile.id,
          url,
          entityType: "profile",
          entityId: profile.id,
          purpose: index === 0 ? "avatar" : "profile_photo",
          status: "PUBLISHED",
          deletedAt: null
        }
      });
    }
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
        language: post.language,
        createdAt: new Date(post.createdAt)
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

    if (post.mediaUrl) {
      await prisma.mediaAsset.upsert({
        where: { id: getSeedMediaAssetId("post", post.id, "media") },
        update: {
          ownerId: post.authorId,
          url: post.mediaUrl,
          entityType: "post",
          entityId: post.id,
          purpose: post.type,
          status: "PUBLISHED",
          deletedAt: null
        },
        create: {
          id: getSeedMediaAssetId("post", post.id, "media"),
          ownerId: post.authorId,
          url: post.mediaUrl,
          entityType: "post",
          entityId: post.id,
          purpose: post.type,
          status: "PUBLISHED",
          deletedAt: null
        }
      });
    }
  }

  const seedStoryExpiresAt = new Date();
  seedStoryExpiresAt.setDate(seedStoryExpiresAt.getDate() + 1);
  const seedStory = {
    id: "seed-story-u2",
    authorId: "u2",
    caption: "Behind the scenes from a Kurdish community gathering.",
    mediaUrl: initialProfiles.find((profile) => profile.id === "u2")?.avatar ?? initialFeedPosts[0]?.mediaUrl ?? null,
    expiresAt: seedStoryExpiresAt
  };

  await prisma.story.upsert({
    where: { id: seedStory.id },
    update: {
      authorId: seedStory.authorId,
      caption: seedStory.caption,
      mediaUrl: seedStory.mediaUrl,
      status: "PUBLISHED",
      expiresAt: seedStory.expiresAt
    },
    create: {
      id: seedStory.id,
      authorId: seedStory.authorId,
      caption: seedStory.caption,
      mediaUrl: seedStory.mediaUrl,
      status: "PUBLISHED",
      expiresAt: seedStory.expiresAt
    }
  });

  if (seedStory.mediaUrl) {
    await prisma.mediaAsset.upsert({
      where: { id: getSeedMediaAssetId("story", seedStory.id, "media") },
      update: {
        ownerId: seedStory.authorId,
        url: seedStory.mediaUrl,
        entityType: "story",
        entityId: seedStory.id,
        purpose: "story_media",
        status: "PUBLISHED",
        deletedAt: null
      },
      create: {
        id: getSeedMediaAssetId("story", seedStory.id, "media"),
        ownerId: seedStory.authorId,
        url: seedStory.mediaUrl,
        entityType: "story",
        entityId: seedStory.id,
        purpose: "story_media",
        status: "PUBLISHED",
        deletedAt: null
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

  for (const provider of getSeedServiceProviders()) {
    await prisma.serviceProvider.upsert({
      where: { id: provider.id },
      update: {
        ownerId: provider.ownerId,
        businessName: provider.businessName,
        category: provider.category,
        bio: provider.bio,
        city: provider.city,
        country: provider.country,
        profileImageUrl: provider.profileImageUrl,
        coverImageUrl: provider.coverImageUrl,
        galleryImageUrls: provider.galleryImageUrls,
        tags: provider.tags,
        isVerified: provider.isVerified,
        listingStatus: provider.listingStatus,
        status: "PUBLISHED",
        deletedAt: null
      },
      create: {
        id: provider.id,
        ownerId: provider.ownerId,
        businessName: provider.businessName,
        category: provider.category,
        bio: provider.bio,
        city: provider.city,
        country: provider.country,
        profileImageUrl: provider.profileImageUrl,
        coverImageUrl: provider.coverImageUrl,
        galleryImageUrls: provider.galleryImageUrls,
        tags: provider.tags,
        isVerified: provider.isVerified,
        listingStatus: provider.listingStatus,
        status: "PUBLISHED",
        deletedAt: null
      }
    });

    for (const [index, url] of uniqueCleanStrings([
      provider.profileImageUrl,
      provider.coverImageUrl,
      ...provider.galleryImageUrls
    ]).entries()) {
      await prisma.mediaAsset.upsert({
        where: { id: getSeedMediaAssetId("service_provider", provider.id, "image", index) },
        update: {
          ownerId: provider.ownerId,
          url,
          entityType: "service_provider",
          entityId: provider.id,
          purpose: index === 0 ? "profile_image" : index === 1 ? "cover_image" : "gallery_image",
          status: "PUBLISHED",
          deletedAt: null
        },
        create: {
          id: getSeedMediaAssetId("service_provider", provider.id, "image", index),
          ownerId: provider.ownerId,
          url,
          entityType: "service_provider",
          entityId: provider.id,
          purpose: index === 0 ? "profile_image" : index === 1 ? "cover_image" : "gallery_image",
          status: "PUBLISHED",
          deletedAt: null
        }
      });
    }
  }

  for (const category of getSeedServiceCategories()) {
    await prisma.serviceCategory.upsert({
      where: { slug: category.slug },
      update: {
        id: category.id,
        name: category.name,
        parentId: category.parentId,
        sortOrder: category.sortOrder,
        isActive: true
      },
      create: {
        id: category.id,
        slug: category.slug,
        name: category.name,
        parentId: category.parentId,
        sortOrder: category.sortOrder,
        isActive: true
      }
    });
  }

  for (const service of initialServices) {
    const ownerId = service.ownerId ?? "u1";
    const listingPeriod = service.listingPeriod ?? "month";
    const listingStatus = service.listingStatus ?? "active_preview";
    const listingStartsAt = getSeedServiceListingStartsAt();
    const listingExpiresAt = listingStatus === "pending_payment" ? null : getListingExpiresAt(listingStartsAt, listingPeriod);
    const listingId = getSeedServiceListingId(service.id);
    await prisma.service.upsert({
      where: { id: service.id },
      update: {
        ownerId,
        providerId: getSeedServiceProviderId(ownerId),
        categoryId: getSeedServiceCategoryId(service.category),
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
        listingPeriod,
        listingStatus,
        isVerified: Boolean(service.verified),
        status: toStatus(service.status)
      },
      create: {
        id: service.id,
        ownerId,
        providerId: getSeedServiceProviderId(ownerId),
        categoryId: getSeedServiceCategoryId(service.category),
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
        listingPeriod,
        listingStatus,
        isVerified: Boolean(service.verified),
        status: toStatus(service.status)
      }
    });

    await prisma.serviceListing.upsert({
      where: { id: listingId },
      update: {
        serviceId: service.id,
        ownerId,
        period: listingPeriod,
        status: listingStatus,
        startsAt: listingStartsAt,
        expiresAt: listingExpiresAt
      },
      create: {
        id: listingId,
        serviceId: service.id,
        ownerId,
        period: listingPeriod,
        status: listingStatus,
        startsAt: listingStartsAt,
        expiresAt: listingExpiresAt
      }
    });

    await prisma.paymentTransaction.upsert({
      where: { id: `payment-${listingId}` },
      update: {
        userId: ownerId,
        serviceId: service.id,
        serviceListingId: listingId,
        provider: "preview",
        providerRef: `seed-${listingId}`,
        purpose: "service_listing",
        amountMinor: 0,
        currency: "NOK",
        status: listingStatus === "pending_payment" ? "pending" : "succeeded",
        metadata: {
          period: listingPeriod,
          seed: true
        }
      },
      create: {
        id: `payment-${listingId}`,
        userId: ownerId,
        serviceId: service.id,
        serviceListingId: listingId,
        provider: "preview",
        providerRef: `seed-${listingId}`,
        purpose: "service_listing",
        amountMinor: 0,
        currency: "NOK",
        status: listingStatus === "pending_payment" ? "pending" : "succeeded",
        metadata: {
          period: listingPeriod,
          seed: true
        },
        createdAt: listingStartsAt,
        updatedAt: listingStartsAt
      }
    });

    for (const [index, url] of uniqueCleanStrings([
      service.profileImageUrl,
      service.coverImageUrl,
      ...(service.galleryImageUrls ?? [])
    ]).entries()) {
      await prisma.mediaAsset.upsert({
        where: { id: getSeedMediaAssetId("service", service.id, "image", index) },
        update: {
          ownerId,
          url,
          entityType: "service",
          entityId: service.id,
          purpose: index === 0 ? "profile_image" : index === 1 ? "cover_image" : "gallery_image",
          status: "PUBLISHED",
          deletedAt: null
        },
        create: {
          id: getSeedMediaAssetId("service", service.id, "image", index),
          ownerId,
          url,
          entityType: "service",
          entityId: service.id,
          purpose: index === 0 ? "profile_image" : index === 1 ? "cover_image" : "gallery_image",
          status: "PUBLISHED",
          deletedAt: null
        }
      });
    }
  }

  for (const [eventIndex, event] of initialEvents.entries()) {
    const startsAt = getSeedEventStartsAt(eventIndex);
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

    if (event.coverImage) {
      await prisma.mediaAsset.upsert({
        where: { id: getSeedMediaAssetId("event", event.id, "cover") },
        update: {
          ownerId: event.organizerId ?? "u1",
          url: event.coverImage,
          entityType: "event",
          entityId: event.id,
          purpose: "cover_image",
          status: "PUBLISHED",
          deletedAt: null
        },
        create: {
          id: getSeedMediaAssetId("event", event.id, "cover"),
          ownerId: event.organizerId ?? "u1",
          url: event.coverImage,
          entityType: "event",
          entityId: event.id,
          purpose: "cover_image",
          status: "PUBLISHED",
          deletedAt: null
        }
      });
    }
  }

  for (const event of initialEvents) {
    if ((event.organizerId ?? "u1") === "u1") {
      continue;
    }

    await prisma.eventAttendee.upsert({
      where: { eventId_userId: { eventId: event.id, userId: "u1" } },
      update: { status: "going" },
      create: { eventId: event.id, userId: "u1", status: "going" }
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

  await prisma.postLike.upsert({
    where: { postId_userId: { postId: "p1", userId: "u1" } },
    update: {},
    create: { postId: "p1", userId: "u1" }
  });

  await prisma.postCommentLike.upsert({
    where: { commentId_userId: { commentId: "pc2", userId: "u1" } },
    update: {},
    create: { commentId: "pc2", userId: "u1" }
  });

  await prisma.storyLike.upsert({
    where: { storyId_userId: { storyId: seedStory.id, userId: "u1" } },
    update: {},
    create: { storyId: seedStory.id, userId: "u1" }
  });

  await prisma.profileFollow.upsert({
    where: { followerId_followingId: { followerId: "u1", followingId: "u2" } },
    update: {},
    create: { followerId: "u1", followingId: "u2" }
  });

  await prisma.profileConnection.upsert({
    where: { actorId_targetId: { actorId: "u1", targetId: "u3" } },
    update: {},
    create: { actorId: "u1", targetId: "u3" }
  });

  await prisma.datingAction.upsert({
    where: { userId_targetId: { userId: "u1", targetId: "u4" } },
    update: { action: "like" },
    create: { userId: "u1", targetId: "u4", action: "like" }
  });

  await prisma.report.deleteMany({ where: { id: { startsWith: "seed-comment-shadow-" } } });

  for (const conversation of getSeedConversations()) {
    await prisma.conversation.upsert({
      where: { id: conversation.id },
      update: {
        participantAId: conversation.participantAId,
        participantBId: conversation.participantBId,
        status: "active",
        lastMessageAt: conversation.lastMessageAt
      },
      create: {
        id: conversation.id,
        participantAId: conversation.participantAId,
        participantBId: conversation.participantBId,
        status: "active",
        lastMessageAt: conversation.lastMessageAt
      }
    });
  }

  for (const message of initialMessages) {
    const conversationId = getSeedConversationId(message.senderId, message.recipientId);
    await prisma.message.upsert({
      where: { id: message.id },
      update: {
        conversationId,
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
        conversationId,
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
    const paymentStatus = membership.status === "active" || membership.status === "restored" ? "succeeded" : "pending";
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

    await prisma.paymentTransaction.upsert({
      where: { id: `payment-${membership.id}` },
      update: {
        userId: membership.userId,
        membershipId: membership.id,
        provider: "preview",
        providerRef: `seed-${membership.id}`,
        purpose: "membership",
        amountMinor: 0,
        currency: "NOK",
        status: paymentStatus,
        metadata: {
          plan: membership.plan,
          seed: true
        }
      },
      create: {
        id: `payment-${membership.id}`,
        userId: membership.userId,
        membershipId: membership.id,
        provider: "preview",
        providerRef: `seed-${membership.id}`,
        purpose: "membership",
        amountMinor: 0,
        currency: "NOK",
        status: paymentStatus,
        metadata: {
          plan: membership.plan,
          seed: true
        },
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
