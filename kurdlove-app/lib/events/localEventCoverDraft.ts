import type { LocalEventCoverLease } from "./localEventCoverOwnership";

const release = (lease: LocalEventCoverLease) => { void lease.release().catch(() => undefined); };

export function createLocalEventCoverDraft() {
  let active = true;
  let version = 0;
  const leases = new Set<LocalEventCoverLease>();
  return {
    get active() { return active; },
    get version() { return version; },
    activate() { active = true; },
    deactivate() { active = false; },
    hold(lease: LocalEventCoverLease) {
      if (!active) { release(lease); return; }
      leases.add(lease);
      version++;
    },
    reconcile(uris: readonly string[], renderedVersion: number) {
      if (!active || renderedVersion !== version) return;
      for (const lease of leases) {
        if (!uris.includes(lease.uri)) { leases.delete(lease); release(lease); }
      }
    },
    release() {
      active = false;
      version++;
      for (const lease of leases) release(lease);
      leases.clear();
    },
  };
}

export function createLocalEventCoverReader(lease: LocalEventCoverLease) {
  let active = true;
  let displayed = false;
  let settled = false;
  let released = false;
  const finish = () => {
    if (!active && (!displayed || settled) && !released) { released = true; release(lease); }
  };
  return {
    uri: lease.uri,
    get active() { return active; },
    display() { if (active) displayed = true; },
    settle() { settled = true; finish(); },
    close() { active = false; finish(); },
  };
}
