export function redirectSystemPath({
  path,
}: { path: string; initial: boolean }) {
  return normalizeIncomingPath(path);
}

function normalizeIncomingPath(path: string) {
  const rawPath = path.trim();
  if (!rawPath) {
    return "/";
  }

  const normalizedPath = toAppPath(rawPath);
  if (normalizedPath === "/feed") {
    return "/";
  }
  if (normalizedPath.startsWith("/feed?")) {
    return `/?${normalizedPath.slice("/feed?".length)}`;
  }
  if (normalizedPath === "/dating") {
    return "/swipe";
  }
  if (normalizedPath.startsWith("/dating?")) {
    return `/swipe?${normalizedPath.slice("/dating?".length)}`;
  }
  if (normalizedPath === "/services") {
    return "/discover";
  }
  if (normalizedPath.startsWith("/services?")) {
    return `/discover?${normalizedPath.slice("/services?".length)}`;
  }
  if (normalizedPath === "/alerts") {
    return "/notifications";
  }
  if (normalizedPath.startsWith("/alerts?")) {
    return `/notifications?${normalizedPath.slice("/alerts?".length)}`;
  }

  return normalizedPath;
}

function toAppPath(path: string) {
  if (path.startsWith("--/")) {
    return path.slice(2);
  }
  if (path.startsWith("/")) {
    return path;
  }

  try {
    const url = new URL(path);
    const expoPathMarker = "/--/";
    const markerIndex = url.pathname.indexOf(expoPathMarker);
    if (markerIndex >= 0) {
      return `/${url.pathname.slice(markerIndex + expoPathMarker.length)}${url.search}${url.hash}`;
    }

    if (url.protocol !== "http:" && url.protocol !== "https:" && url.hostname) {
      const routePath = url.pathname && url.pathname !== "/" ? url.pathname : "";
      return `/${url.hostname}${routePath}${url.search}${url.hash}`;
    }

    return `${url.pathname || "/"}${url.search}${url.hash}`;
  } catch {
    return `/${path}`;
  }
}
