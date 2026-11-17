import cors from "cors";
import express from "express";
import type { Request, Response } from "express";
import { env, getCorsOrigins, validateRuntimeEnv } from "./lib/env.js";
import { getMediaUploadDir } from "./lib/media-storage.js";
import { apiRouter } from "./routes/api.js";

const AUTH_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const AUTH_RATE_LIMIT_MAX_ATTEMPTS = 20;
const AUTH_RATE_LIMIT_MAX_BUCKETS = 5000;

type RateLimitBucket = {
  count: number;
  resetAt: number;
};

const authRateLimitBuckets = new Map<string, RateLimitBucket>();

function isLocalDevOrigin(origin: string) {
  if (process.env.NODE_ENV === "production") {
    return false;
  }

  try {
    const parsedOrigin = new URL(origin);
    const hostname = parsedOrigin.hostname.replace(/^\[|\]$/g, "");
    return ["localhost", "127.0.0.1", "::1"].includes(hostname);
  } catch {
    return false;
  }
}

function isMutationMethod(method: string) {
  const normalizedMethod = method.toUpperCase();
  return normalizedMethod === "POST" || normalizedMethod === "PATCH" || normalizedMethod === "PUT" || normalizedMethod === "DELETE";
}

function requestHasBody(req: Request) {
  const contentLength = req.headers["content-length"];
  if (typeof contentLength === "string" && Number(contentLength) > 0) {
    return true;
  }

  return req.headers["transfer-encoding"] !== undefined;
}

function isAuthRateLimitedRequest(req: Request) {
  return req.method.toUpperCase() === "POST"
    && (req.path === "/api/auth/login" || req.path === "/api/auth/register");
}

function getRateLimitClientKey(req: Request) {
  const smokeClientId = req.headers["x-kurdlove-smoke-client"];
  if (process.env.NODE_ENV !== "production" && typeof smokeClientId === "string" && smokeClientId.trim()) {
    return `smoke:${smokeClientId.trim()}`;
  }

  return req.ip || req.socket.remoteAddress || "unknown";
}

function pruneExpiredRateLimitBuckets(now: number) {
  if (authRateLimitBuckets.size < 500) {
    return;
  }

  for (const [key, bucket] of authRateLimitBuckets) {
    if (bucket.resetAt <= now) {
      authRateLimitBuckets.delete(key);
    }
  }

  while (authRateLimitBuckets.size > AUTH_RATE_LIMIT_MAX_BUCKETS) {
    const oldestKey = authRateLimitBuckets.keys().next().value;
    if (!oldestKey) {
      break;
    }
    authRateLimitBuckets.delete(oldestKey);
  }
}

function authRateLimiter(req: Request, res: Response, next: () => void) {
  if (!isAuthRateLimitedRequest(req)) {
    next();
    return;
  }

  const now = Date.now();
  pruneExpiredRateLimitBuckets(now);

  const bucketKey = `${req.path}:${getRateLimitClientKey(req)}`;
  const existingBucket = authRateLimitBuckets.get(bucketKey);
  const bucket = existingBucket && existingBucket.resetAt > now
    ? existingBucket
    : { count: 0, resetAt: now + AUTH_RATE_LIMIT_WINDOW_MS };

  bucket.count += 1;
  authRateLimitBuckets.set(bucketKey, bucket);

  const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
  res.setHeader("RateLimit-Limit", String(AUTH_RATE_LIMIT_MAX_ATTEMPTS));
  res.setHeader("RateLimit-Remaining", String(Math.max(0, AUTH_RATE_LIMIT_MAX_ATTEMPTS - bucket.count)));
  res.setHeader("RateLimit-Reset", String(retryAfterSeconds));

  if (bucket.count > AUTH_RATE_LIMIT_MAX_ATTEMPTS) {
    res.setHeader("Retry-After", String(retryAfterSeconds));
    res.status(429).json({ message: "Too many authentication attempts. Try again later." });
    return;
  }

  next();
}

export const createApp = () => {
  validateRuntimeEnv();
  const app = express();
  const corsOrigins = getCorsOrigins();

  app.disable("x-powered-by");
  app.use((_req: Request, res: Response, next: () => void) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    next();
  });

  app.use(cors({
    origin: corsOrigins.length
      ? (origin: string | undefined, callback: (error: Error | null, allow?: boolean) => void) => {
          if (!origin || corsOrigins.includes(origin) || isLocalDevOrigin(origin)) {
            callback(null, true);
            return;
          }

          callback(null, false);
        }
      : true
  }));
  app.use("/uploads", express.static(getMediaUploadDir(), {
    dotfiles: "deny",
    immutable: true,
    index: false,
    maxAge: "30d"
  }));
  app.use(authRateLimiter);
  app.use((req: Request, res: Response, next: () => void) => {
    if (isMutationMethod(req.method) && requestHasBody(req) && !req.is("application/json")) {
      res.status(415).json({ message: "Request body must be JSON" });
      return;
    }

    next();
  });
  app.use(express.json({ limit: Math.ceil(env.mediaUploadMaxBytes * 1.5) }));
  app.use((error: unknown, _req: Request, res: Response, next: (error?: unknown) => void) => {
    if (error instanceof SyntaxError && "body" in error) {
      res.status(400).json({ message: "Invalid JSON request body" });
      return;
    }

    if (error && typeof error === "object" && "type" in error && error.type === "entity.too.large") {
      res.status(413).json({ message: "Request body is too large" });
      return;
    }

    next(error);
  });
  const healthHandler = (_req: Request, res: Response) => {
    res.json({ status: "ok" });
  };
  app.get("/health", healthHandler);
  app.use("/api", apiRouter);
  app.use("/api", (_req: Request, res: Response) => {
    res.status(404).json({ message: "Not found" });
  });
  app.use((error: unknown, _req: Request, res: Response, next: (error?: unknown) => void) => {
    if (res.headersSent) {
      next(error);
      return;
    }

    res.status(500).json({ message: "Internal server error" });
  });

  return app;
};

