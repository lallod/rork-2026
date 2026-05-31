export const DEMO_LOGIN_EMAIL = "demo@kurdlove.app";

export const ALLOW_DEMO_TOOLS =
  process.env.NODE_ENV !== "production" &&
  process.env.EXPO_PUBLIC_REQUIRE_AUTH !== "true" &&
  process.env.EXPO_PUBLIC_ENABLE_DEMO_TOOLS !== "false";
