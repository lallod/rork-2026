import { router } from "expo-router";

export function goBackOrReplace(fallbackRoute = "/") {
  if (typeof window !== "undefined") {
    router.replace(fallbackRoute as never);
    return;
  }

  if (!router.canGoBack()) {
    router.replace(fallbackRoute as never);
    return;
  }

  router.back();
}
