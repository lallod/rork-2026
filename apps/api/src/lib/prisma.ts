import { PrismaClient } from "@prisma/client";
import { isDatabaseConfigured } from "./env.js";

let prisma: PrismaClient | null = null;

export function getPrisma() {
  if (!isDatabaseConfigured()) {
    return null;
  }

  if (!prisma) {
    prisma = new PrismaClient();
  }

  return prisma;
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

    console.warn("[database] Falling back to demo store", error instanceof Error ? error.message : error);
    return null;
  }
}
