import cors from "cors";
import express from "express";
import { getCorsOrigins } from "./lib/env.js";
import { apiRouter } from "./routes/api.js";

export const createApp = () => {
  const app = express();
  const corsOrigins = getCorsOrigins();

  app.use(cors({
    origin: corsOrigins.length
      ? (origin: string | undefined, callback: (error: Error | null, allow?: boolean) => void) => {
          if (!origin || corsOrigins.includes(origin)) {
            callback(null, true);
            return;
          }

          callback(new Error("Not allowed by CORS"));
        }
      : true
  }));
  app.use(express.json());
  app.use("/api", apiRouter);

  return app;
};

