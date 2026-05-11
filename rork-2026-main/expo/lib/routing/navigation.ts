import { router } from "expo-router";

export function goBackOrReplace(fallbackRoute = "/") {
  if (router.canGoBack()) {
    router.back();
    return;
  }

  router.replace(fallbackRoute as never);
}
