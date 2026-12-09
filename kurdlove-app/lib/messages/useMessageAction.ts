import { useCallback, useRef, useState } from "react";
import { useIsFocused } from "expo-router";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { useMessageForeground } from "@/lib/messages/useMessageForeground";

export function useMessageAction(userId: string, context: string) {
  const focused = useIsFocused();
  const foreground = useMessageForeground();
  const account = useSettingsAccount(userId, JSON.stringify([context, focused, foreground.revision]));
  const pending = useRef<{ account: typeof account } | null>(null);
  const [active, setActive] = useState<typeof account | null>(null);
  const begin = useCallback(() => {
    if (!userId || !focused || !foreground.isCurrent() || !account.isCurrent() || pending.current?.account === account) return null;
    const attempt = { account };
    pending.current = attempt;
    setActive(account);
    return {
      isCurrent: () => focused && foreground.isCurrent() && account.isCurrent() && pending.current === attempt,
      finish: () => {
        if (pending.current !== attempt) return;
        pending.current = null;
        if (account.isCurrent()) setActive(null);
      },
    };
  }, [account, focused, foreground, userId]);
  return { begin, busy: active === account && foreground.active };
}
