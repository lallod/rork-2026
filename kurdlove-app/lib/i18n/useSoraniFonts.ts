import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { useFonts } from "expo-font";
import { SORANI_FONTS } from "./typography";

export function useSoraniFonts() {
  const [registered, nativeError] = useFonts(SORANI_FONTS);
  const [webStatus, setWebStatus] = useState<"pending" | "loaded" | "failed">("pending");

  useEffect(() => {
    if (Platform.OS !== "web" || !registered) return;
    let stopped = false;
    // Expo registers CSS immediately on Safari; verify that the actual faces loaded.
    void (async () => {
      try {
        const faces = await Promise.all(Object.keys(SORANI_FONTS).map(name => document.fonts.load(`16px "${name}"`)));
        if (!stopped) setWebStatus(faces.every(loaded => loaded.length > 0) ? "loaded" : "failed");
      } catch {
        if (!stopped) setWebStatus("failed");
      }
    })();
    return () => { stopped = true; };
  }, [registered]);

  return {
    fontsReady: registered && (Platform.OS !== "web" || webStatus === "loaded"),
    fontError: Boolean(nativeError) || (Platform.OS === "web" && webStatus === "failed"),
  };
}
