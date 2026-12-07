export const DEMO_LOGIN_EMAIL = "demo@kurdlove.app";

export const ALLOW_LOCAL_DATA_FALLBACK =
  process.env.EXPO_PUBLIC_REQUIRE_AUTH !== "true";

export const ALLOW_DEMO_TOOLS =
  process.env.NODE_ENV !== "production" &&
  process.env.EXPO_PUBLIC_REQUIRE_AUTH !== "true" &&
  process.env.EXPO_PUBLIC_ENABLE_DEMO_TOOLS === "true";

export const ALLOW_E2E_AUTH =
  process.env.EXPO_PUBLIC_REQUIRE_AUTH !== "true" &&
  process.env.EXPO_PUBLIC_ENABLE_E2E_AUTH === "true";
