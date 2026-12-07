const ADMIN_RECOVERY_PATH = "/admin";
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function isAllowedProtocol(url) {
  return url.protocol === "https:" || (url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname));
}

function hasAdminPath(url) {
  return url.pathname.replace(/\/+$/u, "") === ADMIN_RECOVERY_PATH;
}

export function resolveAdminPasswordRecoveryUrl(configuredUrl, currentOrigin) {
  const configured = String(configuredUrl ?? "").trim();
  const origin = String(currentOrigin ?? "").trim();

  if (!configured && !origin) {
    throw new Error("Admin password recovery needs a deployed admin origin.");
  }

  let recoveryUrl;
  try {
    recoveryUrl = new URL(configured || ADMIN_RECOVERY_PATH, origin || undefined);
  } catch {
    throw new Error("Admin password recovery URL is invalid.");
  }

  if (!isAllowedProtocol(recoveryUrl)) {
    throw new Error("Admin password recovery must use HTTPS, except on this computer.");
  }
  if (recoveryUrl.username || recoveryUrl.password) {
    throw new Error("Admin password recovery URL must not contain credentials.");
  }
  if (!hasAdminPath(recoveryUrl)) {
    throw new Error("Admin password recovery URL must point to the /admin page, not the user app.");
  }

  recoveryUrl.pathname = ADMIN_RECOVERY_PATH;
  recoveryUrl.search = "";
  recoveryUrl.searchParams.set("mode", "recovery");
  recoveryUrl.searchParams.set("context", "admin");
  recoveryUrl.hash = "";
  return recoveryUrl.toString();
}

export function isAdminPasswordRecoveryUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (!hasAdminPath(url)) return false;

    const hash = new URLSearchParams(url.hash.replace(/^#/u, ""));
    return url.searchParams.get("mode") === "recovery" || hash.get("type") === "recovery";
  } catch {
    return false;
  }
}

export function adminPasswordRecoveryEntry(rawUrl) {
  if (!isAdminPasswordRecoveryUrl(rawUrl)) return "idle";
  const url = new URL(rawUrl);
  const hash = new URLSearchParams(url.hash.replace(/^#/u, ""));
  if ([url.searchParams, hash].some((params) =>
    ["error", "error_code", "error_description"].some((key) => params.has(key)))) return "invalid";
  const hasCode = Boolean(url.searchParams.get("code")?.trim());
  const hasTokens = hash.get("type") === "recovery"
    && Boolean(hash.get("access_token")?.trim())
    && Boolean(hash.get("refresh_token")?.trim());
  return hasCode || hasTokens ? "checking" : "invalid";
}

// A route marker is not proof of recovery; the SDK must accept this callback.
export function watchAdminPasswordRecovery(auth, rawUrl, onState, timers = {
  setTimeout: (callback, milliseconds) => setTimeout(callback, milliseconds),
  clearTimeout: (id) => clearTimeout(id),
}) {
  const entry = adminPasswordRecoveryEntry(rawUrl);
  if (entry === "idle") return () => {};
  if (entry === "invalid" || !auth) {
    onState("invalid");
    return () => {};
  }
  let state = "checking";
  let disposed = false;
  let timeout;
  const change = (next) => {
    if (disposed || state === "invalid" || state === next) return;
    state = next;
    timers.clearTimeout(timeout);
    onState(next);
  };
  onState("checking");
  timeout = timers.setTimeout(() => change("invalid"), 15000);
  const { data } = auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY" && session?.user?.id && session?.access_token) change("ready");
    if (event === "SIGNED_OUT") change("invalid");
  });
  void auth.initialize().then(async ({ error }) => {
    if (disposed || state !== "checking") return;
    if (error) { change("invalid"); return; }
    // React's effect may subscribe after the SDK emits its recovery event.
    // An older stored session is not enough: it must match this accepted callback token.
    const token = new URLSearchParams(new URL(rawUrl).hash.slice(1)).get("access_token");
    if (token) {
      const { data: current, error: sessionError } = await auth.getSession();
      if (!sessionError && current.session?.access_token === token && current.session?.user?.id) change("ready");
    }
  }).catch(() => change("invalid"));
  return () => {
    disposed = true;
    timers.clearTimeout(timeout);
    data.subscription.unsubscribe();
  };
}

export function cleanAdminPasswordRecoveryRoute(rawUrl, keepRecoveryMode = false) {
  const url = new URL(rawUrl);
  url.pathname = ADMIN_RECOVERY_PATH;
  url.search = "";
  url.hash = "";
  if (keepRecoveryMode) {
    url.searchParams.set("mode", "recovery");
    url.searchParams.set("context", "admin");
  }
  return `${url.pathname}${url.search}`;
}
