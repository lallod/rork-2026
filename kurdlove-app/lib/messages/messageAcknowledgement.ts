type ExpectedFields = Record<string, string | boolean | null | Record<string, never>>;

export function requireMessageAcknowledgement(
  value: unknown,
  expected: ExpectedFields,
  clientMessageId: string,
  createdAtField: "created_at" | "createdAt" = "createdAt",
): Record<string, unknown> {
  const fail = () => { throw new Error("Could not read the saved message"); };
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail();
  const row = value as Record<string, unknown>;
  if (typeof row.id !== "string" || !row.id.trim() || row.id !== row.id.trim()) return fail();
  const createdAt = row[createdAtField];
  if (typeof createdAt !== "string" || !createdAt.trim() || !Number.isFinite(Date.parse(createdAt))) return fail();
  if (row.deleted_at != null || row.deletedAt != null) return fail();
  if (createdAtField === "createdAt" && typeof row.read !== "boolean") return fail();
  if (createdAtField === "created_at" && row.read_at != null
    && (typeof row.read_at !== "string" || !Number.isFinite(Date.parse(row.read_at)))) return fail();

  for (const [key, wanted] of Object.entries(expected)) {
    const actual = row[key];
    if (wanted === null) {
      if (actual != null) return fail();
    } else if (typeof wanted === "object") {
      if (!actual || typeof actual !== "object" || Array.isArray(actual) || Object.keys(actual).length !== 0) return fail();
    } else if (actual !== wanted) return fail();
  }
  // Each transport requires its canonical echo above; reject a conflicting alias too.
  for (const key of ["client_message_id", "clientMessageId"]) {
    if (Object.hasOwn(row, key) && row[key] !== clientMessageId) return fail();
  }
  return row;
}

export function requireMessageParticipants(value: unknown, conversationId: string, senderId: string, recipientId: string) {
  if (!Array.isArray(value) || value.length !== 2 || senderId === recipientId
    || ![senderId, recipientId].every(userId => value.some(row => row && typeof row === "object"
      && row.conversation_id === conversationId && row.user_id === userId))) {
    throw new Error("Could not read the saved message");
  }
}
