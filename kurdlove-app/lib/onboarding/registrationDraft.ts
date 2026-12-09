import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import * as Crypto from "expo-crypto";
import { getChatDraftProject } from "@/lib/messages/chatDraftProject";
import { needsDraftEncryption, readDraftRecord, writeDraftRecord } from "./draftEncryption";

export interface AuthRegistrationDraft {
  mode: "login" | "register";
  displayName: string;
  gender: "female" | "male" | "non-binary";
  birthDate: string;
  email: string;
  acceptedLegalPolicies: boolean;
  acceptedSensitiveData: boolean;
  acceptedPolicyVersion: string;
  pendingEmailConfirmation: boolean;
  pendingEmailAddress: string;
  updatedAt: string;
}

const LEGACY_KEY = "kurdlove.authRegistrationDraft";
const pending = new Map<string, Promise<unknown>>();
const validResetId = (value: unknown): value is string => typeof value === "string"
  && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

function readEnvelope(raw: string, project: string) {
  if (raw.length > 8192) throw new Error("Invalid registration draft");
  const envelope = JSON.parse(raw);
  const hasResetId = envelope && Object.hasOwn(envelope, "resetId");
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope) || envelope.version !== 2 || envelope.project !== project
    || !Number.isSafeInteger(envelope.revision) || envelope.revision < 1 || envelope.revision === Number.MAX_SAFE_INTEGER
    || (hasResetId && !validResetId(envelope.resetId))
    || Object.keys(envelope).sort().join(",") !== (hasResetId ? "draft,project,resetId,revision,version" : "draft,project,revision,version")) throw new Error("Invalid registration draft");
  const draft = envelope.draft === null ? null : selectDraft(envelope.draft);
  if (draft && Object.keys(envelope.draft).sort().join(",") !== Object.keys(draft).sort().join(",")) throw new Error("Invalid registration draft fields");
  return { draft, revision: envelope.revision as number, resetId: envelope.resetId as string | undefined };
}

function mayDiscardDamaged(raw: string, project: string): boolean {
  if (raw.length > 8192) return false;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return true; }
  if (!value || typeof value !== "object" || Array.isArray(value)) return true;
  const record = value as Record<string, unknown>;
  // Anonymous device drafts have project scope, not verified account ownership.
  return (!Object.hasOwn(record, "project") || record.project === project)
    && (!Object.hasOwn(record, "version") || record.version === 2)
    && !Object.hasOwn(record, "owner") && !Object.hasOwn(record, "userId");
}

function selectDraft(value: AuthRegistrationDraft): AuthRegistrationDraft {
  const stringWithin = (input: unknown, max: number): input is string => typeof input === "string" && input.length <= max;
  if (!value || typeof value !== "object" || Array.isArray(value)
    || !["login", "register"].includes(value.mode)
    || !["female", "male", "non-binary"].includes(value.gender)
    || !stringWithin(value.displayName, 80) || !stringWithin(value.email, 254)
    || !stringWithin(value.birthDate, 10) || (value.birthDate !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(value.birthDate))
    || !stringWithin(value.acceptedPolicyVersion, 128) || !stringWithin(value.pendingEmailAddress, 254)
    || typeof value.acceptedLegalPolicies !== "boolean" || typeof value.acceptedSensitiveData !== "boolean"
    || typeof value.pendingEmailConfirmation !== "boolean" || !stringWithin(value.updatedAt, 40)
    || !Number.isFinite(Date.parse(value.updatedAt))) throw new Error("Invalid registration draft");
  // Never spread form data here: passwords, tokens and obsolete photo fields stay out of storage.
  return {
    mode: value.mode, displayName: value.displayName, gender: value.gender,
    birthDate: value.birthDate, email: value.email,
    acceptedLegalPolicies: value.acceptedLegalPolicies, acceptedSensitiveData: value.acceptedSensitiveData,
    acceptedPolicyVersion: value.acceptedPolicyVersion, pendingEmailConfirmation: value.pendingEmailConfirmation,
    pendingEmailAddress: value.pendingEmailAddress, updatedAt: value.updatedAt,
  };
}

function serialize<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const result = (pending.get(key) ?? Promise.resolve()).catch(() => undefined).then(async () => {
    if (Platform.OS !== "web") return operation();
    const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
    if (!locks) throw new Error("Registration draft storage unavailable");
    return locks.request(`kurdlove:registration-draft:${key}`, { ifAvailable: true }, async (lock) => {
      if (!lock) throw new Error("Registration draft is busy");
      return operation();
    });
  });
  pending.set(key, result);
  const release = () => { if (pending.get(key) === result) pending.delete(key); };
  void result.then(release, release);
  return result;
}

export function createAuthRegistrationDraftSession() {
  return createDraftSession(false);
}

function createDraftSession(allowDamagedReview: boolean, isReviewCurrent = () => true) {
  const project = getChatDraftProject();
  const key = `kurdlove.authRegistrationDraft.v2:${encodeURIComponent(project ?? "")}`;
  let snapshot: string | null = null;
  let revision = 0;
  let resetId: string | undefined;
  let damaged = false;
  let loaded = false;
  let retired = false;
  let failed = false;
  let loading: Promise<{ draft: AuthRegistrationDraft | null; hasLegacyDraft: boolean; damaged: boolean }> | undefined;

  function assertCurrent() {
    if (!isReviewCurrent()) throw new Error("Registration draft session expired");
  }

  function assertReady() {
    if (!project || !loaded || failed) throw new Error("Registration draft storage unavailable");
  }

  async function write(draft: AuthRegistrationDraft | null, isCurrent = () => true) {
    assertCurrent();
    assertReady();
    if (damaged && draft !== null) throw new Error("Invalid registration draft");
    if (await AsyncStorage.getItem(key) !== snapshot) throw new Error("Registration draft changed in another window");
    assertCurrent();
    if (!isCurrent()) throw new Error("Registration draft session expired");
    if (!Number.isSafeInteger(revision + 1)) throw new Error("Invalid registration draft revision");
    const nextResetId = damaged ? Crypto.randomUUID() : resetId;
    if (nextResetId !== undefined && !validResetId(nextResetId)) throw new Error("Invalid registration draft");
    // Reset identity prevents an old empty snapshot matching the repaired empty record.
    const next = JSON.stringify({ version: 2, project, revision: revision + 1, draft,
      ...(nextResetId === undefined ? {} : { resetId: nextResetId }) });
    snapshot = await writeDraftRecord(key, snapshot, next, 8192, () => {
      assertCurrent();
      if (!isCurrent()) throw new Error("Registration draft session expired");
    });
    revision += 1;
    resetId = nextResetId;
    damaged = false;
  }

  return {
    load() {
      loading ??= serialize(key, async () => {
        assertCurrent();
        if (!project) throw new Error("Registration draft project unavailable");
        let raw = await AsyncStorage.getItem(key);
        assertCurrent();
        let draft: AuthRegistrationDraft | null = null;
        if (raw !== null) {
          const plaintext = await readDraftRecord(key, raw, 8192);
          try {
            const envelope = readEnvelope(plaintext, project);
            draft = envelope.draft;
            revision = envelope.revision;
            resetId = envelope.resetId;
          } catch {
            if (!allowDamagedReview || !mayDiscardDamaged(plaintext, project)) throw new Error("Invalid registration draft");
            damaged = true;
          }
          if (!allowDamagedReview && needsDraftEncryption(raw, 8192)) {
            raw = await writeDraftRecord(key, raw, plaintext, 8192, assertCurrent);
          }
        }
        const hasLegacyDraft = (await AsyncStorage.getAllKeys()).includes(LEGACY_KEY);
        assertCurrent();
        snapshot = raw;
        loaded = true;
        return { draft, hasLegacyDraft, damaged };
      }).catch((error: unknown) => { failed = true; throw error; });
      return loading;
    },
    async save(value: AuthRegistrationDraft) {
      if (retired) return Promise.resolve();
      // Capture values before an earlier queued operation can mutate the caller's object.
      const draft = selectDraft(value);
      return serialize(key, async () => {
        if (retired) return;
        await write(draft);
      }).catch((error: unknown) => { failed = true; throw error; });
    },
    async retire(isCurrent = () => true) {
      retired = true;
      let active = true;
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          (async () => {
            try {
              await loading;
              // A PII-free revision tombstone prevents stale tabs recreating a cleared draft.
              await serialize(key, () => write(null, () => active && isCurrent()));
            } catch (error) {
              if (allowDamagedReview) throw error;
              // Auth may finish after explicit repair. Only acknowledge a verified empty reset;
              // never revive this failed session or erase a newer registration from another tab.
              await serialize(key, async () => {
                if (!project || !active || !isCurrent()) throw error;
                const raw = await AsyncStorage.getItem(key);
                if (!raw || !active || !isCurrent()) throw error;
                const envelope = readEnvelope(await readDraftRecord(key, raw, 8192), project);
                if (!active || !isCurrent()) throw error;
                if (envelope.draft !== null || !envelope.resetId) throw error;
              });
            }
          })(),
          new Promise<never>((_, reject) => {
            timeout = setTimeout(() => reject(new Error("Registration draft cleanup timed out")), 5000);
          }),
        ]);
      } finally { active = false; clearTimeout(timeout); }
    },
  };
}

export interface RegistrationDraftReview {
  hasDraft: boolean;
  hasLegacyDraft: boolean;
  damaged: boolean;
  updatedAt: string | null;
  clear: () => Promise<void>;
}

export async function reviewRegistrationDraft(isCurrent: () => boolean): Promise<RegistrationDraftReview> {
  const session = createDraftSession(true, isCurrent);
  const result = await session.load();
  let used = false;
  return {
    hasDraft: result.draft !== null || result.damaged,
    hasLegacyDraft: result.hasLegacyDraft,
    damaged: result.damaged,
    updatedAt: result.draft?.updatedAt ?? null,
    async clear() {
      if (used || (!result.draft && !result.damaged) || !isCurrent()) throw new Error("Registration draft session expired");
      used = true;
      await session.retire(isCurrent);
    },
  };
}
