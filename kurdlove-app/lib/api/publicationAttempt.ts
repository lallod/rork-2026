import * as Crypto from "expo-crypto";

// Owned by one mounted form. Returning to an earlier draft also reuses its ID.
export function publicationAttemptId(attempts: Map<string, string>, signature: string): string {
  const previous = attempts.get(signature);
  if (previous) return previous;
  const id = Crypto.randomUUID();
  attempts.set(signature, id);
  return id;
}
