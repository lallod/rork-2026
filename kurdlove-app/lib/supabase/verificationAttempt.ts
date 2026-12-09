import AsyncStorage from "@react-native-async-storage/async-storage";
import { randomUUID } from "expo-crypto";
import { needsDraftEncryption, readDraftRecord, writeDraftRecord } from "@/lib/onboarding/draftEncryption";

type AttemptIdentity = { userId: string; requestId: string; mediaAssetId: string };
export type VerificationAttempt = Readonly<AttemptIdentity & { version: 2; project: string; legacy?: true }>;
type LegacyResolver = (attempt: Readonly<AttemptIdentity>) => Promise<boolean>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const configuredUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
const queues = new Map<string, Promise<unknown>>();
const retired = new Set<string>();
const pending = new Map<string, () => Promise<void>>();
const ROOT = "kurdlove:verification-attempt:v2:";
const DELETION_ROOT = "kurdlove:verification-deletion:v1:";
const DELETED = JSON.stringify({ version: 1, accountDeleted: true });
const MAX_RECORD_CHARACTERS = 512_000;
const legacyKey = (userId: string) => `kurdlove:verification-attempt:v1:${userId}`;
const restoreError = () => new Error("Could not restore verification attempt");

export class InvalidVerificationAttemptError extends Error {
  constructor() {
    super("Could not restore verification attempt");
    this.name = "InvalidVerificationAttemptError";
  }
}

export class UnprovenVerificationAttemptError extends Error {
  constructor() {
    super("Could not restore verification attempt");
    this.name = "UnprovenVerificationAttemptError";
  }
}

function context(userId: string) {
  try {
    if (typeof userId !== "string" || !uuid.test(userId)) throw restoreError();
    const url = new URL(configuredUrl ?? "");
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password
      || url.pathname !== "/" || url.search || url.hash) throw restoreError();
    return { userId, project: url.origin, key: `${ROOT}${encodeURIComponent(url.origin)}:${userId}` };
  } catch { throw restoreError(); }
}

export function verificationAttemptScope(userId: string) { return context(userId).key; }

function markerKey(scope: ReturnType<typeof context>) { return DELETION_ROOT + scope.key.slice(ROOT.length); }

export function assertVerificationRecoveryActive(userId: string) {
  if (retired.has(context(userId).key)) throw restoreError();
}

async function assertActive(scope: ReturnType<typeof context>) {
  if (retired.has(scope.key)) throw restoreError();
  const marker = await AsyncStorage.getItem(markerKey(scope));
  if (marker === DELETED) retired.add(scope.key);
  if (marker !== null && marker !== DELETED) throw new InvalidVerificationAttemptError();
  if (marker !== null || retired.has(scope.key)) throw restoreError();
}

function serial<T>(key: string, run: () => Promise<T>): Promise<T> {
  const operation = (queues.get(key) ?? Promise.resolve()).catch(() => undefined).then(run);
  queues.set(key, operation);
  const release = () => { if (queues.get(key) === operation) queues.delete(key); };
  void operation.then(release, release);
  return operation;
}

function parse(raw: string, scope: ReturnType<typeof context>, legacy = false): VerificationAttempt {
  try {
    if (raw.length > MAX_RECORD_CHARACTERS) throw restoreError();
    const value = JSON.parse(raw) as Partial<VerificationAttempt> | null;
    if (!value || typeof value !== "object" || Array.isArray(value)
      || value.version !== (legacy ? 1 : 2) || value.userId !== scope.userId
      || typeof value.requestId !== "string" || !uuid.test(value.requestId)
      || typeof value.mediaAssetId !== "string" || !uuid.test(value.mediaAssetId)
      || (!legacy && (value.project !== scope.project || (value.legacy !== undefined && value.legacy !== true)))) {
      throw restoreError();
    }
    return { version: 2, project: scope.project, userId: scope.userId,
      requestId: value.requestId, mediaAssetId: value.mediaAssetId,
      ...((legacy || value.legacy) ? { legacy: true as const } : {}) };
  } catch { throw new InvalidVerificationAttemptError(); }
}

function sameIdentity(a: AttemptIdentity, b: AttemptIdentity) {
  return a.userId === b.userId && a.requestId === b.requestId && a.mediaAssetId === b.mediaAssetId;
}

async function decode(raw: string, scope: ReturnType<typeof context>) {
  try { return await readDraftRecord(scope.key, raw, MAX_RECORD_CHARACTERS); }
  catch { throw restoreError(); }
}

async function assertSnapshot(scope: ReturnType<typeof context>, raw: string | null) {
  await assertActive(scope);
  if (await AsyncStorage.getItem(scope.key) !== raw) throw restoreError();
}

async function writeStored(
  scope: ReturnType<typeof context>, raw: string | null, value: string,
  assertLegacy?: () => Promise<void>,
) {
  try {
    await assertSnapshot(scope, raw);
    await writeDraftRecord(scope.key, raw, value, MAX_RECORD_CHARACTERS, async () => {
      if (assertLegacy) await assertLegacy();
      await assertSnapshot(scope, raw);
    }, false);
    await assertActive(scope);
  } catch (error) {
    if (error instanceof InvalidVerificationAttemptError) throw error;
    throw restoreError();
  }
}

async function readScoped(raw: string, scope: ReturnType<typeof context>) {
  const decoded = await decode(raw, scope);
  const attempt = parse(decoded, scope);
  await assertSnapshot(scope, raw);
  // Preserve the complete validated record, including fields added by a newer client.
  if (needsDraftEncryption(raw, MAX_RECORD_CHARACTERS)) await writeStored(scope, raw, decoded);
  return attempt;
}

async function read(scope: ReturnType<typeof context>, resolveLegacy?: LegacyResolver): Promise<VerificationAttempt | null> {
  await assertActive(scope);
  const raw = await AsyncStorage.getItem(scope.key);
  await assertActive(scope);
  if (raw !== null) return readScoped(raw, scope);
  const oldRaw = await AsyncStorage.getItem(legacyKey(scope.userId));
  await assertActive(scope);
  if (oldRaw === null) return null;
  const attempt = parse(oldRaw, scope, true);
  // Old journals carry no project identity. Absence or a failed read is not proof of ownership.
  if (!resolveLegacy) throw new UnprovenVerificationAttemptError();
  const proven = await resolveLegacy(Object.freeze({ userId: attempt.userId,
    requestId: attempt.requestId, mediaAssetId: attempt.mediaAssetId }));
  await assertActive(scope);
  if (await AsyncStorage.getItem(legacyKey(scope.userId)) !== oldRaw) throw restoreError();
  if (proven !== true) throw new UnprovenVerificationAttemptError();
  const concurrent = await AsyncStorage.getItem(scope.key);
  await assertActive(scope);
  if (concurrent !== null) return readScoped(concurrent, scope);
  await writeStored(scope, null, JSON.stringify(attempt), async () => {
    if (await AsyncStorage.getItem(legacyKey(scope.userId)) !== oldRaw) throw restoreError();
  });
  // Keep the old identity until completion; the scoped record remembers its cleanup obligation.
  return attempt;
}

export async function readVerificationAttempt(userId: string, resolveLegacy?: LegacyResolver): Promise<VerificationAttempt | null> {
  const scope = context(userId);
  return serial(scope.key, () => read(scope, resolveLegacy));
}

export async function createVerificationAttempt(userId: string): Promise<VerificationAttempt> {
  const scope = context(userId);
  return serial(scope.key, async () => {
    const existing = await read(scope);
    if (existing) return existing;
    const attempt: VerificationAttempt = { version: 2, project: scope.project, userId,
      requestId: randomUUID(), mediaAssetId: randomUUID() };
    await writeStored(scope, null, JSON.stringify(attempt), async () => {
      if (await AsyncStorage.getItem(legacyKey(scope.userId)) !== null) throw restoreError();
    });
    return attempt;
  });
}

export async function clearVerificationAttempt(attempt: VerificationAttempt) {
  const scope = context(attempt.userId);
  const expected = parse(JSON.stringify(attempt), scope);
  return serial(scope.key, async () => {
    await assertActive(scope);
    const raw = await AsyncStorage.getItem(scope.key);
    await assertActive(scope);
    if (raw === null) return;
    const current = parse(await decode(raw, scope), scope);
    await assertSnapshot(scope, raw);
    if (!sameIdentity(current, expected)) return;
    if (current.legacy) {
      const oldRaw = await AsyncStorage.getItem(legacyKey(scope.userId));
      await assertActive(scope);
      if (oldRaw !== null) {
        if (!sameIdentity(parse(oldRaw, scope, true), current)) throw restoreError();
        await assertSnapshot(scope, raw);
        if (await AsyncStorage.getItem(legacyKey(scope.userId)) !== oldRaw) throw restoreError();
        await AsyncStorage.removeItem(legacyKey(scope.userId));
      }
    }
    await assertSnapshot(scope, raw);
    await AsyncStorage.removeItem(scope.key);
  });
}

async function removeKey(key: string) {
  try { await AsyncStorage.removeItem(key); }
  catch (error) { if (await AsyncStorage.getItem(key) !== null) throw error; }
}

async function eraseAttempt(scope: ReturnType<typeof context>) {
  const raw = await AsyncStorage.getItem(scope.key);
  let attempt: VerificationAttempt | null = null;
  if (raw !== null) {
    try { attempt = parse(await decode(raw, scope), scope); } catch { /* The owned key can be erased, but cannot prove legacy ownership. */ }
  }
  if (attempt?.legacy) {
    const oldRaw = await AsyncStorage.getItem(legacyKey(scope.userId));
    let old: VerificationAttempt | null = null;
    if (oldRaw !== null) {
      try { old = parse(oldRaw, scope, true); } catch { /* Unproven global legacy data must remain untouched. */ }
    }
    if (old && sameIdentity(old, attempt)) {
      if (await AsyncStorage.getItem(legacyKey(scope.userId)) !== oldRaw) throw restoreError();
      await removeKey(legacyKey(scope.userId));
    }
  }
  await removeKey(scope.key);
}

export function captureVerificationRecoveryDeletion(userId: string): () => Promise<void> {
  const scope = context(userId);
  const remove = async () => {
    // Retire immediately, including any upload already waiting on a network response.
    retired.add(scope.key);
    pending.set(scope.key, remove);
    // A stalled legacy network lookup must not delay the durable retirement marker.
    const key = markerKey(scope);
    try { await AsyncStorage.setItem(key, DELETED); }
    catch (error) { if (await AsyncStorage.getItem(key) !== DELETED) throw error; }
    await serial(scope.key, () => eraseAttempt(scope));
    pending.delete(scope.key);
  };
  return remove;
}

export async function retryVerificationRecoveryDeletions(): Promise<boolean> {
  let complete = true;
  for (const retry of pending.values()) { try { await retry(); } catch { complete = false; } }
  for (const key of await AsyncStorage.getAllKeys()) {
    if (!key.startsWith(DELETION_ROOT)) continue;
    const userId = key.slice(key.lastIndexOf(":") + 1);
    if (!uuid.test(userId)) continue;
    try {
      const scope = context(userId);
      if (key !== markerKey(scope)) continue;
      await serial(scope.key, async () => {
        const marker = await AsyncStorage.getItem(key);
        if (marker !== DELETED) {
          if (marker !== null) complete = false;
          return;
        }
        retired.add(scope.key);
        await eraseAttempt(scope);
      });
    } catch { complete = false; }
  }
  return complete && pending.size === 0;
}

export function verificationAttemptPath(attempt: Readonly<AttemptIdentity>) {
  return `${attempt.userId}/requests/${attempt.requestId}/selfie.jpg`;
}
