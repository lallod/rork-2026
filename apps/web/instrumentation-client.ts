import * as Sentry from "@sentry/nextjs";
import { sanitizeTelemetryBreadcrumb, sanitizeTelemetryEvent } from "./lib/monitoring/privacy";

const dsn = (process.env.NEXT_PUBLIC_SENTRY_DSN ?? "").trim();
const configuredRate = Number(process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE ?? "0.02");

Sentry.init({
  dsn: /^https:\/\//u.test(dsn) ? dsn : undefined,
  enabled: /^https:\/\//u.test(dsn),
  environment: (process.env.NEXT_PUBLIC_APP_ENV ?? "production").trim(),
  sendDefaultPii: false,
  tracesSampleRate: Number.isFinite(configuredRate) ? Math.min(Math.max(configuredRate, 0), 0.1) : 0.02,
  beforeBreadcrumb: sanitizeTelemetryBreadcrumb,
  beforeSend: sanitizeTelemetryEvent,
  beforeSendTransaction: sanitizeTelemetryEvent,
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
