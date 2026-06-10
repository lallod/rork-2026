type AuthSessionExpiredListener = () => void;

const sessionExpiredListeners = new Set<AuthSessionExpiredListener>();

export function subscribeToAuthSessionExpired(listener: AuthSessionExpiredListener) {
  sessionExpiredListeners.add(listener);
  return () => {
    sessionExpiredListeners.delete(listener);
  };
}

export function notifyAuthSessionExpired() {
  sessionExpiredListeners.forEach((listener) => {
    listener();
  });
}
