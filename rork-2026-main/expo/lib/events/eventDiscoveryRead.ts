import { fetchLiveEvents, type EventQueryParams } from "@/lib/api/events";

const EVENT_DISCOVERY_TIMEOUT_MS = 15_000;

export async function readEventDiscoveryPage(params: EventQueryParams, userId: string, signal: AbortSignal) {
  if (signal.aborted) throw new Error("Event search cancelled");
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const deadline = new Promise<never>((_, reject) => {
    onAbort = () => reject(new Error("Event search cancelled"));
    signal.addEventListener("abort", onAbort, { once: true });
    timer = setTimeout(() => reject(new Error("Event search timed out")), EVENT_DISCOVERY_TIMEOUT_MS);
  });
  try {
    // A late read may finish, but cannot replace this timed-out or cancelled result.
    return await Promise.race([fetchLiveEvents(params, userId), deadline]);
  } finally {
    clearTimeout(timer);
    if (onAbort) signal.removeEventListener("abort", onAbort);
  }
}
