import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { initialDemoStore, type DemoStore } from "./mock-data.js";

const dataDirectory = path.resolve(process.cwd(), "data");
const dataFilePath = path.join(dataDirectory, "hevra-demo-store.json");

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

  const loadedIds = new Set(loadedItems.map((item) => item.id));
  return [...loadedItems, ...fallbackItems.filter((item) => !loadedIds.has(item.id))];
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
    profiles: mergeFallbackById(store?.profiles, fallback.profiles),
    feedPosts: store?.feedPosts ?? fallback.feedPosts,
    postComments: store?.postComments ?? fallback.postComments,
    messages: store?.messages ?? fallback.messages,
    messageRequests: store?.messageRequests ?? fallback.messageRequests,
    userPreferences: store?.userPreferences ?? fallback.userPreferences,
    questions: store?.questions ?? fallback.questions,
    answers: store?.answers ?? fallback.answers,
    services: store?.services ?? fallback.services,
    serviceReviews: store?.serviceReviews ?? fallback.serviceReviews,
    memberships: store?.memberships ?? fallback.memberships,
    events: store?.events ?? fallback.events,
    savedItems: store?.savedItems ?? fallback.savedItems,
    notifications: store?.notifications ?? fallback.notifications,
    reports: store?.reports ?? fallback.reports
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

export function resetDemoStore() {
  inMemoryStore = createInitialStore();
  saveDemoStore();
  return inMemoryStore;
}

export function getDemoStoreFilePath() {
  return dataFilePath;
}
