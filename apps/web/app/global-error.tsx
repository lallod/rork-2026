"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "Arial, sans-serif", background: "#f5f7f4", color: "#202720" }}>
        <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24 }}>
          <section style={{ width: "min(100%, 420px)", textAlign: "center" }}>
            <p style={{ color: "#a92e2e", fontWeight: 800, fontSize: 13 }}>KurdLove Admin</p>
            <h1 style={{ fontSize: 24, margin: "10px 0 8px" }}>Admin could not open</h1>
            <p style={{ color: "#5f6c61", lineHeight: 1.5 }}>The error was recorded without profile content. Try loading the dashboard again.</p>
            <button
              onClick={reset}
              style={{ marginTop: 18, minHeight: 46, padding: "0 20px", border: 0, borderRadius: 8, background: "#1f6a46", color: "white", fontWeight: 800, cursor: "pointer" }}
              type="button"
            >
              Try again
            </button>
          </section>
        </main>
      </body>
    </html>
  );
}
