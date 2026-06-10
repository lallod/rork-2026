import { Platform, Share } from "react-native";
import { showAppAlert } from "@/lib/ui-alerts";

type ShareAppMessageInput = {
  title: string;
  message: string;
};

type WebNavigatorWithShare = Navigator & {
  clipboard?: {
    writeText?: (text: string) => Promise<void>;
  };
  share?: (data: ShareData) => Promise<void>;
};

export async function shareAppMessage({ title, message }: ShareAppMessageInput) {
  try {
    if (Platform.OS === "web") {
      const navigator = globalThis.navigator as WebNavigatorWithShare | undefined;
      if (navigator?.share) {
        await navigator.share({ title, text: message });
        return;
      }

      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(message);
        showAppAlert("Copied to clipboard", "Share text is ready to paste.");
        return;
      }
    }

    await Share.share({ title, message });
  } catch (error) {
    showAppAlert("Could not share", error instanceof Error && error.message.trim() ? error.message : "Try again in a moment.");
  }
}
