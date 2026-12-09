import type { PickedImageLease } from "./pickedImageLease";

export function createPickedImageDraft() {
  const images = new Map<string, { lease: PickedImageLease; source: PickedImageLease; version: number }>();
  let active = true;
  let version = 0;
  return {
    get active() { return active; },
    get version() { return version; },
    activate() { active = true; },
    deactivate() { active = false; },
    hold(lease: PickedImageLease, uris: readonly string[]) {
      if (!active || lease.released) return false;
      const nextVersion = ++version;
      for (const uri of new Set(uris)) {
        const held = images.get(uri);
        if (held) {
          if (held.source !== lease) {
            // Independent picker roots claiming one path cannot prove exclusive ownership.
            held.lease.preserve(uri);
            lease.preserve(uri);
          }
          held.version = nextVersion;
        } else images.set(uri, { lease: lease.retain([uri]), source: lease, version: nextVersion });
      }
      return true;
    },
    retain(uris: readonly string[]) {
      const readers = active ? [...new Set(uris)].flatMap(uri => {
        const held = images.get(uri);
        return held ? [held.lease.retain([uri])] : [];
      }) : [];
      return {
        // Protect exact references before a write that may commit without acknowledgement.
        preserve: (references: readonly string[]) => {
          for (const uri of new Set(references)) for (const reader of readers) reader.preserve(uri);
        },
        release: () => { for (const reader of readers) reader.release(); },
      };
    },
    reconcile(uris: readonly string[], renderedVersion: number) {
      if (!active) return;
      const visible = new Set(uris);
      for (const [uri, held] of images) {
        // An older committed render must not discard a newer picker handoff.
        if (visible.has(uri) || held.version > renderedVersion) continue;
        images.delete(uri);
        held.lease.release();
      }
    },
    release() {
      active = false;
      for (const held of images.values()) held.lease.release();
      images.clear();
    },
  };
}
