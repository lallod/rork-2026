export type LocalEventCoverLease = { uri: string; release: () => Promise<void> };
export type LocalEventCoverScope = { ownerId: string; isCurrent: () => boolean; onPrepared?: (lease: LocalEventCoverLease) => void };

// Web covers are inline values, not shared native files.
export function isManagedLocalEventCover(_uri: string): boolean { return false; }
export async function acquireLocalEventCover(_uri: string): Promise<LocalEventCoverLease | null> { return null; }
export async function preserveLocalEventCovers(_uris: readonly string[]): Promise<void> {}
