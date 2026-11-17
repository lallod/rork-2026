"use client";

import { useMemo } from "react";

type AdminErrorProps = {
  error: (Error & { digest?: string }) | unknown;
  reset: () => void;
};

function getReadableAdminError(error: AdminErrorProps["error"]) {
  if (error instanceof Error && error.message && error.message !== "[object Event]") {
    return error.message;
  }

  return "The admin interface hit a temporary runtime loading issue. This usually happens after the local Next.js dev server restarts while the browser still has an old bundle cached.";
}

export default function AdminError({ error, reset }: AdminErrorProps) {
  const message = useMemo(() => getReadableAdminError(error), [error]);
  const digest = error instanceof Error && "digest" in error ? String(error.digest ?? "") : "";

  return (
    <main className="admin-login-shell admin-error-shell">
      <section className="admin-login-card admin-error-card">
        <div className="admin-login-mark" aria-hidden="true">
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none">
            <path d="M12 3l7 3v5c0 5-3.2 8.4-7 10-3.8-1.6-7-5-7-10V6l7-3z" stroke="currentColor" strokeWidth="1.8" />
            <path d="M12 8v5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            <path d="M12 16h.01" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </div>

        <div className="admin-login-copy">
          <p>KURDLOVE COMMAND</p>
          <h1>Admin reload needed</h1>
          <span>{message}</span>
          {digest ? <small>Error digest: {digest}</small> : null}
        </div>

        <div className="admin-error-actions">
          <button type="button" className="admin-login-submit" onClick={reset}>
            Reload admin
          </button>
          <button type="button" className="admin-error-secondary" onClick={() => window.location.assign("/admin")}>
            Back to admin login
          </button>
        </div>
      </section>
    </main>
  );
}
