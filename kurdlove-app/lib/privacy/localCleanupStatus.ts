export type LocalCleanupStatus = "idle" | "checking" | "pending";

const tasks = new Map<symbol, Exclude<LocalCleanupStatus, "idle">>();
const listeners = new Set<() => void>();
let snapshot: LocalCleanupStatus = "idle";
let check: Promise<void> | null = null;

function publish() {
  const next = [...tasks.values()].includes("checking") ? "checking" : tasks.size ? "pending" : "idle";
  if (next === snapshot) return;
  snapshot = next;
  for (const listener of listeners) {
    try { listener(); } catch { /* UI observers cannot interrupt cleanup. */ }
  }
}

export function getLocalCleanupStatus(): LocalCleanupStatus { return snapshot; }
export function subscribeLocalCleanupStatus(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

// Only anonymous device-level state is exposed. Durable intent remains in each journal.
export function observeLocalRecoveryCleanup(operations: Promise<void>[]): Promise<void> {
  const task = Symbol();
  tasks.set(task, "checking");
  publish();
  return Promise.allSettled(operations).then(results => {
    if (results.every(result => result.status === "fulfilled")) tasks.delete(task);
    else tasks.set(task, "pending");
    publish();
  });
}

export function checkLocalRecoveryCleanup(run: () => Promise<boolean>): Promise<void> {
  if (check) return check;
  const previousFailures = [...tasks].filter(([, state]) => state === "pending").map(([id]) => id);
  const task = Symbol();
  tasks.set(task, "checking");
  const operation = Promise.resolve().then(run).then(complete => {
    // Replace earlier failed checks rather than accumulating one entry per retry.
    for (const id of previousFailures) tasks.delete(id);
    if (complete === true) {
      tasks.delete(task);
    } else tasks.set(task, "pending");
  }, () => {
    for (const id of previousFailures) tasks.delete(id);
    tasks.set(task, "pending");
  }).finally(() => {
    if (check === operation) check = null;
    publish();
  });
  check = operation;
  publish();
  return operation;
}
