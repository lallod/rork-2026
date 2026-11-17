import { router } from "expo-router";

export function goBackOrReplace(fallbackRoute = "/") {
  if (!router.canGoBack()) {
    router.replace(fallbackRoute as never);
    return;
  }

  router.back();
}
