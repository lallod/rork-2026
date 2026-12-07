import * as Sentry from "@sentry/nextjs";
import { sanitizeTelemetryBreadcrumb, sanitizeTelemetryEvent } from "./lib/monitoring/privacy";

const dsn = (process.env.SENTRY_DSN ?? process.env.NEXT_PUBLIC_SENTRY_DSN ?? "").trim();

Sentry.init({
  dsn: /^https:\/\//u.test(dsn) ? dsn : undefined,
  enabled: /^https:\/\//u.test(dsn),
  environment: (process.env.APP_ENV ?? "production").trim(),
  sendDefaultPii: false,
  tracesSampleRate: 0.02,
  beforeBreadcrumb: sanitizeTelemetryBreadcrumb,
  beforeSend: sanitizeTelemetryEvent,
  beforeSendTransaction: sanitizeTelemetryEvent,
});
