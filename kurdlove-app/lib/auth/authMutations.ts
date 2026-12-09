let pending: Promise<void> = Promise.resolve();

// SDK sign-in can persist a session while an earlier sign-out is still awaiting HTTP.
// All app-initiated session mutations share this queue in this JavaScript runtime.
export function runAuthMutation<T>(operation: () => Promise<T>): Promise<T> {
  const result = pending.then(operation);
  pending = result.then(() => undefined, () => undefined);
  return result;
}

export async function waitForAuthMutations(): Promise<void> {
  let observed: Promise<void>;
  do {
    observed = pending;
    await observed;
  } while (observed !== pending);
}
