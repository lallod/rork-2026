import { useEffect, useMemo, useRef } from "react";

export function useSettingsAccount(userId: string, mode: string) {
  const identity = useMemo(() => ({ userId, mode }), [userId, mode]);
  const current = useRef<typeof identity | null>(identity);
  current.current = identity;
  useEffect(() => {
    current.current = identity;
    return () => { if (current.current === identity) current.current = null; };
  }, [identity]);
  return useMemo(() => ({ ...identity, isCurrent: () => current.current === identity }), [identity]);
}

export type SettingsAccount = ReturnType<typeof useSettingsAccount>;
