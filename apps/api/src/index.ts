import { createApp } from "./app.js";
import { env } from "./lib/env.js";

const app = createApp();

const server = app.listen(env.port, () => {
  console.log(`KurdLove API listening on http://localhost:${env.port}`);
});

server.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EADDRINUSE") {
    console.error(`KurdLove API could not start because port ${env.port} is already in use.`);
    console.error("Stop the existing API process or set a different PORT value before starting api:dev.");
    process.exit(1);
  }

  throw error;
});

