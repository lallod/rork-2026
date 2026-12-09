import { capturePushRecipient } from "@/lib/notifications/pushRecipient";

const PRESENTATION_TIMEOUT_MS = 2500;

export function configurePushPresentation(Notifications: typeof import("expo-notifications")) {
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      let account: Awaited<ReturnType<typeof capturePushRecipient>> | undefined;
      let expired = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const verify = async () => {
        try {
          const recipientId = notification.request.content.data?.recipientId;
          if (typeof recipientId !== "string") return false;
          account = await capturePushRecipient(recipientId);
          if (expired) { account.dispose(); return false; }
          await account.checkCurrent();
          account.assertCurrent();
          return !expired;
        } catch {
          account?.dispose();
          return false;
        }
      };
      // A slow identity check must hide the banner, not miss the native handler deadline.
      const timeout = new Promise<boolean>((resolve) => {
        timer = setTimeout(() => { expired = true; account?.dispose(); resolve(false); }, PRESENTATION_TIMEOUT_MS);
      });
      let show = await Promise.race([verify(), timeout]);
      clearTimeout(timer);
      try {
        if (show) account?.assertCurrent();
      } catch {
        show = false;
      } finally {
        account?.dispose();
      }
      return { shouldPlaySound: show, shouldSetBadge: show, shouldShowBanner: show, shouldShowList: show };
    },
  });
}
