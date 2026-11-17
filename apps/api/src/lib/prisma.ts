import { PrismaClient } from "@prisma/client";
import { isDatabaseConfigured } from "./env.js";

let prisma: PrismaClient | null = null;
let databaseUnavailableUntil = 0;

const DATABASE_RETRY_DELAY_MS = 30_000;

function shouldSkipUnavailableDatabase() {
  return process.env.NODE_ENV !== "production" && Date.now() < databaseUnavailableUntil;
}

function markDatabaseUnavailable() {
  if (process.env.NODE_ENV !== "production") {
    databaseUnavailableUntil = Date.now() + DATABASE_RETRY_DELAY_MS;
  }
}

export function getPrisma() {
  if (!isDatabaseConfigured() || shouldSkipUnavailableDatabase()) {
    return null;
  }

  if (!prisma) {
    prisma = new PrismaClient();
  }

  return prisma;
}

export async function disconnectPrisma() {
  if (!prisma) {
    return;
  }

  await prisma.$disconnect();
  prisma = null;
}

export async function withDatabase<T>(operation: (client: PrismaClient) => Promise<T>) {
  const client = getPrisma();

  if (!client) {
    return null;
  }

  try {
    return await operation(client);
  } catch (error) {
    if (process.env.NODE_ENV === "production") {
      throw error;
    }

    markDatabaseUnavailable();
    console.warn("[database] Falling back to demo store", error instanceof Error ? error.message : error);
    return null;
  }
}
