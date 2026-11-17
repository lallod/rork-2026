import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import * as Crypto from "expo-crypto";
import { getChatDraftProject, isChatDraftProject } from "@/lib/messages/chatDraftProject";
import { needsDraftEncryption, readDraftRecord, writeDraftRecord } from "./draftEncryption";

export interface OnboardingDraft {
  activeStep: number;
  updatedAt: string;
  fields: Record<string, unknown>;
}

const stringLimits: Record<string, number> = {
  location: 120, region: 120, hometown: 120, bio: 180, aboutMe: 800,
  occupation: 2048, education: 120, dialect: 512, motherTongueLevel: 40,
  tribe: 120, traditionalDance: 2048, favoriteKurdishMusic: 2048,
  kurdishValues: 2048, otherLanguages: 2048, newrozCelebration: 2048,
  connectionToHomeland: 512, lookingFor: 40, relationshipStatus: 40,
  height: 40, bodyType: 120, religion: 120, loveLanguage: 2048,
  wantsChildren: 40, idealDate: 500, greenFlags: 2048, dealbreakers: 2048,
};
const pending = new Map<string, Promise<unknown>>();
const draftRoot = "kurdlove.onboardingDraft.v2:";
const deletionRoot = "kurdlove.onboardingDraft.deleted.v1:";
const deleted = JSON.stringify({ version: 1, accountDeleted: true });
const deletedAccounts = new Set<string>();
const pendingDeletions = new Map<string, () => Promise<void>>();
const invalidDraft = () => new Error("Invalid profile draft");
type DraftAccount = { userId: string; mode: string; isCurrent: () => boolean };
const validResetId = (value: unknown): value is string => typeof value === "string"
  && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

function validOwner(owner: unknown): owner is string {
  return typeof owner === "string" && owner.length > 0 && owner.length <= 128
    && owner.trim() === owner && !/[\u0000-\u001f\u007f]/.test(owner);
}

function address(project: unknown, mode: string, owner: unknown): string {
  if (!isChatDraftProject(project) || !validOwner(owner) || !["live", "local"].includes(mode)) throw new Error("Profile draft session expired");
  return encodeURIComponent(JSON.stringify([project, mode, owner]));
}

async function assertNotDeleted(scope: string, mode: string) {
  if (mode !== "live") return;
  // Even a damaged marker blocks writes; only a verified marker authorizes erasure.
  if (deletedAccounts.has(scope) || await AsyncStorage.getItem(deletionRoot + scope) !== null) throw new Error("Profile draft session expired");
}

function selectDraft(value: OnboardingDraft, restoring = false): OnboardingDraft {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || !Number.isInteger(value.activeStep) || value.activeStep < 0 || value.activeStep > 3
    || typeof value.updatedAt !== "string" || value.updatedAt.length > 40 || !Number.isFinite(Date.parse(value.updatedAt))
    || !value.fields || typeof value.fields !== "object" || Array.isArray(value.fields)) throw invalidDraft();
  const fields: Record<string, unknown> = {};
  for (const [key, max] of Object.entries(stringLimits)) {
    const item = value.fields[key];
    if (item === undefined) continue;
    if (typeof item !== "string" || item.length > max) throw invalidDraft();
    fields[key] = item;
  }
  if (value.fields.interests !== undefined) {
    const interests = value.fields.interests;
    if (!Array.isArray(interests) || interests.length > 100 || interests.some(item => typeof item !== "string" || !item.trim() || item.length > 120)) throw invalidDraft();
    fields.interests = [...new Set(interests)];
  }
  const { latitude, longitude } = value.fields;
  if (latitude !== undefined || longitude !== undefined) {
    if (typeof latitude !== "number" || !Number.isFinite(latitude) || Math.abs(latitude) > 90
      || typeof longitude !== "number" || !Number.isFinite(longitude) || Math.abs(longitude) > 180
      || typeof fields.location !== "string" || !fields.location.trim()) throw invalidDraft();
    fields.latitude = latitude;
    fields.longitude = longitude;
  }
  // Identity and photo references are excluded: photos may be temporary or signed URLs.
  if (restoring && (Object.keys(value).sort().join(",") !== "activeStep,fields,updatedAt"
    || Object.keys(value.fields).some(key => !Object.hasOwn(fields, key)))) throw invalidDraft();
  return { activeStep: value.activeStep, updatedAt: value.updatedAt, fields };
}

function readEnvelope(raw: string, project: string | null, mode: string, owner: string) {
  if (raw.length > 65536) throw invalidDraft();
  const envelope = JSON.parse(raw);
  const hasResetId = envelope && Object.hasOwn(envelope, "resetId");
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope) || envelope.version !== 2 || envelope.project !== project
    || envelope.mode !== mode || envelope.owner !== owner
    || !Number.isSafeInteger(envelope.revision) || envelope.revision < 1 || envelope.revision === Number.MAX_SAFE_INTEGER
    || (hasResetId && !validResetId(envelope.resetId))
    || Object.keys(envelope).sort().join(",") !== (hasResetId ? "draft,mode,owner,project,resetId,revision,version" : "draft,mode,owner,project,revision,version")) throw invalidDraft();
  return { revision: envelope.revision as number, resetId: envelope.resetId as string | undefined,
    draft: envelope.draft === null ? null : selectDraft(envelope.draft, true) };
}

function mayDiscardDamaged(raw: string, project: string | null, mode: string, owner: string): boolean {
  if (raw.length > 65536) return false;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return true; }
  if (!value || typeof value !== "object" || Array.isArray(value)) return true;
  const record = value as Record<string, unknown>;
  // A canonical address permits explicit disposal, but contradictory identities/future formats do not.
  return [["project", project], ["mode", mode], ["owner", owner], ["version", 2]].every(([name, expected]) =>
    !Object.hasOwn(record, String(name)) || record[String(name)] === expected);
}

function serialize<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const result = (pending.get(key) ?? Promise.resolve()).catch(() => undefined).then(async () => {
    if (Platform.OS !== "web") return operation();
    const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
    if (!locks) throw new Error("Profile draft storage unavailable");
    return locks.request(`kurdlove:profile-draft:${key}`, { ifAvailable: true }, async lock => {
      if (!lock) throw new Error("Profile draft storage unavailable");
      return operation();
    });
  });
  pending.set(key, result);
  const release = () => { if (pending.get(key) === result) pending.delete(key); };
  void result.then(release, release);
  return result;
}

export function createOnboardingDraftSession(account: DraftAccount) {
  return createDraftSession(account, false);
}

function createDraftSession(account: DraftAccount, allowDamagedReview: boolean) {
  const project = getChatDraftProject();
  const { userId: owner, mode, isCurrent } = account;
  const scope = encodeURIComponent(JSON.stringify([project, mode, owner]));
  const key = draftRoot + scope;
  let snapshot: string | null = null;
  let revision = 0;
  let resetId: string | undefined;
  let damaged = false;
  let loaded = false;
  let retired = false;
  let failed = false;
  let loading: Promise<{ draft: OnboardingDraft | null; hasLegacyDraft: boolean; damaged: boolean }> | undefined;

  function assertCurrent() {
    address(project, mode, owner);
    if (!isCurrent()) throw new Error("Profile draft session expired");
  }

  async function assertOpen() {
    assertCurrent();
    await assertNotDeleted(scope, mode);
    assertCurrent();
  }

  async function storeRecord(expected: string | null, next: string, active = () => true) {
    try {
      const stored = await writeDraftRecord(key, expected, next, 65536, async () => {
        await assertOpen();
        if (!active()) throw new Error("Profile draft session expired");
      });
      await assertOpen();
      return stored;
    } catch (error) {
      // Both migration and ordinary writes can finish after deletion in another runtime.
      if (mode === "live" && await AsyncStorage.getItem(deletionRoot + scope) === deleted) await removeStoredDraft(key);
      throw error;
    }
  }

  async function write(draft: OnboardingDraft | null, active = () => true) {
    await assertOpen();
    if (!loaded || failed) throw new Error("Profile draft storage unavailable");
    if (damaged && draft !== null) throw invalidDraft();
    if (await AsyncStorage.getItem(key) !== snapshot) throw new Error("Profile draft changed in another window");
    await assertOpen();
    if (!active()) throw new Error("Profile draft session expired");
    const nextResetId = damaged ? Crypto.randomUUID() : resetId;
    if ((nextResetId !== undefined && !validResetId(nextResetId)) || !Number.isSafeInteger(revision + 1)) throw invalidDraft();
    // A new reset identity prevents an older empty snapshot matching this repaired tombstone.
    const next = JSON.stringify({ version: 2, project, mode, owner, revision: revision + 1, draft,
      ...(nextResetId === undefined ? {} : { resetId: nextResetId }) });
    snapshot = await storeRecord(snapshot, next, active);
    revision += 1;
    resetId = nextResetId;
    damaged = false;
  }

  return {
    load() {
      loading ??= serialize(key, async () => {
        await assertOpen();
        let raw = await AsyncStorage.getItem(key);
        await assertOpen();
        let draft: OnboardingDraft | null = null;
        if (raw !== null) {
          const plaintext = await readDraftRecord(key, raw, 65536);
          try {
            const envelope = readEnvelope(plaintext, project, mode, owner);
            draft = envelope.draft;
            revision = envelope.revision;
            resetId = envelope.resetId;
          } catch {
            if (!allowDamagedReview || !mayDiscardDamaged(plaintext, project, mode, owner)) throw invalidDraft();
            damaged = true;
          }
          if (!allowDamagedReview && needsDraftEncryption(raw, 65536)) {
            raw = await storeRecord(raw, plaintext);
          }
        }
        const hasLegacyDraft = (await AsyncStorage.getAllKeys()).includes(`kurdlove.onboardingDraft.${owner}`);
        await assertOpen();
        snapshot = raw;
        loaded = true;
        return { draft, hasLegacyDraft, damaged };
      }).catch((error: unknown) => { failed = true; throw error; });
      return loading;
    },
    async save(value: OnboardingDraft) {
      if (retired) return;
      const draft = selectDraft(value);
      return serialize(key, async () => {
        if (retired) return;
        await write(draft);
      }).catch((error: unknown) => { failed = true; throw error; });
    },
    async retire() {
      retired = true;
      let active = true;
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          (async () => {
            try {
              await loading;
              // Keep a revision tombstone so stale tabs cannot recreate a completed draft.
              await serialize(key, () => write(null, () => active));
            } catch (error) {
              if (allowDamagedReview) throw error;
              // Setup may finish after explicit repair. Acknowledge only an already empty
              // reset for this account; never revive this session or erase a newer draft.
              await serialize(key, async () => {
                await assertOpen();
                if (!active) throw error;
                const raw = await AsyncStorage.getItem(key);
                await assertOpen();
                if (!raw || !active) throw error;
                const envelope = readEnvelope(await readDraftRecord(key, raw, 65536), project, mode, owner);
                await assertOpen();
                if (!active) throw error;
                if (envelope.draft !== null || !envelope.resetId) throw error;
              });
            }
          })(),
          new Promise<never>((_, reject) => {
            timeout = setTimeout(() => reject(new Error("Profile draft cleanup timed out")), 5000);
          }),
        ]);
      } finally { active = false; clearTimeout(timeout); }
    },
  };
}

export interface OnboardingDraftReview {
  hasDraft: boolean;
  hasLegacyDraft: boolean;
  damaged: boolean;
  updatedAt: string | null;
  clear: () => Promise<void>;
}

export async function reviewOnboardingDraft(account: DraftAccount): Promise<OnboardingDraftReview> {
  const session = createDraftSession(account, true);
  const result = await session.load();
  let used = false;
  return {
    hasDraft: result.draft !== null || result.damaged,
    hasLegacyDraft: result.hasLegacyDraft,
    damaged: result.damaged,
    updatedAt: result.draft?.updatedAt ?? null,
    async clear() {
      if (used || (!result.draft && !result.damaged) || !account.isCurrent()) throw new Error("Profile draft session expired");
      used = true;
      // Retire checks the exact reviewed revision before replacing it with a tombstone.
      await session.retire();
    },
  };
}

async function removeStoredDraft(key: string) {
  try { await AsyncStorage.removeItem(key); }
  catch (error) { if (await AsyncStorage.getItem(key) !== null) throw error; }
  if (await AsyncStorage.getItem(key) !== null) throw invalidDraft();
}

async function eraseDeletedDraft(scope: string, owner: string) {
  const key = draftRoot + scope;
  await serialize(key, async () => {
    if (await AsyncStorage.getItem(deletionRoot + scope) !== deleted) throw invalidDraft();
    await removeStoredDraft(key);
  });
  // Legacy data have no project binding, so a live deletion cannot authorize their removal.
  const keys = await AsyncStorage.getAllKeys();
  const identity = decodeURIComponent(scope);
  const unresolved = keys.some(candidate => {
    if (candidate === `kurdlove.onboardingDraft.${owner}` || candidate === key) return true;
    if (!candidate.startsWith(draftRoot)) return false;
    try { return JSON.stringify(JSON.parse(decodeURIComponent(candidate.slice(draftRoot.length)))) === identity; }
    catch { return true; }
  });
  if (unresolved) throw invalidDraft();
}

// Capture is inert. Invoke only after validating the server's account-deletion receipt.
export function captureOnboardingDraftDeletion(userId: string): () => Promise<void> {
  const scope = address(getChatDraftProject(), "live", userId);
  const remove = async () => {
    deletedAccounts.add(scope);
    pendingDeletions.set(scope, remove);
    const marker = deletionRoot + scope;
    try { await AsyncStorage.setItem(marker, deleted); }
    catch (error) { if (await AsyncStorage.getItem(marker) !== deleted) throw error; }
    if (await AsyncStorage.getItem(marker) !== deleted) throw invalidDraft();
    await eraseDeletedDraft(scope, userId);
    pendingDeletions.delete(scope);
  };
  return remove;
}

export async function retryOnboardingDraftDeletions(): Promise<boolean> {
  let complete = true;
  for (const retry of pendingDeletions.values()) { try { await retry(); } catch { complete = false; } }
  for (const key of await AsyncStorage.getAllKeys()) {
    if (!key.startsWith(deletionRoot)) continue;
    try {
      const scope = key.slice(deletionRoot.length), parts: unknown = JSON.parse(decodeURIComponent(scope));
      if (!Array.isArray(parts) || parts.length !== 3 || parts[1] !== "live"
        || address(parts[0], parts[1], parts[2]) !== scope) { complete = false; continue; }
      if (parts[0] !== getChatDraftProject()) continue;
      const marker = await AsyncStorage.getItem(key);
      if (marker === null) continue;
      if (marker !== deleted) { complete = false; continue; }
      deletedAccounts.add(scope);
      await eraseDeletedDraft(scope, parts[2]);
    } catch { complete = false; }
  }
  return complete && pendingDeletions.size === 0;
}
