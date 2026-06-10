import { Linking, Platform } from "react-native";
import { showAppAlert } from "@/lib/ui-alerts";

export async function openMapsForServiceLocation(name: string, city: string, country: string) {
  const query = [name, city, country].map((part) => part.trim()).filter(Boolean).join(", ");
  if (!query) {
    showAppAlert("Map unavailable", "This service does not have enough location information yet.");
    return;
  }

  const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  try {
    if (Platform.OS !== "web") {
      const canOpen = await Linking.canOpenURL(url);
      if (!canOpen) {
        showAppAlert("Map unavailable", "Open the provider chat for location help.");
        return;
      }
    }

    await Linking.openURL(url);
  } catch {
    showAppAlert("Map unavailable", "Could not open maps right now.");
  }
}
