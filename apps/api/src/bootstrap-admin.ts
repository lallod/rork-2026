import "./lib/env.js";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "./lib/auth.js";

const prisma = new PrismaClient();
const ADMIN_PASSWORD_MIN_LENGTH = 8;
const ADMIN_PASSWORD_MAX_LENGTH = 256;

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function validateEmail(email: string) {
  if (!isValidEmail(email)) {
    throw new Error("BOOTSTRAP_ADMIN_EMAIL must be a valid email address.");
  }
}

function validatePassword(password: string) {
  if (password.length < ADMIN_PASSWORD_MIN_LENGTH || password.length > ADMIN_PASSWORD_MAX_LENGTH) {
    throw new Error(`BOOTSTRAP_ADMIN_PASSWORD must be between ${ADMIN_PASSWORD_MIN_LENGTH} and ${ADMIN_PASSWORD_MAX_LENGTH} characters.`);
  }
}

function requiredEnv(name: string) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is required.`);
  }

  return value;
}

function optionalEnv(name: string) {
  return process.env[name]?.trim() || undefined;
}

function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

function displayNameFromEmail(email: string) {
  const [localPart] = email.split("@");
  return localPart ? localPart.replace(/[._-]+/g, " ").trim() || email : email;
}

async function main() {
  const email = normalizeEmail(requiredEnv("BOOTSTRAP_ADMIN_EMAIL"));
  const password = optionalEnv("BOOTSTRAP_ADMIN_PASSWORD");
  const displayName = optionalEnv("BOOTSTRAP_ADMIN_DISPLAY_NAME") ?? displayNameFromEmail(email);

  validateEmail(email);
  if (password) {
    validatePassword(password);
  }

  const existingUser = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, role: true, passwordHash: true },
  });

  if (existingUser) {
    const updated = await prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: existingUser.id },
        data: {
          role: "ADMIN",
          displayName,
          accountStatus: "ACTIVE",
          deletedAt: null,
          ...(password ? { passwordHash: hashPassword(password) } : {}),
        },
        select: { id: true, email: true, role: true, accountStatus: true },
      });

      await tx.userSettings.upsert({
        where: { userId: existingUser.id },
        update: {
          peopleDiscoveryOn: false,
          profileVisibility: "none",
        },
        create: {
          userId: existingUser.id,
          preferredLanguage: "English",
          peopleDiscoveryOn: false,
          profileVisibility: "none",
        },
      });

      return user;
    });

    console.log(JSON.stringify({
      status: "ok",
      action: "promoted-existing-user",
      user: updated,
      passwordUpdated: Boolean(password),
    }, null, 2));
    return;
  }

  if (!password) {
    throw new Error("BOOTSTRAP_ADMIN_PASSWORD is required when creating a new admin user.");
  }

  const created = await prisma.user.create({
    data: {
      email,
      passwordHash: hashPassword(password),
      displayName,
      role: "ADMIN",
      accountStatus: "ACTIVE",
      settings: {
        create: {
          preferredLanguage: "English",
          peopleDiscoveryOn: false,
          profileVisibility: "none",
        },
      },
    },
    select: { id: true, email: true, role: true, accountStatus: true },
  });

  console.log(JSON.stringify({
    status: "ok",
    action: "created-admin-user",
    user: created,
    passwordUpdated: true,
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
