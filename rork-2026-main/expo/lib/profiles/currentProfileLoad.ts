export const CURRENT_PROFILE_TIMEOUT_MS = 12_000;

function cancelledProfileLoad() {
  const error = new Error("Could not load profile");
  error.name = "AbortError";
  return error;
}

// Give each attempt its own cancellation boundary, including media resolution.
export function loadCurrentProfile<T>(load: (signal: AbortSignal) => Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(cancelledProfileLoad());

  return new Promise<T>((resolve, reject) => {
    const attempt = new AbortController();
    let settled = false;
    const finish = (complete: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      attempt.abort();
      complete();
    };
    const timeout = setTimeout(() => {
      finish(() => reject(new Error("Could not load profile")));
    }, CURRENT_PROFILE_TIMEOUT_MS);
    const abort = () => finish(() => reject(cancelledProfileLoad()));
    signal.addEventListener("abort", abort, { once: true });

    try {
      Promise.resolve(load(attempt.signal)).then(
        profile => finish(() => resolve(profile)),
        error => finish(() => reject(error)),
      );
    } catch (error) {
      finish(() => reject(error));
    }
  });
}
