import * as Sentry from "@sentry/react-native";

const dsn = (process.env.EXPO_PUBLIC_SENTRY_DSN ?? "").trim();
const enabled = /^https:\/\//u.test(dsn);
const configuredSampleRate = Number(process.env.EXPO_PUBLIC_SENTRY_TRACES_SAMPLE_RATE ?? "0.05");
const tracesSampleRate = Number.isFinite(configuredSampleRate)
  ? Math.min(Math.max(configuredSampleRate, 0), 0.2)
  : 0.05;

function redact(value: string | undefined) {
  if (!value) return value;
  return value
    .replace(/(?:https?:\/\/|\/)[^\s"'<>]+/giu, stripUrl)
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/giu, "[redacted-email]")
    .replace(/Bearer\s+[A-Za-z0-9._~-]+/giu, "Bearer [redacted-token]")
    .replace(/(["']?\b(?:access_token|refresh_token|token_hash|id_token|password|client_secret|api_key|apikey)["']?\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s&,}\]]+)/giu, "$1[redacted-token]")
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/gu, "[redacted-token]")
    .slice(0, 500);
}

function stripUrl(value: string) {
  try {
    const url = new URL(value);
    return `${url.origin}${url.pathname}`;
  } catch {
    return value.split(/[?#]/u)[0];
  }
}

function sanitizeBreadcrumb(breadcrumb: Sentry.Breadcrumb): Sentry.Breadcrumb {
  return { category: breadcrumb.category, level: breadcrumb.level, timestamp: breadcrumb.timestamp, type: breadcrumb.type };
}

function sanitizeEvent<T extends Sentry.Event>(event: T): T {
  if (event.user) event.user = event.user.id ? { id: event.user.id } : undefined;
  if (event.request) event.request = { method: event.request.method, url: redact(event.request.url ? stripUrl(event.request.url) : undefined) };
  event.message = redact(event.message);
  event.transaction = redact(event.transaction);
  if (event.logentry) event.logentry = { message: redact(event.logentry.message) };
  for (const exception of event.exception?.values ?? []) exception.value = redact(exception.value);
  for (const span of event.spans ?? []) {
    span.description = redact(span.description);
    span.data = {};
  }
  if (event.contexts?.trace) delete event.contexts.trace.data;
  if (event.breadcrumbs) event.breadcrumbs = event.breadcrumbs.map(sanitizeBreadcrumb);
  if (event.tags) {
    for (const key of Object.keys(event.tags)) {
      if (typeof event.tags[key] === "string") event.tags[key] = redact(event.tags[key]);
    }
  }
  delete event.extra;
  return event;
}

Sentry.init({
  dsn: enabled ? dsn : undefined,
  enabled,
  environment: (process.env.EXPO_PUBLIC_APP_ENV ?? (__DEV__ ? "development" : "production")).trim(),
  release: (process.env.EXPO_PUBLIC_APP_RELEASE ?? "kurdlove@1.0.0").trim(),
  sendDefaultPii: false,
  tracesSampleRate,
  attachScreenshot: false,
  attachViewHierarchy: false,
  beforeBreadcrumb: sanitizeBreadcrumb,
  beforeSend: sanitizeEvent,
  beforeSendTransaction: sanitizeEvent,
});

export function captureAppError(error: unknown, area: string) {
  if (!enabled) return;
  Sentry.withScope((scope) => {
    scope.setTag("area", area.slice(0, 80));
    Sentry.captureException(error);
  });
}

export { Sentry };
