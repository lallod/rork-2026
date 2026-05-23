import cors from "cors";
import express from "express";
import type { Request, Response } from "express";
import { getCorsOrigins, validateRuntimeEnv } from "./lib/env.js";
import { apiRouter } from "./routes/api.js";

function isLocalDevOrigin(origin: string) {
  if (process.env.NODE_ENV === "production") {
    return false;
  }

  try {
    const parsedOrigin = new URL(origin);
    return ["localhost", "127.0.0.1", "::1"].includes(parsedOrigin.hostname);
  } catch {
    return false;
  }
}

export const createApp = () => {
  validateRuntimeEnv();
  const app = express();
  const corsOrigins = getCorsOrigins();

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
  app.use(express.json({ limit: "1mb" }));
  app.get("/health", (_req: Request, res: Response) => {
    res.json({ status: "ok" });
  });
  app.use("/api", apiRouter);

  return app;
};

