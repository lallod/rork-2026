import path from "node:path";
import { withSentryConfig } from "@sentry/nextjs";

const isAdminStaticExport = process.env.ADMIN_STATIC_EXPORT === "true";

/** @type {import('next').NextConfig} */
const nextConfig = {
  devIndicators: false,
  distDir: process.env.ADMIN_NEXT_DIST_DIR || ".next",
  outputFileTracingRoot: path.join(process.cwd(), "../.."),
  ...(isAdminStaticExport ? {
    output: "export",
    trailingSlash: true,
    images: { unoptimized: true },
  } : {}),
};

export default async function configure(phase) {
  if (phase === "phase-development-server" || phase === "phase-production-build") {
    const { default: adminPlanSnapshot } = await import("../../scripts/admin-plan-snapshot.cjs");
    const { default: adminLanguageSnapshot } = await import("../../scripts/admin-language-snapshot.cjs");
    const { default: adminLanguageExport } = await import("../../scripts/admin-language-export-snapshot.cjs");
    const { default: adminLanguageSource } = await import("../../scripts/admin-language-source-snapshot.cjs");
    adminPlanSnapshot.syncSnapshot();
    adminLanguageSnapshot.syncSnapshot();
    adminLanguageExport.syncExportSnapshot();
    adminLanguageSource.syncSourceSnapshot();
  }
  return withSentryConfig(nextConfig, {
    authToken: process.env.SENTRY_AUTH_TOKEN,
    org: process.env.SENTRY_ORG,
    project: process.env.SENTRY_PROJECT,
    silent: true,
    sourcemaps: {
      disable: !process.env.SENTRY_AUTH_TOKEN,
    },
    webpack: {
      treeshake: {
        removeDebugLogging: true,
      },
    },
  });
}

