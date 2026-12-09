import { releaseSanitizedImage } from "./releaseSanitizedImage";

type ImageResource = {
  uri: string;
  source: string;
  references: number;
  preserve: boolean;
};

export type PickedImageLease = {
  readonly released: boolean;
  adopt: (uris: readonly string[], sources: readonly string[]) => boolean;
  retain: (uris?: readonly string[]) => PickedImageLease;
  preserve: (uri: string) => void;
  release: () => void;
};

function mayOwnImage(uri: string, sources: readonly string[]): boolean {
  if (!sources.length || sources.some(source => typeof source !== "string" || !source || /[%\\]/.test(source))) return false;
  try {
    const prepared = new URL(uri).href.split(/[?#]/, 1)[0];
    return !sources.some(source => new URL(source).href.split(/[?#]/, 1)[0] === prepared);
  } catch {
    return false;
  }
}

function leaseFor(resources: Map<string, ImageResource>, registry: Map<string, ImageResource>): PickedImageLease {
  let released = false;
  const dispose = (resource: ImageResource) => {
    resource.references--;
    if (resource.references === 0 && !resource.preserve) {
      try { releaseSanitizedImage(resource.uri, resource.source); } catch { /* Cleanup cannot interrupt another release. */ }
    }
  };
  return {
    get released() { return released; },
    adopt(uris, sources) {
      for (const uri of new Set(uris)) {
        const held = resources.get(uri);
        if (held) {
          if (!mayOwnImage(uri, sources)) held.preserve = true;
          continue;
        }
        let resource = registry.get(uri);
        if (resource?.references === 0) continue;
        if (resource) {
          resource.references++;
          if (!mayOwnImage(uri, sources)) resource.preserve = true;
        } else {
          resource = { uri, source: sources[0] ?? "", references: 1, preserve: !mayOwnImage(uri, sources) };
          registry.set(uri, resource);
        }
        if (released) dispose(resource);
        else resources.set(uri, resource);
      }
      return !released;
    },
    retain(uris) {
      const selected = new Set(uris ?? resources.keys());
      const shared = new Map<string, ImageResource>();
      if (!released) for (const [uri, resource] of resources) {
        if (!selected.has(uri)) continue;
        resource.references++;
        shared.set(uri, resource);
      }
      return leaseFor(shared, registry);
    },
    preserve(uri) {
      if (!released) {
        const resource = resources.get(uri);
        // A persisted or ambiguously committed reference outlives runtime leases.
        if (resource) resource.preserve = true;
      }
    },
    release() {
      if (released) return;
      released = true;
      for (const resource of resources.values()) dispose(resource);
      resources.clear();
    },
  };
}

// Only adopt newly prepared picker results, never files discovered in an old draft.
export function createPickedImageLease(): PickedImageLease {
  return leaseFor(new Map(), new Map());
}
