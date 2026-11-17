import { createHash, randomUUID } from "node:crypto";
import type { Message, Prisma, PrismaClient } from "@prisma/client";

const contentKeys = ["senderId", "recipientId", "text", "type", "mediaUri",
  "sharedServiceId", "sharedServiceName", "sharedServiceImage",
  "sharedEventId", "sharedEventName", "sharedEventImage",
  "sharedProfileId", "sharedProfileName", "sharedProfileImage",
  "sharedPostId", "sharedPostName", "sharedPostImage"] as const;
type MessageContent = Pick<Prisma.MessageUncheckedCreateInput, typeof contentKeys[number]>;

export class MessageAttemptConflict extends Error {
  constructor() { super("This message attempt already belongs to different content"); }
}

export function parseMessageClientId(value: unknown): string | null {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value) ? value : null;
}

export function messageAttemptId(senderId: string, clientId: string | null): string {
  // The existing primary key enforces one row across processes without a new schema.
  return clientId ? `m-attempt-v1-${createHash("sha256").update(JSON.stringify([senderId, clientId.toLowerCase()])).digest("hex")}`
    : `m-${randomUUID()}`;
}

export function requireSameMessageContent<T extends MessageContent>(saved: T, requested: MessageContent): T {
  if (contentKeys.some(key => (saved[key] ?? null) !== (requested[key] ?? null))) throw new MessageAttemptConflict();
  return saved;
}

export async function saveMessageAttempt(db: PrismaClient, id: string, content: MessageContent): Promise<{ message: Message; created: boolean }> {
  const existing = await db.message.findUnique({ where: { id } });
  if (existing) return { message: requireSameMessageContent(existing, content), created: false };
  try {
    const message = await db.$transaction(async tx => {
      const createdAt = new Date();
      const [participantAId, participantBId] = [content.senderId, content.recipientId].sort((a, b) => a.localeCompare(b));
      const conversation = await tx.conversation.upsert({
        where: { participantAId_participantBId: { participantAId, participantBId } },
        update: { status: "active", lastMessageAt: createdAt },
        create: { participantAId, participantBId, status: "active", lastMessageAt: createdAt },
      });
      return tx.message.create({ data: { ...content, id, conversationId: conversation.id, createdAt, isRead: false } });
    });
    return { message, created: true };
  } catch (error) {
    if (typeof error !== "object" || error === null || !("code" in error) || error.code !== "P2002") throw error;
    // A concurrent retry may win. Read only after the failed transaction has rolled back.
    const saved = await db.message.findUnique({ where: { id } });
    if (!saved) throw error;
    return { message: requireSameMessageContent(saved, content), created: false };
  }
}
