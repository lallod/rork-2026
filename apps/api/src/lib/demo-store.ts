import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, rmSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { initialDemoStore, type DemoStore } from "./mock-data.js";

const dataDirectory = path.resolve(process.cwd(), "data");
const dataFilePath = path.join(dataDirectory, "kurdlove-demo-store.json");

let inMemoryStore: DemoStore | null = null;

function cloneStore<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function createInitialStore() {
  return cloneStore(initialDemoStore);
}

function mergeFallbackById<T extends { id: string }>(loadedItems: T[] | undefined, fallbackItems: T[]) {
  if (!loadedItems) {
    return fallbackItems;
  }

  const fallbackIds = new Set(fallbackItems.map((item) => item.id));
  const customItems = loadedItems.filter((item) => !fallbackIds.has(item.id));
  return [...customItems, ...fallbackItems];
}

function mergeFallbackByUserId<T extends { userId: string }>(loadedItems: T[] | undefined, fallbackItems: T[]) {
  if (!loadedItems) {
    return fallbackItems;
  }

  const loadedUserIds = new Set(loadedItems.map((item) => item.userId));
  return [...loadedItems, ...fallbackItems.filter((item) => !loadedUserIds.has(item.userId))];
}

function ensureStoreFile(store: DemoStore) {
  if (!existsSync(dataDirectory)) {
    mkdirSync(dataDirectory, { recursive: true });
  }

  writeFileSync(dataFilePath, JSON.stringify(store, null, 2), "utf8");
}

function normalizeLoadedStore(store: Partial<DemoStore> | null | undefined): DemoStore {
  const fallback = createInitialStore();

  return {
    authUsers: mergeFallbackById(store?.authUsers, fallback.authUsers),
    profiles: mergeFallbackById(store?.profiles, fallback.profiles),
    feedPosts: mergeFallbackById(store?.feedPosts, fallback.feedPosts),
    postComments: mergeFallbackById(store?.postComments, fallback.postComments),
    messages: mergeFallbackById(store?.messages, fallback.messages),
    messageRequests: mergeFallbackById(store?.messageRequests, fallback.messageRequests),
    userPreferences: mergeFallbackByUserId(store?.userPreferences, fallback.userPreferences),
    questions: mergeFallbackById(store?.questions, fallback.questions),
    answers: mergeFallbackById(store?.answers, fallback.answers),
    services: mergeFallbackById(store?.services, fallback.services),
    serviceReviews: mergeFallbackById(store?.serviceReviews, fallback.serviceReviews),
    memberships: mergeFallbackById(store?.memberships, fallback.memberships),
    events: mergeFallbackById(store?.events, fallback.events),
    savedItems: mergeFallbackById(store?.savedItems, fallback.savedItems),
    notifications: mergeFallbackById(store?.notifications, fallback.notifications),
    reports: mergeFallbackById(store?.reports, fallback.reports),
    profileFollows: mergeFallbackById(store?.profileFollows, fallback.profileFollows),
    profileConnections: mergeFallbackById(store?.profileConnections, fallback.profileConnections)
  };
}

export function getDemoStore() {
  if (inMemoryStore) {
    return inMemoryStore;
  }

  if (!existsSync(dataFilePath)) {
    inMemoryStore = createInitialStore();
    ensureStoreFile(inMemoryStore);
    return inMemoryStore;
  }

  try {
    const raw = readFileSync(dataFilePath, "utf8");
    const parsed = JSON.parse(raw) as Partial<DemoStore>;
    inMemoryStore = normalizeLoadedStore(parsed);
    return inMemoryStore;
  } catch {
    inMemoryStore = createInitialStore();
    ensureStoreFile(inMemoryStore);
    return inMemoryStore;
  }
}

export function saveDemoStore() {
  ensureStoreFile(getDemoStore());
}

export function mutateDemoStore<T>(updater: (store: DemoStore) => T) {
  const store = getDemoStore();
  const result = updater(store);
  saveDemoStore();
  return result;
}

export function mutateDemoStoreAtomically<T>(updater: (store: DemoStore) => T) {
  const next = cloneStore(getDemoStore());
  const result = updater(next);
  const temporaryPath = `${dataFilePath}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporaryPath, JSON.stringify(next, null, 2), { encoding: "utf8", flag: "wx", flush: true });
    renameSync(temporaryPath, dataFilePath);
    inMemoryStore = next;
    return result;
  } finally {
    rmSync(temporaryPath, { force: true });
  }
}

export function resetDemoStore() {
  inMemoryStore = createInitialStore();
  saveDemoStore();
  return inMemoryStore;
}

export function getDemoStoreFilePath() {
  return dataFilePath;
}
