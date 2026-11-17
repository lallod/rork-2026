export type PendingQueueIdentity = {
  clientMessageId: string;
  fingerprint: string;
};

export function appendPendingQueueItem<T extends PendingQueueIdentity>(queue: T[], item: T, maximum: number) {
  const existing = queue.find((entry) => entry.fingerprint === item.fingerprint);
  if (existing) return { queue, item: existing, appended: false };
  if (queue.length >= maximum) {
    throw new Error("Too many pending messages. Reconnect before sending more.");
  }
  return { queue: [...queue, item], item, appended: true };
}

export function removePendingQueueItem<T extends PendingQueueIdentity>(queue: T[], clientMessageId: string) {
  const nextQueue = queue.filter((item) => item.clientMessageId !== clientMessageId);
  return { queue: nextQueue, removed: nextQueue.length !== queue.length };
}
